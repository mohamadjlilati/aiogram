# نظام حجز المواعيد والطوابير للدوائر الرسمية السورية
# Syrian Government Appointment & Queue Management System

نظام متكامل لحجز المواعيد وإدارة الطوابير لدى الدوائر الرسمية في سورية يدعم اللغتين العربية والإنكليزية.

A comprehensive appointment booking and queue management system for Syrian government offices supporting both Arabic and English languages.

## ✨ الميزات الرئيسية / Key Features

### 🏛️ للمواطنين / For Citizens
- ✅ إنشاء حساب عبر رقم الهاتف والبريد الإلكتروني
- ✅ تسجيل الدخول الآمن مع إمكانية استعادة كلمة المرور
- ✅ اختيار المحافظة والمدينة والمنطقة والمؤسسة
- ✅ حجز المواعيد بفترات 15 دقيقة
- ✅ تذكيرات قبل الموعد (24 ساعة و 2 ساعة)
- ✅ تعديل أو إلغاء المواعيد
- ✅ تسجيل الوصول عبر الكود أو QR Code
- ✅ تتبع حالة الطابور والوقت المتوقع
- ✅ تقييم الخدمة بعد الانتهاء

### 👨‍💼 للموظفين / For Employees
- ✅ واجهة خاصة لإدارة المواعيد
- ✅ استدعاء المراجع التالي
- ✅ إدارة فترات الاستراحة
- ✅ تسجيل ملاحظات الخدمة
- ✅ إحصائيات الأداء الشخصي
- ✅ سجل المواعيد المكتملة

### 🖥️ الشاشات العامة / Display Screens
- ✅ عرض الطابور الحالي
- ✅ الإعلان عن المواعيد الجاهزة
- ✅ معلومات المكان والموظف
- ✅ الوقت المتوقع للانتظار

### 👑 لوحة الإدارة / Admin Panel
- ✅ إدارة المؤسسات والخدمات
- ✅ إدارة حسابات الموظفين
- ✅ إنشاء QR Codes للمؤسسات
- ✅ إحصائيات مفصلة وتقارير
- ✅ تصدير البيانات
- ✅ مراقبة النظام

### 🚶‍♂️ المواعيد الفورية / Walk-in System
- ✅ حجز دور فوري للمواطنين الحاضرين
- ✅ أولوية للمواعيد المحجوزة مسبقاً
- ✅ نظام ترقيم مختلف للمواعيد الفورية

## 🛠️ التقنيات المستخدمة / Technology Stack

### Backend
- **Node.js** - Runtime environment
- **Express.js** - Web framework
- **MongoDB** - Database
- **Mongoose** - ODM
- **Socket.io** - Real-time communication
- **JWT** - Authentication
- **Bcrypt** - Password hashing
- **Nodemailer** - Email notifications
- **Twilio** - SMS notifications
- **QRCode** - QR code generation
- **node-cron** - Task scheduling

### Frontend (Recommended)
- **React.js** - UI framework
- **Redux** - State management
- **Material-UI** or **Ant Design** - UI components
- **Axios** - HTTP client
- **Socket.io-client** - Real-time updates

## 📋 متطلبات النظام / System Requirements

- Node.js 16+ 
- MongoDB 5.0+
- NPM or Yarn
- SMTP Server (for email)
- Twilio Account (for SMS)

## 🚀 التثبيت والإعداد / Installation & Setup

### 1. Clone the repository
```bash
git clone <repository-url>
cd syrian-appointment-system
```

### 2. Install dependencies
```bash
npm install
```

### 3. Environment Configuration
Create a `.env` file in the root directory:

```env
NODE_ENV=production
PORT=5000
MONGODB_URI=mongodb://localhost:27017/syrian-appointments
CLIENT_URL=http://localhost:3000

# JWT Configuration
JWT_SECRET=your-super-secret-jwt-key-change-this-in-production
JWT_EXPIRE=24h

# Email Configuration (Gmail SMTP)
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USER=your-email@gmail.com
EMAIL_PASS=your-app-password

# Twilio Configuration for SMS
TWILIO_ACCOUNT_SID=your-twilio-account-sid
TWILIO_AUTH_TOKEN=your-twilio-auth-token
TWILIO_PHONE_NUMBER=+1234567890

# Admin Configuration
ADMIN_EMAIL=admin@gov.sy
ADMIN_PHONE=+963123456789
ADMIN_PASSWORD=AdminPassword123!

# Application Settings
DEFAULT_LANGUAGE=ar
APPOINTMENT_SLOT_DURATION=15
MAX_APPOINTMENTS_PER_DAY=50
REMINDER_HOURS_BEFORE=24,2
```

### 4. Database Setup
Make sure MongoDB is running, then start the server:

```bash
npm run dev
```

The server will create the necessary database collections automatically.

### 5. Initial Data Setup
Use the admin panel to:
1. Create institutions
2. Add services to institutions
3. Create employee accounts
4. Generate QR codes for institutions

## 📚 API Documentation

### Authentication Endpoints
- `POST /api/auth/register` - User registration
- `POST /api/auth/login` - User login
- `POST /api/auth/employee/login` - Employee login
- `POST /api/auth/verify` - Account verification
- `POST /api/auth/forgot-password` - Password reset request
- `POST /api/auth/reset-password` - Password reset

### Appointment Endpoints
- `GET /api/appointments/my-appointments` - Get user appointments
- `POST /api/appointments/book` - Book new appointment
- `PUT /api/appointments/:id/modify` - Modify appointment
- `PUT /api/appointments/:id/cancel` - Cancel appointment
- `POST /api/appointments/:id/feedback` - Submit feedback

### Institution Endpoints
- `GET /api/institutions/locations` - Get all locations
- `GET /api/institutions/by-location` - Get institutions by location
- `GET /api/institutions/:id` - Get institution details
- `GET /api/institutions/:id/available-slots` - Get available time slots

### Queue Management Endpoints
- `POST /api/queue/check-in` - Check-in for appointment
- `POST /api/queue/walk-in` - Create walk-in appointment
- `GET /api/queue/display/:institutionId` - Get display screen data
- `GET /api/queue/status/:appointmentNumber` - Get appointment status

### Employee Endpoints
- `GET /api/employee/dashboard` - Employee dashboard
- `POST /api/employee/next-appointment` - Get next appointment
- `POST /api/employee/complete-appointment` - Complete appointment
- `POST /api/employee/start-break` - Start break
- `POST /api/employee/end-break` - End break

### Admin Endpoints
- `POST /api/admin/login` - Admin login
- `GET /api/admin/dashboard` - Admin dashboard
- `GET /api/admin/institutions` - Manage institutions
- `GET /api/admin/services` - Manage services
- `GET /api/admin/employees` - Manage employees
- `GET /api/admin/statistics` - System statistics

## 🔐 الأمان / Security Features

- JWT token authentication
- Password hashing with bcrypt
- Rate limiting
- Input validation
- CORS protection
- Helmet security headers
- Environment variable protection

## 📱 واجهات المستخدم / User Interfaces

### 1. واجهة المواطن / Citizen Interface
- Registration and login
- Institution and service selection
- Appointment booking calendar
- Appointment management
- Check-in system
- Queue status tracking

### 2. واجهة الموظف / Employee Interface
- Employee dashboard
- Queue management
- Appointment processing
- Break management
- Performance statistics

### 3. شاشة العرض / Display Screen
- Current queue display
- Real-time updates
- Appointment announcements
- Waiting time estimates

### 4. لوحة الإدارة / Admin Panel
- System overview dashboard
- Institution management
- Service configuration
- Employee management
- Statistics and reports
- Data export functionality

## 🔄 العمليات التلقائية / Automated Processes

### Notification Scheduler
- 24-hour appointment reminders
- 2-hour appointment reminders
- SMS and email notifications

### Queue Management
- Automatic queue position updates
- Real-time status broadcasting
- Priority handling for pre-booked appointments

### System Maintenance
- Daily cleanup of old appointments
- No-show appointment marking
- Performance statistics calculation

## 🌐 الدعم متعدد اللغات / Multi-language Support

The system supports both Arabic and English:
- RTL/LTR text direction
- Localized date and time formats
- Translated interface elements
- Bilingual database content

## 📊 التقارير والإحصائيات / Reports & Analytics

- Daily appointment summaries
- Institution performance metrics
- Employee productivity statistics
- Service popularity analysis
- Wait time analytics
- Customer satisfaction ratings

## 🔧 الصيانة والمراقبة / Maintenance & Monitoring

### Health Checks
- `GET /api/health` - System health status

### Logging
- Application logs for debugging
- Error tracking and reporting
- Performance monitoring

### Backup Recommendations
- Regular MongoDB backups
- Environment configuration backups
- QR code and media file backups

## 🚀 النشر / Deployment

### Production Environment
1. Set up MongoDB cluster
2. Configure SMTP and SMS services
3. Set production environment variables
4. Use process manager (PM2)
5. Set up reverse proxy (Nginx)
6. Enable SSL/TLS certificates

### Docker Deployment
```dockerfile
# Dockerfile example
FROM node:16-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
EXPOSE 5000
CMD ["npm", "start"]
```

## 🤝 المساهمة / Contributing

1. Fork the repository
2. Create feature branch
3. Commit changes
4. Push to branch
5. Create Pull Request

## 📄 الترخيص / License

MIT License - See LICENSE file for details

## 📞 الدعم الفني / Support

For technical support and questions:
- Email: support@gov.sy
- Phone: +963-11-XXXXXX

## 🔮 التطوير المستقبلي / Future Enhancements

- Mobile applications (iOS/Android)
- Integration with government ID systems
- Advanced analytics and AI insights
- Multi-tenant architecture
- API for third-party integrations
- Enhanced security features
- Performance optimizations

---

**نظام حجز المواعيد السوري - تطوير الحكومة الرقمية**
**Syrian Appointment System - Digital Government Initiative**
