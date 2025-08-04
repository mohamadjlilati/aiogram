const cron = require('node-cron');
const Appointment = require('../models/Appointment');
const { sendAppointmentReminder } = require('./notifications');

// Schedule appointment reminders
const scheduleAppointmentReminders = () => {
  // Check for reminders every 30 minutes
  cron.schedule('*/30 * * * *', async () => {
    try {
      console.log('Checking for appointment reminders...');
      
      const now = new Date();
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      
      // Find appointments that need 24-hour reminders
      const appointments24h = await Appointment.find({
        appointmentDate: {
          $gte: new Date(now.getTime() + 23.5 * 60 * 60 * 1000), // 23.5 hours from now
          $lte: new Date(now.getTime() + 24.5 * 60 * 60 * 1000)  // 24.5 hours from now
        },
        status: { $in: ['scheduled', 'confirmed'] },
        'remindersSent.24h': { $ne: true },
        'reminderPreferences.hoursBeforeReminder': { $in: [24] }
      })
      .populate('user')
      .populate('institution')
      .populate('service');

      // Send 24-hour reminders
      for (const appointment of appointments24h) {
        try {
          await sendAppointmentReminder(appointment, 24);
          appointment.remindersSent = appointment.remindersSent || {};
          appointment.remindersSent['24h'] = true;
          await appointment.save();
          console.log(`24h reminder sent for appointment ${appointment.appointmentNumber}`);
        } catch (error) {
          console.error(`Failed to send 24h reminder for appointment ${appointment.appointmentNumber}:`, error);
        }
      }

      // Find appointments that need 2-hour reminders
      const appointments2h = await Appointment.find({
        appointmentDate: {
          $gte: new Date(now.getTime() + 1.5 * 60 * 60 * 1000), // 1.5 hours from now
          $lte: new Date(now.getTime() + 2.5 * 60 * 60 * 1000)  // 2.5 hours from now
        },
        status: { $in: ['scheduled', 'confirmed'] },
        'remindersSent.2h': { $ne: true },
        'reminderPreferences.hoursBeforeReminder': { $in: [2] }
      })
      .populate('user')
      .populate('institution')
      .populate('service');

      // Send 2-hour reminders
      for (const appointment of appointments2h) {
        try {
          await sendAppointmentReminder(appointment, 2);
          appointment.remindersSent = appointment.remindersSent || {};
          appointment.remindersSent['2h'] = true;
          await appointment.save();
          console.log(`2h reminder sent for appointment ${appointment.appointmentNumber}`);
        } catch (error) {
          console.error(`Failed to send 2h reminder for appointment ${appointment.appointmentNumber}:`, error);
        }
      }

      console.log(`Processed ${appointments24h.length} 24h reminders and ${appointments2h.length} 2h reminders`);
    } catch (error) {
      console.error('Error in reminder scheduler:', error);
    }
  });
};

// Clean up old appointments (run daily at 2 AM)
const scheduleCleanup = () => {
  cron.schedule('0 2 * * *', async () => {
    try {
      console.log('Running daily cleanup...');
      
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      // Mark old no-show appointments
      const noShowResult = await Appointment.updateMany({
        appointmentDate: { $lt: new Date() },
        status: { $in: ['scheduled', 'confirmed'] }
      }, {
        status: 'no_show'
      });

      console.log(`Marked ${noShowResult.modifiedCount} appointments as no-show`);

      // Optional: Archive very old appointments (6 months+)
      const sixMonthsAgo = new Date();
      sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

      // You could move old appointments to an archive collection here
      // For now, we'll just log the count
      const oldAppointments = await Appointment.countDocuments({
        appointmentDate: { $lt: sixMonthsAgo }
      });

      console.log(`${oldAppointments} appointments are older than 6 months`);
    } catch (error) {
      console.error('Error in cleanup scheduler:', error);
    }
  });
};

// Update queue positions (run every 5 minutes)
const scheduleQueueUpdates = () => {
  cron.schedule('*/5 * * * *', async () => {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);

      // Get all checked-in appointments for today
      const checkedInAppointments = await Appointment.find({
        appointmentDate: { $gte: today, $lt: tomorrow },
        status: 'checked_in'
      }).sort({ checkInTime: 1 });

      // Update queue positions
      for (let i = 0; i < checkedInAppointments.length; i++) {
        const appointment = checkedInAppointments[i];
        if (appointment.queuePosition !== i + 1) {
          appointment.queuePosition = i + 1;
          await appointment.save();
        }
      }

      if (checkedInAppointments.length > 0) {
        console.log(`Updated queue positions for ${checkedInAppointments.length} appointments`);
      }
    } catch (error) {
      console.error('Error in queue update scheduler:', error);
    }
  });
};

// Generate daily reports (run daily at 6 AM)
const scheduleDailyReports = () => {
  cron.schedule('0 6 * * *', async () => {
    try {
      console.log('Generating daily reports...');
      
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      yesterday.setHours(0, 0, 0, 0);
      const today = new Date(yesterday);
      today.setDate(today.getDate() + 1);

      // Get yesterday's statistics
      const stats = await Appointment.aggregate([
        {
          $match: {
            appointmentDate: { $gte: yesterday, $lt: today }
          }
        },
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 }
          }
        }
      ]);

      const summary = {
        total: 0,
        completed: 0,
        cancelled: 0,
        noShow: 0
      };

      stats.forEach(stat => {
        summary[stat._id] = stat.count;
        summary.total += stat.count;
      });

      console.log('Daily Report:', {
        date: yesterday.toISOString().split('T')[0],
        ...summary,
        completionRate: summary.total > 0 ? Math.round((summary.completed / summary.total) * 100) : 0
      });

      // Here you could send this report via email to administrators
    } catch (error) {
      console.error('Error generating daily reports:', error);
    }
  });
};

// Initialize all schedulers
const initializeSchedulers = () => {
  console.log('Initializing schedulers...');
  scheduleAppointmentReminders();
  scheduleCleanup();
  scheduleQueueUpdates();
  scheduleDailyReports();
  console.log('All schedulers initialized successfully');
};

module.exports = {
  initializeSchedulers,
  scheduleAppointmentReminders,
  scheduleCleanup,
  scheduleQueueUpdates,
  scheduleDailyReports
};