-- =====================================================
-- OTP VERIFICATIONS TABLE MIGRATION
-- =====================================================

-- Create OTP verifications table
CREATE TABLE IF NOT EXISTS otp_verifications (
  id SERIAL PRIMARY KEY,
  phone_number VARCHAR(15) NOT NULL,
  otp_code VARCHAR(6) NOT NULL,
  purpose VARCHAR(50) DEFAULT 'login',
  expires_at TIMESTAMP NOT NULL,
  is_used BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create indexes for better performance
CREATE INDEX idx_otp_verifications_phone ON otp_verifications(phone_number);
CREATE INDEX idx_otp_verifications_purpose ON otp_verifications(purpose);
CREATE INDEX idx_otp_verifications_expires ON otp_verifications(expires_at);
CREATE INDEX idx_otp_verifications_used ON otp_verifications(is_used);

-- Create composite index for OTP verification queries
CREATE INDEX idx_otp_verifications_lookup ON otp_verifications(phone_number, purpose, is_used, expires_at);

-- Create function to clean up expired OTPs
CREATE OR REPLACE FUNCTION cleanup_expired_otps()
RETURNS INTEGER AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM otp_verifications 
  WHERE expires_at < CURRENT_TIMESTAMP;
  
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$ LANGUAGE plpgsql;

-- Create function to get OTP statistics
CREATE OR REPLACE FUNCTION get_otp_stats(phone VARCHAR(15))
RETURNS TABLE(
  total_otps INTEGER,
  used_otps INTEGER,
  expired_otps INTEGER,
  active_otps INTEGER
) AS $$
BEGIN
  RETURN QUERY
  SELECT 
    COUNT(*) as total_otps,
    COUNT(*) FILTER (WHERE is_used = TRUE) as used_otps,
    COUNT(*) FILTER (WHERE expires_at < CURRENT_TIMESTAMP) as expired_otps,
    COUNT(*) FILTER (WHERE is_used = FALSE AND expires_at >= CURRENT_TIMESTAMP) as active_otps
  FROM otp_verifications
  WHERE phone_number = phone;
END;
$$ LANGUAGE plpgsql;

-- Create trigger to automatically clean up expired OTPs
CREATE OR REPLACE FUNCTION trigger_cleanup_expired_otps()
RETURNS TRIGGER AS $$
BEGIN
  -- Clean up expired OTPs when new OTP is inserted
  PERFORM cleanup_expired_otps();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER cleanup_expired_otps_trigger
  AFTER INSERT ON otp_verifications
  FOR EACH ROW
  EXECUTE FUNCTION trigger_cleanup_expired_otps();

-- Add comments for documentation
COMMENT ON TABLE otp_verifications IS 'Stores OTP codes sent via Twilio for phone verification';
COMMENT ON COLUMN otp_verifications.phone_number IS 'Phone number in international format (+91XXXXXXXXXX)';
COMMENT ON COLUMN otp_verifications.otp_code IS '6-digit OTP code';
COMMENT ON COLUMN otp_verifications.purpose IS 'Purpose of OTP: login, registration, password_reset, etc.';
COMMENT ON COLUMN otp_verifications.expires_at IS 'OTP expiration timestamp (5 minutes from creation)';
COMMENT ON COLUMN otp_verifications.is_used IS 'Whether OTP has been used for verification';

-- =====================================================
-- MIGRATION COMPLETE
-- ===================================================== 