const { body, validationResult } = require('express-validator');
const AuthMiddleware = require('../middleware/auth');
const database = require('../config/database');
// SMS service removed - using database OTP storage only
const logger = require('../utils/logger');

class AuthController {
  // Register a basic user profile into the users table
  static registerUser = async (req, res) => {
    try {
      const {
        full_name,
        phone_number,
        abha_id,
        role = 'user',
        state,
        district,
        taluk,
        email,
        badge,
        forms_filled_count = null
      } = req.body;

      // Basic required fields
      if (!full_name || !phone_number) {
        return res.status(400).json({
          error: 'Missing required fields',
          message: 'full_name and phone_number are required'
        });
      }

      // Enforce 10-digit Indian phone number (no +91)
      const tenDigitPattern = /^[0-9]{10}$/;
      if (!tenDigitPattern.test(String(phone_number))) {
        return res.status(400).json({
          error: 'Invalid phone number',
          message: 'phone_number must be exactly 10 digits (no country code)'
        });
      }

      const insertQuery = `
        INSERT INTO users (
          full_name, phone_number, abha_id, role, state, district, taluk, email, badge, forms_filled_count
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING id, full_name, phone_number, abha_id, role, state, district, taluk, email, badge, forms_filled_count, created_at, updated_at
      `;

      const values = [
        full_name,
        String(phone_number),
        abha_id || null,
        role || 'user',
        state || null,
        district || null,
        taluk || null,
        email || null,
        badge || null,
        forms_filled_count === null || forms_filled_count === '' ? null : Number(forms_filled_count)
      ];

      const result = await database.query(insertQuery, values);
      const user = result.rows[0];

      logger.info('User registered in users table', { userId: user.id, phone: user.phone_number });

      return res.status(201).json({
        message: 'User registered successfully',
        user
      });
    } catch (error) {
      // Unique constraint handling
      if (error && error.code === '23505') {
        if (error.constraint === 'users_phone_number_unique') {
          return res.status(409).json({
            error: 'Duplicate phone number',
            message: 'A user with this phone number already exists'
          });
        }
        if (error.constraint === 'users_abha_id_unique') {
          return res.status(409).json({
            error: 'Duplicate ABHA ID',
            message: 'A user with this ABHA ID already exists'
          });
        }
      }

      logger.error('User registration failed:', error);
      return res.status(500).json({
        error: 'Registration failed',
        message: 'An error occurred during user registration'
      });
    }
  };
  // Generate OTP and send via Twilio
  static sendOTP = async (req, res) => {
    try {
      const { phoneNumber, purpose = 'login' } = req.body;

      // We standardized to 10-digit numbers in phoneValidation middleware
      const { national } = req.validatedPhone;
      const tenDigitPhone = national; // 10-digit only
      
      // Delete old OTPs for this phone number before creating new one
      const deleteOldOTPsQuery = `
        DELETE FROM otp_verifications 
        WHERE phone_number = $1
      `;

      await database.query(deleteOldOTPsQuery, [tenDigitPhone]);
      
      // Generate 6-digit OTP
      const otp = Math.floor(100000 + Math.random() * 900000).toString();
      
      // Set expiration (5 minutes from now)
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

      // Store OTP in database
      const storeOTPQuery = `
        INSERT INTO otp_verifications (phone_number, otp_code, purpose, expires_at)
        VALUES ($1, $2, $3, $4)
        RETURNING id
      `;

      const otpResult = await database.query(storeOTPQuery, [
        tenDigitPhone,
        otp,
        purpose,
        expiresAt
      ]);

      // Store OTP in database (no SMS sending - for testing/development)
      logger.info('OTP stored in database for testing', {
        phoneNumber: tenDigitPhone,
        otp: otp,
        purpose: purpose
      });

      logger.info('OTP sent successfully', {
        phoneNumber: tenDigitPhone,
        purpose,
        otpId: otpResult.rows[0].id
      });

      res.status(200).json({
        success: true,
        message: 'OTP sent successfully',
        phoneNumber: tenDigitPhone,
        expiresIn: '5 minutes'
      });

    } catch (error) {
      logger.error('OTP sending failed:', error);
      res.status(500).json({
        success: false,
        error: 'OTP sending failed',
        message: 'Failed to send OTP. Please try again.'
      });
    }
  };

  // Verify OTP code
  static verifyOTP = async (req, res) => {
    try {
      const { phoneNumber, otpCode, purpose = 'login' } = req.body;

      // Validate inputs
      if (!phoneNumber || !otpCode) {
        return res.status(400).json({
          error: 'Missing required fields',
          message: 'Phone number and OTP code are required'
        });
      }

      // Use 10-digit phone as canonical key
      const tenDigitPhone = String(phoneNumber);

      // Check OTP in database
      const verifyOTPQuery = `
        SELECT id, otp_code, expires_at, used
        FROM otp_verifications
        WHERE phone_number = $1 
        AND purpose = $2 
        AND used = FALSE
        ORDER BY created_at DESC
        LIMIT 1
      `;

      const otpResult = await database.query(verifyOTPQuery, [tenDigitPhone, purpose]);

      if (otpResult.rows.length === 0) {
        return res.status(400).json({
          error: 'Invalid OTP',
          message: 'No valid OTP found for this phone number'
        });
      }

      const otpRecord = otpResult.rows[0];

      // Check if OTP is expired
      if (new Date() > new Date(otpRecord.expires_at)) {
        return res.status(400).json({
          error: 'OTP expired',
          message: 'OTP has expired. Please request a new one.'
        });
      }

      // Check if OTP code matches
      if (otpRecord.otp_code !== otpCode) {
        return res.status(400).json({
          error: 'Invalid OTP',
          message: 'Invalid OTP code. Please try again.'
        });
      }

      // Mark OTP as used
      const markUsedQuery = `
        UPDATE otp_verifications 
        SET used = TRUE 
        WHERE id = $1
      `;
      await database.query(markUsedQuery, [otpRecord.id]);

      logger.info('OTP verified successfully', {
        phoneNumber: tenDigitPhone,
        purpose
      });

      res.status(200).json({
        message: 'OTP verified successfully',
        phoneNumber: tenDigitPhone,
        verified: true
      });

    } catch (error) {
      logger.error('OTP verification failed:', error);
      res.status(500).json({
        error: 'OTP verification failed',
        message: 'Failed to verify OTP. Please try again.'
      });
    }
  };

  // Login with OTP verification
  static loginWithOTP = async (req, res) => {
    try {
      const { phoneNumber, otpCode } = req.body;

      // Validate inputs
      if (!phoneNumber || !otpCode) {
        return res.status(400).json({
          success: false,
          message: 'Phone number and OTP code are required',
          userExists: null,
          accessToken: null,
          refreshToken: null,
          user: null
        });
      }

      // Use 10-digit canonical phone number
      const tenDigitPhone = String(phoneNumber);

      // First verify OTP
      const verifyOTPQuery = `
        SELECT id, otp_code, expires_at, used
        FROM otp_verifications
        WHERE phone_number = $1 
        AND purpose = 'login'
        AND used = FALSE
        ORDER BY created_at DESC
        LIMIT 1
      `;

      const otpResult = await database.query(verifyOTPQuery, [tenDigitPhone]);

      if (otpResult.rows.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Invalid OTP',
          userExists: null,
          accessToken: null,
          refreshToken: null,
          user: null
        });
      }

      const otpRecord = otpResult.rows[0];

      // Check if OTP is expired
      if (new Date() > new Date(otpRecord.expires_at)) {
        return res.status(400).json({
          success: false,
          message: 'OTP expired',
          userExists: null,
          accessToken: null,
          refreshToken: null,
          user: null
        });
      }

      // Check if OTP code matches
      if (otpRecord.otp_code !== otpCode) {
        return res.status(400).json({
          success: false,
          message: 'Invalid OTP',
          userExists: null,
          accessToken: null,
          refreshToken: null,
          user: null
        });
      }

      // Mark OTP as used
      const markUsedQuery = `
        UPDATE otp_verifications 
        SET used = TRUE 
        WHERE id = $1
      `;
      await database.query(markUsedQuery, [otpRecord.id]);

      // Check if user exists in new users table by 10-digit phone number
      const userQuery = `
        SELECT id, full_name, phone_number, role, state, district, taluk, email
        FROM users 
        WHERE phone_number = $1
      `;
      const userResult = await database.query(userQuery, [tenDigitPhone]);

      if (userResult.rows.length === 0) {
        return res.status(200).json({
          success: true,
          message: 'OTP verified, user not found',
          userExists: false,
          accessToken: null,
          refreshToken: null,
          user: null
        });
      }

      const user = userResult.rows[0];

      // Generate JWT tokens with session ID
      const sessionId = require('crypto').randomBytes(16).toString('hex');
      const token = AuthMiddleware.generateToken(
        user.id, 
        user.role, 
        sessionId, 
        process.env.JWT_EXPIRES_IN || '30d'  // 30 days instead of 24h
      );
      const refreshToken = AuthMiddleware.generateRefreshToken(user.id, sessionId);

      logger.info('User logged in with OTP', {
        userId: user.id,
        phoneNumber: tenDigitPhone,
        role: user.role
      });

      res.status(200).json({
        success: true,
        message: 'Login successful',
        userExists: true,
        accessToken: token,
        refreshToken: refreshToken,
        user: {
          id: user.id,
          phoneNumber: user.phone_number,
          name: user.full_name,
          email: user.email
        }
      });

    } catch (error) {
      logger.error('Login with OTP failed:', error);
      res.status(500).json({
        success: false,
        message: 'Login failed',
        userExists: null,
        accessToken: null,
        refreshToken: null,
        user: null
      });
    }
  };

  // Check if user exists in userdetails table (Firebase UID)
  static checkUserExists = async (req, res) => {
    try {
      const { firebaseUid } = req.body;

      if (!firebaseUid) {
        return res.status(400).json({
          error: 'Missing Firebase UID',
          message: 'Firebase UID is required'
        });
      }

      // Check if user already exists
      const existingUserQuery = 'SELECT personid, fullname, mobile, userrole FROM userdetails WHERE firebase_uid = $1';
      const existingUser = await database.query(existingUserQuery, [firebaseUid]);

      if (existingUser.rows.length > 0) {
        return res.status(200).json({
          message: 'User already exists',
          userExists: true,
          user: existingUser.rows[0]
        });
      } else {
        return res.status(200).json({
          message: 'User does not exist',
          userExists: false
        });
      }

    } catch (error) {
      console.error('Check user exists error:', error);
      res.status(500).json({
        error: 'Check failed',
        message: 'An error occurred while checking user existence'
      });
    }
  };

  // Check if user exists and register if not
  static checkAndRegisterUser = async (req, res) => {
    try {
      const { firebaseUid, fullname, mobile, abhaid, userrole = 'personal', age = 25, dob = '1990-01-01', gender = 'Not specified' } = req.body;

      // Check if user already exists
      const existingUserQuery = 'SELECT personid FROM userdetails WHERE firebase_uid = $1';
      const existingUser = await database.query(existingUserQuery, [firebaseUid]);

      if (existingUser.rows.length > 0) {
        return res.status(200).json({
          message: 'User already exists',
          userExists: true,
          user: existingUser.rows[0]
        });
      }

      // User doesn't exist, register them
      const createUserQuery = `
        INSERT INTO userdetails (
          firebase_uid, fullname, mobile, abhaid, userrole, age, dob, gender
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING personid, fullname, mobile, abhaid, userrole, firebase_uid, age, dob, gender
      `;

      const newUser = await database.query(createUserQuery, [
        firebaseUid,
        fullname,
        mobile,
        abhaid || '',
        userrole,
        age,
        dob,
        gender
      ]);

      const user = newUser.rows[0];

      // Generate JWT tokens with session ID
      const sessionId = require('crypto').randomBytes(16).toString('hex');
      const accessToken = AuthMiddleware.generateToken(user.personid, user.userrole, sessionId);
      const refreshToken = AuthMiddleware.generateRefreshToken(user.personid, sessionId);

      console.log('User registered after login', {
        userId: user.personid,
        firebaseUid: user.firebase_uid,
        fullname: user.fullname,
        userrole: user.userrole
      });

      res.status(201).json({
        message: 'User registered successfully',
        userExists: false,
        user: {
          personid: user.personid,
          firebaseUid: user.firebase_uid,
          fullname: user.fullname,
          mobile: user.mobile,
          abhaid: user.abhaid,
          userrole: user.userrole,
          age: user.age,
          dob: user.dob,
          gender: user.gender
        },
        tokens: {
          accessToken,
          refreshToken,
          expiresIn: process.env.JWT_EXPIRES_IN || '24h'
        }
      });

    } catch (error) {
      console.error('Registration error:', error);
      
      // Handle specific database errors
      if (error.code === '23505') { // Unique constraint violation
        if (error.constraint === 'userdetails_abhaid_key') {
          return res.status(409).json({
            error: 'ABHA ID already exists',
            message: 'A user with this ABHA ID already exists. Please use a different ABHA ID.'
          });
        }
      }
      
      res.status(500).json({
        error: 'Registration failed',
        message: 'An error occurred during registration'
      });
    }
  };

  // Get user by Firebase UID
  static getUserByFirebaseUid = async (req, res) => {
    try {
      const { firebaseUid } = req.params;

      const userQuery = `
        SELECT personid, fullname, mobile, abhaid, userrole, firebase_uid, age, dob, gender
        FROM userdetails 
        WHERE firebase_uid = $1
      `;
      
      const userResult = await database.query(userQuery, [firebaseUid]);

      if (userResult.rows.length === 0) {
        return res.status(404).json({
          error: 'User not found',
          message: 'No user found with this Firebase UID',
          userExists: false
        });
      }

      const user = userResult.rows[0];

      res.json({
        message: 'User found',
        userExists: true,
        user: {
          personid: user.personid,
          firebaseUid: user.firebase_uid,
          fullname: user.fullname,
          mobile: user.mobile,
          abhaid: user.abhaid,
          userrole: user.userrole,
          age: user.age,
          dob: user.dob,
          gender: user.gender
        }
      });

    } catch (error) {
      console.error('Get user error:', error);
      res.status(500).json({
        error: 'Failed to get user',
        message: 'An error occurred while fetching user data'
      });
    }
  };
}

module.exports = AuthController; 