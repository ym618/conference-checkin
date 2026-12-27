-- Conference rooms
CREATE TABLE rooms (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE
);

-- Conference speakers
CREATE TABLE speakers (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    title VARCHAR(200),
    company VARCHAR(200)
);

-- Conference sessions
CREATE TABLE sessions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    description TEXT,
    room_id BIGINT NOT NULL REFERENCES rooms(id),
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'scheduled',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT sessions_valid_time
        CHECK (starts_at < ends_at),

    CONSTRAINT sessions_valid_status
        CHECK (status IN ('scheduled', 'cancelled'))
);

-- Session and speaker relationship
CREATE TABLE session_speakers (
    session_id BIGINT NOT NULL
        REFERENCES sessions(id) ON DELETE CASCADE,
    speaker_id BIGINT NOT NULL
        REFERENCES speakers(id) ON DELETE CASCADE,

    PRIMARY KEY (session_id, speaker_id)
);

-- Indexes for common queries
CREATE INDEX idx_sessions_room_id
    ON sessions(room_id);

CREATE INDEX idx_sessions_starts_at
    ON sessions(starts_at);

CREATE INDEX idx_session_speakers_speaker_id
    ON session_speakers(speaker_id);
