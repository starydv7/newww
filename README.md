# AMR Sense Backend API

A comprehensive backend API for the AMR Sense application, handling user authentication, survey data management, and health information tracking.

## 🚀 Quick Start

### Prerequisites
- Node.js (v16.0.0 or higher)
- PostgreSQL (v12 or higher)
- npm or yarn

### Installation

1. **Clone the repository**
```bash
git clone <repository-url>
cd amrsense/Backend
```

2. **Install dependencies**
```bash
npm install
```

3. **Set up environment variables**
```bash
cp env.example .env
# Edit .env with your database credentials
```

4. **Set up database**
```bash
# Run the database migrations
node src/database/migrations/run-migrations.js
```

5. **Start the server**
```bash
npm start
# or for development
npm run dev
```

## 📋 Environment Variables

Create a `.env` file with the following variables:

```env
# Server Configuration
NODE_ENV=development
PORT=3000
API_VERSION=v1

# Database Configuration
DB_USER=your_db_user
DB_HOST=localhost
DB_NAME=your_database_name
DB_PASSWORD=your_secure_password
DB_PORT=5432

# JWT Configuration
JWT_SECRET=your_super_secret_jwt_key_here_minimum_32_characters
JWT_EXPIRES_IN=30d
JWT_REFRESH_SECRET=your_refresh_token_secret_here
JWT_REFRESH_EXPIRES_IN=365d

# SMS Configuration (Twilio)
TWILIO_ACCOUNT_SID=your_twilio_account_sid
TWILIO_AUTH_TOKEN=your_twilio_auth_token
TWILIO_PHONE_NUMBER=your_twilio_phone_number
```

## 🔐 Authentication

The API uses JWT-based authentication with OTP verification.

### Authentication Flow

1. **Send OTP**
   ```
   POST /api/v1/auth/send-otp
   ```

2. **Login with OTP**
   ```
   POST /api/v1/auth/login-with-otp
   ```

3. **Use JWT Token**
   ```
   Authorization: Bearer <your_jwt_token>
   ```

## 📡 API Endpoints

### Authentication Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/auth/send-otp` | Send OTP to phone number |
| POST | `/api/v1/auth/verify-otp` | Verify OTP code |
| POST | `/api/v1/auth/login-with-otp` | Login with OTP verification |
| POST | `/api/v1/auth/check-user` | Check if user exists |
| POST | `/api/v1/auth/register-user` | Check and register user |
| GET | `/api/v1/auth/profile` | Get user profile (protected) |

| GET | `/api/v1/auth/profile/forms` | Get user forms (protected) |

### Survey Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/survey-rows` | Submit survey data (protected) |
| GET | `/api/v1/survey-rows` | Get all surveys with pagination (protected) |
| GET | `/api/v1/survey-rows/:id` | Get survey by ID (protected) |
| PUT | `/api/v1/survey-rows/:id` | Update survey data (protected) |
| DELETE | `/api/v1/survey-rows/:id` | Delete survey data (protected) |

### Household Management

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/v1/survey-rows/household/:code/families` | Get families in household (protected) |
| POST | `/api/v1/survey-rows/household/:code/family` | Add family to household (protected) |
| GET | `/api/v1/survey-rows/household/:code/summary` | Get household summary (protected) |
| GET | `/api/v1/survey-rows/household/:code/individuals` | Get household individuals (protected) |

### Analytics & Statistics

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/v1/survey-rows/statistics/antibiotics` | Get antibiotic usage statistics |
| GET | `/api/v1/survey-rows/statistics/age-groups` | Get age group analysis |
| GET | `/api/v1/survey-rows/search/symptoms` | Search by symptoms |
| GET | `/api/v1/survey-rows/asha/:id/summary` | Get ASHA worker summary |

### File Management

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/v1/survey-rows/:id/prescription-image` | Get prescription image |
| GET | `/api/v1/survey-rows/:id/self-medicine-image` | Get self medicine image |

### Health & Monitoring

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/health` | Health check |

## 📊 Database Schema

### Users Table
| Field | Type | Description |
|-------|------|-------------|
| `id` | SERIAL | Primary Key |
| `firebase_uid` | VARCHAR(255) | Firebase UID (optional) |
| `email` | VARCHAR(255) | Email (required, unique) |
| `password` | VARCHAR(255) | Password hash (optional) |
| `first_name` | VARCHAR(100) | First name (required) |
| `last_name` | VARCHAR(100) | Last name (required) |
| `phone` | VARCHAR(20) | Phone number (unique) |
| `role` | VARCHAR(20) | Role: 'user', 'admin', 'doctor', 'chw', 'asha' |
| `status` | VARCHAR(20) | Status: 'active', 'inactive', 'suspended' |
| `asha_id` | VARCHAR(50) | ASHA worker ID (unique) |
| `state` | VARCHAR(100) | State |
| `district` | VARCHAR(100) | District |
| `taluk` | VARCHAR(100) | Taluk/Block |
| `village` | VARCHAR(100) | Village |
| `health_facility` | VARCHAR(200) | Health facility |
| `supervisor_name` | VARCHAR(100) | Supervisor name |
| `supervisor_phone` | VARCHAR(20) | Supervisor phone |
| `joining_date` | DATE | ASHA joining date |
| `is_active_asha` | BOOLEAN | ASHA active status |
| `email_verified` | BOOLEAN | Email verification status |
| `phone_verified` | BOOLEAN | Phone verification status |
| `created_at` | TIMESTAMP | Creation timestamp |
| `updated_at` | TIMESTAMP | Last update timestamp |

### Survey Rows Table
| Field | Type | Description |
|-------|------|-------------|
| `id` | SERIAL | Primary Key |
| `asha_id` | INTEGER | Foreign Key to users.id |
| `household_code` | TEXT | Household code (required) |
| `family_code` | TEXT | Family code |
| `individual_code` | TEXT | Individual code |
| `individual_full_name` | TEXT | Individual full name |
| `date_of_visit` | DATE | Date of visit (required) |
| `state` | TEXT | State |
| `district` | TEXT | District |
| `taluk` | TEXT | Taluk |
| `village_town` | TEXT | Village/Town |
| `nearest_health_facility` | TEXT | Nearest health facility |
| `anyone_sick` | BOOLEAN | Anyone sick in household |
| `members_took_medicine_60d` | SMALLINT | Members who took medicine (0-10) |
| `age` | SMALLINT | Age (0-150) |
| `gender` | TEXT | Gender: 'Male', 'Female', 'Other' |
| `occupation` | TEXT | Occupation |
| `symptoms` | TEXT[] | Symptoms array |
| `long_term_conditions` | TEXT[] | Long-term conditions array |
| `advised_short_course` | BOOLEAN | Advised short course |
| `antibiotic_names` | TEXT[] | Antibiotic names array |
| `antibiotic_source` | TEXT | Antibiotic source |
| `has_prescription` | BOOLEAN | Has prescription |
| `medicine_name` | VARCHAR(255) | Medicine name (recently added) |
| `know_about_medicine` | BOOLEAN | Know about medicine (recently added) |
| `prescription_image_data` | BYTEA | Prescription image data |
| `prescription_image_mimetype` | TEXT | Prescription image type |
| `prescription_image_size` | INTEGER | Prescription image size |
| `prescription_image_original_name` | TEXT | Prescription image name |
| `self_medicine_image_data` | BYTEA | Self medicine image data |
| `self_medicine_image_mimetype` | TEXT | Self medicine image type |
| `self_medicine_image_size` | INTEGER | Self medicine image size |
| `self_medicine_image_original_name` | TEXT | Self medicine image name |
| `completed_course` | BOOLEAN | Completed antibiotic course |
| `stop_reason` | TEXT | Stop reason |
| `stop_reason_other` | TEXT | Other stop reason |
| `restarted_course` | BOOLEAN | Restarted course |
| `explained_importance` | BOOLEAN | Explained importance |
| `told_dangers` | BOOLEAN | Told dangers |
| `understands_consequence` | BOOLEAN | Understands consequence |
| `side_effect_action` | TEXT | Side effect action |
| `side_effect_action_other` | TEXT | Other side effect action |
| `wants_health_info` | BOOLEAN | Wants health info |
| `first_place_sought_treatment` | TEXT | First place sought treatment |
| `first_place_sought_treatment_other` | TEXT | Other treatment place |
| `taken_without_doctor` | BOOLEAN | Taken without doctor |
| `asked_for_strong_medicine` | BOOLEAN | Asked for strong medicine |
| `frequency_self_antibiotic_use` | TEXT | Frequency of self antibiotic use |
| `decision_factor` | TEXT | Decision factor |
| `unused_medicine_disposal` | TEXT | Unused medicine disposal |
| `unused_medicine_disposal_other` | TEXT | Other disposal method |
| `info_sources` | TEXT[] | Information sources array |
| `topics_sought` | TEXT[] | Topics sought array |
| `pharmacy_travel_time` | TEXT | Pharmacy travel time |
| `ever_turned_away` | BOOLEAN | Ever turned away |
| `reason_turned_away` | TEXT | Reason turned away |
| `reason_turned_away_other` | TEXT | Other turn away reason |
| `barriers` | TEXT[] | Barriers array |
| `doctor_role_antibiotic_misuse` | VARCHAR(100) | Doctor role in antibiotic misuse (recently added) |
| `understanding_antibiotic_resistance` | VARCHAR(100) | Understanding of antibiotic resistance (recently added) |
| `created_at` | TIMESTAMP | Creation timestamp |
| `updated_at` | TIMESTAMP | Last update timestamp |

### OTP Table
| Field | Type | Description |
|-------|------|-------------|
| `id` | SERIAL | Primary Key |
| `phone` | VARCHAR(20) | Phone number (required) |
| `otp` | VARCHAR(6) | OTP code (required) |
| `purpose` | VARCHAR(50) | Purpose (default: 'verification') |
| `used` | BOOLEAN | Used status (default: false) |
| `expiry` | TIMESTAMP | Expiry timestamp (required) |
| `created_at` | TIMESTAMP | Creation timestamp |

### Survey Follow-up Table
| Field | Type | Description |
|-------|------|-------------|
| `id` | SERIAL | Primary Key |
| `asha_id` | INTEGER | Foreign Key to users.id |
| `survey_row_id` | INTEGER | Foreign Key to survey_rows.id |
| `household_code` | TEXT | Household code (required) |
| `family_code` | TEXT | Family code |
| `individual_code` | TEXT | Individual code (required) |
| `individual_full_name` | TEXT | Individual full name |
| `follow_up_date` | DATE | Follow-up date (required) |
| `antibiotic_name` | TEXT | Antibiotic name |
| `dose_text` | TEXT | Dose text |
| `frequency_text` | TEXT | Frequency text |
| `duration_days` | INTEGER | Duration in days |
| `adherence_percent` | INTEGER | Adherence percentage (0-100) |
| `missed_doses` | INTEGER | Missed doses (≥0) |
| `side_effects` | TEXT[] | Side effects array |
| `notes` | TEXT | Notes |
| `created_at` | TIMESTAMP | Creation timestamp |
| `updated_at` | TIMESTAMP | Last update timestamp |

## 🔧 Development

### Running in Development Mode
```bash
npm run dev
```

### Running Tests
```bash
npm test
```

### Database Migrations
```bash
# Run all migrations
node src/database/migrations/run-migrations.js

# Run specific migration
node run-missing-fields-migration.js
```

### API Testing

Use the provided test scripts:
- `test-simple-api.js` - Basic API testing
- `test-survey-rows-api.js` - Survey API testing
- `test-authorization.js` - Authentication testing
- `test-otp.js` - OTP functionality testing
- `test-twilio-simple.js` - SMS testing
- `test-token.js` - Token testing

## 📁 Project Structure

```
Backend/
├── src/
│   ├── config/
│   │   └── database.js
│   ├── controllers/
│   │   ├── authController.js
│   │   └── surveyRowsController.js
│   ├── database/
│   │   └── migrations/
│   ├── middleware/
│   │   ├── auth.js
│   │   ├── errorHandler.js
│   │   ├── phoneValidation.js
│   │   ├── security.js
│   │   └── upload.js
│   ├── routes/
│   │   ├── auth.js
│   │   └── surveyRows.js
│   ├── services/
│   │   ├── emailService.js
│   │   └── smsService.js
│   ├── utils/
│   │   ├── logger.js
│   │   └── validation.js
│   └── server.js
├── uploads/
├── logs/
├── package.json
├── .env
└── README.md
```

## 🚨 Important Notes

### Authentication
- All protected endpoints require JWT token in Authorization header
- Token format: `Bearer <your_jwt_token>`
- Tokens expire in 30 days by default

### File Uploads
- Maximum file size: 5MB
- Supported formats: JPEG, PNG, WEBP
- Files are stored as BLOB in database

### Rate Limiting
- Rate limiting is configured for API protection
- Applied to authentication endpoints

### Database
- Uses PostgreSQL
- Automatic connection pooling
- Transaction support for data integrity

## 🐛 Troubleshooting

### Common Issues

1. **Database Connection Failed**
   - Check database credentials in `.env`
   - Ensure PostgreSQL is running
   - Verify database exists

2. **JWT Token Invalid**
   - Check JWT_SECRET in `.env`
   - Ensure token is not expired
   - Verify token format

3. **File Upload Failed**
   - Check file size (max 5MB)
   - Verify file format (JPEG/PNG/WEBP)
   - Ensure upload directory exists

4. **OTP Not Received**
   - Check Twilio configuration
   - Verify phone number format (10 digits)
   - Check SMS service status

## 📞 Support

For issues and questions:
- Check the logs in `logs/` directory
- Review API documentation
- Test with provided test scripts

## 📄 License

This project is proprietary and confidential.

## 🔒 Security Notes

- Never commit `.env` files to version control
- Use strong, unique passwords for database and JWT secrets
- Regularly update dependencies for security patches
- Monitor logs for suspicious activity

---

**Last Updated:** August 2024
**Version:** 1.0.0 