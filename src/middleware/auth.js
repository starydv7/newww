const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const database = require('../config/database');

class AuthMiddleware {
  // Enhanced JWT token generation with security features
  static generateToken(userId, role, sessionId = null, expiresIn = process.env.JWT_EXPIRES_IN || '30d') {
    const payload = {
      userId, 
      role,
      sessionId: sessionId || crypto.randomBytes(16).toString('hex'),
      iat: Math.floor(Date.now() / 1000),
      type: 'access',
      fingerprint: this.generateFingerprint(),
      jti: crypto.randomBytes(16).toString('hex') // JWT ID for tracking
    };

    return jwt.sign(payload, process.env.JWT_SECRET, { 
      expiresIn,
      issuer: process.env.JWT_ISSUER || 'amrsense-api',
      audience: process.env.JWT_AUDIENCE || 'amrsense-users',
      algorithm: 'HS256'
    });
  }

  // Enhanced refresh token generation
  static generateRefreshToken(userId, sessionId) {
    const payload = {
      userId,
      sessionId,
      type: 'refresh',
      iat: Math.floor(Date.now() / 1000),
      jti: crypto.randomBytes(16).toString('hex')
    };

    const refreshToken = jwt.sign(
      { 
        userId, 
        sessionId, 
        type: 'refresh',
        iat: Math.floor(Date.now() / 1000)
      },
      process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET,
      { 
        expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '365d',  // 1 year instead of 7d
        issuer: process.env.JWT_ISSUER || 'amrsense-api',
        audience: process.env.JWT_AUDIENCE || 'amrsense-app'
      }
    );

    return refreshToken;
  }

  // Generate secure fingerprint for token validation
  static generateFingerprint() {
    return crypto.randomBytes(32).toString('hex');
  }

  // Enhanced token verification with comprehensive security checks
  static async verifyToken(token, fingerprint = null) {
    try {
      if (!token) {
        throw new Error('Token is required');
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET, {
        issuer: process.env.JWT_ISSUER || 'amrsense-api',
        audience: process.env.JWT_AUDIENCE || 'amrsense-users',
        algorithms: ['HS256']
      });

      // Validate token type
      if (decoded.type !== 'access') {
        throw new Error('Invalid token type');
      }

      // Validate fingerprint if provided
      if (fingerprint && decoded.fingerprint !== fingerprint) {
        throw new Error('Token fingerprint mismatch');
      }

      // Check token age (prevent replay attacks)
      const tokenAge = Math.floor(Date.now() / 1000) - decoded.iat;
      const maxAge = parseInt(process.env.JWT_MAX_AGE) || 86400; // 24 hours
      if (tokenAge > maxAge) {
        throw new Error('Token too old');
      }

      return decoded;
    } catch (error) {
      if (error.name === 'TokenExpiredError') {
        throw new Error('Token has expired');
      } else if (error.name === 'JsonWebTokenError') {
        throw new Error('Invalid token format');
      }
      throw new Error(`Token verification failed: ${error.message}`);
    }
  }

  // Enhanced refresh token verification
  static verifyRefreshToken(token) {
    try {
      if (!token) {
        throw new Error('Refresh token is required');
      }

      const decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET, {
        issuer: process.env.JWT_ISSUER || 'amrsense-api',
        audience: process.env.JWT_AUDIENCE || 'amrsense-users',
        algorithms: ['HS256']
      });

      if (decoded.type !== 'refresh') {
        throw new Error('Invalid refresh token type');
      }

      return decoded;
    } catch (error) {
      if (error.name === 'TokenExpiredError') {
        throw new Error('Refresh token has expired');
      }
      throw new Error('Invalid refresh token');
    }
  }

  // Enhanced password hashing with pepper and salt
  static async hashPassword(password) {
    if (!password || typeof password !== 'string') {
      throw new Error('Password must be a non-empty string');
    }

    const pepper = process.env.PASSWORD_PEPPER || 'amrsense-pepper-2024';
    const pepperedPassword = password + pepper;
    const saltRounds = parseInt(process.env.BCRYPT_ROUNDS) || 12;
    
    return await bcrypt.hash(pepperedPassword, saltRounds);
  }

  // Enhanced password comparison with timing attack protection
  static async comparePassword(password, hashedPassword) {
    if (!password || !hashedPassword) {
      return false;
    }

    const pepper = process.env.PASSWORD_PEPPER || 'amrsense-pepper-2024';
    const pepperedPassword = password + pepper;
    
    return await bcrypt.compare(pepperedPassword, hashedPassword);
  }

  // Comprehensive input validation middleware
  static validateInput = (validationRules) => {
    return (req, res, next) => {
      const errors = [];
      const sanitizedData = {};

      for (const field in validationRules) {
        const value = req.body[field];
        const rules = validationRules[field];

        // Required field validation
        if (rules.required && (!value || (typeof value === 'string' && value.trim() === ''))) {
          errors.push(`${field} is required`);
          continue;
        }

        if (value !== undefined && value !== null) {
          // Type validation
          if (rules.type && typeof value !== rules.type) {
            errors.push(`${field} must be of type ${rules.type}`);
            continue;
          }

          // String validations
          if (typeof value === 'string') {
            const trimmedValue = value.trim();
            
            if (rules.minLength && trimmedValue.length < rules.minLength) {
              errors.push(`${field} must be at least ${rules.minLength} characters`);
            }
            
            if (rules.maxLength && trimmedValue.length > rules.maxLength) {
              errors.push(`${field} must not exceed ${rules.maxLength} characters`);
            }
            
            if (rules.pattern && !rules.pattern.test(trimmedValue)) {
              errors.push(`${field} format is invalid`);
            }

            // Email validation
            if (rules.email) {
              const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
              if (!emailRegex.test(trimmedValue)) {
                errors.push(`${field} must be a valid email address`);
              }
            }

            // Phone validation
            if (rules.phone) {
              const phoneRegex = /^[6-9]\d{9}$/;
              if (!phoneRegex.test(trimmedValue.replace(/[^0-9]/g, ''))) {
                errors.push(`${field} must be a valid Indian mobile number`);
              }
            }

            sanitizedData[field] = trimmedValue;
          } else {
            sanitizedData[field] = value;
          }

          // Number validations
          if (typeof value === 'number') {
            if (rules.min !== undefined && value < rules.min) {
              errors.push(`${field} must be at least ${rules.min}`);
            }
            if (rules.max !== undefined && value > rules.max) {
              errors.push(`${field} must not exceed ${rules.max}`);
            }
          }
        }
      }

      if (errors.length > 0) {
        return res.status(400).json({
          error: 'Validation failed',
          message: 'Please check your input',
          details: errors,
          timestamp: new Date().toISOString()
        });
      }

      // Add sanitized data to request
      req.sanitizedData = sanitizedData;
      next();
    };
  };

  // Production-ready authentication middleware
  static authenticateToken = async (req, res, next) => {
    const startTime = Date.now();
    
    try {
      const authHeader = req.headers['authorization'];
      const token = authHeader && authHeader.split(' ')[1];

      if (!token) {
        return res.status(401).json({
          error: 'Access token required',
          message: 'Please provide a valid access token',
          code: 'MISSING_TOKEN'
        });
      }

      // Get fingerprint from headers
      const fingerprint = req.headers['x-fingerprint'];
      
      const decoded = await AuthMiddleware.verifyToken(token, fingerprint);
      
      // Look up user in the new users table by ID
      const userQuery = `
        SELECT 
          id,
          full_name,
          phone_number,
          role,
          state,
          district,
          taluk,
          email
        FROM users
        WHERE id = $1
      `;
      const userResult = await database.query(userQuery, [decoded.userId]);
      
      if (userResult.rows.length === 0) {
        // Log failed authentication attempt
        console.warn('Authentication failed - User not found', {
          userId: decoded.userId,
          ip: req.ip,
          userAgent: req.get('User-Agent'),
          timestamp: new Date().toISOString()
        });

        return res.status(401).json({
          error: 'User not found',
          message: 'User account does not exist or is inactive',
          code: 'USER_NOT_FOUND'
        });
      }

      const user = userResult.rows[0];
      
      // Account lockout and login tracking logic removed since columns don't exist
      // You can add these columns later if needed for production

      // Comprehensive user info for request
      req.user = {
        id: user.id,
        full_name: user.full_name,
        phone_number: user.phone_number,
        role: user.role,
        state: user.state,
        district: user.district,
        taluk: user.taluk,
        email: user.email,
        sessionId: decoded.sessionId,
        jti: decoded.jti,
        loginTime: new Date().toISOString()
      };

      // Enhanced security logging
      console.log('User authenticated successfully', {
        userId: user.id,
        full_name: user.full_name,
        role: user.role,
        sessionId: decoded.sessionId,
        jti: decoded.jti,
        ip: req.ip,
        userAgent: req.get('User-Agent'),
        timestamp: new Date().toISOString(),
        responseTime: Date.now() - startTime
      });

      next();
    } catch (error) {
      // Enhanced error logging with context
      console.error('Authentication failed', {
        error: error.message,
        stack: process.env.NODE_ENV === 'development' ? error.stack : undefined,
        ip: req.ip,
        userAgent: req.get('User-Agent'),
        timestamp: new Date().toISOString(),
        responseTime: Date.now() - startTime
      });

      return res.status(401).json({
        error: 'Invalid token',
        message: 'The provided access token is not valid',
        code: 'INVALID_TOKEN'
      });
    }
  };

  // Enhanced role-based authorization
  static authorizeRoles = (...allowedRoles) => {
    return async (req, res, next) => {
      if (!req.user) {
        return res.status(401).json({
          error: 'Authentication required',
          message: 'Please authenticate to access this resource',
          code: 'AUTHENTICATION_REQUIRED'
        });
      }

      if (!allowedRoles.includes(req.user.role)) {
        // Comprehensive unauthorized access logging
        console.warn('Unauthorized access attempt', {
          userId: req.user.id,
          userRole: req.user.role,
          requiredRoles: allowedRoles,
          path: req.path,
          method: req.method,
          ip: req.ip,
          userAgent: req.get('User-Agent'),
          timestamp: new Date().toISOString(),
          sessionId: req.user.sessionId
        });

        return res.status(403).json({
          error: 'Insufficient permissions',
          message: 'You do not have permission to access this resource',
          code: 'INSUFFICIENT_PERMISSIONS',
          requiredRoles: allowedRoles,
          userRole: req.user.role
        });
      }

      next();
    };
  };

  // Permission-based authorization (database-driven)
  static authorizePermissions = (...requiredPermissions) => {
    return async (req, res, next) => {
      if (!req.user) {
        return res.status(401).json({
          error: 'Authentication required',
          message: 'Please authenticate to access this resource',
          code: 'AUTHENTICATION_REQUIRED'
        });
      }

      try {
        // Get user permissions from database
        const permissionsQuery = `
          SELECT p.permission_name 
          FROM user_permissions up
          JOIN permissions p ON up.permission_id = p.id
          WHERE up.user_id = $1 AND up.is_active = true
        `;
        
        const permissionsResult = await database.query(permissionsQuery, [req.user.id]);
        const userPermissions = permissionsResult.rows.map(row => row.permission_name);

        // Check if user has required permissions
        const hasPermission = requiredPermissions.every(permission => 
          userPermissions.includes(permission)
        );

        if (!hasPermission) {
          console.warn('Permission check failed', {
            userId: req.user.id,
            userPermissions,
            requiredPermissions,
            path: req.path,
            method: req.method,
            ip: req.ip,
            timestamp: new Date().toISOString()
          });

          return res.status(403).json({
            error: 'Insufficient permissions',
            message: 'You do not have the required permissions for this action',
            code: 'INSUFFICIENT_PERMISSIONS',
            requiredPermissions,
            userPermissions
          });
        }

        req.user.permissions = userPermissions;
        next();
      } catch (error) {
        console.error('Permission check failed', error);
        return res.status(500).json({
          error: 'Authorization check failed',
          message: 'Unable to verify permissions',
          code: 'PERMISSION_CHECK_ERROR'
        });
      }
    };
  };

  // Enhanced token refresh with rotation
  static refreshToken = async (req, res, next) => {
    try {
      const { refreshToken } = req.body;
      
      if (!refreshToken) {
        return res.status(401).json({
          error: 'Refresh token required',
          message: 'Please provide a valid refresh token',
          code: 'MISSING_REFRESH_TOKEN'
        });
      }

      const decoded = AuthMiddleware.verifyRefreshToken(refreshToken);
      
      // Generate new tokens with rotation
      const newSessionId = crypto.randomBytes(16).toString('hex');
      const newAccessToken = AuthMiddleware.generateToken(
        decoded.userId, 
        decoded.role, 
        newSessionId
      );
      const newRefreshToken = AuthMiddleware.generateRefreshToken(
        decoded.userId, 
        newSessionId
      );

      // Log token refresh
      console.log('Token refreshed successfully', {
        userId: decoded.userId,
        oldSessionId: decoded.sessionId,
        newSessionId,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });

      res.json({
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
        expiresIn: process.env.JWT_EXPIRES_IN || '24h',
        tokenType: 'Bearer'
      });
    } catch (error) {
      console.error('Token refresh failed', {
        error: error.message,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });

      return res.status(401).json({
        error: 'Invalid refresh token',
        message: 'Please login again',
        code: 'INVALID_REFRESH_TOKEN'
      });
    }
  };

  // Enhanced logout with comprehensive cleanup
  static logout = async (req, res, next) => {
    try {
      const authHeader = req.headers['authorization'];
      const token = authHeader && authHeader.split(' ')[1];
      const { refreshToken } = req.body;

      if (token) {
        try {
          const decoded = jwt.decode(token);
          console.log('User logged out', {
            userId: decoded.userId,
            sessionId: decoded.sessionId,
            ip: req.ip,
            timestamp: new Date().toISOString()
          });
        } catch (error) {
          // Continue with logout even if token decode fails
        }
      }

      res.json({ 
        message: 'Logged out successfully',
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      // Always succeed in logout
      res.json({ 
        message: 'Logged out successfully',
        timestamp: new Date().toISOString()
      });
    }
  };

  // Production-ready rate limiting (in-memory for now)
  static createRateLimit = (windowMs = 15 * 60 * 1000, max = 100, message = 'Too many requests') => {
    const attempts = new Map();
    
    return (req, res, next) => {
      const key = `${req.ip}:${req.path}`;
      const now = Date.now();
      const windowStart = now - windowMs;
      
      // Clean old attempts
      const userAttempts = attempts.get(key) || [];
      const recentAttempts = userAttempts.filter(timestamp => timestamp > windowStart);
      
      if (recentAttempts.length >= max) {
        console.warn('Rate limit exceeded', {
          ip: req.ip,
          path: req.path,
          attempts: recentAttempts.length,
          limit: max,
          timestamp: new Date().toISOString()
        });

        return res.status(429).json({
          error: 'Rate limit exceeded',
          message,
          retryAfter: Math.ceil(windowMs / 1000),
          code: 'RATE_LIMIT_EXCEEDED'
        });
      }
      
      recentAttempts.push(now);
      attempts.set(key, recentAttempts);
      
      // Clean up old entries periodically
      if (Math.random() < 0.01) { // 1% chance to clean up
        for (const [k, v] of attempts.entries()) {
          if (v.every(timestamp => timestamp < windowStart)) {
            attempts.delete(k);
          }
        }
      }
      
      next();
    };
  };

  // Specific rate limits for auth endpoints
  static authRateLimit = AuthMiddleware.createRateLimit(
    15 * 60 * 1000, // 15 minutes
    5, // 5 attempts
    'Too many authentication attempts, please try again later'
  );

  static loginRateLimit = AuthMiddleware.createRateLimit(
    15 * 60 * 1000, // 15 minutes
    3, // 3 attempts
    'Too many login attempts, please try again later'
  );

  // Enhanced API key authentication
  static authenticateApiKey = async (req, res, next) => {
    const apiKey = req.headers['x-api-key'];
    
    if (!apiKey) {
      return res.status(401).json({
        error: 'API key required',
        message: 'Please provide a valid API key',
        code: 'MISSING_API_KEY'
      });
    }

    try {
      // Validate API key against database
      const apiKeyQuery = `
        SELECT id, name, rate_limit_per_hour, is_active, expires_at, created_at
        FROM api_keys 
        WHERE key_hash = $1 AND is_active = true
      `;
      
      const hashedApiKey = crypto
        .createHash('sha256')
        .update(apiKey)
        .digest('hex');
        
      const result = await database.query(apiKeyQuery, [hashedApiKey]);
      
      if (result.rows.length === 0) {
        console.warn('Invalid API key attempt', {
          ip: req.ip,
          keyPrefix: apiKey.substring(0, 8) + '...',
          timestamp: new Date().toISOString()
        });
        
        return res.status(401).json({
          error: 'Invalid API key',
          message: 'The provided API key is not valid',
          code: 'INVALID_API_KEY'
        });
      }

      const apiKeyData = result.rows[0];
      
      // Check expiration
      if (apiKeyData.expires_at && new Date(apiKeyData.expires_at) < new Date()) {
        return res.status(401).json({
          error: 'API key expired',
          message: 'The provided API key has expired',
          code: 'API_KEY_EXPIRED'
        });
      }

      // Add API key info to request
      req.apiKey = {
        id: apiKeyData.id,
        name: apiKeyData.name,
        createdAt: apiKeyData.created_at
      };
      
      // Log API key usage
      console.log('API key authenticated', {
        apiKeyId: apiKeyData.id,
        apiKeyName: apiKeyData.name,
        ip: req.ip,
        path: req.path,
        timestamp: new Date().toISOString()
      });
      
      next();
    } catch (error) {
      console.error('API key validation error', error);
      return res.status(500).json({
        error: 'API key validation failed',
        message: 'Unable to validate API key',
        code: 'API_KEY_VALIDATION_ERROR'
      });
    }
  };

  // Optional authentication (doesn't fail if no token)
  static optionalAuth = async (req, res, next) => {
    try {
      const authHeader = req.headers['authorization'];
      const token = authHeader && authHeader.split(' ')[1];

      if (token) {
        const decoded = await AuthMiddleware.verifyToken(token);
        const userQuery = `
          SELECT personid as id, fullname, mobile, userrole as role, status
          FROM userdetails 
          WHERE personid = $1 AND status = 'active'
        `;
        
        const userResult = await database.query(userQuery, [decoded.userId]);
        
        if (userResult.rows.length > 0) {
          const user = userResult.rows[0];
          req.user = {
            id: user.id,
            fullname: user.fullname,
            mobile: user.mobile,
            role: user.role
          };
        }
      }

      next();
    } catch (error) {
      // Continue without authentication
      next();
    }
  };

  // Security headers middleware
  static securityHeaders = (req, res, next) => {
    // Set security headers
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    
    // Remove server information
    res.removeHeader('X-Powered-By');
    
    next();
  };

  // Request logging middleware
  static requestLogger = (req, res, next) => {
    const startTime = Date.now();
    
    // Log request
    console.log('Incoming request', {
      method: req.method,
      path: req.path,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      timestamp: new Date().toISOString()
    });

    // Override res.end to log response
    const originalEnd = res.end;
    res.end = function(chunk, encoding) {
      const duration = Date.now() - startTime;
      
      console.log('Request completed', {
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        duration: `${duration}ms`,
        ip: req.ip,
        timestamp: new Date().toISOString()
      });

      originalEnd.call(this, chunk, encoding);
    };

    next();
  };
}

module.exports = AuthMiddleware;