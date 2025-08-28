-- Add ASHA-specific fields to users table
ALTER TABLE users 
ADD COLUMN IF NOT EXISTS asha_id VARCHAR(50) UNIQUE,
ADD COLUMN IF NOT EXISTS state VARCHAR(100),
ADD COLUMN IF NOT EXISTS district VARCHAR(100),
ADD COLUMN IF NOT EXISTS taluk VARCHAR(100),
ADD COLUMN IF NOT EXISTS village VARCHAR(100),
ADD COLUMN IF NOT EXISTS health_facility VARCHAR(200),
ADD COLUMN IF NOT EXISTS supervisor_name VARCHAR(100),
ADD COLUMN IF NOT EXISTS supervisor_phone VARCHAR(20),
ADD COLUMN IF NOT EXISTS joining_date DATE,
ADD COLUMN IF NOT EXISTS is_active_asha BOOLEAN DEFAULT TRUE;

-- Create indexes for ASHA fields
CREATE INDEX IF NOT EXISTS idx_users_asha_id ON users(asha_id);
CREATE INDEX IF NOT EXISTS idx_users_state ON users(state);
CREATE INDEX IF NOT EXISTS idx_users_district ON users(district);
CREATE INDEX IF NOT EXISTS idx_users_taluk ON users(taluk);
CREATE INDEX IF NOT EXISTS idx_users_is_active_asha ON users(is_active_asha);

-- Update role check constraint to include 'asha'
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check 
CHECK (role IN ('user', 'admin', 'doctor', 'chw', 'asha'));

-- Add comment to explain ASHA fields
COMMENT ON COLUMN users.asha_id IS 'Unique ASHA worker ID assigned by health department';
COMMENT ON COLUMN users.state IS 'State where ASHA worker operates';
COMMENT ON COLUMN users.district IS 'District where ASHA worker operates';
COMMENT ON COLUMN users.taluk IS 'Taluk/Block where ASHA worker operates';
COMMENT ON COLUMN users.village IS 'Village where ASHA worker operates';
COMMENT ON COLUMN users.health_facility IS 'Primary health facility assigned to ASHA';
COMMENT ON COLUMN users.supervisor_name IS 'Name of ASHA supervisor';
COMMENT ON COLUMN users.supervisor_phone IS 'Phone number of ASHA supervisor';
COMMENT ON COLUMN users.joining_date IS 'Date when ASHA worker joined';
COMMENT ON COLUMN users.is_active_asha IS 'Whether ASHA worker is currently active';
