const express = require('express');
const { body, validationResult } = require('express-validator');
const Institution = require('../models/Institution');
const Service = require('../models/Service');
const { verifyToken, verifyUser } = require('../middleware/auth');

const router = express.Router();

// Get all governorates with cities and areas
router.get('/locations', async (req, res) => {
  try {
    const locations = await Institution.aggregate([
      {
        $group: {
          _id: {
            governorate: '$location.governorate',
            city: '$location.city'
          },
          areas: { $addToSet: '$location.area' }
        }
      },
      {
        $group: {
          _id: '$_id.governorate',
          cities: {
            $push: {
              city: '$_id.city',
              areas: '$areas'
            }
          }
        }
      },
      {
        $project: {
          _id: 0,
          governorate: '$_id',
          cities: 1
        }
      }
    ]);

    res.json(locations);
  } catch (error) {
    console.error('Get locations error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get institutions by location
router.get('/by-location', async (req, res) => {
  try {
    const { governorate, city, area } = req.query;
    const language = req.query.lang || 'ar';

    const filter = { isActive: true };
    if (governorate) filter[`location.governorate.${language}`] = governorate;
    if (city) filter[`location.city.${language}`] = city;
    if (area) filter[`location.area.${language}`] = area;

    const institutions = await Institution.find(filter)
      .populate('services')
      .select(`name.${language} code type location contact workingHours services`)
      .lean();

    // Transform the response to include only the requested language
    const transformedInstitutions = institutions.map(inst => ({
      id: inst._id,
      name: inst.name[language],
      code: inst.code,
      type: inst.type,
      location: {
        governorate: inst.location.governorate[language],
        city: inst.location.city[language],
        area: inst.location.area[language],
        address: inst.location.address?.[language]
      },
      contact: inst.contact,
      workingHours: inst.workingHours,
      servicesCount: inst.services?.length || 0
    }));

    res.json(transformedInstitutions);
  } catch (error) {
    console.error('Get institutions by location error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get institution details with services
router.get('/:institutionId', async (req, res) => {
  try {
    const { institutionId } = req.params;
    const language = req.query.lang || 'ar';

    const institution = await Institution.findById(institutionId)
      .populate({
        path: 'services',
        match: { isActive: true },
        select: `name.${language} code description.${language} category.${language} estimatedDuration fee requiredDocuments`
      })
      .lean();

    if (!institution) {
      return res.status(404).json({ message: 'Institution not found' });
    }

    // Transform the response
    const transformedInstitution = {
      id: institution._id,
      name: institution.name[language],
      code: institution.code,
      type: institution.type,
      location: {
        governorate: institution.location.governorate[language],
        city: institution.location.city[language],
        area: institution.location.area[language],
        address: institution.location.address?.[language],
        coordinates: institution.location.coordinates
      },
      contact: institution.contact,
      workingHours: institution.workingHours,
      workingDays: institution.workingDays,
      maxAppointmentsPerDay: institution.maxAppointmentsPerDay,
      appointmentSlotDuration: institution.appointmentSlotDuration,
      building: institution.building,
      services: institution.services?.map(service => ({
        id: service._id,
        name: service.name[language],
        code: service.code,
        description: service.description?.[language],
        category: service.category[language],
        estimatedDuration: service.estimatedDuration,
        fee: service.fee,
        requiredDocuments: service.requiredDocuments?.map(doc => ({
          name: doc.name[language],
          isRequired: doc.isRequired,
          description: doc.description?.[language]
        }))
      })) || []
    };

    res.json(transformedInstitution);
  } catch (error) {
    console.error('Get institution details error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get available time slots for a specific date and service
router.get('/:institutionId/available-slots', verifyToken, verifyUser, async (req, res) => {
  try {
    const { institutionId } = req.params;
    const { date, serviceId } = req.query;

    if (!date || !serviceId) {
      return res.status(400).json({ message: 'Date and service ID are required' });
    }

    const institution = await Institution.findById(institutionId);
    const service = await Service.findById(serviceId);

    if (!institution || !service) {
      return res.status(404).json({ message: 'Institution or service not found' });
    }

    // Check if the requested date is a working day
    const requestedDate = new Date(date);
    const dayName = requestedDate.toLocaleDateString('en-US', { weekday: 'lowercase' });
    
    if (!institution.workingDays.includes(dayName)) {
      return res.status(400).json({ message: 'Institution is closed on this day' });
    }

    // Generate time slots
    const slots = [];
    const workingStart = institution.workingHours.start;
    const workingEnd = institution.workingHours.end;
    const slotDuration = institution.appointmentSlotDuration;

    const startTime = new Date(`${date}T${workingStart}:00`);
    const endTime = new Date(`${date}T${workingEnd}:00`);

    // Get existing appointments for this date and institution
    const Appointment = require('../models/Appointment');
    const existingAppointments = await Appointment.find({
      institution: institutionId,
      service: serviceId,
      appointmentDate: requestedDate,
      status: { $in: ['scheduled', 'confirmed', 'checked_in'] }
    }).select('appointmentTime');

    const bookedSlots = existingAppointments.map(apt => apt.appointmentTime);

    let currentTime = new Date(startTime);
    while (currentTime < endTime) {
      const timeSlot = currentTime.toTimeString().slice(0, 5);
      const isAvailable = !bookedSlots.includes(timeSlot) && currentTime > new Date();

      slots.push({
        time: timeSlot,
        available: isAvailable
      });

      currentTime.setMinutes(currentTime.getMinutes() + slotDuration);
    }

    res.json({
      date,
      institution: {
        id: institution._id,
        name: institution.name,
        workingHours: institution.workingHours
      },
      service: {
        id: service._id,
        name: service.name,
        estimatedDuration: service.estimatedDuration
      },
      slots
    });
  } catch (error) {
    console.error('Get available slots error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Search institutions and services
router.get('/search', async (req, res) => {
  try {
    const { q, type, governorate, city } = req.query;
    const language = req.query.lang || 'ar';

    if (!q || q.length < 2) {
      return res.status(400).json({ message: 'Search query must be at least 2 characters' });
    }

    // Build search filter
    const filter = {
      isActive: true,
      $or: [
        { [`name.${language}`]: { $regex: q, $options: 'i' } },
        { [`name.${language === 'ar' ? 'en' : 'ar'}`]: { $regex: q, $options: 'i' } }
      ]
    };

    if (type) filter.type = type;
    if (governorate) filter[`location.governorate.${language}`] = governorate;
    if (city) filter[`location.city.${language}`] = city;

    const institutions = await Institution.find(filter)
      .populate({
        path: 'services',
        match: { 
          isActive: true,
          $or: [
            { [`name.${language}`]: { $regex: q, $options: 'i' } },
            { [`description.${language}`]: { $regex: q, $options: 'i' } }
          ]
        },
        select: `name.${language} code description.${language} category.${language}`
      })
      .select(`name.${language} code type location.governorate.${language} location.city.${language} location.area.${language}`)
      .limit(20)
      .lean();

    // Also search services directly
    const services = await Service.find({
      isActive: true,
      $or: [
        { [`name.${language}`]: { $regex: q, $options: 'i' } },
        { [`description.${language}`]: { $regex: q, $options: 'i' } },
        { [`category.${language}`]: { $regex: q, $options: 'i' } }
      ]
    })
    .populate('institution', `name.${language} location.governorate.${language} location.city.${language}`)
    .select(`name.${language} code description.${language} category.${language} institution`)
    .limit(10)
    .lean();

    const results = {
      institutions: institutions.map(inst => ({
        id: inst._id,
        name: inst.name[language],
        code: inst.code,
        type: inst.type,
        location: {
          governorate: inst.location.governorate[language],
          city: inst.location.city[language],
          area: inst.location.area[language]
        },
        matchingServices: inst.services?.map(service => ({
          id: service._id,
          name: service.name[language],
          category: service.category[language]
        })) || []
      })),
      services: services.map(service => ({
        id: service._id,
        name: service.name[language],
        code: service.code,
        description: service.description?.[language],
        category: service.category[language],
        institution: {
          id: service.institution._id,
          name: service.institution.name[language],
          location: {
            governorate: service.institution.location.governorate[language],
            city: service.institution.location.city[language]
          }
        }
      }))
    };

    res.json(results);
  } catch (error) {
    console.error('Search error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get QR code for institution check-in
router.get('/:institutionId/qr-code', async (req, res) => {
  try {
    const { institutionId } = req.params;
    
    const institution = await Institution.findById(institutionId);
    if (!institution) {
      return res.status(404).json({ message: 'Institution not found' });
    }

    const qrCode = await institution.generateQRCode();
    
    res.json({
      qrCode,
      institutionId: institution._id,
      institutionName: institution.name,
      checkInUrl: `${process.env.CLIENT_URL}/check-in/${institution._id}`
    });
  } catch (error) {
    console.error('Get QR code error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;