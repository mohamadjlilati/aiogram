const mongoose = require('mongoose');

const institutionSchema = new mongoose.Schema({
  name: {
    ar: { type: String, required: true },
    en: { type: String, required: true }
  },
  code: {
    type: String,
    required: true,
    unique: true,
    uppercase: true
  },
  type: {
    type: String,
    required: true,
    enum: ['ministry', 'directorate', 'municipality', 'department', 'office']
  },
  location: {
    governorate: {
      ar: { type: String, required: true },
      en: { type: String, required: true }
    },
    city: {
      ar: { type: String, required: true },
      en: { type: String, required: true }
    },
    area: {
      ar: { type: String, required: true },
      en: { type: String, required: true }
    },
    address: {
      ar: String,
      en: String
    },
    coordinates: {
      latitude: Number,
      longitude: Number
    }
  },
  contact: {
    phone: [String],
    email: String,
    website: String
  },
  workingHours: {
    start: { type: String, default: '08:00' },
    end: { type: String, default: '15:00' }
  },
  workingDays: [{
    type: String,
    enum: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
    default: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday']
  }],
  services: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Service'
  }],
  qrCode: {
    type: String,
    unique: true
  },
  isActive: {
    type: Boolean,
    default: true
  },
  maxAppointmentsPerDay: {
    type: Number,
    default: 50
  },
  appointmentSlotDuration: {
    type: Number,
    default: 15 // minutes
  },
  building: {
    name: String,
    floors: [{
      number: String,
      rooms: [String]
    }]
  },
  displayScreens: [{
    location: String,
    isActive: { type: Boolean, default: true }
  }],
  statistics: {
    totalAppointments: { type: Number, default: 0 },
    completedAppointments: { type: Number, default: 0 },
    cancelledAppointments: { type: Number, default: 0 },
    averageWaitTime: { type: Number, default: 0 } // in minutes
  }
}, {
  timestamps: true
});

// Generate QR code for institution
institutionSchema.methods.generateQRCode = function() {
  const QRCode = require('qrcode');
  const qrData = {
    institutionId: this._id,
    code: this.code,
    type: 'checkin'
  };
  
  return QRCode.toDataURL(JSON.stringify(qrData));
};

// Get available time slots for a specific date
institutionSchema.methods.getAvailableSlots = function(date, serviceId) {
  const start = this.workingHours.start;
  const end = this.workingHours.end;
  const slotDuration = this.appointmentSlotDuration;
  
  const slots = [];
  const startTime = new Date(`${date}T${start}:00`);
  const endTime = new Date(`${date}T${end}:00`);
  
  let currentTime = new Date(startTime);
  while (currentTime < endTime) {
    slots.push({
      time: currentTime.toTimeString().slice(0, 5),
      available: true // This should be checked against existing appointments
    });
    currentTime.setMinutes(currentTime.getMinutes() + slotDuration);
  }
  
  return slots;
};

module.exports = mongoose.model('Institution', institutionSchema);