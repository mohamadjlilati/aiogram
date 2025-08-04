const mongoose = require('mongoose');

const serviceSchema = new mongoose.Schema({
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
  description: {
    ar: String,
    en: String
  },
  category: {
    ar: { type: String, required: true },
    en: { type: String, required: true }
  },
  institution: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    required: true
  },
  department: {
    ar: String,
    en: String
  },
  requiredDocuments: [{
    name: {
      ar: { type: String, required: true },
      en: { type: String, required: true }
    },
    isRequired: { type: Boolean, default: true },
    description: {
      ar: String,
      en: String
    }
  }],
  estimatedDuration: {
    type: Number, // in minutes
    default: 15
  },
  fee: {
    amount: { type: Number, default: 0 },
    currency: { type: String, default: 'SYP' }
  },
  prerequisites: [{
    ar: String,
    en: String
  }],
  workingHours: {
    start: String,
    end: String
  },
  availableDays: [{
    type: String,
    enum: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
  }],
  maxAppointmentsPerDay: {
    type: Number,
    default: 20
  },
  isActive: {
    type: Boolean,
    default: true
  },
  isOnlineService: {
    type: Boolean,
    default: false
  },
  priority: {
    type: Number,
    default: 0 // Higher number = higher priority
  },
  employees: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Employee'
  }],
  statistics: {
    totalRequests: { type: Number, default: 0 },
    completedRequests: { type: Number, default: 0 },
    averageProcessingTime: { type: Number, default: 0 }, // in minutes
    customerSatisfaction: { type: Number, default: 0 } // rating out of 5
  }
}, {
  timestamps: true
});

// Index for better search performance
serviceSchema.index({ 'name.ar': 'text', 'name.en': 'text', 'description.ar': 'text', 'description.en': 'text' });

// Get service name in specified language
serviceSchema.methods.getName = function(language = 'ar') {
  return this.name[language] || this.name.ar;
};

// Get service description in specified language
serviceSchema.methods.getDescription = function(language = 'ar') {
  return this.description[language] || this.description.ar;
};

// Check if service is available on a specific day
serviceSchema.methods.isAvailableOnDay = function(dayName) {
  return this.availableDays.includes(dayName.toLowerCase());
};

module.exports = mongoose.model('Service', serviceSchema);