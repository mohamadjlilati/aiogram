const express = require('express');
const { body, validationResult } = require('express-validator');
const Appointment = require('../models/Appointment');
const Institution = require('../models/Institution');
const Service = require('../models/Service');
const User = require('../models/User');
const { verifyToken, verifyUser } = require('../middleware/auth');
const { sendAppointmentReminder } = require('../utils/notifications');

const router = express.Router();

// Book a new appointment
router.post('/book', [
  body('institutionId').isMongoId().withMessage('Valid institution ID is required'),
  body('serviceId').isMongoId().withMessage('Valid service ID is required'),
  body('appointmentDate').isISO8601().withMessage('Valid appointment date is required'),
  body('appointmentTime').matches(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).withMessage('Valid appointment time is required'),
  body('reminderPreferences.sms').optional().isBoolean(),
  body('reminderPreferences.email').optional().isBoolean()
], verifyToken, verifyUser, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { institutionId, serviceId, appointmentDate, appointmentTime, reminderPreferences, notes } = req.body;
    const userId = req.user.id;

    // Verify user is verified
    const user = await User.findById(userId);
    if (!user.isVerified) {
      return res.status(403).json({ message: 'Please verify your account before booking appointments' });
    }

    // Verify institution and service
    const institution = await Institution.findById(institutionId);
    const service = await Service.findById(serviceId);

    if (!institution || !service) {
      return res.status(404).json({ message: 'Institution or service not found' });
    }

    if (!institution.isActive || !service.isActive) {
      return res.status(400).json({ message: 'Institution or service is not available' });
    }

    // Check if service belongs to institution
    if (!institution.services.includes(serviceId)) {
      return res.status(400).json({ message: 'Service is not available at this institution' });
    }

    // Validate appointment date and time
    const requestedDate = new Date(appointmentDate);
    const now = new Date();
    
    if (requestedDate < now) {
      return res.status(400).json({ message: 'Cannot book appointments in the past' });
    }

    // Check if institution is open on this day
    const dayName = requestedDate.toLocaleDateString('en-US', { weekday: 'lowercase' });
    if (!institution.workingDays.includes(dayName)) {
      return res.status(400).json({ message: 'Institution is closed on the selected day' });
    }

    // Check if time slot is available
    const existingAppointment = await Appointment.findOne({
      institution: institutionId,
      service: serviceId,
      appointmentDate: requestedDate,
      appointmentTime,
      status: { $in: ['scheduled', 'confirmed', 'checked_in'] }
    });

    if (existingAppointment) {
      return res.status(400).json({ message: 'Time slot is not available' });
    }

    // Check daily appointment limit for user
    const userAppointmentsToday = await Appointment.countDocuments({
      user: userId,
      appointmentDate: requestedDate,
      status: { $in: ['scheduled', 'confirmed', 'checked_in'] }
    });

    if (userAppointmentsToday >= 3) {
      return res.status(400).json({ message: 'Maximum 3 appointments per day allowed' });
    }

    // Create appointment
    const appointment = new Appointment({
      user: userId,
      institution: institutionId,
      service: serviceId,
      appointmentDate: requestedDate,
      appointmentTime,
      estimatedDuration: service.estimatedDuration,
      reminderPreferences: {
        sms: reminderPreferences?.sms ?? user.notificationPreferences.sms,
        email: reminderPreferences?.email ?? user.notificationPreferences.email,
        hoursBeforeReminder: [24, 2]
      },
      notes: { citizen: notes }
    });

    await appointment.save();

    // Populate the appointment for response
    await appointment.populate([
      { path: 'institution', select: 'name code location contact' },
      { path: 'service', select: 'name code description estimatedDuration fee' }
    ]);

    // Update institution statistics
    institution.statistics.totalAppointments += 1;
    await institution.save();

    res.status(201).json({
      message: 'Appointment booked successfully',
      appointment: {
        id: appointment._id,
        appointmentNumber: appointment.appointmentNumber,
        institution: appointment.institution,
        service: appointment.service,
        appointmentDate: appointment.appointmentDate,
        appointmentTime: appointment.appointmentTime,
        status: appointment.status,
        estimatedDuration: appointment.estimatedDuration
      }
    });
  } catch (error) {
    console.error('Book appointment error:', error);
    res.status(500).json({ message: 'Server error during appointment booking' });
  }
});

// Get user's appointments
router.get('/my-appointments', verifyToken, verifyUser, async (req, res) => {
  try {
    const { status, page = 1, limit = 10 } = req.query;
    const userId = req.user.id;

    const filter = { user: userId };
    if (status) filter.status = status;

    const appointments = await Appointment.find(filter)
      .populate('institution', 'name code location contact')
      .populate('service', 'name code description estimatedDuration fee')
      .sort({ appointmentDate: -1, appointmentTime: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .lean();

    const total = await Appointment.countDocuments(filter);

    res.json({
      appointments,
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total
      }
    });
  } catch (error) {
    console.error('Get appointments error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get appointment details
router.get('/:appointmentId', verifyToken, verifyUser, async (req, res) => {
  try {
    const { appointmentId } = req.params;
    const userId = req.user.id;

    const appointment = await Appointment.findOne({
      _id: appointmentId,
      user: userId
    })
    .populate('institution', 'name code location contact building workingHours')
    .populate('service', 'name code description estimatedDuration fee requiredDocuments')
    .lean();

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }

    // Calculate estimated wait time if checked in
    let estimatedWaitTime = 0;
    if (appointment.status === 'checked_in') {
      const appointmentDoc = await Appointment.findById(appointmentId);
      estimatedWaitTime = await appointmentDoc.getEstimatedWaitTime();
    }

    res.json({
      ...appointment,
      estimatedWaitTime,
      canBeCancelled: new Date(appointment.appointmentDate) > new Date(Date.now() + 2 * 60 * 60 * 1000),
      canBeModified: new Date(appointment.appointmentDate) > new Date(Date.now() + 4 * 60 * 60 * 1000)
    });
  } catch (error) {
    console.error('Get appointment details error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Modify appointment
router.put('/:appointmentId/modify', [
  body('appointmentDate').optional().isISO8601().withMessage('Valid appointment date is required'),
  body('appointmentTime').optional().matches(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).withMessage('Valid appointment time is required')
], verifyToken, verifyUser, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { appointmentId } = req.params;
    const { appointmentDate, appointmentTime } = req.body;
    const userId = req.user.id;

    const appointment = await Appointment.findOne({
      _id: appointmentId,
      user: userId
    });

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }

    // Check if appointment can be modified
    if (!appointment.canBeModified()) {
      return res.status(400).json({ 
        message: 'Appointment cannot be modified less than 4 hours before the scheduled time' 
      });
    }

    if (appointmentDate) {
      const newDate = new Date(appointmentDate);
      if (newDate < new Date()) {
        return res.status(400).json({ message: 'Cannot reschedule to a past date' });
      }
      appointment.appointmentDate = newDate;
    }

    if (appointmentTime) {
      // Check if new time slot is available
      const existingAppointment = await Appointment.findOne({
        _id: { $ne: appointmentId },
        institution: appointment.institution,
        service: appointment.service,
        appointmentDate: appointment.appointmentDate,
        appointmentTime,
        status: { $in: ['scheduled', 'confirmed', 'checked_in'] }
      });

      if (existingAppointment) {
        return res.status(400).json({ message: 'New time slot is not available' });
      }

      appointment.appointmentTime = appointmentTime;
    }

    appointment.status = 'scheduled'; // Reset status when modified
    await appointment.save();

    await appointment.populate([
      { path: 'institution', select: 'name code location contact' },
      { path: 'service', select: 'name code description estimatedDuration fee' }
    ]);

    res.json({
      message: 'Appointment modified successfully',
      appointment
    });
  } catch (error) {
    console.error('Modify appointment error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Cancel appointment
router.put('/:appointmentId/cancel', verifyToken, verifyUser, async (req, res) => {
  try {
    const { appointmentId } = req.params;
    const { reason } = req.body;
    const userId = req.user.id;

    const appointment = await Appointment.findOne({
      _id: appointmentId,
      user: userId
    });

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }

    // Check if appointment can be cancelled
    if (!appointment.canBeCancelled()) {
      return res.status(400).json({ 
        message: 'Appointment cannot be cancelled less than 2 hours before the scheduled time' 
      });
    }

    appointment.status = 'cancelled';
    appointment.cancellationReason = 'user_cancelled';
    if (reason) appointment.notes.citizen = reason;

    await appointment.save();

    // Update institution statistics
    const institution = await Institution.findById(appointment.institution);
    if (institution) {
      institution.statistics.cancelledAppointments += 1;
      await institution.save();
    }

    res.json({ message: 'Appointment cancelled successfully' });
  } catch (error) {
    console.error('Cancel appointment error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Submit feedback for completed appointment
router.post('/:appointmentId/feedback', [
  body('rating').isInt({ min: 1, max: 5 }).withMessage('Rating must be between 1 and 5'),
  body('serviceQuality').optional().isInt({ min: 1, max: 5 }),
  body('waitTime').optional().isInt({ min: 1, max: 5 }),
  body('staffBehavior').optional().isInt({ min: 1, max: 5 }),
  body('comment').optional().isLength({ max: 500 }).withMessage('Comment must not exceed 500 characters')
], verifyToken, verifyUser, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { appointmentId } = req.params;
    const { rating, serviceQuality, waitTime, staffBehavior, comment } = req.body;
    const userId = req.user.id;

    const appointment = await Appointment.findOne({
      _id: appointmentId,
      user: userId,
      status: 'completed'
    });

    if (!appointment) {
      return res.status(404).json({ message: 'Completed appointment not found' });
    }

    if (appointment.feedback.rating) {
      return res.status(400).json({ message: 'Feedback already submitted for this appointment' });
    }

    appointment.feedback = {
      rating,
      serviceQuality,
      waitTime,
      staffBehavior,
      comment
    };

    await appointment.save();

    // Update service statistics
    const service = await Service.findById(appointment.service);
    if (service) {
      const totalFeedbacks = await Appointment.countDocuments({
        service: appointment.service,
        'feedback.rating': { $exists: true }
      });
      
      const avgRating = await Appointment.aggregate([
        { $match: { service: appointment.service, 'feedback.rating': { $exists: true } } },
        { $group: { _id: null, avgRating: { $avg: '$feedback.rating' } } }
      ]);

      service.statistics.customerSatisfaction = avgRating[0]?.avgRating || rating;
      await service.save();
    }

    res.json({ message: 'Feedback submitted successfully' });
  } catch (error) {
    console.error('Submit feedback error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get appointment statistics for user
router.get('/stats/summary', verifyToken, verifyUser, async (req, res) => {
  try {
    const userId = req.user.id;

    const stats = await Appointment.aggregate([
      { $match: { user: mongoose.Types.ObjectId(userId) } },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 }
        }
      }
    ]);

    const summary = {
      total: 0,
      scheduled: 0,
      completed: 0,
      cancelled: 0,
      noShow: 0
    };

    stats.forEach(stat => {
      summary[stat._id] = stat.count;
      summary.total += stat.count;
    });

    // Get upcoming appointments
    const upcomingAppointments = await Appointment.find({
      user: userId,
      status: { $in: ['scheduled', 'confirmed'] },
      appointmentDate: { $gte: new Date() }
    })
    .populate('institution', 'name')
    .populate('service', 'name')
    .sort({ appointmentDate: 1, appointmentTime: 1 })
    .limit(3)
    .lean();

    res.json({
      summary,
      upcomingAppointments
    });
  } catch (error) {
    console.error('Get appointment stats error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;