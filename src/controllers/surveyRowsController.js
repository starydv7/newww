const { body, validationResult } = require('express-validator');
const database = require('../config/database');
const logger = require('../utils/logger');
const fs = require('fs').promises; // Use promises version
const path = require('path');
const { v4: uuidv4 } = require('uuid');

// Constants
const CONSTANTS = {
    DEFAULT_PAGE_SIZE: 10,
    MAX_PAGE_SIZE: 100,
    ALLOWED_FILE_TYPES: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'],
    MAX_FILE_SIZE: 5 * 1024 * 1024, // 5MB
    CACHE_TTL: 300 // 5 minutes
};

// Error classes
class ValidationError extends Error {
    constructor(message, errors = []) {
        super(message);
        this.name = 'ValidationError';
        this.statusCode = 400;
        this.errors = errors;
    }
}

class NotFoundError extends Error {
    constructor(message = 'Resource not found') {
        super(message);
        this.name = 'NotFoundError';
        this.statusCode = 404;
    }
}

// Utility functions
const buildWhereClause = (filters) => {
    const conditions = [];
    const values = [];
    let paramIndex = 1;

    Object.entries(filters).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
            conditions.push(`${key} = $${paramIndex}`);
            values.push(value);
            paramIndex++;
        }
    });

    return {
        whereClause: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
        values,
        nextParamIndex: paramIndex
    };
};

const validatePagination = (page, limit) => {
    const validPage = Math.max(1, parseInt(page) || 1);
    const validLimit = Math.min(
        CONSTANTS.MAX_PAGE_SIZE,
        Math.max(1, parseInt(limit) || CONSTANTS.DEFAULT_PAGE_SIZE)
    );
    const offset = (validPage - 1) * validLimit;
    
    return { page: validPage, limit: validLimit, offset };
};

const validateFileUpload = (file) => {
    if (!file) return null;

    if (!CONSTANTS.ALLOWED_FILE_TYPES.includes(file.mimetype)) {
        throw new ValidationError(`Invalid file type: ${file.mimetype}`);
    }

    if (file.size > CONSTANTS.MAX_FILE_SIZE) {
        throw new ValidationError(`File too large: ${file.size} bytes`);
    }

    return true;
};

// File handling utilities
const processFileUpload = async (file) => {
    if (!file) return null;

    validateFileUpload(file);

    try {
        const fileBuffer = await fs.readFile(file.path);
        
        // Clean up temporary file
        await fs.unlink(file.path).catch(err => 
            logger.warn(`Failed to delete temp file: ${file.path}`, err)
        );

        return {
            data: fileBuffer,
            mimetype: file.mimetype,
            size: file.size,
            originalName: file.originalname
        };
    } catch (error) {
        logger.error('Error processing file upload:', error);
        throw new Error('Failed to process file upload');
    }
};

// Database query builders
const buildSurveyInsertQuery = () => {
    const columns = [
        'asha_id', 'household_code', 'family_code', 'individual_code', 'individual_full_name',
        'date_of_visit', 'state', 'district', 'taluk', 'village_town', 'nearest_health_facility',
        'anyone_sick', 'members_took_medicine_60d', 'age', 'gender', 'occupation', 'symptoms',
        'long_term_conditions', 'advised_short_course', 'antibiotic_names', 'antibiotic_source',
        'has_prescription', 'prescription_image_data', 'prescription_image_mimetype',
        'prescription_image_size', 'prescription_image_original_name',
        'self_medicine_image_data', 'self_medicine_image_mimetype', 'self_medicine_image_size',
        'self_medicine_image_original_name', 'completed_course', 'stop_reason', 'stop_reason_other',
        'restarted_course', 'explained_importance', 'told_dangers', 'understands_consequence',
        'side_effect_action', 'side_effect_action_other', 'wants_health_info',
        'first_place_sought_treatment', 'first_place_sought_treatment_other',
        'taken_without_doctor', 'asked_for_strong_medicine', 'frequency_self_antibiotic_use',
        'decision_factor', 'unused_medicine_disposal', 'unused_medicine_disposal_other',
        'info_sources', 'topics_sought', 'pharmacy_travel_time', 'ever_turned_away',
        'reason_turned_away', 'reason_turned_away_other', 'barriers'
    ];

    const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
    
    return {
        query: `
            INSERT INTO survey_rows (${columns.join(', ')}) 
            VALUES (${placeholders}) 
            RETURNING id, household_code, individual_code, created_at
        `,
        columns
    };
};

// Main controller functions
const submitSurveyData = async (req, res) => {
    const client = await database.getClient();
    
    try {
        await client.query('BEGIN');

        // Validate input
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            throw new ValidationError('Validation errors', errors.array());
        }

        // Get authenticated user information
        const authenticatedUser = req.user;
        if (!authenticatedUser) {
            throw new ValidationError('User authentication required');
        }

        // Process file uploads asynchronously
        const [prescriptionImage, selfMedicineImage] = await Promise.all([
            req.files?.prescription_image?.[0] ? processFileUpload(req.files.prescription_image[0]) : null,
            req.files?.self_medicine_image?.[0] ? processFileUpload(req.files.self_medicine_image[0]) : null
        ]);

        // Build query and values
        const { query, columns } = buildSurveyInsertQuery();
        const values = columns.map(column => {
            switch (column) {
                case 'asha_id':
                    return authenticatedUser.id; // Use authenticated user's ID
                case 'prescription_image_data':
                    return prescriptionImage?.data || null;
                case 'prescription_image_mimetype':
                    return prescriptionImage?.mimetype || null;
                case 'prescription_image_size':
                    return prescriptionImage?.size || null;
                case 'prescription_image_original_name':
                    return prescriptionImage?.originalName || null;
                case 'self_medicine_image_data':
                    return selfMedicineImage?.data || null;
                case 'self_medicine_image_mimetype':
                    return selfMedicineImage?.mimetype || null;
                case 'self_medicine_image_size':
                    return selfMedicineImage?.size || null;
                case 'self_medicine_image_original_name':
                    return selfMedicineImage?.originalName || null;
                default:
                    return req.body[column];
            }
        });

        const result = await client.query(query, values);
        await client.query('COMMIT');

        logger.info(`Survey data submitted successfully for household: ${req.body.household_code}`, {
            surveyId: result.rows[0].id,
            householdCode: req.body.household_code,
            ashaId: authenticatedUser.id,
            ashaName: authenticatedUser.full_name
        });

        // Get updated user count after trigger execution
        const userCountQuery = `
            SELECT forms_filled_count, full_name 
            FROM users 
            WHERE id = $1
        `;
        const userResult = await database.query(userCountQuery, [authenticatedUser.id]);
        const userData = userResult.rows[0];

        res.status(201).json({
            success: true,
            message: 'Survey data submitted successfully',
            data: {
                ...result.rows[0],
                asha_name: authenticatedUser.full_name,
                asha_phone: authenticatedUser.phone_number
            },
            user_stats: {
                forms_filled_count: userData.forms_filled_count || 0
            }
        });

    } catch (error) {
        await client.query('ROLLBACK');
        
        if (error instanceof ValidationError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message,
                errors: error.errors
            });
        }

        logger.error('Error submitting survey data:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to submit survey data'
        });
    } finally {
        client.release();
    }
};

const getAllSurveyData = async (req, res) => {
    try {
        const { household_code, asha_id } = req.query;
        const { page, limit, offset } = validatePagination(req.query.page, req.query.limit);

        // Build base query without image data for list view
        const filters = { household_code, asha_id };
        const { whereClause, values, nextParamIndex } = buildWhereClause(filters);

        // Query with ALL fields for complete dashboard data
        const dataQuery = `
            SELECT id, asha_id, household_code, family_code, individual_code, 
                   individual_full_name, date_of_visit, state, district, taluk,
                   village_town, nearest_health_facility, anyone_sick,
                   members_took_medicine_60d, age, gender, occupation,
                   COALESCE(symptoms::text, '') as symptoms,
                   COALESCE(long_term_conditions::text, '') as long_term_conditions,
                   advised_short_course, COALESCE(antibiotic_names::text, '') as antibiotic_names,
                   antibiotic_source, has_prescription, completed_course,
                   stop_reason, stop_reason_other, restarted_course,
                   explained_importance, told_dangers, understands_consequence,
                   side_effect_action, side_effect_action_other, wants_health_info,
                   first_place_sought_treatment, first_place_sought_treatment_other,
                   taken_without_doctor, asked_for_strong_medicine,
                   frequency_self_antibiotic_use, decision_factor,
                   unused_medicine_disposal, unused_medicine_disposal_other,
                   COALESCE(info_sources::text, '') as info_sources,
                   COALESCE(topics_sought::text, '') as topics_sought,
                   pharmacy_travel_time, ever_turned_away,
                   reason_turned_away, reason_turned_away_other,
                   COALESCE(barriers::text, '') as barriers,
                   created_at, updated_at
            FROM survey_rows 
            ${whereClause}
            ORDER BY created_at DESC 
            LIMIT $${nextParamIndex} OFFSET $${nextParamIndex + 1}
        `;

        const countQuery = `
            SELECT COUNT(*) as total 
            FROM survey_rows 
            ${whereClause}
        `;

        // Execute queries in parallel
        const [dataResult, countResult] = await Promise.all([
            database.query(dataQuery, [...values, limit, offset]),
            database.query(countQuery, values)
        ]);

        const total = parseInt(countResult.rows[0].total);

        res.json({
            success: true,
            data: dataResult.rows,
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit),
                hasNext: page * limit < total,
                hasPrev: page > 1
            }
        });

    } catch (error) {
        logger.error('Error fetching survey data:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch survey data'
        });
    }
};

// Optimized getSurveyDataById with optional image inclusion
const getSurveyDataById = async (req, res) => {
    try {
        const { id } = req.params;
        const { includeImages = 'false' } = req.query;

        // Base query
        let query = 'SELECT * FROM survey_rows WHERE id = $1';
        
        // Exclude image data unless specifically requested
        if (includeImages !== 'true') {
            query = `
                SELECT id, asha_id, household_code, family_code, individual_code,
                       individual_full_name, date_of_visit, state, district, taluk,
                       village_town, nearest_health_facility, anyone_sick,
                       members_took_medicine_60d, age, gender, occupation, symptoms,
                       long_term_conditions, advised_short_course, antibiotic_names,
                       antibiotic_source, has_prescription, completed_course,
                       stop_reason, stop_reason_other, restarted_course,
                       explained_importance, told_dangers, understands_consequence,
                       side_effect_action, side_effect_action_other, wants_health_info,
                       first_place_sought_treatment, first_place_sought_treatment_other,
                       taken_without_doctor, asked_for_strong_medicine,
                       frequency_self_antibiotic_use, decision_factor,
                       unused_medicine_disposal, unused_medicine_disposal_other,
                       info_sources, topics_sought, pharmacy_travel_time,
                       ever_turned_away, reason_turned_away, reason_turned_away_other,
                       barriers, created_at, updated_at
                FROM survey_rows WHERE id = $1
            `;
        }

        const result = await database.query(query, [id]);

        if (result.rows.length === 0) {
            throw new NotFoundError('Survey data not found');
        }

        res.json({
            success: true,
            data: result.rows[0]
        });

    } catch (error) {
        if (error instanceof NotFoundError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        logger.error('Error fetching survey data by ID:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch survey data'
        });
    }
};

// Get all families in a household
const getHouseholdFamilies = async (req, res) => {
    try {
        const { household_code } = req.params;
        
        const query = `
            SELECT DISTINCT family_code, individual_code, individual_full_name, age, gender, occupation
            FROM survey_rows 
            WHERE household_code = $1 
            ORDER BY family_code, individual_code
        `;
        
        const result = await database.query(query, [household_code]);
        
        if (result.rows.length === 0) {
            throw new NotFoundError('Household not found');
        }
        
        // Group by family
        const families = {};
        result.rows.forEach(row => {
            if (!families[row.family_code]) {
                families[row.family_code] = [];
            }
            families[row.family_code].push({
                individual_code: row.individual_code,
                individual_full_name: row.individual_full_name,
                age: row.age,
                gender: row.gender,
                occupation: row.occupation
            });
        });
        
        
        res.json({
            success: true,
            message: 'Household families retrieved successfully',
            data: {
                household_code,
                families,
                total_families: Object.keys(families).length,
                total_individuals: result.rows.length
            }
        });
        
    } catch (error) {
        if (error instanceof NotFoundError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        logger.error('Error getting household families:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error.message
        });
    }
};

// Add new family to existing household
const addFamilyToHousehold = async (req, res) => {
    const client = await database.getClient();
    
    try {
        await client.query('BEGIN');
        
        const { household_code } = req.params;
        const { family_name, individuals = [] } = req.body;
        
        // Debug logging
        logger.info('Received request body:', {
            family_name,
            individuals,
            individualsType: typeof individuals,
            isArray: Array.isArray(individuals),
            bodyKeys: Object.keys(req.body)
        });
        
        // Get authenticated user information
        const authenticatedUser = req.user;
        if (!authenticatedUser) {
            throw new ValidationError('User authentication required');
        }
        
        // Validate input
        if (!family_name || typeof family_name !== 'string' || family_name.trim().length === 0) {
            throw new ValidationError('Valid family_name is required');
        }
        
        // Handle individuals - make it more flexible
        let individualsArray = [];
        if (individuals) {
            if (Array.isArray(individuals)) {
                individualsArray = individuals;
            } else if (typeof individuals === 'string') {
                try {
                    // Try to parse as JSON
                    const parsed = JSON.parse(individuals);
                    if (Array.isArray(parsed)) {
                        individualsArray = parsed;
                    } else {
                        throw new ValidationError('Individuals must be an array');
                    }
                } catch (e) {
                    // If JSON parsing fails, try to handle as comma-separated string
                    if (individuals.includes(',')) {
                        individualsArray = individuals.split(',').map(name => ({
                            full_name: name.trim(),
                            age: null,
                            gender: null
                        }));
                    } else {
                        // Single individual
                        individualsArray = [{
                            full_name: individuals.trim(),
                            age: null,
                            gender: null
                        }];
                    }
                }
            } else {
                throw new ValidationError('Individuals must be an array or string');
            }
        }
        
        // Check if household exists
        const householdCheck = await client.query(
            'SELECT COUNT(*) as count FROM survey_rows WHERE household_code = $1 AND asha_id = $2',
            [household_code, authenticatedUser.id]
        );
        
        if (parseInt(householdCheck.rows[0].count) === 0) {
            throw new NotFoundError('Household not found or access denied');
        }
        
        // Auto-generate next family code
        const familyCodesResult = await client.query(
            'SELECT family_code FROM survey_rows WHERE household_code = $1 GROUP BY family_code ORDER BY family_code',
            [household_code]
        );
        const existingCodes = familyCodesResult.rows.map(row => row.family_code);
        
        let familyCode = 'F001';
        if (existingCodes.length > 0) {
            const lastCode = existingCodes[existingCodes.length - 1];
            const lastNumber = parseInt(lastCode.substring(1));
            familyCode = `F${String(lastNumber + 1).padStart(3, '0')}`;
        }
        
        const insertedRecords = [];
        
        // If no individuals provided, create a placeholder
        const individualsToAdd = individualsArray.length > 0 ? individualsArray : [{
            full_name: family_name,
            age: null,
            gender: null
        }];
        
        // Insert each individual
        for (let i = 0; i < individualsToAdd.length; i++) {
            const individual = individualsToAdd[i];
            
            // Validate individual data
            if (!individual.full_name || typeof individual.full_name !== 'string') {
                throw new ValidationError(`Individual ${i + 1}: Valid full_name is required`);
            }
            
            // Auto-generate individual code for this family
            const individualCodesResult = await client.query(
                'SELECT individual_code FROM survey_rows WHERE household_code = $1 AND family_code = $2 ORDER BY individual_code',
                [household_code, familyCode]
            );
            const existingIndividualCodes = individualCodesResult.rows.map(row => row.individual_code);
            
            let individualCode = 'I001';
            if (existingIndividualCodes.length > 0) {
                const lastCode = existingIndividualCodes[existingIndividualCodes.length - 1];
                // Handle different individual code formats
                if (lastCode && lastCode.startsWith('I')) {
                    const lastNumber = parseInt(lastCode.substring(1));
                    if (!isNaN(lastNumber)) {
                        individualCode = `I${String(lastNumber + 1).padStart(3, '0')}`;
                    } else {
                        // Fallback if parsing fails
                        individualCode = `I${String(existingIndividualCodes.length + 1).padStart(3, '0')}`;
                    }
                } else {
                    // Fallback for non-standard codes
                    individualCode = `I${String(existingIndividualCodes.length + 1).padStart(3, '0')}`;
                }
            }
            
                    // Get household location data to auto-fill
        const householdDataQuery = `
            SELECT state, district, taluk, village_town, nearest_health_facility
            FROM survey_rows 
            WHERE household_code = $1 AND asha_id = $2 
            LIMIT 1
        `;
        const householdDataResult = await client.query(householdDataQuery, [household_code, authenticatedUser.id]);
        const householdData = householdDataResult.rows[0] || {};
        
        // Build query and values using the same structure as submitSurveyData
        const { query, columns } = buildSurveyInsertQuery();
        const values = columns.map(column => {
            switch (column) {
                case 'asha_id':
                    return authenticatedUser.id;
                case 'household_code':
                    return household_code;
                case 'family_code':
                    return familyCode;
                case 'individual_code':
                    return individualCode;
                case 'individual_full_name':
                    return individual.full_name;
                case 'date_of_visit':
                    return new Date().toISOString().split('T')[0];
                case 'state':
                    return householdData.state || null;
                case 'district':
                    return householdData.district || null;
                case 'taluk':
                    return householdData.taluk || null;
                case 'village_town':
                    return householdData.village_town || null;
                case 'nearest_health_facility':
                    return householdData.nearest_health_facility || null;
                case 'prescription_image_data':
                case 'prescription_image_mimetype':
                case 'prescription_image_size':
                case 'prescription_image_original_name':
                case 'self_medicine_image_data':
                case 'self_medicine_image_mimetype':
                case 'self_medicine_image_size':
                case 'self_medicine_image_original_name':
                    return null; // No images for family addition
                default:
                    return individual[column] || null;
            }
        });

        const insertResult = await client.query(query, values);
            
            insertedRecords.push(insertResult.rows[0]);
        }
        
        await client.query('COMMIT');
        
        logger.info(`Family added to household successfully`, {
            householdCode: household_code,
            familyCode,
            ashaId: authenticatedUser.id,
            ashaName: authenticatedUser.full_name,
            individualsAdded: insertedRecords.length
        });
        
        res.status(201).json({
            success: true,
            message: 'Family added to household successfully',
            data: {
                household_code,
                family_code: familyCode,
                family_name,
                individuals_added: insertedRecords.length,
                individuals: insertedRecords.map(record => ({
                    individual_code: record.individual_code,
                    full_name: record.individual_full_name,
                    age: record.age,
                    gender: record.gender,
                    created_at: record.created_at
                })),
                asha_info: {
                    asha_id: authenticatedUser.id,
                    asha_name: authenticatedUser.full_name,
                    asha_phone: authenticatedUser.phone_number
                }
            }
        });
        
    } catch (error) {
        await client.query('ROLLBACK');
        
        if (error instanceof ValidationError || error instanceof NotFoundError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        logger.error('Error adding family to household:', error);
        res.status(500).json({
            success: false,
            message: 'Error adding family to household',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    } finally {
        client.release();
    }
};

// Get household summary with family count
const getHouseholdSummary = async (req, res) => {
    try {
        const { household_code } = req.params;
        
        const query = `
            SELECT 
                household_code,
                COUNT(DISTINCT family_code) as total_families,
                COUNT(*) as total_individuals,
                COUNT(DISTINCT individual_code) as unique_individuals,
                MIN(created_at) as first_survey_date,
                MAX(created_at) as last_survey_date,
                COUNT(CASE WHEN anyone_sick = true THEN 1 END) as sick_individuals,
                COUNT(CASE WHEN has_prescription = true THEN 1 END) as with_prescriptions
            FROM survey_rows 
            WHERE household_code = $1 
            GROUP BY household_code
        `;
        
        const result = await database.query(query, [household_code]);
        
        if (result.rows.length === 0) {
            throw new NotFoundError('Household not found');
        }
        
        res.json({
            success: true,
            message: 'Household summary retrieved successfully',
            data: result.rows[0]
        });
        
    } catch (error) {
        if (error instanceof NotFoundError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        logger.error('Error getting household summary:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error.message
        });
    }
};

// Optimized analytics functions with caching potential
const getAntibioticStatistics = async (req, res) => {
    try {
        // This query could benefit from materialized views or caching
        const query = `
            WITH antibiotic_stats AS (
                SELECT 
                    COUNT(*) as total_surveys,
                    SUM(CASE WHEN antibiotic_names IS NOT NULL AND array_length(antibiotic_names, 1) > 0 THEN 1 ELSE 0 END) as total_antibiotic_users,
                    SUM(CASE WHEN has_prescription = true THEN 1 ELSE 0 END) as with_prescription,
                    SUM(CASE WHEN has_prescription = false THEN 1 ELSE 0 END) as without_prescription,
                    SUM(CASE WHEN completed_course = true THEN 1 ELSE 0 END) as completed_course,
                    SUM(CASE WHEN completed_course = false THEN 1 ELSE 0 END) as incomplete_course,
                    SUM(CASE WHEN restarted_course = true THEN 1 ELSE 0 END) as restarted_course,
                    SUM(CASE WHEN taken_without_doctor = true THEN 1 ELSE 0 END) as self_medication,
                    SUM(CASE WHEN asked_for_strong_medicine = true THEN 1 ELSE 0 END) as asked_strong_medicine
                FROM survey_rows
            )
            SELECT *,
                   ROUND((total_antibiotic_users::numeric / NULLIF(total_surveys, 0)) * 100, 2) as antibiotic_usage_rate,
                   ROUND((with_prescription::numeric / NULLIF(total_antibiotic_users, 0)) * 100, 2) as prescription_rate,
                   ROUND((completed_course::numeric / NULLIF(total_antibiotic_users, 0)) * 100, 2) as completion_rate
            FROM antibiotic_stats
        `;

        const result = await database.query(query);

        res.json({
            success: true,
            data: result.rows[0],
            generatedAt: new Date().toISOString()
        });

    } catch (error) {
        logger.error('Error fetching antibiotic statistics:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch antibiotic statistics'
        });
    }
};

// Enhanced search with full-text search capabilities
const searchBySymptoms = async (req, res) => {
    try {
        const { symptom, limit = 20 } = req.query;

        if (!symptom) {
            throw new ValidationError('Symptom parameter is required');
        }

        const validLimit = Math.min(100, Math.max(1, parseInt(limit)));

        // Enhanced search with similarity and ranking
        const query = `
            SELECT id, household_code, individual_code, individual_full_name, 
                   age, gender, symptoms, antibiotic_names, has_prescription,
                   created_at
            FROM survey_rows 
            WHERE symptoms @> ARRAY[$1]
               OR EXISTS (
                   SELECT 1 FROM unnest(symptoms) AS symptom_item
                   WHERE symptom_item ILIKE '%' || $1 || '%'
               )
            ORDER BY 
                CASE WHEN symptoms @> ARRAY[$1] THEN 1 ELSE 2 END,
                created_at DESC
            LIMIT $2
        `;

        const result = await database.query(query, [symptom, validLimit]);

        res.json({
            success: true,
            data: result.rows,
            count: result.rows.length,
            searchTerm: symptom
        });

    } catch (error) {
        if (error instanceof ValidationError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        logger.error('Error searching by symptoms:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to search by symptoms'
        });
    }
};

// Additional functions for backward compatibility
const getHouseholdIndividuals = async (req, res) => {
    try {
        const { household_code } = req.params;
        
        const query = `
            SELECT id, family_code, individual_code, individual_full_name, 
                   age, gender, occupation, symptoms, antibiotic_names, 
                   has_prescription, completed_course, created_at
            FROM survey_rows 
            WHERE household_code = $1 
            ORDER BY family_code, individual_code
        `;
        
        const result = await database.query(query, [household_code]);
        
        if (result.rows.length === 0) {
            throw new NotFoundError('Household not found');
        }
        
        res.json({
            success: true,
            message: 'Household individuals retrieved successfully',
            data: result.rows
        });
        
    } catch (error) {
        if (error instanceof NotFoundError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        logger.error('Error getting household individuals:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error'
        });
    }
};

const getAntibioticUsers = async (req, res) => {
    try {
        const { household_code } = req.params;
        
        const query = `
            SELECT id, family_code, individual_code, individual_full_name, 
                   age, gender, antibiotic_names, antibiotic_source, 
                   has_prescription, completed_course, created_at
            FROM survey_rows 
            WHERE household_code = $1 
              AND antibiotic_names IS NOT NULL 
              AND array_length(antibiotic_names, 1) > 0
            ORDER BY created_at DESC
        `;
        
        const result = await database.query(query, [household_code]);
        
        res.json({
            success: true,
            message: 'Antibiotic users retrieved successfully',
            data: result.rows
        });
        
    } catch (error) {
        logger.error('Error getting antibiotic users:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error'
        });
    }
};

const getAshaWorkerSummary = async (req, res) => {
    try {
        const { asha_id } = req.params;
        
        const query = `
            SELECT 
                asha_id,
                COUNT(*) as total_surveys,
                COUNT(DISTINCT household_code) as total_households,
                COUNT(DISTINCT family_code) as total_families,
                COUNT(CASE WHEN anyone_sick = true THEN 1 END) as sick_individuals,
                COUNT(CASE WHEN has_prescription = true THEN 1 END) as with_prescriptions,
                ROUND(AVG(age), 1) as avg_age
            FROM survey_rows 
            WHERE asha_id = $1 
            GROUP BY asha_id
        `;
        
        const result = await database.query(query, [asha_id]);
        
        if (result.rows.length === 0) {
            throw new NotFoundError('ASHA worker not found');
        }
        
        res.json({
            success: true,
            message: 'ASHA worker summary retrieved successfully',
            data: result.rows[0]
        });
        
    } catch (error) {
        if (error instanceof NotFoundError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        logger.error('Error getting ASHA worker summary:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error'
        });
    }
};

const getAgeGroupAnalysis = async (req, res) => {
    try {
        const query = `
            SELECT 
                CASE 
                    WHEN age < 18 THEN 'Under 18'
                    WHEN age BETWEEN 18 AND 30 THEN '18-30'
                    WHEN age BETWEEN 31 AND 50 THEN '31-50'
                    WHEN age BETWEEN 51 AND 70 THEN '51-70'
                    ELSE 'Over 70'
                END as age_group,
                COUNT(*) as count,
                COUNT(CASE WHEN anyone_sick = true THEN 1 END) as sick_count,
                COUNT(CASE WHEN antibiotic_names IS NOT NULL AND array_length(antibiotic_names, 1) > 0 THEN 1 END) as antibiotic_users
            FROM survey_rows 
            WHERE age IS NOT NULL
            GROUP BY age_group
            ORDER BY 
                CASE age_group
                    WHEN 'Under 18' THEN 1
                    WHEN '18-30' THEN 2
                    WHEN '31-50' THEN 3
                    WHEN '51-70' THEN 4
                    ELSE 5
                END
        `;
        
        const result = await database.query(query);
        
        res.json({
            success: true,
            message: 'Age group analysis retrieved successfully',
            data: result.rows
        });
        
    } catch (error) {
        logger.error('Error getting age group analysis:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error'
        });
    }
};

const updateSurveyData = async (req, res) => {
    const client = await database.getClient();
    
    try {
        await client.query('BEGIN');
        
        const { id } = req.params;
        const updateData = req.body;
        
        // Check if survey exists
        const existingSurvey = await client.query('SELECT id FROM survey_rows WHERE id = $1', [id]);
        if (existingSurvey.rows.length === 0) {
            throw new NotFoundError('Survey data not found');
        }
        
        // Process file uploads if provided
        const [prescriptionImage, selfMedicineImage] = await Promise.all([
            req.files?.prescription_image?.[0] ? processFileUpload(req.files.prescription_image[0]) : null,
            req.files?.self_medicine_image?.[0] ? processFileUpload(req.files.self_medicine_image[0]) : null
        ]);
        
        // Build update query dynamically
        const updateFields = [];
        const values = [];
        let paramIndex = 1;
        
        Object.entries(updateData).forEach(([key, value]) => {
            if (value !== undefined && value !== null) {
                updateFields.push(`${key} = $${paramIndex}`);
                values.push(value);
                paramIndex++;
            }
        });
        
        // Add image data if provided
        if (prescriptionImage) {
            updateFields.push(`prescription_image_data = $${paramIndex}`);
            values.push(prescriptionImage.data);
            paramIndex++;
            updateFields.push(`prescription_image_mimetype = $${paramIndex}`);
            values.push(prescriptionImage.mimetype);
            paramIndex++;
            updateFields.push(`prescription_image_size = $${paramIndex}`);
            values.push(prescriptionImage.size);
            paramIndex++;
            updateFields.push(`prescription_image_original_name = $${paramIndex}`);
            values.push(prescriptionImage.originalName);
            paramIndex++;
        }
        
        if (selfMedicineImage) {
            updateFields.push(`self_medicine_image_data = $${paramIndex}`);
            values.push(selfMedicineImage.data);
            paramIndex++;
            updateFields.push(`self_medicine_image_mimetype = $${paramIndex}`);
            values.push(selfMedicineImage.mimetype);
            paramIndex++;
            updateFields.push(`self_medicine_image_size = $${paramIndex}`);
            values.push(selfMedicineImage.size);
            paramIndex++;
            updateFields.push(`self_medicine_image_original_name = $${paramIndex}`);
            values.push(selfMedicineImage.originalName);
            paramIndex++;
        }
        
        if (updateFields.length === 0) {
            throw new ValidationError('No valid fields to update');
        }
        
        updateFields.push(`updated_at = NOW()`);
        values.push(id);
        
        const query = `
            UPDATE survey_rows 
            SET ${updateFields.join(', ')}
            WHERE id = $${paramIndex}
            RETURNING id, household_code, individual_code, updated_at
        `;
        
        const result = await client.query(query, values);
        await client.query('COMMIT');
        
        logger.info(`Survey data updated successfully: ${id}`);
        
        res.json({
            success: true,
            message: 'Survey data updated successfully',
            data: result.rows[0]
        });
        
    } catch (error) {
        await client.query('ROLLBACK');
        
        if (error instanceof ValidationError || error instanceof NotFoundError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }
        
        logger.error('Error updating survey data:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update survey data'
        });
    } finally {
        client.release();
    }
};

const deleteSurveyData = async (req, res) => {
    const client = await database.getClient();
    
    try {
        await client.query('BEGIN');
        
        const { id } = req.params;
        
        // Check if survey exists
        const existingSurvey = await client.query('SELECT id FROM survey_rows WHERE id = $1', [id]);
        if (existingSurvey.rows.length === 0) {
            throw new NotFoundError('Survey data not found');
        }
        
        const result = await client.query('DELETE FROM survey_rows WHERE id = $1 RETURNING id', [id]);
        await client.query('COMMIT');
        
        logger.info(`Survey data deleted successfully: ${id}`);
        
        res.json({
            success: true,
            message: 'Survey data deleted successfully',
            data: { id: result.rows[0].id }
        });
        
    } catch (error) {
        await client.query('ROLLBACK');
        
        if (error instanceof NotFoundError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }
        
        logger.error('Error deleting survey data:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete survey data'
        });
    } finally {
        client.release();
    }
};

// Serve prescription image
const getPrescriptionImage = async (req, res) => {
    try {
        const { id } = req.params;
        
        const query = `
            SELECT prescription_image_data, prescription_image_mimetype, prescription_image_original_name
            FROM survey_rows 
            WHERE id = $1 AND prescription_image_data IS NOT NULL
        `;
        
        const result = await database.query(query, [id]);
        
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Prescription image not found'
            });
        }
        
        const imageData = result.rows[0];
        
        res.setHeader('Content-Type', imageData.prescription_image_mimetype);
        res.setHeader('Content-Disposition', `inline; filename="${imageData.prescription_image_original_name}"`);
        res.send(imageData.prescription_image_data);
        
    } catch (error) {
        logger.error('Error serving prescription image:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to serve prescription image'
        });
    }
};

// Serve self medicine image
const getSelfMedicineImage = async (req, res) => {
    try {
        const { id } = req.params;
        
        const query = `
            SELECT self_medicine_image_data, self_medicine_image_mimetype, self_medicine_image_original_name
            FROM survey_rows 
            WHERE id = $1 AND self_medicine_image_data IS NOT NULL
        `;
        
        const result = await database.query(query, [id]);
        
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Self medicine image not found'
            });
        }
        
        const imageData = result.rows[0];
        
        res.setHeader('Content-Type', imageData.self_medicine_image_mimetype);
        res.setHeader('Content-Disposition', `inline; filename="${imageData.self_medicine_image_original_name}"`);
        res.send(imageData.self_medicine_image_data);
        
    } catch (error) {
        logger.error('Error serving self medicine image:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to serve self medicine image'
        });
    }
};

// Add individuals to existing family
const addIndividualsToFamily = async (req, res) => {
    const client = await database.getClient();
    
    try {
        await client.query('BEGIN');
        
        const { household_code, family_code } = req.params;
        const { individuals = [] } = req.body;
        
        // Get authenticated user information
        const authenticatedUser = req.user;
        if (!authenticatedUser) {
            throw new ValidationError('User authentication required');
        }
        
        // Validate input
        if (!Array.isArray(individuals) || individuals.length === 0) {
            throw new ValidationError('Individuals array is required with at least one individual');
        }
        
        // Check if household and family exist and belong to user
        const familyCheck = await client.query(
            'SELECT COUNT(*) as count FROM survey_rows WHERE household_code = $1 AND family_code = $2 AND asha_id = $3',
            [household_code, family_code, authenticatedUser.id]
        );
        
        if (parseInt(familyCheck.rows[0].count) === 0) {
            throw new NotFoundError('Household or family not found or access denied');
        }
        
        const insertedRecords = [];
        
        // Process file uploads for each individual
        const processIndividualFiles = async (individual, index) => {
            // Generate unique field names for each individual
            const prescriptionField = `prescription_image_${index}`;
            const selfMedicineField = `self_medicine_image_${index}`;
            
            const [prescriptionImage, selfMedicineImage] = await Promise.all([
                req.files?.[prescriptionField]?.[0] ? processFileUpload(req.files[prescriptionField][0]) : null,
                req.files?.[selfMedicineField]?.[0] ? processFileUpload(req.files[selfMedicineField][0]) : null
            ]);
            
            return { prescriptionImage, selfMedicineImage };
        };

        // Insert each individual
        for (let i = 0; i < individuals.length; i++) {
            const individual = individuals[i];
            
            // Validate individual data
            if (!individual.full_name || typeof individual.full_name !== 'string') {
                throw new ValidationError(`Individual ${i + 1}: Valid full_name is required`);
            }
            
            // Process file uploads for this individual
            const { prescriptionImage, selfMedicineImage } = await processIndividualFiles(individual, i);
            
            // Auto-generate individual code for this family
            const individualCodesResult = await client.query(
                'SELECT individual_code FROM survey_rows WHERE household_code = $1 AND family_code = $2 ORDER BY individual_code',
                [household_code, family_code]
            );
            const existingIndividualCodes = individualCodesResult.rows.map(row => row.individual_code);
            
            let individualCode = 'I001';
            if (existingIndividualCodes.length > 0) {
                const lastCode = existingIndividualCodes[existingIndividualCodes.length - 1];
                // Handle different individual code formats
                if (lastCode && lastCode.startsWith('I')) {
                    const lastNumber = parseInt(lastCode.substring(1));
                    if (!isNaN(lastNumber)) {
                        individualCode = `I${String(lastNumber + 1).padStart(3, '0')}`;
                    } else {
                        // Fallback if parsing fails
                        individualCode = `I${String(existingIndividualCodes.length + 1).padStart(3, '0')}`;
                    }
                } else {
                    // Fallback for non-standard codes
                    individualCode = `I${String(existingIndividualCodes.length + 1).padStart(3, '0')}`;
                }
            }
            
            // Get household location data to auto-fill
            const householdDataQuery = `
                SELECT state, district, taluk, village_town, nearest_health_facility
                FROM survey_rows 
                WHERE household_code = $1 AND asha_id = $2 
                LIMIT 1
            `;
            const householdDataResult = await client.query(householdDataQuery, [household_code, authenticatedUser.id]);
            const householdData = householdDataResult.rows[0] || {};
            
            // Build query and values using the same structure as submitSurveyData
            const { query, columns } = buildSurveyInsertQuery();
            const values = columns.map(column => {
                switch (column) {
                    case 'asha_id':
                        return authenticatedUser.id;
                    case 'household_code':
                        return household_code;
                    case 'family_code':
                        return family_code;
                    case 'individual_code':
                        return individualCode;
                    case 'individual_full_name':
                        return individual.full_name;
                    case 'date_of_visit':
                        return new Date().toISOString().split('T')[0];
                    case 'state':
                        return householdData.state || null;
                    case 'district':
                        return householdData.district || null;
                    case 'taluk':
                        return householdData.taluk || null;
                    case 'village_town':
                        return householdData.village_town || null;
                    case 'nearest_health_facility':
                        return householdData.nearest_health_facility || null;
                    case 'prescription_image_data':
                        return prescriptionImage?.data || null;
                    case 'prescription_image_mimetype':
                        return prescriptionImage?.mimetype || null;
                    case 'prescription_image_size':
                        return prescriptionImage?.size || null;
                    case 'prescription_image_original_name':
                        return prescriptionImage?.originalName || null;
                    case 'self_medicine_image_data':
                        return selfMedicineImage?.data || null;
                    case 'self_medicine_image_mimetype':
                        return selfMedicineImage?.mimetype || null;
                    case 'self_medicine_image_size':
                        return selfMedicineImage?.size || null;
                    case 'self_medicine_image_original_name':
                        return selfMedicineImage?.originalName || null;
                    default:
                        return individual[column] || null;
                }
            });

            const insertResult = await client.query(query, values);
            
            insertedRecords.push(insertResult.rows[0]);
        }
        
        await client.query('COMMIT');
        
        logger.info(`Individuals added to family successfully`, {
            householdCode: household_code,
            familyCode: family_code,
            ashaId: authenticatedUser.id,
            ashaName: authenticatedUser.full_name,
            individualsAdded: insertedRecords.length
        });
        
        res.status(201).json({
            success: true,
            message: 'Individuals added to family successfully',
            data: {
                household_code,
                family_code,
                individuals_added: insertedRecords.length,
                individuals: insertedRecords.map(record => ({
                    individual_code: record.individual_code,
                    full_name: record.individual_full_name,
                    age: record.age,
                    gender: record.gender,
                    created_at: record.created_at
                })),
                asha_info: {
                    asha_id: authenticatedUser.id,
                    asha_name: authenticatedUser.full_name,
                    asha_phone: authenticatedUser.phone_number
                }
            }
        });
        
    } catch (error) {
        await client.query('ROLLBACK');
        
        if (error instanceof ValidationError || error instanceof NotFoundError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        logger.error('Error adding individuals to family:', error);
        res.status(500).json({
            success: false,
            message: 'Error adding individuals to family',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    } finally {
        client.release();
    }
};

module.exports = {
    submitSurveyData,
    getAllSurveyData,
    getSurveyDataById,
    getHouseholdFamilies,
    addFamilyToHousehold,
    addIndividualsToFamily,
    getHouseholdSummary,
    getAntibioticStatistics,
    searchBySymptoms,
    getHouseholdIndividuals,
    getAntibioticUsers,
    getAshaWorkerSummary,
    getAgeGroupAnalysis,
    updateSurveyData,
    deleteSurveyData,
    getPrescriptionImage,
    getSelfMedicineImage
};
