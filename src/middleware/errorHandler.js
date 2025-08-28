const logger = require('../utils/logger');

class ErrorHandler {
  // Custom error classes
  static ValidationError = class ValidationError extends Error {
    constructor(message, details = []) {
      super(message);
      this.name = 'ValidationError';
      this.status = 400;
      this.details = details;
    }
  };

  static AuthenticationError = class AuthenticationError extends Error {
    constructor(message = 'Authentication failed') {
      super(message);
      this.name = 'AuthenticationError';
      this.status = 401;
    }
  };

  static AuthorizationError = class AuthorizationError extends Error {
    constructor(message = 'Insufficient permissions') {
      super(message);
      this.name = 'AuthorizationError';
      this.status = 403;
    }
  };

  static NotFoundError = class NotFoundError extends Error {
    constructor(resource = 'Resource') {
      super(`${resource} not found`);
      this.name = 'NotFoundError';
      this.status = 404;
    }
  };

  static ConflictError = class ConflictError extends Error {
    constructor(message = 'Resource conflict') {
      super(message);
      this.name = 'ConflictError';
      this.status = 409;
    }
  };

  static RateLimitError = class RateLimitError extends Error {
    constructor(message = 'Rate limit exceeded') {
      super(message);
      this.name = 'RateLimitError';
      this.status = 429;
    }
  };

  // Database error handler
  static handleDatabaseError(error) {
    logger.error('Database error:', error);

    // PostgreSQL specific error codes
    switch (error.code) {
      case '23505': // unique_violation
        return new ErrorHandler.ConflictError('Resource already exists');
      
      case '23503': // foreign_key_violation
        return new ErrorHandler.ValidationError('Referenced resource does not exist');
      
      case '23502': // not_null_violation
        return new ErrorHandler.ValidationError('Required field is missing');
      
      case '22P02': // invalid_text_representation
        return new ErrorHandler.ValidationError('Invalid data format');
      
      case '42P01': // undefined_table
        return new ErrorHandler.NotFoundError('Database table not found');
      
      case '28P01': // invalid_password
        return new ErrorHandler.AuthenticationError('Database authentication failed');
      
      case '3D000': // invalid_catalog_name
        return new ErrorHandler.NotFoundError('Database not found');
      
      default:
        return new Error('Database operation failed');
    }
  }

  // JWT error handler
  static handleJWTError(error) {
    logger.error('JWT error:', error);

    switch (error.name) {
      case 'TokenExpiredError':
        return new ErrorHandler.AuthenticationError('Token has expired');
      
      case 'JsonWebTokenError':
        return new ErrorHandler.AuthenticationError('Invalid token');
      
      case 'NotBeforeError':
        return new ErrorHandler.AuthenticationError('Token not active');
      
      default:
        return new ErrorHandler.AuthenticationError('Token validation failed');
    }
  }

  // Validation error handler
  static handleValidationError(error) {
    logger.error('Validation error:', error);

    if (error.name === 'ValidationError') {
      return new ErrorHandler.ValidationError(
        'Validation failed',
        error.errors || []
      );
    }

    return new ErrorHandler.ValidationError('Invalid input data');
  }

  // Rate limit error handler
  static handleRateLimitError(error) {
    logger.error('Rate limit error:', error);
    return new ErrorHandler.RateLimitError('Too many requests');
  }

  // Main error handler middleware
  static errorHandler = (error, req, res, next) => {
    const responseTime = req.startTime ? Date.now() - req.startTime : 0;
    
    // Log the error
    logger.logError(error, {
      url: req.originalUrl,
      method: req.method,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      responseTime: `${responseTime}ms`,
      userId: req.user?.id || 'anonymous'
    });

    // Determine error type and status
    let status = 500;
    let message = 'Internal server error';
    let details = null;

    // Handle specific error types
    if (error.status) {
      status = error.status;
      message = error.message;
    } else if (error.name === 'ValidationError') {
      status = 400;
      message = error.message;
      details = error.details;
    } else if (error.name === 'AuthenticationError') {
      status = 401;
      message = error.message;
    } else if (error.name === 'AuthorizationError') {
      status = 403;
      message = error.message;
    } else if (error.name === 'NotFoundError') {
      status = 404;
      message = error.message;
    } else if (error.name === 'ConflictError') {
      status = 409;
      message = error.message;
    } else if (error.name === 'RateLimitError') {
      status = 429;
      message = error.message;
    } else if (error.code) {
      // Database errors
      const dbError = ErrorHandler.handleDatabaseError(error);
      status = dbError.status || 500;
      message = dbError.message;
    } else if (error.name === 'JsonWebTokenError' || 
               error.name === 'TokenExpiredError' || 
               error.name === 'NotBeforeError') {
      // JWT errors
      const jwtError = ErrorHandler.handleJWTError(error);
      status = jwtError.status || 401;
      message = jwtError.message;
    }

    // Don't leak error details in production
    const isDevelopment = process.env.NODE_ENV === 'development';
    
    const errorResponse = {
      error: true,
      message,
      timestamp: new Date().toISOString(),
      path: req.originalUrl,
      method: req.method,
      ...(isDevelopment && { stack: error.stack }),
      ...(details && { details })
    };

    // Add rate limit headers if applicable
    if (status === 429) {
      const retryAfter = Math.ceil((error.resetTime - Date.now()) / 1000);
      if (retryAfter > 0) {
        res.setHeader('Retry-After', retryAfter);
      }
    }

    res.status(status).json(errorResponse);
  };

  // 404 handler
  static notFoundHandler = (req, res, next) => {
    const error = new ErrorHandler.NotFoundError('Route');
    error.path = req.originalUrl;
    error.method = req.method;
    next(error);
  };

  // Async error wrapper
  static asyncHandler = (fn) => {
    return (req, res, next) => {
      Promise.resolve(fn(req, res, next)).catch(next);
    };
  };

  // Validation error formatter
  static formatValidationErrors(errors) {
    return errors.map(error => ({
      field: error.param,
      message: error.msg,
      value: error.value
    }));
  }
}

module.exports = ErrorHandler; 