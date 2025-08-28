const nodemailer = require('nodemailer');
const logger = require('../utils/logger');

class EmailService {
  constructor() {
    this.transporter = null;
    this.isInitialized = false;
  }

  async initialize() {
    try {
      this.transporter = nodemailer.createTransporter({
        host: process.env.SMTP_HOST,
        port: process.env.SMTP_PORT,
        secure: process.env.SMTP_PORT === '465', // true for 465, false for other ports
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS
        },
        tls: {
          rejectUnauthorized: false
        }
      });

      // Verify connection
      await this.transporter.verify();
      this.isInitialized = true;
      logger.info('Email service initialized successfully');

    } catch (error) {
      logger.error('Email service initialization failed:', error);
      throw error;
    }
  }

  async sendEmail({ to, subject, text, html, template, data, attachments = [] }) {
    try {
      if (!this.isInitialized) {
        await this.initialize();
      }

      let emailContent = {};

      if (template) {
        emailContent = this.generateEmailContent(template, data);
      } else {
        emailContent = { text, html };
      }

      const mailOptions = {
        from: process.env.EMAIL_FROM,
        to,
        subject,
        ...emailContent,
        attachments
      };

      const result = await this.transporter.sendMail(mailOptions);
      
      logger.info('Email sent successfully', {
        messageId: result.messageId,
        to,
        subject
      });

      return result;

    } catch (error) {
      logger.error('Email sending failed:', error);
      throw error;
    }
  }

  generateEmailContent(template, data) {
    const templates = {
      'welcome': {
        subject: 'Welcome to AMR Sense',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #2c3e50;">Welcome to AMR Sense!</h2>
            <p>Hello ${data.name},</p>
            <p>Thank you for joining AMR Sense. We're excited to have you on board!</p>
            <p>Your account has been successfully created and you can now access all our features.</p>
            <div style="background-color: #ecf0f1; padding: 20px; border-radius: 5px; margin: 20px 0;">
              <h3 style="color: #34495e;">Getting Started</h3>
              <ul>
                <li>Complete your profile</li>
                <li>Explore our health monitoring features</li>
                <li>Connect with healthcare providers</li>
              </ul>
            </div>
            <p>If you have any questions, feel free to contact our support team.</p>
            <p>Best regards,<br>The AMR Sense Team</p>
          </div>
        `,
        text: `
          Welcome to AMR Sense!
          
          Hello ${data.name},
          
          Thank you for joining AMR Sense. We're excited to have you on board!
          
          Your account has been successfully created and you can now access all our features.
          
          Getting Started:
          - Complete your profile
          - Explore our health monitoring features
          - Connect with healthcare providers
          
          If you have any questions, feel free to contact our support team.
          
          Best regards,
          The AMR Sense Team
        `
      },

      'password-reset': {
        subject: 'Password Reset Request - AMR Sense',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #e74c3c;">Password Reset Request</h2>
            <p>Hello ${data.name},</p>
            <p>We received a request to reset your password for your AMR Sense account.</p>
            <div style="background-color: #f8f9fa; padding: 20px; border-radius: 5px; margin: 20px 0; text-align: center;">
              <a href="${data.resetLink}" style="background-color: #3498db; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; display: inline-block;">
                Reset Password
              </a>
            </div>
            <p>This link will expire in ${data.expiryHours} hour(s).</p>
            <p>If you didn't request this password reset, please ignore this email or contact our support team.</p>
            <p>For security reasons, this link can only be used once.</p>
            <p>Best regards,<br>The AMR Sense Team</p>
          </div>
        `,
        text: `
          Password Reset Request - AMR Sense
          
          Hello ${data.name},
          
          We received a request to reset your password for your AMR Sense account.
          
          Click the following link to reset your password:
          ${data.resetLink}
          
          This link will expire in ${data.expiryHours} hour(s).
          
          If you didn't request this password reset, please ignore this email or contact our support team.
          
          For security reasons, this link can only be used once.
          
          Best regards,
          The AMR Sense Team
        `
      },

      'account-verification': {
        subject: 'Verify Your Email - AMR Sense',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #27ae60;">Verify Your Email Address</h2>
            <p>Hello ${data.name},</p>
            <p>Please verify your email address to complete your AMR Sense account setup.</p>
            <div style="background-color: #f8f9fa; padding: 20px; border-radius: 5px; margin: 20px 0; text-align: center;">
              <a href="${data.verificationLink}" style="background-color: #27ae60; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; display: inline-block;">
                Verify Email
              </a>
            </div>
            <p>This link will expire in 24 hours.</p>
            <p>If you didn't create an account with AMR Sense, please ignore this email.</p>
            <p>Best regards,<br>The AMR Sense Team</p>
          </div>
        `,
        text: `
          Verify Your Email - AMR Sense
          
          Hello ${data.name},
          
          Please verify your email address to complete your AMR Sense account setup.
          
          Click the following link to verify your email:
          ${data.verificationLink}
          
          This link will expire in 24 hours.
          
          If you didn't create an account with AMR Sense, please ignore this email.
          
          Best regards,
          The AMR Sense Team
        `
      },

      'health-alert': {
        subject: 'Health Alert - AMR Sense',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #e67e22;">Health Alert</h2>
            <p>Hello ${data.name},</p>
            <p>We've detected some concerning health metrics in your recent data.</p>
            <div style="background-color: #fff3cd; padding: 20px; border-radius: 5px; margin: 20px 0; border-left: 4px solid #ffc107;">
              <h3 style="color: #856404;">Alert Details</h3>
              <p><strong>Metric:</strong> ${data.metric}</p>
              <p><strong>Value:</strong> ${data.value}</p>
              <p><strong>Normal Range:</strong> ${data.normalRange}</p>
              <p><strong>Recommendation:</strong> ${data.recommendation}</p>
            </div>
            <p>Please consult with your healthcare provider if you have any concerns.</p>
            <p>Best regards,<br>The AMR Sense Team</p>
          </div>
        `,
        text: `
          Health Alert - AMR Sense
          
          Hello ${data.name},
          
          We've detected some concerning health metrics in your recent data.
          
          Alert Details:
          - Metric: ${data.metric}
          - Value: ${data.value}
          - Normal Range: ${data.normalRange}
          - Recommendation: ${data.recommendation}
          
          Please consult with your healthcare provider if you have any concerns.
          
          Best regards,
          The AMR Sense Team
        `
      },

      'appointment-reminder': {
        subject: 'Appointment Reminder - AMR Sense',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #3498db;">Appointment Reminder</h2>
            <p>Hello ${data.name},</p>
            <p>This is a reminder for your upcoming appointment.</p>
            <div style="background-color: #e3f2fd; padding: 20px; border-radius: 5px; margin: 20px 0;">
              <h3 style="color: #1976d2;">Appointment Details</h3>
              <p><strong>Date:</strong> ${data.date}</p>
              <p><strong>Time:</strong> ${data.time}</p>
              <p><strong>Provider:</strong> ${data.provider}</p>
              <p><strong>Location:</strong> ${data.location}</p>
              <p><strong>Type:</strong> ${data.type}</p>
            </div>
            <p>Please arrive 10 minutes before your scheduled time.</p>
            <p>If you need to reschedule, please contact us as soon as possible.</p>
            <p>Best regards,<br>The AMR Sense Team</p>
          </div>
        `,
        text: `
          Appointment Reminder - AMR Sense
          
          Hello ${data.name},
          
          This is a reminder for your upcoming appointment.
          
          Appointment Details:
          - Date: ${data.date}
          - Time: ${data.time}
          - Provider: ${data.provider}
          - Location: ${data.location}
          - Type: ${data.type}
          
          Please arrive 10 minutes before your scheduled time.
          
          If you need to reschedule, please contact us as soon as possible.
          
          Best regards,
          The AMR Sense Team
        `
      }
    };

    const templateData = templates[template];
    if (!templateData) {
      throw new Error(`Email template '${template}' not found`);
    }

    return {
      subject: templateData.subject,
      html: templateData.html,
      text: templateData.text
    };
  }

  // Send welcome email
  async sendWelcomeEmail(user) {
    return this.sendEmail({
      to: user.email,
      template: 'welcome',
      data: {
        name: user.firstName || user.first_name
      }
    });
  }

  // Send password reset email
  async sendPasswordResetEmail(user, resetLink) {
    return this.sendEmail({
      to: user.email,
      template: 'password-reset',
      data: {
        name: user.firstName || user.first_name,
        resetLink,
        expiryHours: 1
      }
    });
  }

  // Send email verification
  async sendEmailVerification(user, verificationLink) {
    return this.sendEmail({
      to: user.email,
      template: 'account-verification',
      data: {
        name: user.firstName || user.first_name,
        verificationLink
      }
    });
  }

  // Send health alert
  async sendHealthAlert(user, alertData) {
    return this.sendEmail({
      to: user.email,
      template: 'health-alert',
      data: {
        name: user.firstName || user.first_name,
        ...alertData
      }
    });
  }

  // Send appointment reminder
  async sendAppointmentReminder(user, appointmentData) {
    return this.sendEmail({
      to: user.email,
      template: 'appointment-reminder',
      data: {
        name: user.firstName || user.first_name,
        ...appointmentData
      }
    });
  }
}

// Create singleton instance
const emailService = new EmailService();

module.exports = {
  emailService,
  sendEmail: (options) => emailService.sendEmail(options)
}; 