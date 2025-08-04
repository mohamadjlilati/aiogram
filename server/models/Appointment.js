const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');

const appointmentSchema = new mongoose.Schema({
  appointmentNumber: {
    type: String,
    unique: true,
    required: true
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  institution: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    required: true
  },
  service: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Service',
    required: true
  },
  employee: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Employee'
  },
  appointmentDate: {
    type: Date,
    required: true
  },
  appointmentTime: {
    type: String,
    required: true
  },
  status: {
    type: String,
    enum: ['scheduled', 'confirmed', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show'],
    default: 'scheduled'
  },
  type: {
    type: String,
    enum: ['pre_booked', 'walk_in'],
    default: 'pre_booked'
  },
  priority: {
    type: Number,
    default: 0 // Higher number = higher priority
  },
  estimatedDuration: {
    type: Number, // in minutes
    default: 15
  },
  actualDuration: {
    type: Number // in minutes, filled after completion
  },
  queuePosition: {
    type: Number
  },
  checkInTime: {
    type: Date
  },
  startTime: {
    type: Date
  },
  endTime: {
    type: Date
  },
  notes: {
    citizen: String,
    employee: String,
    admin: String
  },
  remindersSent: {
    sms: { type: Boolean, default: false },
    email: { type: Boolean, default: false }
  },
  reminderPreferences: {
    sms: { type: Boolean, default: true },
    email: { type: Boolean, default: true },
    hoursBeforeReminder: [{ type: Number, default: [24, 2] }]
  },
  cancellationReason: {
    type: String,
    enum: ['user_cancelled', 'system_cancelled', 'employee_unavailable', 'service_unavailable']
  },
  feedback: {
    rating: { type: Number, min: 1, max: 5 },
    comment: String,
    serviceQuality: { type: Number, min: 1, max: 5 },
    waitTime: { type: Number, min: 1, max: 5 },
    staffBehavior: { type: Number, min: 1, max: 5 }
  },
  documents: [{
    name: String,
    url: String,
    uploadedAt: { type: Date, default: Date.now }
  }]
}, {
  timestamps: true
});

// Generate unique appointment number
appointmentSchema.pre('save', function(next) {
  if (!this.appointmentNumber) {
    const institutionCode = this.institution.code || 'GOV';
    const serviceCode = this.service.code || 'SRV';
    const dateCode = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randomCode = Math.floor(1000 + Math.random() * 9000);
    
    if (this.type === 'walk_in') {
      this.appointmentNumber = `W-${institutionCode}-${serviceCode}-${dateCode}-${randomCode}`;
    } else {
      this.appointmentNumber = `A-${institutionCode}-${serviceCode}-${dateCode}-${randomCode}`;
    }
  }
  next();
});

// Calculate estimated wait time
appointmentSchema.methods.getEstimatedWaitTime = async function() {
  const Appointment = this.constructor;
  
  // Get appointments before this one that are still pending
  const appointmentsBefore = await Appointment.find({
    institution: this.institution,
    appointmentDate: this.appointmentDate,
    appointmentTime: { $lt: this.appointmentTime },
    status: { $in: ['scheduled', 'confirmed', 'checked_in', 'in_progress'] }
  }).sort({ appointmentTime: 1 });
  
  // Calculate estimated wait time based on queue position and average service time
  const queueLength = appointmentsBefore.length;
  const averageServiceTime = this.estimatedDuration || 15;
  
  return queueLength * averageServiceTime;
};

// Check if appointment can be cancelled
appointmentSchema.methods.canBeCancelled = function() {
  const now = new Date();
  const appointmentDateTime = new Date(`${this.appointmentDate.toISOString().split('T')[0]}T${this.appointmentTime}`);
  const timeDifference = appointmentDateTime - now;
  
  // Can cancel if appointment is more than 2 hours away
  return timeDifference > 2 * 60 * 60 * 1000 && ['scheduled', 'confirmed'].includes(this.status);
};

// Check if appointment can be modified
appointmentSchema.methods.canBeModified = function() {
  const now = new Date();
  const appointmentDateTime = new Date(`${this.appointmentDate.toISOString().split('T')[0]}T${this.appointmentTime}`);
  const timeDifference = appointmentDateTime - now;
  
  // Can modify if appointment is more than 4 hours away
  return timeDifference > 4 * 60 * 60 * 1000 && ['scheduled', 'confirmed'].includes(this.status);
};

// Update queue position
appointmentSchema.methods.updateQueuePosition = async function() {
  const Appointment = this.constructor;
  
  const position = await Appointment.countDocuments({
    institution: this.institution,
    appointmentDate: this.appointmentDate,
    status: { $in: ['checked_in', 'in_progress'] },
    checkInTime: { $lt: this.checkInTime }
  });
  
  this.queuePosition = position + 1;
  return this.save();
};

module.exports = mongoose.model('Appointment', appointmentSchema);