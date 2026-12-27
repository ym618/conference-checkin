-- Persistent conference session events
CREATE TABLE session_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    session_id BIGINT NOT NULL
        REFERENCES sessions(id),
    event_type VARCHAR(50) NOT NULL,
    payload JSONB NOT NULL,
    published_by BIGINT NOT NULL
        REFERENCES staff_users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT session_events_valid_event_type
        CHECK (
            event_type IN (
                'session.created',
                'session.updated',
                'session.cancelled'
            )
        ),

    CONSTRAINT session_events_valid_payload
        CHECK (jsonb_typeof(payload) = 'object')
);

-- Indexes for event history and publisher queries
CREATE INDEX idx_session_events_session_id
    ON session_events(session_id);

CREATE INDEX idx_session_events_published_by
    ON session_events(published_by);
