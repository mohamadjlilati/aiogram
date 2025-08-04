const express = require('express');
const { body, validationResult } = require('express-validator');
const Appointment = require('../models/Appointment');
const Employee = require('../models/Employee');
const Institution = require('../models/Institution');
const { verifyToken, verifyEmployee } = require('../middleware/auth');

const router = express.Router();

// Get employee dashboard data
router.get('/dashboard', verifyToken, verifyEmployee, async (req, res) => {
  try {
    const employee = req.employee;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    // Get today's appointments assigned to this employee
    const todayAppointments = await Appointment.find({
      employee: employee._id,
      appointmentDate: { $gte: today, $lt: tomorrow }
    })
    .populate('user', 'firstName lastName phone')
    .populate('service', 'name estimatedDuration')
    .sort({ appointmentTime: 1 })
    .lean();

    // Get current queue for employee's services
    const queueAppointments = await Appointment.find({
      institution: employee.institution._id,
      service: { $in: employee.services },
      appointmentDate: { $gte: today, $lt: tomorrow },
      status: 'checked_in',
      employee: { $exists: false } // Not yet assigned to an employee
    })
    .populate('user', 'firstName lastName phone')
    .populate('service', 'name estimatedDuration')
    .sort({ queuePosition: 1 })
    .limit(10)
    .lean();

    // Get employee statistics
    const stats = await Appointment.aggregate([
      {
        $match: {
          employee: employee._id,
          appointmentDate: { $gte: today, $lt: tomorrow }
        }
      },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          totalDuration: { $sum: '$actualDuration' }
        }
      }
    ]);

    const statistics = {
      total: 0,
      completed: 0,
      inProgress: 0,
      scheduled: 0,
      averageServiceTime: 0
    };

    let totalDuration = 0;
    let completedCount = 0;

    stats.forEach(stat => {
      statistics[stat._id] = stat.count;
      statistics.total += stat.count;
      if (stat._id === 'completed') {
        totalDuration = stat.totalDuration || 0;
        completedCount = stat.count;
      }
    });

    if (completedCount > 0) {
      statistics.averageServiceTime = Math.round(totalDuration / completedCount);
    }

    res.json({
      employee: {
        name: `${employee.firstName} ${employee.lastName}`,
        department: employee.department,
        position: employee.position,
        isOnBreak: employee.isOnBreak,
        breakStartTime: employee.breakStartTime,
        breakDuration: employee.breakDuration,
        location: employee.location
      },
      todayAppointments,
      queueAppointments,
      statistics,
      currentAppointment: employee.currentAppointment
    });
  } catch (error) {
    console.error('Employee dashboard error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get next appointment in queue
router.post('/next-appointment', verifyToken, verifyEmployee, async (req, res) => {
  try {
    const employee = req.employee;
    
    // Check if employee is on break
    if (employee.isOnBreak) {
      const now = new Date();
      const breakEnd = new Date(employee.breakStartTime.getTime() + employee.breakDuration * 60000);
      if (now < breakEnd) {
        return res.status(400).json({ 
          message: 'You are currently on break',
          breakEndsAt: breakEnd
        });
      } else {
        // Break is over, update employee status
        employee.isOnBreak = false;
        employee.breakStartTime = null;
        employee.breakDuration = null;
        await employee.save();
      }
    }

    // Check if employee has a current appointment
    if (employee.currentAppointment) {
      return res.status(400).json({ 
        message: 'Please complete current appointment before requesting next one' 
      });
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    // First, look for pre-booked appointments
    let nextAppointment = await Appointment.findOne({
      institution: employee.institution._id,
      service: { $in: employee.services },
      appointmentDate: { $gte: today, $lt: tomorrow },
      status: 'checked_in',
      type: 'pre_booked',
      employee: { $exists: false }
    })
    .populate('user', 'firstName lastName phone dateOfBirth')
    .populate('service', 'name estimatedDuration')
    .sort({ queuePosition: 1 });

    // If no pre-booked appointments, look for walk-ins
    if (!nextAppointment) {
      nextAppointment = await Appointment.findOne({
        institution: employee.institution._id,
        service: { $in: employee.services },
        appointmentDate: { $gte: today, $lt: tomorrow },
        status: 'checked_in',
        type: 'walk_in',
        employee: { $exists: false }
      })
      .populate('user', 'firstName lastName phone dateOfBirth')
      .populate('service', 'name estimatedDuration')
      .sort({ queuePosition: 1 });
    }

    if (!nextAppointment) {
      return res.status(404).json({ message: 'No appointments in queue' });
    }

    // Assign appointment to employee and start service
    nextAppointment.employee = employee._id;
    nextAppointment.status = 'in_progress';
    nextAppointment.startTime = new Date();
    await nextAppointment.save();

    // Update employee current appointment
    employee.currentAppointment = nextAppointment._id;
    await employee.save();

    // Emit real-time update
    const io = req.app.get('io');
    io.to(`institution-${employee.institution._id}`).emit('appointment-started', {
      appointmentNumber: nextAppointment.appointmentNumber,
      employee: {
        name: `${employee.firstName} ${employee.lastName}`,
        location: employee.location
      },
      service: nextAppointment.service.name,
      startTime: nextAppointment.startTime
    });

    res.json({
      message: 'Next appointment started',
      appointment: {
        id: nextAppointment._id,
        appointmentNumber: nextAppointment.appointmentNumber,
        user: {
          name: `${nextAppointment.user.firstName} ${nextAppointment.user.lastName}`,
          phone: nextAppointment.user.phone
        },
        service: nextAppointment.service,
        queuePosition: nextAppointment.queuePosition,
        checkInTime: nextAppointment.checkInTime,
        startTime: nextAppointment.startTime,
        type: nextAppointment.type
      }
    });
  } catch (error) {
    console.error('Next appointment error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Complete current appointment
router.post('/complete-appointment', [
  body('notes').optional().isLength({ max: 500 }).withMessage('Notes must not exceed 500 characters'),
  body('actualDuration').optional().isInt({ min: 1 }).withMessage('Duration must be a positive number')
], verifyToken, verifyEmployee, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const employee = req.employee;
    const { notes, actualDuration } = req.body;

    if (!employee.currentAppointment) {
      return res.status(400).json({ message: 'No current appointment to complete' });
    }

    const appointment = await Appointment.findById(employee.currentAppointment)
      .populate('service')
      .populate('institution');

    if (!appointment) {
      return res.status(404).json({ message: 'Current appointment not found' });
    }

    // Calculate actual duration if not provided
    const endTime = new Date();
    const duration = actualDuration || Math.round((endTime - appointment.startTime) / (1000 * 60));

    // Update appointment
    appointment.status = 'completed';
    appointment.endTime = endTime;
    appointment.actualDuration = duration;
    if (notes) appointment.notes.employee = notes;
    await appointment.save();

    // Clear employee current appointment
    employee.currentAppointment = null;
    await employee.save();

    // Update institution statistics
    const institution = appointment.institution;
    institution.statistics.completedAppointments += 1;
    
    // Update average wait time
    const totalCompleted = institution.statistics.completedAppointments;
    const currentAvg = institution.statistics.averageWaitTime;
    const waitTime = Math.round((appointment.startTime - appointment.checkInTime) / (1000 * 60));
    institution.statistics.averageWaitTime = Math.round(((currentAvg * (totalCompleted - 1)) + waitTime) / totalCompleted);
    
    await institution.save();

    // Update service statistics
    const service = appointment.service;
    service.statistics.completedRequests += 1;
    
    const serviceAvg = service.statistics.averageProcessingTime;
    const serviceCompleted = service.statistics.completedRequests;
    service.statistics.averageProcessingTime = Math.round(((serviceAvg * (serviceCompleted - 1)) + duration) / serviceCompleted);
    
    await service.save();

    // Emit real-time update
    const io = req.app.get('io');
    io.to(`institution-${employee.institution._id}`).emit('appointment-completed', {
      appointmentNumber: appointment.appointmentNumber,
      employee: {
        name: `${employee.firstName} ${employee.lastName}`,
        location: employee.location
      },
      duration,
      completedAt: endTime
    });

    res.json({
      message: 'Appointment completed successfully',
      appointment: {
        appointmentNumber: appointment.appointmentNumber,
        duration,
        completedAt: endTime
      }
    });
  } catch (error) {
    console.error('Complete appointment error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Start break
router.post('/start-break', [
  body('duration').isInt({ min: 5, max: 120 }).withMessage('Break duration must be between 5 and 120 minutes')
], verifyToken, verifyEmployee, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const employee = req.employee;
    const { duration } = req.body;

    if (employee.currentAppointment) {
      return res.status(400).json({ 
        message: 'Cannot start break while serving a customer' 
      });
    }

    if (employee.isOnBreak) {
      return res.status(400).json({ message: 'Already on break' });
    }

    employee.isOnBreak = true;
    employee.breakStartTime = new Date();
    employee.breakDuration = duration;
    await employee.save();

    const breakEndTime = new Date(employee.breakStartTime.getTime() + duration * 60000);

    // Emit real-time update
    const io = req.app.get('io');
    io.to(`institution-${employee.institution._id}`).emit('employee-break-started', {
      employee: {
        id: employee._id,
        name: `${employee.firstName} ${employee.lastName}`,
        location: employee.location
      },
      breakDuration: duration,
      breakEndTime
    });

    res.json({
      message: 'Break started successfully',
      breakStartTime: employee.breakStartTime,
      breakDuration: duration,
      breakEndTime
    });
  } catch (error) {
    console.error('Start break error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// End break early
router.post('/end-break', verifyToken, verifyEmployee, async (req, res) => {
  try {
    const employee = req.employee;

    if (!employee.isOnBreak) {
      return res.status(400).json({ message: 'Not currently on break' });
    }

    employee.isOnBreak = false;
    employee.breakStartTime = null;
    employee.breakDuration = null;
    await employee.save();

    // Emit real-time update
    const io = req.app.get('io');
    io.to(`institution-${employee.institution._id}`).emit('employee-break-ended', {
      employee: {
        id: employee._id,
        name: `${employee.firstName} ${employee.lastName}`,
        location: employee.location
      }
    });

    res.json({ message: 'Break ended successfully' });
  } catch (error) {
    console.error('End break error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get employee's appointment history
router.get('/appointments/history', verifyToken, verifyEmployee, async (req, res) => {
  try {
    const { page = 1, limit = 20, status, startDate, endDate } = req.query;
    const employee = req.employee;

    const filter = { employee: employee._id };
    if (status) filter.status = status;
    if (startDate && endDate) {
      filter.appointmentDate = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    }

    const appointments = await Appointment.find(filter)
      .populate('user', 'firstName lastName phone')
      .populate('service', 'name')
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
    console.error('Get appointment history error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Update employee profile
router.put('/profile', [
  body('phone').optional().isMobilePhone().withMessage('Valid phone number is required'),
  body('email').optional().isEmail().withMessage('Valid email is required')
], verifyToken, verifyEmployee, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const employee = req.employee;
    const { phone, email } = req.body;

    if (phone && phone !== employee.phone) {
      // Check if phone is already in use
      const existingEmployee = await Employee.findOne({ 
        phone, 
        _id: { $ne: employee._id } 
      });
      if (existingEmployee) {
        return res.status(400).json({ message: 'Phone number is already in use' });
      }
      employee.phone = phone;
    }

    if (email && email !== employee.email) {
      employee.email = email;
    }

    await employee.save();

    res.json({
      message: 'Profile updated successfully',
      employee: {
        firstName: employee.firstName,
        lastName: employee.lastName,
        phone: employee.phone,
        email: employee.email
      }
    });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Change password
router.put('/change-password', [
  body('currentPassword').notEmpty().withMessage('Current password is required'),
  body('newPassword').isLength({ min: 6 }).withMessage('New password must be at least 6 characters')
], verifyToken, verifyEmployee, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const employee = req.employee;
    const { currentPassword, newPassword } = req.body;

    // Verify current password
    const isMatch = await employee.comparePassword(currentPassword);
    if (!isMatch) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    employee.password = newPassword;
    employee.isFirstLogin = false;
    await employee.save();

    res.json({ message: 'Password changed successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get employee performance statistics
router.get('/statistics', verifyToken, verifyEmployee, async (req, res) => {
  try {
    const { period = 'month' } = req.query; // week, month, year
    const employee = req.employee;

    let startDate = new Date();
    switch (period) {
      case 'week':
        startDate.setDate(startDate.getDate() - 7);
        break;
      case 'month':
        startDate.setMonth(startDate.getMonth() - 1);
        break;
      case 'year':
        startDate.setFullYear(startDate.getFullYear() - 1);
        break;
    }

    const stats = await Appointment.aggregate([
      {
        $match: {
          employee: employee._id,
          appointmentDate: { $gte: startDate },
          status: 'completed'
        }
      },
      {
        $group: {
          _id: null,
          totalAppointments: { $sum: 1 },
          totalDuration: { $sum: '$actualDuration' },
          averageDuration: { $avg: '$actualDuration' },
          totalWaitTime: { $sum: { $divide: [{ $subtract: ['$startTime', '$checkInTime'] }, 60000] } }
        }
      }
    ]);

    const result = stats[0] || {
      totalAppointments: 0,
      totalDuration: 0,
      averageDuration: 0,
      totalWaitTime: 0
    };

    // Get daily breakdown
    const dailyStats = await Appointment.aggregate([
      {
        $match: {
          employee: employee._id,
          appointmentDate: { $gte: startDate },
          status: 'completed'
        }
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$appointmentDate' } },
          appointments: { $sum: 1 },
          duration: { $sum: '$actualDuration' }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    res.json({
      period,
      summary: {
        totalAppointments: result.totalAppointments,
        averageServiceTime: Math.round(result.averageDuration || 0),
        averageWaitTime: Math.round((result.totalWaitTime / result.totalAppointments) || 0),
        totalWorkingHours: Math.round((result.totalDuration / 60) || 0)
      },
      dailyBreakdown: dailyStats
    });
  } catch (error) {
    console.error('Get employee statistics error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;