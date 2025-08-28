-- Migration: Add automatic form count trigger
-- This trigger automatically updates users.forms_filled_count when survey_rows are inserted

-- Create function to update user form count
CREATE OR REPLACE FUNCTION update_user_form_count()
RETURNS TRIGGER AS $$
BEGIN
    -- Update the user's forms_filled_count
    UPDATE users 
    SET 
        forms_filled_count = COALESCE(forms_filled_count, 0) + 1,
        updated_at = NOW()
    WHERE id = NEW.asha_id;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create trigger that fires after INSERT on survey_rows
CREATE TRIGGER survey_submission_form_count_trigger
    AFTER INSERT ON survey_rows
    FOR EACH ROW
    EXECUTE FUNCTION update_user_form_count();

-- Add index for better performance on asha_id lookups
CREATE INDEX IF NOT EXISTS idx_survey_rows_asha_id ON survey_rows(asha_id);
CREATE INDEX IF NOT EXISTS idx_users_forms_count ON users(forms_filled_count);

-- Add comment for documentation
COMMENT ON FUNCTION update_user_form_count() IS 'Automatically updates user form count when survey is submitted';
COMMENT ON TRIGGER survey_submission_form_count_trigger ON survey_rows IS 'Triggers form count update on survey submission';
