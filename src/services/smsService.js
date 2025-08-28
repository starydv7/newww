const twilio = require('twilio');
const logger = require('../utils/logger');

class SMSService {
  constructor() {
    this.client = null;
    this.isInitialized = false;
    this.testMode = process.env.NODE_ENV === 'development' || process.env.TWILIO_TEST_MODE === 'true';
  }

  async initialize() {
    try {
      if (this.testMode) {
        logger.info('SMS service running in TEST MODE - OTP will be logged instead of sent');
        this.isInitialized = true;
        return;
      }

      this.client = twilio(
        process.env.TWILIO_ACCOUNT_SID,
        process.env.TWILIO_AUTH_TOKEN
      );

      this.isInitialized = true;
      logger.info('SMS service initialized successfully');

    } catch (error) {
      logger.error('SMS service initialization failed:', error);
      throw error;
    }
  }

  async sendSMS({ to, message, from = process.env.TWILIO_PHONE_NUMBER }) {
    try {
      if (!this.isInitialized) {
        await this.initialize();
      }

      // Test mode - just log the SMS
      if (this.testMode) {
        logger.info('📱 TEST MODE SMS:', {
          to,
          from,
          message,
          timestamp: new Date().toISOString()
        });
        return { sid: 'test_sms_id', status: 'sent' };
      }

      const result = await this.client.messages.create({
        body: message,
        from: from,
        to: to
      });

      logger.info('SMS sent successfully', {
        messageId: result.sid,
        to,
        status: result.status
      });

      return result;

    } catch (error) {
      logger.error('SMS sending failed:', error);
      throw error;
    }
  }

  // Send OTP
  async sendOTP(phone, otp, purpose = 'verification') {
    const message = `Your AMR Sense verification code is: ${otp}. Valid for 5 minutes. Do not share this code with anyone.`;
    
    if (this.testMode) {
      logger.info('🔐 TEST MODE OTP SENT:', {
        phone,
        otp,
        purpose,
        message,
        timestamp: new Date().toISOString()
      });
      return { sid: 'test_otp_id', status: 'sent' };
    }
    
    return this.sendSMS({
      to: phone,
      message
    });
  }

  // Send appointment reminder
  async sendAppointmentReminder(phone, appointmentData) {
    const message = `Appointment Reminder: Your appointment with ${appointmentData.provider} is scheduled for ${appointmentData.date} at ${appointmentData.time}. Location: ${appointmentData.location}. Please arrive 10 minutes early.`;
    
    return this.sendSMS({
      to: phone,
      message
    });
  }

  // Send health alert
  async sendHealthAlert(phone, alertData) {
    const message = `Health Alert: Your ${alertData.metric} reading of ${alertData.value} is outside the normal range (${alertData.normalRange}). Please consult your healthcare provider if you have concerns.`;
    
    return this.sendSMS({
      to: phone,
      message
    });
  }

  // Send medication reminder
  async sendMedicationReminder(phone, medicationData) {
    const message = `Medication Reminder: Time to take ${medicationData.medication} - ${medicationData.dosage}. Don't forget to log your dose in the AMR Sense app.`;
    
    return this.sendSMS({
      to: phone,
      message
    });
  }

  // Send emergency contact notification
  async sendEmergencyNotification(phone, emergencyData) {
    const message = `Emergency Alert: ${emergencyData.patientName} has triggered an emergency alert. Please check the AMR Sense app immediately for details.`;
    
    return this.sendSMS({
      to: phone,
      message
    });
  }

  // Send wellness check reminder
  async sendWellnessCheckReminder(phone, checkData) {
    const message = `Wellness Check Reminder: It's time for your ${checkData.checkType} check. Please complete your health assessment in the AMR Sense app.`;
    
    return this.sendSMS({
      to: phone,
      message
    });
  }

  // Verify phone number (Twilio Verify service)
  async verifyPhoneNumber(phone, via = 'sms') {
    try {
      if (!this.isInitialized) {
        await this.initialize();
      }

      const verification = await this.client.verify.v2
        .services(process.env.TWILIO_VERIFY_SERVICE_SID)
        .verifications.create({
          to: phone,
          channel: via
        });

      logger.info('Phone verification initiated', {
        phone,
        status: verification.status
      });

      return verification;

    } catch (error) {
      logger.error('Phone verification failed:', error);
      throw error;
    }
  }

  // Check verification code
  async checkVerificationCode(phone, code) {
    try {
      if (!this.isInitialized) {
        await this.initialize();
      }

      const verificationCheck = await this.client.verify.v2
        .services(process.env.TWILIO_VERIFY_SERVICE_SID)
        .verificationChecks.create({
          to: phone,
          code: code
        });

      logger.info('Verification code checked', {
        phone,
        status: verificationCheck.status
      });

      return verificationCheck;

    } catch (error) {
      logger.error('Verification code check failed:', error);
      throw error;
    }
  }

  // Send bulk SMS (for notifications to multiple users)
  async sendBulkSMS(phoneNumbers, message) {
    try {
      if (!this.isInitialized) {
        await this.initialize();
      }

      const promises = phoneNumbers.map(phone => 
        this.sendSMS({
          to: phone,
          message
        })
      );

      const results = await Promise.allSettled(promises);
      
      const successful = results.filter(result => result.status === 'fulfilled');
      const failed = results.filter(result => result.status === 'rejected');

      logger.info('Bulk SMS completed', {
        total: phoneNumbers.length,
        successful: successful.length,
        failed: failed.length
      });

      return {
        total: phoneNumbers.length,
        successful: successful.length,
        failed: failed.length,
        results
      };

    } catch (error) {
      logger.error('Bulk SMS failed:', error);
      throw error;
    }
  }

  // Get SMS delivery status
  async getSMSStatus(messageSid) {
    try {
      if (!this.isInitialized) {
        await this.initialize();
      }

      const message = await this.client.messages(messageSid).fetch();
      
      return {
        sid: message.sid,
        status: message.status,
        direction: message.direction,
        from: message.from,
        to: message.to,
        body: message.body,
        dateCreated: message.dateCreated,
        dateUpdated: message.dateUpdated,
        errorCode: message.errorCode,
        errorMessage: message.errorMessage
      };

    } catch (error) {
      logger.error('Failed to get SMS status:', error);
      throw error;
    }
  }

  // Get account usage statistics
  async getAccountUsage() {
    try {
      if (!this.isInitialized) {
        await this.initialize();
      }

      const account = await this.client.api.accounts(process.env.TWILIO_ACCOUNT_SID).fetch();
      
      return {
        accountSid: account.sid,
        accountName: account.friendlyName,
        status: account.status,
        type: account.type,
        dateCreated: account.dateCreated,
        dateUpdated: account.dateUpdated
      };

    } catch (error) {
      logger.error('Failed to get account usage:', error);
      throw error;
    }
  }
}

// Create singleton instance
const smsService = new SMSService();

module.exports = {
  smsService,
  sendSMS: (options) => smsService.sendSMS(options)
}; 