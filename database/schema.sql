-- ============================================================================
-- BAUST National CSE Fest 2027 - Food Management System
-- PostgreSQL 16+ Production Schema (Normalized to 3NF)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. RBAC: Roles, Permissions & Role-Permission Junction (3NF)
-- ----------------------------------------------------------------------------
CREATE TABLE roles (
    role_id         SERIAL PRIMARY KEY,
    role_name       VARCHAR(50) NOT NULL UNIQUE,
    hierarchy_level SMALLINT NOT NULL CHECK (hierarchy_level BETWEEN 1 AND 100),
    description     TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE permissions (
    permission_id   SERIAL PRIMARY KEY,
    permission_code VARCHAR(80) NOT NULL UNIQUE,
    module_name     VARCHAR(50) NOT NULL,
    description     TEXT NOT NULL
);

CREATE TABLE role_permissions (
    role_id       INTEGER NOT NULL REFERENCES roles(role_id) ON DELETE CASCADE,
    permission_id INTEGER NOT NULL REFERENCES permissions(permission_id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

-- ----------------------------------------------------------------------------
-- 2. System Users & Refresh Tokens
-- ----------------------------------------------------------------------------
CREATE TABLE users (
    user_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_id       INTEGER NOT NULL REFERENCES roles(role_id) ON DELETE RESTRICT,
    full_name     VARCHAR(120) NOT NULL,
    email         VARCHAR(180) NOT NULL UNIQUE,
    phone         VARCHAR(30),
    password_hash TEXT NOT NULL,
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE refresh_tokens (
    token_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    ip_address INET,
    user_agent TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 3. Food Counters
-- ----------------------------------------------------------------------------
CREATE TABLE counters (
    counter_id         SERIAL PRIMARY KEY,
    counter_code       VARCHAR(24) NOT NULL UNIQUE,
    counter_name       VARCHAR(100) NOT NULL UNIQUE,
    location           VARCHAR(150) NOT NULL,
    operator_user_id   UUID REFERENCES users(user_id) ON DELETE SET NULL,
    allocated_meals    INTEGER NOT NULL DEFAULT 0 CHECK (allocated_meals >= 0),
    served_count       INTEGER NOT NULL DEFAULT 0 CHECK (served_count >= 0),
    duplicate_attempts INTEGER NOT NULL DEFAULT 0 CHECK (duplicate_attempts >= 0),
    status             VARCHAR(20) NOT NULL DEFAULT 'Active'
                       CHECK (status IN ('Active', 'Paused', 'Closed')),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_served_within_allocated CHECK (served_count <= allocated_meals OR allocated_meals = 0)
);

-- ----------------------------------------------------------------------------
-- 4. People Directory Tables (3NF: Category-Specific Attributes Isolated)
-- ----------------------------------------------------------------------------
CREATE TABLE participants (
    participant_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    registration_id VARCHAR(64) NOT NULL UNIQUE,
    full_name       VARCHAR(120) NOT NULL,
    institution     VARCHAR(150) NOT NULL,
    department      VARCHAR(80),
    team_name       VARCHAR(100),
    phone           VARCHAR(30) NOT NULL,
    email           VARCHAR(180),
    tshirt_size     VARCHAR(10) CHECK (tshirt_size IN ('XS', 'S', 'M', 'L', 'XL', 'XXL')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE judges (
    judge_id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    registration_id     VARCHAR(64) NOT NULL UNIQUE,
    full_name           VARCHAR(120) NOT NULL,
    designation         VARCHAR(120) NOT NULL,
    organization        VARCHAR(150) NOT NULL,
    segment_name        VARCHAR(100),
    expected_attendance INTEGER NOT NULL DEFAULT 1 CHECK (expected_attendance >= 1),
    phone               VARCHAR(30),
    email               VARCHAR(180),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE guests (
    guest_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    registration_id VARCHAR(64) NOT NULL UNIQUE,
    full_name       VARCHAR(120) NOT NULL,
    guest_tier      VARCHAR(30) NOT NULL CHECK (guest_tier IN ('Chief Guest', 'VIP Guest', 'Special Guest')),
    designation     VARCHAR(120) NOT NULL,
    organization    VARCHAR(150) NOT NULL,
    phone           VARCHAR(30),
    min_expected    INTEGER NOT NULL DEFAULT 1 CHECK (min_expected >= 0),
    max_expected    INTEGER NOT NULL DEFAULT 1 CHECK (max_expected >= min_expected),
    actual_attended INTEGER NOT NULL DEFAULT 0 CHECK (actual_attended >= 0),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE staff (
    staff_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    registration_id VARCHAR(64) NOT NULL UNIQUE,
    full_name       VARCHAR(120) NOT NULL,
    designation     VARCHAR(100) NOT NULL,
    unit_name       VARCHAR(100) NOT NULL,
    phone           VARCHAR(30),
    shift_name      VARCHAR(40) NOT NULL DEFAULT 'Day Shift',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE cleaners (
    cleaner_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    registration_id VARCHAR(64) NOT NULL UNIQUE,
    full_name       VARCHAR(120) NOT NULL,
    assigned_zone   VARCHAR(100) NOT NULL,
    supervisor_name VARCHAR(120),
    phone           VARCHAR(30),
    shift_name      VARCHAR(40) NOT NULL DEFAULT 'Full Day',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE volunteers (
    volunteer_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    registration_id     VARCHAR(64) NOT NULL UNIQUE,
    full_name           VARCHAR(120) NOT NULL,
    student_id          VARCHAR(40),
    department          VARCHAR(80) NOT NULL DEFAULT 'CSE',
    phone               VARCHAR(30),
    assigned_counter_id INTEGER REFERENCES counters(counter_id) ON DELETE SET NULL,
    responsibility      VARCHAR(200) NOT NULL,
    activity_status     VARCHAR(30) NOT NULL DEFAULT 'On Duty'
                        CHECK (activity_status IN ('On Duty', 'Break', 'Completed')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE committee (
    committee_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    registration_id VARCHAR(64) NOT NULL UNIQUE,
    full_name       VARCHAR(120) NOT NULL,
    committee_role  VARCHAR(100) NOT NULL,
    wing_name       VARCHAR(100) NOT NULL,
    phone           VARCHAR(30),
    assigned_counter_id INTEGER REFERENCES counters(counter_id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 5. Bulk Import Batches, Master QR Tokens & Single-Use Food Collection Ledger
-- ----------------------------------------------------------------------------
CREATE TABLE import_batches (
    batch_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    file_name         VARCHAR(200) NOT NULL,
    source_type       VARCHAR(16) NOT NULL CHECK (source_type IN ('CSV', 'XLSX', 'PASTE')),
    uploaded_by       UUID REFERENCES users(user_id) ON DELETE SET NULL,
    total_records     INTEGER NOT NULL CHECK (total_records >= 0),
    successful_count  INTEGER NOT NULL CHECK (successful_count >= 0),
    failed_count      INTEGER NOT NULL CHECK (failed_count >= 0),
    duplicate_count   INTEGER NOT NULL CHECK (duplicate_count >= 0),
    status            VARCHAR(20) NOT NULL DEFAULT 'Active'
                      CHECK (status IN ('Active', 'Rolled Back')),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    rolled_back_at    TIMESTAMPTZ,
    rolled_back_by    UUID REFERENCES users(user_id) ON DELETE SET NULL
);

CREATE TABLE qr_tokens (
    token_id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token_number        VARCHAR(40) NOT NULL UNIQUE,
    qr_code             VARCHAR(128) UNIQUE,
    person_category     VARCHAR(20) NOT NULL
                        CHECK (person_category IN ('Participant', 'Judge', 'Guest', 'Volunteer', 'Staff', 'Cleaner', 'Committee')),
    reference_person_id UUID NOT NULL,
    registration_id     VARCHAR(64) NOT NULL,
    full_name           VARCHAR(120) NOT NULL,
    import_batch_id     UUID REFERENCES import_batches(batch_id) ON DELETE SET NULL,
    status              VARCHAR(20) NOT NULL DEFAULT 'Pending'
                        CHECK (status IN ('Pending', 'Collected', 'Cancelled')),
    issued_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    collected_at        TIMESTAMPTZ,
    version_no          INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT chk_qr_only_for_qr_categories CHECK (
        (person_category IN ('Judge', 'Guest') AND qr_code IS NULL) OR
        (person_category NOT IN ('Judge', 'Guest') AND qr_code IS NOT NULL)
    ),
    CONSTRAINT chk_collected_timestamp CHECK (
        (status = 'Collected' AND collected_at IS NOT NULL) OR
        (status <> 'Collected')
    )
);

-- Single-Use Enforcement: UNIQUE constraint on token_id guarantees a token
-- can have AT MOST ONE row in food_collection at database engine level.
CREATE TABLE food_collection (
    collection_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token_id          UUID NOT NULL UNIQUE REFERENCES qr_tokens(token_id) ON DELETE RESTRICT,
    counter_id        INTEGER NOT NULL REFERENCES counters(counter_id) ON DELETE RESTRICT,
    operator_user_id  UUID NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    verification_mode VARCHAR(30) NOT NULL CHECK (verification_mode IN ('QR_SCAN', 'NAME_AUTO_VERIFY')),
    collected_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    client_ip         INET
);

-- ----------------------------------------------------------------------------
-- 6. Attendance, Audit Logs, Notifications & Settings
-- ----------------------------------------------------------------------------
CREATE TABLE attendance (
    attendance_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    person_category VARCHAR(20) NOT NULL,
    reference_id    UUID NOT NULL,
    checked_in_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    gate_name       VARCHAR(80) NOT NULL DEFAULT 'BAUST Main Gate',
    recorded_by     UUID REFERENCES users(user_id) ON DELETE SET NULL,
    UNIQUE (person_category, reference_id)
);

CREATE TABLE audit_logs (
    log_id          BIGSERIAL PRIMARY KEY,
    event_type      VARCHAR(40) NOT NULL,
    severity        VARCHAR(20) NOT NULL CHECK (severity IN ('INFO', 'SUCCESS', 'WARNING', 'CRITICAL')),
    actor_user_id   UUID REFERENCES users(user_id) ON DELETE SET NULL,
    actor_name      VARCHAR(120) NOT NULL,
    actor_role      VARCHAR(50) NOT NULL,
    counter_id      INTEGER REFERENCES counters(counter_id) ON DELETE SET NULL,
    token_number    VARCHAR(40),
    qr_code         VARCHAR(128),
    details         TEXT NOT NULL,
    ip_address      INET NOT NULL DEFAULT '0.0.0.0',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE notifications (
    notification_id BIGSERIAL PRIMARY KEY,
    category        VARCHAR(30) NOT NULL CHECK (category IN ('Success', 'Duplicate', 'Invalid QR', 'Already Collected', 'Not Registered')),
    counter_id      INTEGER REFERENCES counters(counter_id) ON DELETE SET NULL,
    operator_id     UUID REFERENCES users(user_id) ON DELETE SET NULL,
    message         TEXT NOT NULL,
    is_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE settings (
    setting_key   VARCHAR(80) PRIMARY KEY,
    setting_value JSONB NOT NULL,
    updated_by    UUID REFERENCES users(user_id) ON DELETE SET NULL,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 7. Performance Indexes (Millisecond QR Verification at Scale)
-- ----------------------------------------------------------------------------
CREATE INDEX idx_qr_tokens_qr_code ON qr_tokens (qr_code);
CREATE INDEX idx_qr_tokens_token_number ON qr_tokens (token_number);
CREATE INDEX idx_qr_tokens_status_category ON qr_tokens (status, person_category);
CREATE INDEX idx_qr_tokens_reg_id ON qr_tokens (registration_id);
CREATE INDEX idx_qr_tokens_pending_only ON qr_tokens (qr_code) WHERE status = 'Pending';

CREATE INDEX idx_participants_name_lower ON participants (LOWER(full_name));
CREATE INDEX idx_participants_phone ON participants (phone);
CREATE INDEX idx_participants_institution ON participants (institution);
CREATE INDEX idx_judges_name_lower ON judges (LOWER(full_name));
CREATE INDEX idx_guests_name_lower ON guests (LOWER(full_name));

CREATE INDEX idx_food_collection_counter_time ON food_collection (counter_id, collected_at DESC);
CREATE INDEX idx_audit_logs_event_time ON audit_logs (event_type, created_at DESC);
CREATE INDEX idx_audit_logs_created_at ON audit_logs (created_at DESC);
