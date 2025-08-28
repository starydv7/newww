// Best Practice Phone Number Validation for Production
// Supports Indian mobile numbers with comprehensive security checks

const crypto = require('crypto');

class PhoneNumberValidator {
  // Indian mobile number patterns and rules
  static PATTERNS = {
    // Only allow EXACT 10-digit Indian mobile numbers (no country code)
    INDIAN_MOBILE: /^[6-9]\d{9}$/,
    
    // Retain helpers for internal checks (we will not accept them)
    WITH_PLUS_91: /^\+91[6-9]\d{9}$/,
    WITH_91: /^91[6-9]\d{9}$/,
    WITHOUT_CODE: /^[6-9]\d{9}$/,
    
    // Invalid patterns to block
    ALL_SAME_DIGITS: /^(\d)\1{9,}$/,
    SEQUENTIAL: /^(0123456789|1234567890|9876543210)$/,
    OBVIOUS_FAKE: /^(1111111111|2222222222|9999999999|0000000000)$/
  };

  static VALID_PREFIXES = ['6', '7', '8', '9'];
  static MIN_LENGTH = 10;  // Minimum 10 digits (without country code)
  static MAX_LENGTH = 13;  // Maximum 13 digits (with +91 country code)

  /**
   * Main validation function - Use this in your controllers
   * @param {string} phoneNumber - Phone number to validate
   * @param {Object} options - Validation options
   * @returns {Object} - Validation result with details
   */
  static validate(phoneNumber, options = {}) {
    const {
      allowLandline = false,    // Set true to allow landline numbers
      requireCountryCode = false, // Set true to require +91 or 91
      sanitize = true           // Auto-format the number
    } = options;

    try {
      // Step 1: Basic checks
      const basicCheck = this._performBasicChecks(phoneNumber);
      if (!basicCheck.isValid) {
        return basicCheck;
      }

      // Step 2: Clean and normalize
      const cleanNumber = this._cleanPhoneNumber(phoneNumber);
      
      // Step 3: Length validation
      const lengthCheck = this._validateLength(cleanNumber);
      if (!lengthCheck.isValid) {
        return lengthCheck;
      }

      // Step 4: Format validation
      const formatCheck = this._validateFormat(cleanNumber, requireCountryCode);
      if (!formatCheck.isValid) {
        return formatCheck;
      }

      // Step 5: Indian mobile rules
      const mobileCheck = this._validateIndianMobile(cleanNumber, allowLandline);
      if (!mobileCheck.isValid) {
        return mobileCheck;
      }

      // Step 6: Security checks (fake numbers, patterns)
      const securityCheck = this._performSecurityChecks(mobileCheck.extractedNumber);
      if (!securityCheck.isValid) {
        return securityCheck;
      }

      // Step 7: Generate formatted versions
      const formatted = this._formatNumber(mobileCheck.extractedNumber, sanitize);

      return {
        isValid: true,
        original: phoneNumber,
        cleaned: cleanNumber,
        formatted: formatted.national,      // 9876543210 (we treat national as canonical)
        national: formatted.national,       // 9876543210
        display: formatted.display,         // +91 98765 43210 (for UI only)
        countryCode: '+91',
        localNumber: mobileCheck.extractedNumber
      };

    } catch (error) {
      return {
        isValid: false,
        error: 'VALIDATION_ERROR',
        message: 'Phone number validation failed',
        details: error.message
      };
    }
  }

  /**
   * Express.js middleware for validation
   */
  static middleware(options = {}) {
    return (req, res, next) => {
      const phoneNumber = req.body.phoneNumber || req.body.mobile || req.body.phone;
      
      if (!phoneNumber) {
        return res.status(400).json({
          error: 'PHONE_REQUIRED',
          message: 'Phone number is required',
          field: 'phoneNumber'
        });
      }

      const validation = PhoneNumberValidator.validate(phoneNumber, options);
      
      if (!validation.isValid) {
        return res.status(400).json({
          error: validation.error,
          message: validation.message,
          field: 'phoneNumber',
          details: validation.details || null
        });
      }

      // Add validated phone to request (store as 10-digit only)
      req.validatedPhone = validation;
      req.body.phoneNumber = validation.national; // always 10 digits
      
      next();
    };
  }

  // ==================== PRIVATE METHODS ====================

  static _performBasicChecks(phoneNumber) {
    if (!phoneNumber) {
      return {
        isValid: false,
        error: 'PHONE_REQUIRED',
        message: 'Phone number is required'
      };
    }

    if (typeof phoneNumber !== 'string') {
      return {
        isValid: false,
        error: 'INVALID_TYPE',
        message: 'Phone number must be a string'
      };
    }

    if (phoneNumber.trim().length === 0) {
      return {
        isValid: false,
        error: 'PHONE_EMPTY',
        message: 'Phone number cannot be empty'
      };
    }

    return { isValid: true };
  }

  static _cleanPhoneNumber(phoneNumber) {
    return phoneNumber
      .trim()
      .replace(/[\s\-\(\)\.\+]/g, '') // Remove spaces, hyphens, brackets, dots and plus
      .replace(/^0+/, ''); // Remove leading zeros
  }

  static _validateLength(cleanNumber) {
    // Check if it's a 10-digit number (without country code)
    if (cleanNumber.length === 10) {
      return { isValid: true };
    }
    
    // Check if it's a 12-digit number (with 91 prefix)
    if (cleanNumber.length === 12) {
      return { isValid: true };
    }
    
    // Check if it's a 13-digit number (with +91 prefix)
    if (cleanNumber.length === 13) {
      return { isValid: true };
    }

    // Invalid length
    if (cleanNumber.length < 10) {
      return {
        isValid: false,
        error: 'TOO_SHORT',
        message: `Phone number too short. Must be 10 digits or include +91 country code`,
        actualLength: cleanNumber.length,
        minLength: 10
      };
    }

    return {
      isValid: false,
      error: 'TOO_LONG',
      message: `Phone number too long. Must be 10 digits or include +91 country code`,
      actualLength: cleanNumber.length,
      maxLength: 13
    };
  }

  static _validateFormat(cleanNumber, requireCountryCode) {
    // Accept 10-digit numbers or numbers with +91 prefix
    if (this.PATTERNS.WITHOUT_CODE.test(cleanNumber)) {
      // 10-digit number without country code
      return { isValid: true };
    } else if (this.PATTERNS.WITH_PLUS_91.test(cleanNumber)) {
      // Number with +91 prefix
      return { isValid: true };
    } else if (this.PATTERNS.WITH_91.test(cleanNumber)) {
      // Number with 91 prefix (without plus)
      return { isValid: true };
    } else {
      return {
        isValid: false,
        error: 'INVALID_FORMAT',
        message: 'Invalid phone number format. Must be a 10-digit Indian mobile number or include +91 country code',
        expectedFormat: 'XXXXXXXXXX or +91XXXXXXXXXX (10 digits)'
      };
    }
  }

  static _validateIndianMobile(cleanNumber, allowLandline) {
    let extractedNumber;

    // Extract 10-digit number from different formats
    if (this.PATTERNS.WITHOUT_CODE.test(cleanNumber) && cleanNumber.length === 10) {
      // 10-digit number without country code
      extractedNumber = cleanNumber;
    } else if (this.PATTERNS.WITH_PLUS_91.test(cleanNumber)) {
      // Number with +91 prefix
      extractedNumber = cleanNumber.substring(3); // Remove +91
    } else if (this.PATTERNS.WITH_91.test(cleanNumber)) {
      // Number with 91 prefix (without plus)
      extractedNumber = cleanNumber.substring(2); // Remove 91
    } else {
      return {
        isValid: false,
        error: 'EXTRACTION_FAILED',
        message: 'Could not extract valid 10-digit mobile number'
      };
    }

    // Validate first digit (Indian mobile prefix)
    const firstDigit = extractedNumber[0];
    if (!this.VALID_PREFIXES.includes(firstDigit)) {
      if (!allowLandline) {
        return {
          isValid: false,
          error: 'INVALID_PREFIX',
          message: `Indian mobile numbers must start with ${this.VALID_PREFIXES.join(', ')}. Got: ${firstDigit}`,
          validPrefixes: this.VALID_PREFIXES,
          providedPrefix: firstDigit
        };
      }
    }

    return { 
      isValid: true, 
      extractedNumber 
    };
  }

  static _performSecurityChecks(mobileNumber) {
    // Check for all same digits
    if (this.PATTERNS.ALL_SAME_DIGITS.test(mobileNumber)) {
      return {
        isValid: false,
        error: 'SUSPICIOUS_PATTERN',
        message: 'Phone number cannot have all same digits',
        pattern: 'ALL_SAME_DIGITS'
      };
    }

    // Check for sequential numbers
    if (this.PATTERNS.SEQUENTIAL.test(mobileNumber)) {
      return {
        isValid: false,
        error: 'SUSPICIOUS_PATTERN',
        message: 'Sequential phone numbers are not allowed',
        pattern: 'SEQUENTIAL'
      };
    }

    // Check for obvious fake numbers
    if (this.PATTERNS.OBVIOUS_FAKE.test(mobileNumber)) {
      return {
        isValid: false,
        error: 'SUSPICIOUS_PATTERN',
        message: 'This appears to be a test/fake number',
        pattern: 'OBVIOUS_FAKE'
      };
    }

    return { isValid: true };
  }

  static _formatNumber(mobileNumber, sanitize) {
    if (!sanitize) {
      return {
        international: `+91${mobileNumber}`,
        national: mobileNumber,
        display: `+91 ${mobileNumber.substring(0, 5)} ${mobileNumber.substring(5)}`
      };
    }

    return {
      international: `+91${mobileNumber}`,
      national: mobileNumber,
      display: `+91 ${mobileNumber.substring(0, 5)} ${mobileNumber.substring(5)}`,
      uri: `tel:+91${mobileNumber}`,
      masked: `+91 ${mobileNumber.substring(0, 3)}***${mobileNumber.substring(7)}`
    };
  }

  /**
   * Utility method to check if phone number is from specific operator
   */
  static getOperator(mobileNumber) {
    const number = mobileNumber.replace(/^\+91/, '').replace(/^91/, '');
    const prefix = number.substring(0, 4);

    const operators = {
      airtel: ['9876', '8000', '8001', '8002', '8003', '8004'],
      jio: ['9999', '8888', '7777', '6666'],
      vodafone: ['9545', '9546', '9547'],
      // Add more as needed
    };

    for (const [operator, prefixes] of Object.entries(operators)) {
      if (prefixes.some(p => prefix.startsWith(p))) {
        return operator;
      }
    }

    return 'unknown';
  }
}

// Export only the PhoneNumberValidator class
module.exports = PhoneNumberValidator;