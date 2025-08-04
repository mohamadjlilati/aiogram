const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const Institution = require('../server/models/Institution');
const Service = require('../server/models/Service');
const Employee = require('../server/models/Employee');
require('dotenv').config();

// Sample data for Syrian government institutions
const sampleInstitutions = [
  {
    name: {
      ar: "وزارة الداخلية",
      en: "Ministry of Interior"
    },
    code: "MOI",
    type: "ministry",
    location: {
      governorate: { ar: "دمشق", en: "Damascus" },
      city: { ar: "دمشق", en: "Damascus" },
      area: { ar: "المالكي", en: "Al-Malki" },
      address: { ar: "شارع الملكي، دمشق", en: "Al-Malki Street, Damascus" }
    },
    contact: {
      phone: ["+963-11-2345678"],
      email: "info@moi.gov.sy"
    },
    workingHours: { start: "08:00", end: "15:00" },
    workingDays: ["sunday", "monday", "tuesday", "wednesday", "thursday"]
  },
  {
    name: {
      ar: "مديرية الأحوال المدنية",
      en: "Civil Affairs Directorate"
    },
    code: "CAD",
    type: "directorate",
    location: {
      governorate: { ar: "دمشق", en: "Damascus" },
      city: { ar: "دمشق", en: "Damascus" },
      area: { ar: "باب توما", en: "Bab Touma" },
      address: { ar: "شارع باب توما، دمشق", en: "Bab Touma Street, Damascus" }
    },
    contact: {
      phone: ["+963-11-3456789"],
      email: "info@civil.gov.sy"
    },
    workingHours: { start: "08:00", end: "14:00" },
    workingDays: ["sunday", "monday", "tuesday", "wednesday", "thursday"]
  },
  {
    name: {
      ar: "بلدية دمشق",
      en: "Damascus Municipality"
    },
    code: "DMC",
    type: "municipality",
    location: {
      governorate: { ar: "دمشق", en: "Damascus" },
      city: { ar: "دمشق", en: "Damascus" },
      area: { ar: "المرجة", en: "Al-Marjeh" },
      address: { ar: "ساحة المرجة، دمشق", en: "Al-Marjeh Square, Damascus" }
    },
    contact: {
      phone: ["+963-11-4567890"],
      email: "info@damascus.gov.sy"
    },
    workingHours: { start: "08:00", end: "15:00" },
    workingDays: ["sunday", "monday", "tuesday", "wednesday", "thursday"]
  }
];

const sampleServices = [
  // Ministry of Interior Services
  {
    name: { ar: "استخراج جواز سفر", en: "Passport Issuance" },
    code: "PASS01",
    description: { ar: "استخراج جواز سفر جديد للمواطنين", en: "New passport issuance for citizens" },
    category: { ar: "الوثائق الرسمية", en: "Official Documents" },
    estimatedDuration: 30,
    fee: { amount: 15000, currency: "SYP" },
    requiredDocuments: [
      {
        name: { ar: "بطاقة الهوية", en: "Identity Card" },
        isRequired: true,
        description: { ar: "بطاقة الهوية الشخصية سارية المفعول", en: "Valid personal identity card" }
      },
      {
        name: { ar: "صور شخصية", en: "Personal Photos" },
        isRequired: true,
        description: { ar: "4 صور شخصية حديثة", en: "4 recent personal photos" }
      }
    ]
  },
  {
    name: { ar: "تجديد جواز السفر", en: "Passport Renewal" },
    code: "PASS02",
    description: { ar: "تجديد جواز السفر المنتهي الصلاحية", en: "Renewal of expired passport" },
    category: { ar: "الوثائق الرسمية", en: "Official Documents" },
    estimatedDuration: 20,
    fee: { amount: 12000, currency: "SYP" }
  },
  
  // Civil Affairs Services
  {
    name: { ar: "استخراج قيد نفوس", en: "Birth Certificate Issuance" },
    code: "CIVIL01",
    description: { ar: "استخراج قيد نفوس جديد", en: "New birth certificate issuance" },
    category: { ar: "الأحوال المدنية", en: "Civil Affairs" },
    estimatedDuration: 15,
    fee: { amount: 500, currency: "SYP" }
  },
  {
    name: { ar: "إشهاد زواج", en: "Marriage Certificate" },
    code: "CIVIL02",
    description: { ar: "تسجيل عقد زواج جديد", en: "New marriage contract registration" },
    category: { ar: "الأحوال المدنية", en: "Civil Affairs" },
    estimatedDuration: 45,
    fee: { amount: 2000, currency: "SYP" }
  },
  
  // Municipality Services
  {
    name: { ar: "رخصة بناء", en: "Building Permit" },
    code: "MUN01",
    description: { ar: "استخراج رخصة بناء جديدة", en: "New building permit issuance" },
    category: { ar: "التراخيص", en: "Permits" },
    estimatedDuration: 60,
    fee: { amount: 50000, currency: "SYP" }
  },
  {
    name: { ar: "شهادة عدم محكومية", en: "Criminal Record Certificate" },
    code: "MUN02",
    description: { ar: "استخراج شهادة عدم محكومية", en: "Criminal record certificate issuance" },
    category: { ar: "الشهادات", en: "Certificates" },
    estimatedDuration: 20,
    fee: { amount: 1000, currency: "SYP" }
  }
];

async function setupDatabase() {
  try {
    console.log('🔄 Connecting to MongoDB...');
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/syrian-appointments');
    console.log('✅ Connected to MongoDB');

    // Clear existing data (optional - comment out in production)
    console.log('🗑️ Clearing existing data...');
    await Institution.deleteMany({});
    await Service.deleteMany({});
    await Employee.deleteMany({});

    console.log('🏛️ Creating sample institutions...');
    const createdInstitutions = [];
    
    for (const institutionData of sampleInstitutions) {
      const institution = new Institution(institutionData);
      await institution.save();
      
      // Generate QR code
      const qrCode = await institution.generateQRCode();
      institution.qrCode = qrCode;
      await institution.save();
      
      createdInstitutions.push(institution);
      console.log(`   ✅ Created: ${institution.name.en} (${institution.code})`);
    }

    console.log('🛠️ Creating sample services...');
    let serviceIndex = 0;
    
    for (const institution of createdInstitutions) {
      const institutionServices = [];
      
      // Assign 2 services per institution
      for (let i = 0; i < 2 && serviceIndex < sampleServices.length; i++) {
        const serviceData = { ...sampleServices[serviceIndex], institution: institution._id };
        const service = new Service(serviceData);
        await service.save();
        
        institutionServices.push(service._id);
        console.log(`   ✅ Created: ${service.name.en} for ${institution.name.en}`);
        serviceIndex++;
      }
      
      // Update institution with services
      institution.services = institutionServices;
      await institution.save();
    }

    console.log('👨‍💼 Creating sample employees...');
    const sampleEmployees = [
      {
        firstName: "أحمد",
        lastName: "محمد",
        employeeId: "EMP001",
        phone: "+963991234567",
        email: "ahmed.mohamed@gov.sy",
        password: "employee123",
        department: "الجوازات",
        position: "موظف جوازات",
        institution: createdInstitutions[0]._id,
        services: createdInstitutions[0].services,
        workingDays: ["sunday", "monday", "tuesday", "wednesday", "thursday"],
        location: { building: "المبنى الرئيسي", floor: "الطابق الأول", room: "101" }
      },
      {
        firstName: "فاطمة",
        lastName: "علي",
        employeeId: "EMP002",
        phone: "+963991234568",
        email: "fatima.ali@gov.sy",
        password: "employee123",
        department: "الأحوال المدنية",
        position: "موظف أحوال مدنية",
        institution: createdInstitutions[1]._id,
        services: createdInstitutions[1].services,
        workingDays: ["sunday", "monday", "tuesday", "wednesday", "thursday"],
        location: { building: "مبنى الأحوال المدنية", floor: "الطابق الأرضي", room: "201" }
      },
      {
        firstName: "محمد",
        lastName: "خالد",
        employeeId: "EMP003",
        phone: "+963991234569",
        email: "mohamed.khalid@gov.sy",
        password: "employee123",
        department: "التراخيص",
        position: "موظف تراخيص",
        institution: createdInstitutions[2]._id,
        services: createdInstitutions[2].services,
        workingDays: ["sunday", "monday", "tuesday", "wednesday", "thursday"],
        location: { building: "مبنى البلدية", floor: "الطابق الثاني", room: "301" }
      }
    ];

    for (const employeeData of sampleEmployees) {
      const employee = new Employee(employeeData);
      await employee.save();
      console.log(`   ✅ Created employee: ${employee.firstName} ${employee.lastName} (${employee.employeeId})`);
    }

    console.log('\n🎉 Database setup completed successfully!');
    console.log('\n📋 Summary:');
    console.log(`   • ${createdInstitutions.length} institutions created`);
    console.log(`   • ${sampleServices.length} services created`);
    console.log(`   • ${sampleEmployees.length} employees created`);
    
    console.log('\n🔑 Admin Login Credentials:');
    console.log(`   Email: ${process.env.ADMIN_EMAIL || 'admin@gov.sy'}`);
    console.log(`   Password: ${process.env.ADMIN_PASSWORD || 'AdminPassword123!'}`);
    
    console.log('\n👨‍💼 Sample Employee Login:');
    console.log('   Employee ID: EMP001');
    console.log('   Password: employee123');
    
    console.log('\n🏛️ Created Institutions:');
    createdInstitutions.forEach(inst => {
      console.log(`   • ${inst.name.en} (${inst.code})`);
      console.log(`     QR Code URL: ${process.env.CLIENT_URL || 'http://localhost:3000'}/check-in/${inst._id}`);
    });

  } catch (error) {
    console.error('❌ Setup failed:', error);
  } finally {
    await mongoose.disconnect();
    console.log('🔌 Disconnected from MongoDB');
  }
}

// Run setup if called directly
if (require.main === module) {
  setupDatabase();
}

module.exports = { setupDatabase };