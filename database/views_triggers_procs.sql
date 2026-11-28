-- ============================================================================
-- BAUST National CSE Fest 2027 - Food Management System
-- PostgreSQL Views, Triggers, Stored Procedures, Functions & Transactions
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Analytical Views
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_dashboard_summary AS
SELECT
    COUNT(*) AS total_registered,
    COUNT(*) FILTER (WHERE status = 'Collected') AS total_served,
    COUNT(*) FILTER (WHERE status = 'Pending') AS total_pending,
    COUNT(*) FILTER (WHERE status = 'Cancelled') AS total_cancelled,
    COUNT(*) FILTER (WHERE person_category = 'Participant' AND status = 'Collected') AS participant_served,
    COUNT(*) FILTER (WHERE person_category = 'Judge' AND status = 'Collected') AS judge_served,
    COUNT(*) FILTER (WHERE person_category = 'Guest' AND status = 'Collected') AS guest_served,
    COUNT(*) FILTER (WHERE person_category = 'Volunteer' AND status = 'Collected') AS volunteer_served,
    COUNT(*) FILTER (WHERE person_category = 'Staff' AND status = 'Collected') AS staff_served,
    COUNT(*) FILTER (WHERE person_category = 'Cleaner' AND status = 'Collected') AS cleaner_served
FROM qr_tokens;

CREATE OR REPLACE VIEW v_counter_live_stats AS
SELECT
    c.counter_id,
    c.counter_code,
    c.counter_name,
    c.location,
    u.full_name AS operator_name,
    c.allocated_meals,
    c.served_count,
    GREATEST(c.allocated_meals - c.served_count, 0) AS remaining_meals,
    c.duplicate_attempts,
    c.status,
    MAX(fc.collected_at) AS last_served_at
FROM counters c
LEFT JOIN users u ON u.user_id = c.operator_user_id
LEFT JOIN food_collection fc ON fc.counter_id = c.counter_id
GROUP BY c.counter_id, u.full_name;

CREATE OR REPLACE VIEW v_guest_tier_summary AS
SELECT
    g.guest_tier,
    SUM(g.min_expected) AS total_min_expected,
    SUM(g.max_expected) AS total_max_expected,
    SUM(g.actual_attended) AS total_actual_attendance,
    COUNT(qt.token_id) FILTER (WHERE qt.status = 'Collected') AS total_food_served,
    GREATEST(SUM(g.max_expected) - COUNT(qt.token_id) FILTER (WHERE qt.status = 'Collected'), 0) AS remaining_allocation
FROM guests g
LEFT JOIN qr_tokens qt ON qt.reference_person_id = g.guest_id AND qt.person_category = 'Guest'
GROUP BY g.guest_tier;

-- ----------------------------------------------------------------------------
-- 2. Trigger Functions (Prevent Duplicate Reversal & Enforce Immutable Audit)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_guard_token_single_use()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status = 'Collected' AND NEW.status <> 'Collected' THEN
        RAISE EXCEPTION 'SECURITY_VIOLATION: Collected token % cannot be reverted or re-issued.', OLD.token_number;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_guard_token_single_use
BEFORE UPDATE ON qr_tokens
FOR EACH ROW
EXECUTE FUNCTION fn_guard_token_single_use();

CREATE OR REPLACE FUNCTION fn_block_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'AUDIT_IMMUTABLE: Audit log entries cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_block_audit_update_delete
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW
EXECUTE FUNCTION fn_block_audit_mutation();

-- ----------------------------------------------------------------------------
-- 3. Stored Procedure & Atomic Transaction: Single-Use QR Verification
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_verify_and_collect_qr(
    p_qr_code          VARCHAR,
    p_counter_id       INTEGER,
    p_operator_user_id UUID,
    p_verification_mode VARCHAR DEFAULT 'QR_SCAN',
    p_client_ip        INET DEFAULT '0.0.0.0'
)
RETURNS TABLE (
    result_code      VARCHAR,
    message          TEXT,
    out_token_number VARCHAR,
    out_full_name    VARCHAR,
    out_category     VARCHAR,
    out_collected_at TIMESTAMPTZ
) AS $$
DECLARE
    v_token        qr_tokens%ROWTYPE;
    v_operator     users%ROWTYPE;
    v_existing_fc  food_collection%ROWTYPE;
BEGIN
    SELECT * INTO v_operator FROM users WHERE user_id = p_operator_user_id;

    -- Lock row exclusively to prevent concurrent double-collection race condition
    SELECT * INTO v_token
    FROM qr_tokens
    WHERE qr_code = p_qr_code OR token_number = p_qr_code
    FOR UPDATE;

    IF NOT FOUND THEN
        INSERT INTO audit_logs (event_type, severity, actor_user_id, actor_name, actor_role, counter_id, qr_code, details, ip_address)
        VALUES ('INVALID_QR', 'WARNING', p_operator_user_id, COALESCE(v_operator.full_name, 'Operator'), 'Counter Operator',
                p_counter_id, p_qr_code, 'Scanned unregistered QR code', p_client_ip);

        INSERT INTO notifications (category, counter_id, operator_id, message)
        VALUES ('Invalid QR', p_counter_id, p_operator_user_id, 'Unregistered QR code: ' || p_qr_code);

        RETURN QUERY SELECT 'NOT_REGISTERED'::VARCHAR, 'Token not registered in fest system.'::TEXT, NULL::VARCHAR, NULL::VARCHAR, NULL::VARCHAR, NULL::TIMESTAMPTZ;
        RETURN;
    END IF;

    IF v_token.status = 'Cancelled' THEN
        RETURN QUERY SELECT 'CANCELLED'::VARCHAR, 'Token has been cancelled by admin.'::TEXT, v_token.token_number, v_token.full_name, v_token.person_category, NULL::TIMESTAMPTZ;
        RETURN;
    END IF;

    IF p_verification_mode = 'QR_SCAN' AND v_token.person_category IN ('Judge', 'Guest') THEN
        RETURN QUERY SELECT 'NAME_VERIFY_REQUIRED'::VARCHAR, 'Judges & Guests do not use QR codes; verify via Name Search.'::TEXT, v_token.token_number, v_token.full_name, v_token.person_category, NULL::TIMESTAMPTZ;
        RETURN;
    END IF;

    IF v_token.status = 'Collected' THEN
        SELECT * INTO v_existing_fc FROM food_collection WHERE token_id = v_token.token_id;

        UPDATE counters SET duplicate_attempts = duplicate_attempts + 1, updated_at = NOW()
        WHERE counter_id = p_counter_id;

        INSERT INTO audit_logs (event_type, severity, actor_user_id, actor_name, actor_role, counter_id, token_number, qr_code, details, ip_address)
        VALUES ('DUPLICATE_ATTEMPT', 'CRITICAL', p_operator_user_id, COALESCE(v_operator.full_name, 'Operator'), 'Counter Operator',
                p_counter_id, v_token.token_number, v_token.qr_code,
                'Blocked duplicate collection attempt for ' || v_token.full_name, p_client_ip);

        INSERT INTO notifications (category, counter_id, operator_id, message)
        VALUES ('Already Collected', p_counter_id, p_operator_user_id, 'Food Already Collected: ' || v_token.token_number);

        RETURN QUERY SELECT 'ALREADY_COLLECTED'::VARCHAR, 'Food Already Collected'::TEXT, v_token.token_number, v_token.full_name, v_token.person_category, v_existing_fc.collected_at;
        RETURN;
    END IF;

    -- Transition Pending -> Collected atomically
    UPDATE qr_tokens
    SET status = 'Collected',
        collected_at = NOW(),
        version_no = version_no + 1
    WHERE token_id = v_token.token_id;

    INSERT INTO food_collection (token_id, counter_id, operator_user_id, verification_mode, collected_at, client_ip)
    VALUES (v_token.token_id, p_counter_id, p_operator_user_id, p_verification_mode, NOW(), p_client_ip);

    UPDATE counters
    SET served_count = served_count + 1,
        updated_at = NOW()
    WHERE counter_id = p_counter_id;

    INSERT INTO audit_logs (event_type, severity, actor_user_id, actor_name, actor_role, counter_id, token_number, qr_code, details, ip_address)
    VALUES ('QR_SCAN_SUCCESS', 'SUCCESS', p_operator_user_id, COALESCE(v_operator.full_name, 'Operator'), 'Counter Operator',
            p_counter_id, v_token.token_number, v_token.qr_code,
            'Verified & served meal via ' || p_verification_mode, p_client_ip);

    RETURN QUERY SELECT 'SUCCESS'::VARCHAR, 'Meal verified and dispatched.'::TEXT, v_token.token_number, v_token.full_name, v_token.person_category, NOW();
END;
$$ LANGUAGE plpgsql;

-- ----------------------------------------------------------------------------
-- 4. Stored Procedure: Judge & Guest Name-Search Identity Verification (No QR)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE sp_auto_verify_by_name(
    IN  p_person_category  VARCHAR,
    IN  p_registration_id  VARCHAR,
    IN  p_counter_id       INTEGER,
    IN  p_operator_user_id UUID,
    IN  p_client_ip        INET
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_token_num VARCHAR;
BEGIN
    SELECT token_number INTO v_token_num
    FROM qr_tokens
    WHERE registration_id = p_registration_id
      AND person_category = p_person_category
    LIMIT 1;

    IF v_token_num IS NULL THEN
        RAISE EXCEPTION 'PERSON_NOT_FOUND: % with ID % has no meal eligibility record.', p_person_category, p_registration_id;
    END IF;

    PERFORM * FROM fn_verify_and_collect_qr(v_token_num, p_counter_id, p_operator_user_id, 'NAME_AUTO_VERIFY', p_client_ip);
END;
$$;
