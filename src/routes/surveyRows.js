const express = require('express');
const { body, param, query } = require('express-validator');
const surveyRowsController = require('../controllers/surveyRowsController');
const AuthMiddleware = require('../middleware/auth');
const { uploadBothImages } = require('../middleware/upload');

const router = express.Router();

// Custom validation middleware to handle form-data types
const validateFormData = (req, res, next) => {
    // Convert string values to appropriate types for form-data
    const convertValue = (value, fieldName) => {
        if (value === undefined || value === null || value === '') {
            return value;
        }

        // Remove leading/trailing spaces
        const trimmedValue = value.toString().trim();

        // Handle boolean fields
        const booleanFields = [
            'anyone_sick', 'advised_short_course', 'has_prescription', 'completed_course',
            'restarted_course', 'explained_importance', 'told_dangers', 'understands_consequence',
            'wants_health_info', 'taken_without_doctor', 'asked_for_strong_medicine', 'ever_turned_away'
        ];
        if (booleanFields.includes(fieldName)) {
            if (trimmedValue === 'true' || trimmedValue === '1') return true;
            if (trimmedValue === 'false' || trimmedValue === '0') return false;
            return trimmedValue; // Let express-validator handle the error
        }

        // Handle integer fields
        const integerFields = ['members_took_medicine_60d', 'age'];
        if (integerFields.includes(fieldName)) {
            const num = parseInt(trimmedValue);
            return isNaN(num) ? trimmedValue : num; // Let express-validator handle the error
        }

        // Handle array fields (JSON strings or comma-separated)
        const arrayFields = ['symptoms', 'long_term_conditions', 'antibiotic_names', 'info_sources', 'topics_sought', 'barriers'];
        if (arrayFields.includes(fieldName)) {
            try {
                if (trimmedValue.startsWith('[') && trimmedValue.endsWith(']')) {
                    return JSON.parse(trimmedValue);
                }
                // Handle comma-separated strings
                if (trimmedValue.includes(',')) {
                    return trimmedValue.split(',').map(item => item.trim()).filter(item => item.length > 0);
                }
                // Single item
                if (trimmedValue.length > 0) {
                    return [trimmedValue];
                }
                return []; // Empty array
            } catch (error) {
                return [trimmedValue]; // Return as single item array
            }
        }

        // Handle date fields
        if (fieldName === 'date_of_visit') {
            return trimmedValue;
        }

        // Return trimmed string for other fields
        return trimmedValue;
    };

    // Convert all body values
    for (const [key, value] of Object.entries(req.body)) {
        req.body[key] = convertValue(value, key);
    }

    next();
};



// Validation middleware for survey data submission
const validateSurveyData = [
    validateFormData,
    // Only required fields validation
    body('household_code').notEmpty().withMessage('Household code is required'),
    body('date_of_visit').notEmpty().withMessage('Date of visit is required')
];

// Validation for ID parameter
const validateId = [
    param('id').isInt().withMessage('ID must be an integer')
];

// Validation for household code parameter
const validateHouseholdCode = [
    param('household_code').notEmpty().withMessage('Household code is required')
];

// Validation for ASHA ID parameter
const validateAshaId = [
    param('asha_id').isInt().withMessage('ASHA ID must be an integer')
];

// Validation for query parameters
const validateQueryParams = [
    query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer'),
    query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100'),
    query('household_code').optional().isString().withMessage('Household code must be a string'),
    query('asha_id').optional().isInt().withMessage('ASHA ID must be an integer')
];

// Validation for symptom search
const validateSymptomSearch = [
    query('symptom').notEmpty().withMessage('Symptom parameter is required')
];

// Routes

// POST /api/v1/survey-rows - Submit survey data
router.post('/', AuthMiddleware.authenticateToken, uploadBothImages, validateSurveyData, surveyRowsController.submitSurveyData);

// GET /api/v1/survey-rows - Get all survey data with pagination and filters
router.get('/', AuthMiddleware.authenticateToken, validateQueryParams, surveyRowsController.getAllSurveyData);

// GET /api/v1/survey-rows/:id - Get survey data by ID
router.get('/:id', AuthMiddleware.authenticateToken, validateId, surveyRowsController.getSurveyDataById);

// GET /api/v1/survey-rows/household/:household_code/individuals - Get household individuals
router.get('/household/:household_code/individuals', AuthMiddleware.authenticateToken, validateHouseholdCode, surveyRowsController.getHouseholdIndividuals);

// GET /api/v1/survey-rows/household/:household_code/families - Get all families in household
router.get('/household/:household_code/families', AuthMiddleware.authenticateToken, validateHouseholdCode, surveyRowsController.getHouseholdFamilies);

// POST /api/v1/survey-rows/household/:household_code/family - Add new family to household
router.post('/household/:household_code/family', AuthMiddleware.authenticateToken, validateHouseholdCode, surveyRowsController.addFamilyToHousehold);

// POST /api/v1/survey-rows/household/:household_code/family/:family_code/individuals - Add individuals to existing family
router.post('/household/:household_code/family/:family_code/individuals', AuthMiddleware.authenticateToken, uploadBothImages, validateHouseholdCode, surveyRowsController.addIndividualsToFamily);

// GET /api/v1/survey-rows/household/:household_code/summary - Get household summary
router.get('/household/:household_code/summary', AuthMiddleware.authenticateToken, validateHouseholdCode, surveyRowsController.getHouseholdSummary);

// GET /api/v1/survey-rows/household/:household_code/antibiotic-users - Get antibiotic users in household
router.get('/household/:household_code/antibiotic-users', AuthMiddleware.authenticateToken, validateHouseholdCode, surveyRowsController.getAntibioticUsers);

// GET /api/v1/survey-rows/search/symptoms - Search by symptoms
router.get('/search/symptoms', AuthMiddleware.authenticateToken, validateSymptomSearch, surveyRowsController.searchBySymptoms);

// GET /api/v1/survey-rows/asha/:asha_id/summary - Get ASHA worker summary
router.get('/asha/:asha_id/summary', AuthMiddleware.authenticateToken, validateAshaId, surveyRowsController.getAshaWorkerSummary);

// GET /api/v1/survey-rows/statistics/antibiotics - Get antibiotic statistics
router.get('/statistics/antibiotics', AuthMiddleware.authenticateToken, surveyRowsController.getAntibioticStatistics);

// GET /api/v1/survey-rows/statistics/age-groups - Get age group analysis
router.get('/statistics/age-groups', AuthMiddleware.authenticateToken, surveyRowsController.getAgeGroupAnalysis);

// PUT /api/v1/survey-rows/:id - Update survey data
router.put('/:id', AuthMiddleware.authenticateToken, uploadBothImages, validateId, validateSurveyData, surveyRowsController.updateSurveyData);

// DELETE /api/v1/survey-rows/:id - Delete survey data
router.delete('/:id', AuthMiddleware.authenticateToken, validateId, surveyRowsController.deleteSurveyData);

// GET /api/v1/survey-rows/:id/prescription-image - Get prescription image
router.get('/:id/prescription-image', AuthMiddleware.authenticateToken, validateId, surveyRowsController.getPrescriptionImage);

// GET /api/v1/survey-rows/:id/self-medicine-image - Get self medicine image
router.get('/:id/self-medicine-image', AuthMiddleware.authenticateToken, validateId, surveyRowsController.getSelfMedicineImage);

module.exports = router;
