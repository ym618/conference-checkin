-- Allow restored sessions to be persisted in the event stream.
ALTER TABLE session_events
DROP CONSTRAINT session_events_valid_event_type;

ALTER TABLE session_events
ADD CONSTRAINT session_events_valid_event_type
CHECK (
    event_type IN (
        'session.created',
        'session.updated',
        'session.cancelled',
        'session.restored'
    )
);
