-- One attendee represents one registration slot and its ticket.
CREATE TABLE attendees (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id BIGINT NOT NULL
        REFERENCES companies(id) ON DELETE RESTRICT,
    registered_name VARCHAR(200) NOT NULL,
    name VARCHAR(200) NOT NULL,
    phone VARCHAR(30),
    ticket_code VARCHAR(100) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_attendees_company_id
    ON attendees(company_id);

CREATE INDEX idx_attendees_name
    ON attendees(name);

CREATE INDEX idx_attendees_phone
    ON attendees(phone);


-- Keep an audit history when the actual attendee changes.
CREATE TABLE attendee_changes (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    attendee_id BIGINT NOT NULL
        REFERENCES attendees(id) ON DELETE RESTRICT,
    old_name VARCHAR(200) NOT NULL,
    new_name VARCHAR(200) NOT NULL,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    changed_by BIGINT NOT NULL
        REFERENCES staff_users(id) ON DELETE RESTRICT
);

CREATE INDEX idx_attendee_changes_attendee_id_changed_at
    ON attendee_changes(attendee_id, changed_at DESC);


-- Each registration slot can only be checked in once.
CREATE TABLE check_ins (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    attendee_id BIGINT NOT NULL UNIQUE
        REFERENCES attendees(id) ON DELETE RESTRICT,
    checked_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    checked_in_by BIGINT NOT NULL
        REFERENCES staff_users(id) ON DELETE RESTRICT
);
