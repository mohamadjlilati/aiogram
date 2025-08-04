const nodemailer = require('nodemailer');
const twilio = require('twilio');

// Email transporter configuration
const emailTransporter = nodemailer.createTransporter({
  host: process.env.EMAIL_HOST,
  port: process.env.EMAIL_PORT,
  secure: false,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

// Twilio client
const twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

// Send email
const sendEmail = async (to, subject, html, text) => {
  try {
    const mailOptions = {
      from: process.env.EMAIL_USER,
      to,
      subject,
      html,
      text
    };
    
    const result = await emailTransporter.sendMail(mailOptions);
    console.log('Email sent successfully:', result.messageId);
    return { success: true, messageId: result.messageId };
  } catch (error) {
    console.error('Email sending failed:', error);
    return { success: false, error: error.message };
  }
};

// Send SMS
const sendSMS = async (to, message) => {
  try {
    const result = await twilioClient.messages.create({
      body: message,
      from: process.env.TWILIO_PHONE_NUMBER,
      to
    });
    
    console.log('SMS sent successfully:', result.sid);
    return { success: true, messageId: result.sid };
  } catch (error) {
    console.error('SMS sending failed:', error);
    return { success: false, error: error.message };
  }
};

// Send verification code
const sendVerificationCode = async (user, code, method = 'both') => {
  const messages = {
    ar: {
      subject: 'رمز التحقق - نظام حجز المواعيد',
      sms: `رمز التحقق الخاص بك هو: ${code}. صالح لمدة 10 دقائق.`,
      email: `
        <div dir="rtl" style="font-family: Arial, sans-serif;">
          <h2>رمز التحقق</h2>
          <p>مرحباً ${user.firstName} ${user.lastName},</p>
          <p>رمز التحقق الخاص بك هو: <strong>${code}</strong></p>
          <p>هذا الرمز صالح لمدة 10 دقائق فقط.</p>
          <p>إذا لم تطلب هذا الرمز، يرجى تجاهل هذه الرسالة.</p>
        </div>
      `
    },
    en: {
      subject: 'Verification Code - Appointment System',
      sms: `Your verification code is: ${code}. Valid for 10 minutes.`,
      email: `
        <div style="font-family: Arial, sans-serif;">
          <h2>Verification Code</h2>
          <p>Hello ${user.firstName} ${user.lastName},</p>
          <p>Your verification code is: <strong>${code}</strong></p>
          <p>This code is valid for 10 minutes only.</p>
          <p>If you didn't request this code, please ignore this message.</p>
        </div>
      `
    }
  };
  
  const lang = user.preferredLanguage || 'ar';
  const message = messages[lang];
  
  const results = {};
  
  if (method === 'email' || method === 'both') {
    results.email = await sendEmail(user.email, message.subject, message.email);
  }
  
  if (method === 'sms' || method === 'both') {
    results.sms = await sendSMS(user.phone, message.sms);
  }
  
  return results;
};

// Send password reset code
const sendPasswordResetCode = async (user, code, method = 'both') => {
  const messages = {
    ar: {
      subject: 'إعادة تعيين كلمة المرور - نظام حجز المواعيد',
      sms: `رمز إعادة تعيين كلمة المرور: ${code}. صالح لمدة 30 دقيقة.`,
      email: `
        <div dir="rtl" style="font-family: Arial, sans-serif;">
          <h2>إعادة تعيين كلمة المرور</h2>
          <p>مرحباً ${user.firstName} ${user.lastName},</p>
          <p>لقد طلبت إعادة تعيين كلمة المرور الخاصة بك.</p>
          <p>رمز إعادة التعيين هو: <strong>${code}</strong></p>
          <p>هذا الرمز صالح لمدة 30 دقيقة فقط.</p>
          <p>إذا لم تطلب إعادة تعيين كلمة المرور، يرجى تجاهل هذه الرسالة.</p>
        </div>
      `
    },
    en: {
      subject: 'Password Reset - Appointment System',
      sms: `Your password reset code is: ${code}. Valid for 30 minutes.`,
      email: `
        <div style="font-family: Arial, sans-serif;">
          <h2>Password Reset</h2>
          <p>Hello ${user.firstName} ${user.lastName},</p>
          <p>You have requested to reset your password.</p>
          <p>Your reset code is: <strong>${code}</strong></p>
          <p>This code is valid for 30 minutes only.</p>
          <p>If you didn't request a password reset, please ignore this message.</p>
        </div>
      `
    }
  };
  
  const lang = user.preferredLanguage || 'ar';
  const message = messages[lang];
  
  const results = {};
  
  if (method === 'email' || method === 'both') {
    results.email = await sendEmail(user.email, message.subject, message.email);
  }
  
  if (method === 'sms' || method === 'both') {
    results.sms = await sendSMS(user.phone, message.sms);
  }
  
  return results;
};

// Send appointment reminder
const sendAppointmentReminder = async (appointment, hoursBeforeAppointment) => {
  const user = appointment.user;
  const institution = appointment.institution;
  const service = appointment.service;
  
  const messages = {
    ar: {
      subject: `تذكير بالموعد - ${institution.name.ar}`,
      sms: `تذكير: لديك موعد غداً في ${appointment.appointmentTime} في ${institution.name.ar} للخدمة: ${service.name.ar}. رقم الموعد: ${appointment.appointmentNumber}`,
      email: `
        <div dir="rtl" style="font-family: Arial, sans-serif;">
          <h2>تذكير بالموعد</h2>
          <p>مرحباً ${user.firstName} ${user.lastName},</p>
          <p>هذا تذكير بموعدك المحجوز:</p>
          <ul>
            <li><strong>المؤسسة:</strong> ${institution.name.ar}</li>
            <li><strong>الخدمة:</strong> ${service.name.ar}</li>
            <li><strong>التاريخ:</strong> ${appointment.appointmentDate.toLocaleDateString('ar-SA')}</li>
            <li><strong>الوقت:</strong> ${appointment.appointmentTime}</li>
            <li><strong>رقم الموعد:</strong> ${appointment.appointmentNumber}</li>
          </ul>
          <p>يرجى الحضور قبل 15 دقيقة من موعدك المحدد.</p>
        </div>
      `
    },
    en: {
      subject: `Appointment Reminder - ${institution.name.en}`,
      sms: `Reminder: You have an appointment tomorrow at ${appointment.appointmentTime} at ${institution.name.en} for service: ${service.name.en}. Appointment #: ${appointment.appointmentNumber}`,
      email: `
        <div style="font-family: Arial, sans-serif;">
          <h2>Appointment Reminder</h2>
          <p>Hello ${user.firstName} ${user.lastName},</p>
          <p>This is a reminder of your scheduled appointment:</p>
          <ul>
            <li><strong>Institution:</strong> ${institution.name.en}</li>
            <li><strong>Service:</strong> ${service.name.en}</li>
            <li><strong>Date:</strong> ${appointment.appointmentDate.toLocaleDateString('en-US')}</li>
            <li><strong>Time:</strong> ${appointment.appointmentTime}</li>
            <li><strong>Appointment Number:</strong> ${appointment.appointmentNumber}</li>
          </ul>
          <p>Please arrive 15 minutes before your scheduled time.</p>
        </div>
      `
    }
  };
  
  const lang = user.preferredLanguage || 'ar';
  const message = messages[lang];
  
  const results = {};
  
  if (user.notificationPreferences.email && appointment.reminderPreferences.email) {
    results.email = await sendEmail(user.email, message.subject, message.email);
  }
  
  if (user.notificationPreferences.sms && appointment.reminderPreferences.sms) {
    results.sms = await sendSMS(user.phone, message.sms);
  }
  
  return results;
};

module.exports = {
  sendEmail,
  sendSMS,
  sendVerificationCode,
  sendPasswordResetCode,
  sendAppointmentReminder
};