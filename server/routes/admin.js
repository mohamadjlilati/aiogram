const express = require('express');
const { body, validationResult } = require('express-validator');
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const Institution = require('../models/Institution');
const Service = require('../models/Service');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const { verifyToken, verifyAdmin } = require('../middleware/auth');

const router = express.Router();

// Admin login (separate from regular auth)
router.post('/login', [
  body('email').isEmail().withMessage('Valid email is required'),
  body('password').notEmpty().withMessage('Password is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { email, password } = req.body;

    // Check admin credentials (this would be more sophisticated in production)
    if (email === process.env.ADMIN_EMAIL && password === process.env.ADMIN_PASSWORD) {
      const jwt = require('jsonwebtoken');
      const token = jwt.sign({ id: 'admin', role: 'admin' }, process.env.JWT_SECRET, {
        expiresIn: process.env.JWT_EXPIRE || '24h'
      });

      res.json({
        message: 'Admin login successful',
        token,
        admin: {
          email: process.env.ADMIN_EMAIL,
          role: 'admin'
        }
      });
    } else {
      res.status(400).json({ message: 'Invalid admin credentials' });
    }
  } catch (error) {
    console.error('Admin login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Dashboard statistics
router.get('/dashboard', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const stats = await Promise.all([
      // Total counts
      Institution.countDocuments({ isActive: true }),
      Service.countDocuments({ isActive: true }),
      Employee.countDocuments({ isActive: true }),
      User.countDocuments({ isVerified: true }),
      
      // Today's appointments
      Appointment.countDocuments({
        appointmentDate: { $gte: today, $lt: tomorrow }
      }),
      Appointment.countDocuments({
        appointmentDate: { $gte: today, $lt: tomorrow },
        status: 'completed'
      }),
      Appointment.countDocuments({
        appointmentDate: { $gte: today, $lt: tomorrow },
        status: { $in: ['checked_in', 'in_progress'] }
      }),
      
      // This month's appointments
      Appointment.countDocuments({
        appointmentDate: { $gte: new Date(today.getFullYear(), today.getMonth(), 1) }
      })
    ]);

    // Get appointment trends (last 7 days)
    const trends = await Appointment.aggregate([
      {
        $match: {
          appointmentDate: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
        }
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$appointmentDate' } },
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    // Get top institutions by appointment volume
    const topInstitutions = await Appointment.aggregate([
      {
        $match: {
          appointmentDate: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) }
        }
      },
      {
        $group: {
          _id: '$institution',
          totalAppointments: { $sum: 1 },
          completedAppointments: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }
        }
      },
      {
        $lookup: {
          from: 'institutions',
          localField: '_id',
          foreignField: '_id',
          as: 'institution'
        }
      },
      { $unwind: '$institution' },
      { $sort: { totalAppointments: -1 } },
      { $limit: 5 }
    ]);

    res.json({
      summary: {
        totalInstitutions: stats[0],
        totalServices: stats[1],
        totalEmployees: stats[2],
        totalUsers: stats[3],
        todayAppointments: stats[4],
        todayCompleted: stats[5],
        currentlyInProgress: stats[6],
        monthlyAppointments: stats[7]
      },
      trends,
      topInstitutions: topInstitutions.map(item => ({
        id: item.institution._id,
        name: item.institution.name,
        totalAppointments: item.totalAppointments,
        completedAppointments: item.completedAppointments,
        completionRate: Math.round((item.completedAppointments / item.totalAppointments) * 100)
      }))
    });
  } catch (error) {
    console.error('Admin dashboard error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Institution Management
router.get('/institutions', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { page = 1, limit = 20, search, type } = req.query;
    
    const filter = {};
    if (search) {
      filter.$or = [
        { 'name.ar': { $regex: search, $options: 'i' } },
        { 'name.en': { $regex: search, $options: 'i' } },
        { code: { $regex: search, $options: 'i' } }
      ];
    }
    if (type) filter.type = type;

    const institutions = await Institution.find(filter)
      .populate('services', 'name code')
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .lean();

    const total = await Institution.countDocuments(filter);

    res.json({
      institutions,
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total
      }
    });
  } catch (error) {
    console.error('Get institutions error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/institutions', [
  body('name.ar').notEmpty().withMessage('Arabic name is required'),
  body('name.en').notEmpty().withMessage('English name is required'),
  body('code').isLength({ min: 2, max: 10 }).withMessage('Code must be 2-10 characters'),
  body('type').isIn(['ministry', 'directorate', 'municipality', 'department', 'office']).withMessage('Invalid institution type'),
  body('location.governorate.ar').notEmpty().withMessage('Arabic governorate is required'),
  body('location.governorate.en').notEmpty().withMessage('English governorate is required'),
  body('location.city.ar').notEmpty().withMessage('Arabic city is required'),
  body('location.city.en').notEmpty().withMessage('English city is required'),
  body('location.area.ar').notEmpty().withMessage('Arabic area is required'),
  body('location.area.en').notEmpty().withMessage('English area is required')
], verifyToken, verifyAdmin, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const institutionData = req.body;

    // Check if code already exists
    const existingInstitution = await Institution.findOne({ code: institutionData.code.toUpperCase() });
    if (existingInstitution) {
      return res.status(400).json({ message: 'Institution code already exists' });
    }

    const institution = new Institution({
      ...institutionData,
      code: institutionData.code.toUpperCase()
    });

    await institution.save();

    // Generate QR code
    const qrCode = await institution.generateQRCode();
    institution.qrCode = qrCode;
    await institution.save();

    res.status(201).json({
      message: 'Institution created successfully',
      institution
    });
  } catch (error) {
    console.error('Create institution error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.put('/institutions/:id', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;

    const institution = await Institution.findByIdAndUpdate(id, updates, { new: true });
    if (!institution) {
      return res.status(404).json({ message: 'Institution not found' });
    }

    res.json({
      message: 'Institution updated successfully',
      institution
    });
  } catch (error) {
    console.error('Update institution error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Service Management
router.get('/services', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { page = 1, limit = 20, institutionId, search } = req.query;
    
    const filter = {};
    if (institutionId) filter.institution = institutionId;
    if (search) {
      filter.$or = [
        { 'name.ar': { $regex: search, $options: 'i' } },
        { 'name.en': { $regex: search, $options: 'i' } },
        { code: { $regex: search, $options: 'i' } }
      ];
    }

    const services = await Service.find(filter)
      .populate('institution', 'name code')
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .lean();

    const total = await Service.countDocuments(filter);

    res.json({
      services,
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total
      }
    });
  } catch (error) {
    console.error('Get services error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/services', [
  body('name.ar').notEmpty().withMessage('Arabic name is required'),
  body('name.en').notEmpty().withMessage('English name is required'),
  body('code').isLength({ min: 2, max: 10 }).withMessage('Code must be 2-10 characters'),
  body('category.ar').notEmpty().withMessage('Arabic category is required'),
  body('category.en').notEmpty().withMessage('English category is required'),
  body('institution').isMongoId().withMessage('Valid institution ID is required')
], verifyToken, verifyAdmin, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const serviceData = req.body;

    // Check if code already exists
    const existingService = await Service.findOne({ code: serviceData.code.toUpperCase() });
    if (existingService) {
      return res.status(400).json({ message: 'Service code already exists' });
    }

    // Verify institution exists
    const institution = await Institution.findById(serviceData.institution);
    if (!institution) {
      return res.status(404).json({ message: 'Institution not found' });
    }

    const service = new Service({
      ...serviceData,
      code: serviceData.code.toUpperCase()
    });

    await service.save();

    // Add service to institution
    institution.services.push(service._id);
    await institution.save();

    res.status(201).json({
      message: 'Service created successfully',
      service
    });
  } catch (error) {
    console.error('Create service error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Employee Management
router.get('/employees', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { page = 1, limit = 20, institutionId, search, isActive } = req.query;
    
    const filter = {};
    if (institutionId) filter.institution = institutionId;
    if (isActive !== undefined) filter.isActive = isActive === 'true';
    if (search) {
      filter.$or = [
        { firstName: { $regex: search, $options: 'i' } },
        { lastName: { $regex: search, $options: 'i' } },
        { employeeId: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } }
      ];
    }

    const employees = await Employee.find(filter)
      .populate('institution', 'name code')
      .populate('services', 'name code')
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .select('-password')
      .lean();

    const total = await Employee.countDocuments(filter);

    res.json({
      employees,
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total
      }
    });
  } catch (error) {
    console.error('Get employees error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/employees', [
  body('firstName').trim().isLength({ min: 2 }).withMessage('First name must be at least 2 characters'),
  body('lastName').trim().isLength({ min: 2 }).withMessage('Last name must be at least 2 characters'),
  body('employeeId').isLength({ min: 3, max: 20 }).withMessage('Employee ID must be 3-20 characters'),
  body('phone').isMobilePhone().withMessage('Valid phone number is required'),
  body('institution').isMongoId().withMessage('Valid institution ID is required'),
  body('department').notEmpty().withMessage('Department is required'),
  body('position').notEmpty().withMessage('Position is required')
], verifyToken, verifyAdmin, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const employeeData = req.body;

    // Check if employee ID or phone already exists
    const existing = await Employee.findOne({
      $or: [
        { employeeId: employeeData.employeeId },
        { phone: employeeData.phone }
      ]
    });

    if (existing) {
      return res.status(400).json({ message: 'Employee ID or phone number already exists' });
    }

    // Generate default password
    const defaultPassword = `${employeeData.employeeId}123`;

    const employee = new Employee({
      ...employeeData,
      password: defaultPassword,
      isFirstLogin: true
    });

    await employee.save();

    // Send password reset token for first-time setup
    const resetToken = employee.generateResetToken();
    await employee.save();

    // Here you would send SMS/email with reset token
    // For now, we'll return it in the response (remove in production)

    res.status(201).json({
      message: 'Employee created successfully',
      employee: {
        id: employee._id,
        firstName: employee.firstName,
        lastName: employee.lastName,
        employeeId: employee.employeeId,
        phone: employee.phone,
        institution: employee.institution,
        department: employee.department,
        position: employee.position
      },
      setupToken: resetToken // Remove this in production
    });
  } catch (error) {
    console.error('Create employee error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.put('/employees/:id', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;

    // Remove password from updates if present
    delete updates.password;

    const employee = await Employee.findByIdAndUpdate(id, updates, { new: true })
      .populate('institution', 'name')
      .populate('services', 'name')
      .select('-password');

    if (!employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    res.json({
      message: 'Employee updated successfully',
      employee
    });
  } catch (error) {
    console.error('Update employee error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// User Management
router.get('/users', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { page = 1, limit = 20, search, isVerified } = req.query;
    
    const filter = {};
    if (isVerified !== undefined) filter.isVerified = isVerified === 'true';
    if (search) {
      filter.$or = [
        { firstName: { $regex: search, $options: 'i' } },
        { lastName: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } },
        { nationalId: { $regex: search, $options: 'i' } }
      ];
    }

    const users = await User.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .select('-password -verificationCode -resetPasswordToken')
      .lean();

    const total = await User.countDocuments(filter);

    res.json({
      users,
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total
      }
    });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Appointment Management & Statistics
router.get('/appointments', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { 
      page = 1, 
      limit = 20, 
      status, 
      institutionId, 
      startDate, 
      endDate,
      type 
    } = req.query;
    
    const filter = {};
    if (status) filter.status = status;
    if (institutionId) filter.institution = institutionId;
    if (type) filter.type = type;
    if (startDate && endDate) {
      filter.appointmentDate = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    }

    const appointments = await Appointment.find(filter)
      .populate('user', 'firstName lastName phone email')
      .populate('institution', 'name code')
      .populate('service', 'name code')
      .populate('employee', 'firstName lastName employeeId')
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

// Generate QR Code for institution
router.post('/institutions/:id/generate-qr', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    
    const institution = await Institution.findById(id);
    if (!institution) {
      return res.status(404).json({ message: 'Institution not found' });
    }

    const qrCode = await institution.generateQRCode();
    institution.qrCode = qrCode;
    await institution.save();

    res.json({
      message: 'QR code generated successfully',
      qrCode,
      checkInUrl: `${process.env.CLIENT_URL}/check-in/${institution._id}`
    });
  } catch (error) {
    console.error('Generate QR code error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// System Statistics
router.get('/statistics', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { period = 'month', institutionId } = req.query;
    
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

    const filter = { appointmentDate: { $gte: startDate } };
    if (institutionId) filter.institution = institutionId;

    const [appointmentStats, serviceStats, institutionStats] = await Promise.all([
      // Appointment statistics
      Appointment.aggregate([
        { $match: filter },
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            avgDuration: { $avg: '$actualDuration' },
            avgWaitTime: { 
              $avg: { 
                $divide: [
                  { $subtract: ['$startTime', '$checkInTime'] }, 
                  60000 
                ] 
              } 
            }
          }
        }
      ]),

      // Service popularity
      Appointment.aggregate([
        { $match: filter },
        {
          $group: {
            _id: '$service',
            count: { $sum: 1 },
            avgRating: { $avg: '$feedback.rating' }
          }
        },
        {
          $lookup: {
            from: 'services',
            localField: '_id',
            foreignField: '_id',
            as: 'service'
          }
        },
        { $unwind: '$service' },
        { $sort: { count: -1 } },
        { $limit: 10 }
      ]),

      // Institution performance
      Appointment.aggregate([
        { $match: filter },
        {
          $group: {
            _id: '$institution',
            totalAppointments: { $sum: 1 },
            completedAppointments: { 
              $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } 
            },
            avgWaitTime: { 
              $avg: { 
                $divide: [
                  { $subtract: ['$startTime', '$checkInTime'] }, 
                  60000 
                ] 
              } 
            }
          }
        },
        {
          $lookup: {
            from: 'institutions',
            localField: '_id',
            foreignField: '_id',
            as: 'institution'
          }
        },
        { $unwind: '$institution' },
        { $sort: { totalAppointments: -1 } }
      ])
    ]);

    res.json({
      period,
      appointmentStats,
      serviceStats,
      institutionStats
    });
  } catch (error) {
    console.error('Get statistics error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Export data
router.get('/export/:type', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { type } = req.params;
    const { startDate, endDate, institutionId } = req.query;

    let data = [];
    let filename = '';

    switch (type) {
      case 'appointments':
        const filter = {};
        if (startDate && endDate) {
          filter.appointmentDate = {
            $gte: new Date(startDate),
            $lte: new Date(endDate)
          };
        }
        if (institutionId) filter.institution = institutionId;

        data = await Appointment.find(filter)
          .populate('user', 'firstName lastName phone email nationalId')
          .populate('institution', 'name code')
          .populate('service', 'name code')
          .populate('employee', 'firstName lastName employeeId')
          .lean();
        
        filename = `appointments_${Date.now()}.json`;
        break;

      case 'users':
        data = await User.find({})
          .select('-password -verificationCode -resetPasswordToken')
          .lean();
        filename = `users_${Date.now()}.json`;
        break;

      case 'institutions':
        data = await Institution.find({})
          .populate('services', 'name code')
          .lean();
        filename = `institutions_${Date.now()}.json`;
        break;

      default:
        return res.status(400).json({ message: 'Invalid export type' });
    }

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
    res.json(data);
  } catch (error) {
    console.error('Export data error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;