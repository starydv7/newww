const { body, param, query, validationResult } = require('express-validator');
const ErrorHandler = require('../middleware/errorHandler');

class ValidationUtils {
  // Common validation rules
  static email = body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Please provide a valid email address');

  static password = body('password')
    .isLength({ min: 8 })
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
    .withMessage('Password must be at least 8 characters long and contain at least one uppercase letter, one lowercase letter, and one number');

  static firstName = body('firstName')
    .trim()
    .isLength({ min: 2, max: 50 })
    .matches(/^[a-zA-Z\s]+$/)
    .withMessage('First name must be 2-50 characters long and contain only letters and spaces');

  static lastName = body('lastName')
    .trim()
    .isLength({ min: 2, max: 50 })
    .matches(/^[a-zA-Z\s]+$/)
    .withMessage('Last name must be 2-50 characters long and contain only letters and spaces');

  static phone = body('phone')
    .isMobilePhone()
    .withMessage('Please provide a valid phone number');

  static role = body('role')
    .optional()
    .isIn(['user', 'admin', 'doctor', 'chw'])
    .withMessage('Role must be one of: user, admin, doctor, chw');

  static userId = param('id')
    .isInt({ min: 1 })
    .withMessage('User ID must be a positive integer');

  static page = query('page')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Page must be a positive integer');

  static limit = query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Limit must be between 1 and 100');

  static search = query('search')
    .optional()
    .trim()
    .isLength({ min: 1, max: 100 })
    .withMessage('Search term must be 1-100 characters long');

  static sortBy = query('sortBy')
    .optional()
    .isIn(['created_at', 'updated_at', 'email', 'first_name', 'last_name'])
    .withMessage('Invalid sort field');

  static sortOrder = query('sortOrder')
    .optional()
    .isIn(['asc', 'desc'])
    .withMessage('Sort order must be asc or desc');

  // Registration validation
  static registerValidation = [
    ValidationUtils.email,
    ValidationUtils.password,
    ValidationUtils.firstName,
    ValidationUtils.lastName,
    ValidationUtils.phone,
    ValidationUtils.role,
    ValidationUtils.handleValidationErrors
  ];

  // Login validation
  static loginValidation = [
    ValidationUtils.email,
    body('password').notEmpty().withMessage('Password is required'),
    ValidationUtils.handleValidationErrors
  ];

  // Profile update validation
  static profileUpdateValidation = [
    ValidationUtils.firstName.optional(),
    ValidationUtils.lastName.optional(),
    ValidationUtils.phone.optional(),
    ValidationUtils.handleValidationErrors
  ];

  // Password reset validation
  static passwordResetValidation = [
    ValidationUtils.email,
    ValidationUtils.handleValidationErrors
  ];

  static newPasswordValidation = [
    ValidationUtils.password,
    ValidationUtils.handleValidationErrors
  ];

  // OTP validation
  static otpValidation = [
    ValidationUtils.phone,
    body('purpose')
      .optional()
      .isIn(['verification', 'login', 'reset'])
      .withMessage('Purpose must be one of: verification, login, reset'),
    ValidationUtils.handleValidationErrors
  ];

  // User management validation
  static getUserValidation = [
    ValidationUtils.userId,
    ValidationUtils.handleValidationErrors
  ];

  static updateUserValidation = [
    ValidationUtils.userId,
    ValidationUtils.firstName.optional(),
    ValidationUtils.lastName.optional(),
    ValidationUtils.phone.optional(),
    ValidationUtils.role.optional(),
    body('status')
      .optional()
      .isIn(['active', 'inactive', 'suspended'])
      .withMessage('Status must be one of: active, inactive, suspended'),
    ValidationUtils.handleValidationErrors
  ];

  // Pagination validation
  static paginationValidation = [
    ValidationUtils.page,
    ValidationUtils.limit,
    ValidationUtils.search,
    ValidationUtils.sortBy,
    ValidationUtils.sortOrder,
    ValidationUtils.handleValidationErrors
  ];

  // File upload validation
  static fileUploadValidation = [
    body('file')
      .custom((value, { req }) => {
        if (!req.file) {
          throw new Error('File is required');
        }
        return true;
      }),
    body('type')
      .optional()
      .isIn(['image', 'document', 'video'])
      .withMessage('File type must be one of: image, document, video'),
    ValidationUtils.handleValidationErrors
  ];

  // Health data validation
  static healthDataValidation = [
    body('type')
      .isIn(['blood_pressure', 'heart_rate', 'temperature', 'weight', 'glucose', 'oxygen'])
      .withMessage('Health data type must be one of: blood_pressure, heart_rate, temperature, weight, glucose, oxygen'),
    body('value')
      .isFloat({ min: 0 })
      .withMessage('Health data value must be a positive number'),
    body('unit')
      .optional()
      .isIn(['mmHg', 'bpm', '°C', '°F', 'kg', 'lbs', 'mg/dL', '%'])
      .withMessage('Invalid unit'),
    body('timestamp')
      .optional()
      .isISO8601()
      .withMessage('Timestamp must be a valid ISO 8601 date'),
    ValidationUtils.handleValidationErrors
  ];

  // Appointment validation
  static appointmentValidation = [
    body('doctorId')
      .isInt({ min: 1 })
      .withMessage('Doctor ID must be a positive integer'),
    body('date')
      .isISO8601()
      .withMessage('Appointment date must be a valid ISO 8601 date'),
    body('time')
      .matches(/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/)
      .withMessage('Appointment time must be in HH:MM format'),
    body('type')
      .isIn(['consultation', 'checkup', 'emergency', 'followup'])
      .withMessage('Appointment type must be one of: consultation, checkup, emergency, followup'),
    body('notes')
      .optional()
      .isLength({ max: 500 })
      .withMessage('Notes must be less than 500 characters'),
    ValidationUtils.handleValidationErrors
  ];

  // Medication validation
  static medicationValidation = [
    body('name')
      .trim()
      .isLength({ min: 1, max: 100 })
      .withMessage('Medication name must be 1-100 characters long'),
    body('dosage')
      .trim()
      .isLength({ min: 1, max: 50 })
      .withMessage('Dosage must be 1-50 characters long'),
    body('frequency')
      .isIn(['once_daily', 'twice_daily', 'three_times_daily', 'as_needed'])
      .withMessage('Frequency must be one of: once_daily, twice_daily, three_times_daily, as_needed'),
    body('startDate')
      .isISO8601()
      .withMessage('Start date must be a valid ISO 8601 date'),
    body('endDate')
      .optional()
      .isISO8601()
      .withMessage('End date must be a valid ISO 8601 date'),
    body('instructions')
      .optional()
      .isLength({ max: 500 })
      .withMessage('Instructions must be less than 500 characters'),
    ValidationUtils.handleValidationErrors
  ];

  // Validation error handler
  static handleValidationErrors = (req, res, next) => {
    const errors = validationResult(req);
    
    if (!errors.isEmpty()) {
      const formattedErrors = ErrorHandler.formatValidationErrors(errors.array());
      
      const error = new ErrorHandler.ValidationError(
        'Validation failed',
        formattedErrors
      );
      
      return next(error);
    }
    
    next();
  };

  // Sanitize input data
  static sanitizeInput = (data) => {
    if (typeof data === 'string') {
      return data
        .trim()
        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
        .replace(/javascript:/gi, '')
        .replace(/on\w+\s*=/gi, '');
    }
    
    if (typeof data === 'object' && data !== null) {
      const sanitized = {};
      for (const [key, value] of Object.entries(data)) {
        sanitized[key] = ValidationUtils.sanitizeInput(value);
      }
      return sanitized;
    }
    
    return data;
  };

  // Validate UUID
  static validateUUID = (uuid) => {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    return uuidRegex.test(uuid);
  };

  // Validate date range
  static validateDateRange = (startDate, endDate) => {
    const start = new Date(startDate);
    const end = new Date(endDate);
    
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return false;
    }
    
    return start <= end;
  };

  // Validate phone number format
  static validatePhoneFormat = (phone) => {
    // Remove all non-digit characters except +
    const cleaned = phone.replace(/[^\d+]/g, '');
    
    // Check if it starts with + and has 10-15 digits
    const phoneRegex = /^\+[1-9]\d{10,14}$/;
    return phoneRegex.test(cleaned);
  };

  // Validate password strength
  static validatePasswordStrength = (password) => {
    const minLength = 8;
    const hasUpperCase = /[A-Z]/.test(password);
    const hasLowerCase = /[a-z]/.test(password);
    const hasNumbers = /\d/.test(password);
    const hasSpecialChar = /[!@#$%^&*(),.?":{}|<>]/.test(password);
    
    const errors = [];
    
    if (password.length < minLength) {
      errors.push(`Password must be at least ${minLength} characters long`);
    }
    
    if (!hasUpperCase) {
      errors.push('Password must contain at least one uppercase letter');
    }
    
    if (!hasLowerCase) {
      errors.push('Password must contain at least one lowercase letter');
    }
    
    if (!hasNumbers) {
      errors.push('Password must contain at least one number');
    }
    
    if (!hasSpecialChar) {
      errors.push('Password must contain at least one special character');
    }
    
    return {
      isValid: errors.length === 0,
      errors
    };
  };

  // Validate email format
  static validateEmailFormat = (email) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  };

  // Validate file type
  static validateFileType = (file, allowedTypes) => {
    if (!file) return false;
    
    const fileExtension = file.originalname.split('.').pop().toLowerCase();
    return allowedTypes.includes(fileExtension);
  };

  // Validate file size
  static validateFileSize = (file, maxSizeInMB) => {
    if (!file) return false;
    
    const maxSizeInBytes = maxSizeInMB * 1024 * 1024;
    return file.size <= maxSizeInBytes;
  };
}

module.exports = ValidationUtils; 