const express = require('express');
const { body, validationResult } = require('express-validator');
const Appointment = require('../models/Appointment');
const Institution = require('../models/Institution');
const Service = require('../models/Service');
const User = require('../models/User');

const router = express.Router();

// Check-in with appointment number and date of birth
router.post('/check-in', [
  body('appointmentNumber').notEmpty().withMessage('Appointment number is required'),
  body('dateOfBirth').isISO8601().withMessage('Valid date of birth is required'),
  body('institutionId').isMongoId().withMessage('Valid institution ID is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { appointmentNumber, dateOfBirth, institutionId } = req.body;

    // Find appointment
    const appointment = await Appointment.findOne({
      appointmentNumber,
      institution: institutionId,
      status: { $in: ['scheduled', 'confirmed'] }
    })
    .populate('user', 'dateOfBirth firstName lastName')
    .populate('institution', 'name location building')
    .populate('service', 'name estimatedDuration');

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found or already checked in' });
    }

    // Verify date of birth
    const userDOB = new Date(appointment.user.dateOfBirth).toISOString().split('T')[0];
    const providedDOB = new Date(dateOfBirth).toISOString().split('T')[0];

    if (userDOB !== providedDOB) {
      return res.status(400).json({ message: 'Date of birth does not match' });
    }

    // Check if appointment is for today
    const today = new Date().toISOString().split('T')[0];
    const appointmentDate = appointment.appointmentDate.toISOString().split('T')[0];

    if (appointmentDate !== today) {
      return res.status(400).json({ 
        message: 'This appointment is not scheduled for today',
        scheduledDate: appointmentDate
      });
    }

    // Update appointment status
    appointment.status = 'checked_in';
    appointment.checkInTime = new Date();
    await appointment.save();

    // Update queue position
    await appointment.updateQueuePosition();

    // Get current queue status
    const queuePosition = appointment.queuePosition;
    const estimatedWaitTime = await appointment.getEstimatedWaitTime();

    // Emit real-time update to display screens
    const io = req.app.get('io');
    io.to(`institution-${institutionId}`).emit('appointment-checked-in', {
      appointmentNumber: appointment.appointmentNumber,
      queuePosition,
      estimatedWaitTime,
      service: appointment.service.name,
      checkInTime: appointment.checkInTime
    });

    res.json({
      message: 'Successfully checked in',
      appointment: {
        appointmentNumber: appointment.appointmentNumber,
        queuePosition,
        estimatedWaitTime,
        service: appointment.service.name,
        institution: appointment.institution.name,
        building: appointment.institution.building,
        checkInTime: appointment.checkInTime
      }
    });
  } catch (error) {
    console.error('Check-in error:', error);
    res.status(500).json({ message: 'Server error during check-in' });
  }
});

// Create walk-in appointment
router.post('/walk-in', [
  body('serviceId').isMongoId().withMessage('Valid service ID is required'),
  body('institutionId').isMongoId().withMessage('Valid institution ID is required'),
  body('firstName').trim().isLength({ min: 2 }).withMessage('First name is required'),
  body('lastName').trim().isLength({ min: 2 }).withMessage('Last name is required'),
  body('phone').isMobilePhone().withMessage('Valid phone number is required'),
  body('dateOfBirth').isISO8601().withMessage('Valid date of birth is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { serviceId, institutionId, firstName, lastName, phone, dateOfBirth } = req.body;

    // Verify institution and service
    const institution = await Institution.findById(institutionId);
    const service = await Service.findById(serviceId);

    if (!institution || !service) {
      return res.status(404).json({ message: 'Institution or service not found' });
    }

    if (!institution.services.includes(serviceId)) {
      return res.status(400).json({ message: 'Service is not available at this institution' });
    }

    // Check if institution is currently open
    const now = new Date();
    const currentTime = now.toTimeString().slice(0, 5);
    const currentDay = now.toLocaleDateString('en-US', { weekday: 'lowercase' });

    if (!institution.workingDays.includes(currentDay)) {
      return res.status(400).json({ message: 'Institution is closed today' });
    }

    if (currentTime < institution.workingHours.start || currentTime > institution.workingHours.end) {
      return res.status(400).json({ message: 'Institution is currently closed' });
    }

    // Find or create temporary user for walk-in
    let user = await User.findOne({ phone });
    if (!user) {
      user = new User({
        firstName,
        lastName,
        email: `walkin.${phone}@temp.gov.sy`, // Temporary email
        phone,
        password: 'temporary123', // Will not be used for login
        dateOfBirth: new Date(dateOfBirth),
        nationalId: `TEMP${Date.now()}`, // Temporary national ID
        isVerified: true // Auto-verify walk-in users
      });
      await user.save();
    }

    // Create walk-in appointment
    const appointment = new Appointment({
      user: user._id,
      institution: institutionId,
      service: serviceId,
      appointmentDate: new Date(),
      appointmentTime: currentTime,
      status: 'checked_in',
      type: 'walk_in',
      checkInTime: new Date(),
      estimatedDuration: service.estimatedDuration
    });

    await appointment.save();
    await appointment.updateQueuePosition();

    // Populate for response
    await appointment.populate([
      { path: 'institution', select: 'name building' },
      { path: 'service', select: 'name estimatedDuration' }
    ]);

    const estimatedWaitTime = await appointment.getEstimatedWaitTime();

    // Emit real-time update
    const io = req.app.get('io');
    io.to(`institution-${institutionId}`).emit('walk-in-created', {
      appointmentNumber: appointment.appointmentNumber,
      queuePosition: appointment.queuePosition,
      estimatedWaitTime,
      service: appointment.service.name,
      type: 'walk_in'
    });

    res.status(201).json({
      message: 'Walk-in appointment created successfully',
      appointment: {
        appointmentNumber: appointment.appointmentNumber,
        queuePosition: appointment.queuePosition,
        estimatedWaitTime,
        service: appointment.service.name,
        institution: appointment.institution.name,
        building: appointment.institution.building,
        checkInTime: appointment.checkInTime,
        type: 'walk_in'
      }
    });
  } catch (error) {
    console.error('Walk-in appointment error:', error);
    res.status(500).json({ message: 'Server error creating walk-in appointment' });
  }
});

// Get current queue status for display screen
router.get('/display/:institutionId', async (req, res) => {
  try {
    const { institutionId } = req.params;
    const language = req.query.lang || 'ar';

    const institution = await Institution.findById(institutionId);
    if (!institution) {
      return res.status(404).json({ message: 'Institution not found' });
    }

    // Get all checked-in appointments for today
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const queueAppointments = await Appointment.find({
      institution: institutionId,
      appointmentDate: { $gte: today, $lt: tomorrow },
      status: { $in: ['checked_in', 'in_progress'] }
    })
    .populate('service', `name.${language}`)
    .populate('employee', 'firstName lastName location')
    .sort({ queuePosition: 1 })
    .lean();

    // Get current serving appointments
    const servingAppointments = await Appointment.find({
      institution: institutionId,
      appointmentDate: { $gte: today, $lt: tomorrow },
      status: 'in_progress'
    })
    .populate('service', `name.${language}`)
    .populate('employee', 'firstName lastName location')
    .lean();

    // Calculate estimated wait times
    const queueWithWaitTimes = await Promise.all(
      queueAppointments.map(async (appointment) => {
        const appointmentDoc = await Appointment.findById(appointment._id);
        const estimatedWaitTime = await appointmentDoc.getEstimatedWaitTime();
        
        return {
          appointmentNumber: appointment.appointmentNumber,
          queuePosition: appointment.queuePosition,
          estimatedWaitTime,
          service: appointment.service.name[language],
          type: appointment.type,
          status: appointment.status,
          employee: appointment.employee ? {
            name: `${appointment.employee.firstName} ${appointment.employee.lastName}`,
            location: appointment.employee.location
          } : null
        };
      })
    );

    res.json({
      institution: {
        name: institution.name[language],
        currentTime: new Date().toLocaleTimeString(),
        currentDate: new Date().toLocaleDateString()
      },
      queue: queueWithWaitTimes,
      currentlyServing: servingAppointments.map(appointment => ({
        appointmentNumber: appointment.appointmentNumber,
        service: appointment.service.name[language],
        employee: appointment.employee ? {
          name: `${appointment.employee.firstName} ${appointment.employee.lastName}`,
          location: appointment.employee.location
        } : null
      })),
      statistics: {
        totalInQueue: queueAppointments.length,
        currentlyServing: servingAppointments.length,
        averageWaitTime: institution.statistics.averageWaitTime
      }
    });
  } catch (error) {
    console.error('Get display queue error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get available services for walk-in at institution
router.get('/services/:institutionId', async (req, res) => {
  try {
    const { institutionId } = req.params;
    const language = req.query.lang || 'ar';

    const institution = await Institution.findById(institutionId)
      .populate({
        path: 'services',
        match: { isActive: true },
        select: `name.${language} code description.${language} estimatedDuration fee`
      });

    if (!institution) {
      return res.status(404).json({ message: 'Institution not found' });
    }

    // Check if institution is currently open
    const now = new Date();
    const currentTime = now.toTimeString().slice(0, 5);
    const currentDay = now.toLocaleDateString('en-US', { weekday: 'lowercase' });

    const isOpen = institution.workingDays.includes(currentDay) &&
                   currentTime >= institution.workingHours.start &&
                   currentTime <= institution.workingHours.end;

    const services = institution.services.map(service => ({
      id: service._id,
      name: service.name[language],
      code: service.code,
      description: service.description?.[language],
      estimatedDuration: service.estimatedDuration,
      fee: service.fee
    }));

    res.json({
      institution: {
        name: institution.name[language],
        isOpen,
        workingHours: institution.workingHours,
        currentTime
      },
      services
    });
  } catch (error) {
    console.error('Get walk-in services error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get appointment status by appointment number
router.get('/status/:appointmentNumber', async (req, res) => {
  try {
    const { appointmentNumber } = req.params;
    const language = req.query.lang || 'ar';

    const appointment = await Appointment.findOne({ appointmentNumber })
      .populate('institution', `name.${language} building`)
      .populate('service', `name.${language}`)
      .populate('employee', 'firstName lastName location')
      .lean();

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }

    let estimatedWaitTime = 0;
    if (appointment.status === 'checked_in') {
      const appointmentDoc = await Appointment.findById(appointment._id);
      estimatedWaitTime = await appointmentDoc.getEstimatedWaitTime();
    }

    res.json({
      appointmentNumber: appointment.appointmentNumber,
      status: appointment.status,
      queuePosition: appointment.queuePosition,
      estimatedWaitTime,
      service: appointment.service.name[language],
      institution: appointment.institution.name[language],
      building: appointment.institution.building,
      employee: appointment.employee ? {
        name: `${appointment.employee.firstName} ${appointment.employee.lastName}`,
        location: appointment.employee.location
      } : null,
      checkInTime: appointment.checkInTime,
      startTime: appointment.startTime,
      type: appointment.type
    });
  } catch (error) {
    console.error('Get appointment status error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// QR Code check-in page data
router.get('/check-in-page/:institutionId', async (req, res) => {
  try {
    const { institutionId } = req.params;
    const language = req.query.lang || 'ar';

    const institution = await Institution.findById(institutionId)
      .populate({
        path: 'services',
        match: { isActive: true },
        select: `name.${language} code`
      });

    if (!institution) {
      return res.status(404).json({ message: 'Institution not found' });
    }

    res.json({
      institution: {
        id: institution._id,
        name: institution.name[language],
        location: {
          governorate: institution.location.governorate[language],
          city: institution.location.city[language],
          area: institution.location.area[language],
          address: institution.location.address?.[language]
        },
        building: institution.building,
        workingHours: institution.workingHours
      },
      services: institution.services.map(service => ({
        id: service._id,
        name: service.name[language],
        code: service.code
      })),
      currentTime: new Date().toLocaleTimeString(),
      isOpen: true // This should be calculated based on working hours
    });
  } catch (error) {
    console.error('Get check-in page error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Real-time queue updates endpoint for SSE
router.get('/updates/:institutionId', (req, res) => {
  const { institutionId } = req.params;
  
  // Set headers for Server-Sent Events
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'Access-Control-Allow-Origin': '*'
  });

  // Send initial connection message
  res.write(`data: ${JSON.stringify({ type: 'connected', message: 'Connected to queue updates' })}\n\n`);

  // Join the socket room for this institution
  const io = req.app.get('io');
  
  // Set up periodic updates
  const updateInterval = setInterval(async () => {
    try {
      // Get current queue status
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);

      const queueCount = await Appointment.countDocuments({
        institution: institutionId,
        appointmentDate: { $gte: today, $lt: tomorrow },
        status: { $in: ['checked_in', 'in_progress'] }
      });

      const servingCount = await Appointment.countDocuments({
        institution: institutionId,
        appointmentDate: { $gte: today, $lt: tomorrow },
        status: 'in_progress'
      });

      res.write(`data: ${JSON.stringify({
        type: 'queue_update',
        data: {
          totalInQueue: queueCount,
          currentlyServing: servingCount,
          timestamp: new Date().toISOString()
        }
      })}\n\n`);
    } catch (error) {
      console.error('SSE update error:', error);
    }
  }, 30000); // Update every 30 seconds

  // Clean up on client disconnect
  req.on('close', () => {
    clearInterval(updateInterval);
  });
});

module.exports = router;