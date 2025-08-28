const express = require('express');
const router = express.Router();
const AuthController = require('../controllers/authController');
const AuthMiddleware = require('../middleware/auth');
const phoneValidation = require('../middleware/phoneValidation');
const database = require('../config/database');
const logger = require('../utils/logger');

// OTP Routes
router.post('/send-otp', phoneValidation.middleware(), AuthController.sendOTP);
router.post('/verify-otp', phoneValidation.middleware(), AuthController.verifyOTP);
router.post('/login-with-otp', phoneValidation.middleware(), AuthController.loginWithOTP);

// Check if user exists (without registering)
router.post('/check-user', AuthController.checkUserExists);

// Check if user exists and register if needed
router.post('/register-user', AuthController.checkAndRegisterUser);

// Get user by Firebase UID
router.get('/user/:firebaseUid', AuthController.getUserByFirebaseUid);

// Protected Routes for Testing Auth Middleware
router.get('/profile', AuthMiddleware.authenticateToken, (req, res) => {
  res.json({
    message: 'Protected profile data',
    user: req.user,
    timestamp: new Date().toISOString()
  });
});

// Enhanced profile with form statistics
router.get('/profile/stats', AuthMiddleware.authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    
    // Get user profile with detailed form statistics
    const profileQuery = `
      SELECT 
        u.id, u.full_name, u.phone_number, u.role, u.state, u.district, u.taluk,
        u.forms_filled_count, u.created_at, u.updated_at,
        COUNT(sr.id) as total_surveys,
        COUNT(DISTINCT sr.household_code) as households_covered,
        MAX(sr.created_at) as last_submission,
        MIN(sr.created_at) as first_submission
      FROM users u
      LEFT JOIN survey_rows sr ON u.id = sr.asha_id
      WHERE u.id = $1
      GROUP BY u.id, u.full_name, u.phone_number, u.role, u.state, u.district, u.taluk,
               u.forms_filled_count, u.created_at, u.updated_at
    `;
    
    const result = await database.query(profileQuery, [userId]);
    const profile = result.rows[0];
    
    if (!profile) {
      return res.status(404).json({
        success: false,
        message: 'User profile not found'
      });
    }
    
    res.json({
      success: true,
      message: 'Profile statistics retrieved successfully',
      profile: {
        id: profile.id,
        full_name: profile.full_name,
        phone_number: profile.phone_number,
        role: profile.role,
        location: {
          state: profile.state,
          district: profile.district,
          taluk: profile.taluk
        },
        statistics: {
          forms_filled_count: profile.forms_filled_count || 0,
          total_surveys: parseInt(profile.total_surveys) || 0,
          households_covered: parseInt(profile.households_covered) || 0,
          last_submission: profile.last_submission,
          first_submission: profile.first_submission
        },
        account: {
          created_at: profile.created_at,
          updated_at: profile.updated_at
        }
      }
    });
  } catch (error) {
    logger.error('Error fetching profile stats:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching profile statistics',
      error: error.message
    });
  }
});

// Production-level profile forms with hierarchical data
router.get('/profile/forms', AuthMiddleware.authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { page = 1, limit = 10, sort = 'latest' } = req.query;
    
    // Validate pagination parameters
    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
    const offset = (pageNum - 1) * limitNum;
    
    // Build sorting clause
    const sortClause = sort === 'oldest' 
      ? 'ORDER BY first_survey ASC' 
      : 'ORDER BY last_survey DESC';
    
    // Get households with detailed statistics
    const householdsQuery = `
      WITH household_stats AS (
        SELECT 
          household_code,
          COUNT(*) as total_individuals,
          COUNT(DISTINCT family_code) as total_families,
          MIN(created_at) as first_survey,
          MAX(created_at) as last_survey,
          MAX(updated_at) as last_updated
        FROM survey_rows 
        WHERE asha_id = $1
        GROUP BY household_code
      )
      SELECT 
        hs.*,
        ROW_NUMBER() OVER (${sortClause}) as row_num
      FROM household_stats hs
      ${sortClause}
      LIMIT $2 OFFSET $3
    `;
    
    // Get total count for pagination
    const countQuery = `
      SELECT COUNT(DISTINCT household_code) as total
      FROM survey_rows 
      WHERE asha_id = $1
    `;
    
    // Execute queries in parallel
    const [householdsResult, countResult] = await Promise.all([
      database.query(householdsQuery, [userId, limitNum, offset]),
      database.query(countQuery, [userId])
    ]);
    
    const households = householdsResult.rows;
    const total = parseInt(countResult.rows[0].total);
    
    // Get family details for each household
    const householdsWithFamilies = await Promise.all(
      households.map(async (household) => {
        const familiesQuery = `
          SELECT 
            family_code,
            COUNT(*) as individual_count,
            MIN(created_at) as first_added,
            MAX(created_at) as last_added
          FROM survey_rows 
          WHERE household_code = $1 AND asha_id = $2
          GROUP BY family_code
          ORDER BY family_code
        `;
        
        const familiesResult = await database.query(familiesQuery, [household.household_code, userId]);
        
        return {
          ...household,
          families: familiesResult.rows.map(family => ({
            family_code: family.family_code,
            individual_count: parseInt(family.individual_count),
            first_added: family.first_added,
            last_added: family.last_added
          }))
        };
      })
    );
    
    res.json({
      success: true,
      message: 'Profile forms retrieved successfully',
      data: {
        households: householdsWithFamilies,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          pages: Math.ceil(total / limitNum),
          hasNext: pageNum * limitNum < total,
          hasPrev: pageNum > 1
        },
        summary: {
          total_households: total,
          total_families: householdsWithFamilies.reduce((sum, h) => sum + h.total_families, 0),
          total_individuals: householdsWithFamilies.reduce((sum, h) => sum + h.total_individuals, 0)
        }
      }
    });
    
  } catch (error) {
    logger.error('Error fetching profile forms:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching profile forms',
      error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
    });
  }
});

// Admin dashboard (requires admin role)
router.get('/admin/dashboard', 
  AuthMiddleware.authenticateToken, 
  AuthMiddleware.authorizeRoles('admin', 'supervisor'),
  (req, res) => {
    res.json({
      message: 'Admin dashboard data',
      user: req.user,
      timestamp: new Date().toISOString()
    });
  }
);

// Token refresh route
router.post('/refresh', AuthMiddleware.refreshToken);

// Logout route
router.post('/logout', AuthMiddleware.authenticateToken, AuthMiddleware.logout);

// Register user into users table
router.post('/register', AuthController.registerUser);

// Test rate limiting route
router.post('/test-rate-limit', 
  AuthMiddleware.authRateLimit,
  (req, res) => {
    res.json({
      message: 'Rate limit test successful',
      timestamp: new Date().toISOString()
    });
  }
);

// Health check route
router.get('/health', (req, res) => {
  res.json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    service: 'AMR Sense Auth API',
    version: process.env.npm_package_version || '1.0.0'
  });
});

module.exports = router; 