const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Employee = require('../models/Employee');

// Verify JWT token
const verifyToken = (req, res, next) => {
  const token = req.header('Authorization')?.replace('Bearer ', '');
  
  if (!token) {
    return res.status(401).json({ message: 'Access denied. No token provided.' });
  }
  
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    res.status(400).json({ message: 'Invalid token.' });
  }
};

// Verify user token
const verifyUser = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }
    req.userDoc = user;
    next();
  } catch (error) {
    res.status(500).json({ message: 'Server error.' });
  }
};

// Verify employee token
const verifyEmployee = async (req, res, next) => {
  try {
    const employee = await Employee.findById(req.user.id).populate('institution');
    if (!employee) {
      return res.status(404).json({ message: 'Employee not found.' });
    }
    if (!employee.isActive) {
      return res.status(403).json({ message: 'Employee account is inactive.' });
    }
    req.employee = employee;
    next();
  } catch (error) {
    res.status(500).json({ message: 'Server error.' });
  }
};

// Verify admin token
const verifyAdmin = async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied. Admin role required.' });
    }
    next();
  } catch (error) {
    res.status(500).json({ message: 'Server error.' });
  }
};

// Rate limiting for sensitive operations
const rateLimitSensitive = (req, res, next) => {
  // This would be implemented with Redis in production
  // For now, we'll use a simple in-memory store
  const attempts = req.session?.attempts || 0;
  
  if (attempts > 5) {
    return res.status(429).json({ 
      message: 'Too many attempts. Please try again later.',
      retryAfter: 300 // 5 minutes
    });
  }
  
  next();
};

module.exports = {
  verifyToken,
  verifyUser,
  verifyEmployee,
  verifyAdmin,
  rateLimitSensitive
};