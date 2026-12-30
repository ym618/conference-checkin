const {
    requireAuth,
    requireRole,
} = require('../middleware/auth');

const express = require('express');
const pool = require('../db');

const router = express.Router();

const eventClients = new Set();

let eventPollingTimer = null;
let eventPollingInProgress = false;

const MAX_BIGINT = 9223372036854775807n;

// Poll for new session events and deliver them independently to each client.
async function pollSessionEvents() {
    if (
        eventPollingInProgress
        || eventClients.size === 0
    ) {
        return;
    }

    const activeClients = [...eventClients].filter(
        (client) => !client.res.destroyed
    );

    if (activeClients.length === 0) {
        return;
    }

    // Query from the smallest client cursor to avoid missing events
    // that other clients have not received yet.
    let minCursor = null;

    for (const client of activeClients) {
        if (
            minCursor === null
            || client.lastEventId < minCursor
        ) {
            minCursor = client.lastEventId;
        }
    }

    eventPollingInProgress = true;

    try {
        const result = await pool.query(
            `
            SELECT
                id,
                session_id,
                event_type,
                payload,
                created_at
            FROM session_events
            WHERE id > $1::bigint
            ORDER BY id ASC
            `,
            [minCursor.toString()]
        );

        for (const event of result.rows) {
            const eventId = BigInt(event.id);

            const message = [
                `id: ${event.id}`,
                `event: ${event.event_type}`,
                `data: ${JSON.stringify({
                    id: event.id,
                    sessionId: event.session_id,
                    payload: event.payload,
                    createdAt: event.created_at,
                })}`,
                '',
                '',
            ].join('\n');

            for (const client of activeClients) {
                if (
                    client.res.destroyed
                    || eventId <= client.lastEventId
                ) {
                    continue;
                }

                try {
                    client.res.write(message);

                    // Advance only this client's cursor.
                    client.lastEventId = eventId;
                } catch (error) {
                    client.res.destroy();
                    eventClients.delete(client);
                }
            }
        }
    } catch (error) {
        console.error('Failed to poll session events:', error);
    } finally {
        eventPollingInProgress = false;
    }
}

function isValidDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }

    const date = new Date(`${value}T00:00:00.000Z`);

    return (
        !Number.isNaN(date.getTime())
        && date.toISOString().slice(0, 10) === value
    );
}

function isValidConferenceSlot(startsAt, endsAt) {
    const allowedDates = ['2026-12-28', '2026-12-29'];
    const allowedSlots = [
        ['08:00', '08:50'],
        ['09:00', '09:50'],
        ['10:10', '11:00'],
        ['11:10', '12:00'],
        ['14:00', '14:50'],
        ['15:00', '15:50'],
        ['16:10', '17:00'],
        ['17:10', '18:00'],
    ];

    function getTaipeiParts(value) {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Taipei',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
        }).formatToParts(new Date(value));

        return Object.fromEntries(
            parts.map(({ type, value }) => [type, value])
        );
    }

    const start = getTaipeiParts(startsAt);
    const end = getTaipeiParts(endsAt);
    const startDate = `${start.year}-${start.month}-${start.day}`;
    const endDate = `${end.year}-${end.month}-${end.day}`;

    if (!allowedDates.includes(startDate) || startDate !== endDate) {
        return false;
    }

    const startTime = `${start.hour}:${start.minute}`;
    const endTime = `${end.hour}:${end.minute}`;

    return allowedSlots.some(([allowedStart, allowedEnd]) => {
        return startTime === allowedStart && endTime === allowedEnd;
    });
}

// Create a conference session and publish a persistent event.
router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
    const {
        title,
        description,
        roomId,
        startsAt,
        endsAt,
        speakerIds,
    } = req.body || {};

    if (
        typeof title !== 'string'
        || !title.trim()
        || title.trim().length > 200
    ) {
        return res.status(400).json({
            error: 'INVALID_TITLE',
            message: 'A valid title is required (maximum 200 characters)',
        });
    }

    if (
        description !== undefined
        && description !== null
        && typeof description !== 'string'
    ) {
        return res.status(400).json({
            error: 'INVALID_DESCRIPTION',
            message: 'description must be a string or null',
        });
    }

    if (
        !Number.isSafeInteger(Number(roomId))
        || Number(roomId) <= 0
    ) {
        return res.status(400).json({
            error: 'INVALID_ROOM_ID',
            message: 'A valid roomId is required',
        });
    }

    const dateTimePattern =
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

    if (
        typeof startsAt !== 'string'
        || !dateTimePattern.test(startsAt)
        || Number.isNaN(Date.parse(startsAt))
        || typeof endsAt !== 'string'
        || !dateTimePattern.test(endsAt)
        || Number.isNaN(Date.parse(endsAt))
    ) {
        return res.status(400).json({
            error: 'INVALID_DATETIME',
            message: 'startsAt and endsAt must be valid ISO 8601 date-times with timezone',
        });
    }

    if (Date.parse(startsAt) >= Date.parse(endsAt)) {
        return res.status(400).json({
            error: 'INVALID_SESSION_TIME',
            message: 'startsAt must be earlier than endsAt',
        });
    }

    if (!isValidConferenceSlot(startsAt, endsAt)) {
        return res.status(400).json({
            error: 'INVALID_CONFERENCE_SLOT',
            message: 'Session date and time must match one of the eight conference slots on December 28 or 29, 2026 (Asia/Taipei)',
        });
    }

    if (
        !Array.isArray(speakerIds)
        || speakerIds.some(
            (id) => !Number.isSafeInteger(Number(id)) || Number(id) <= 0
        )
        || new Set(speakerIds.map(Number)).size !== speakerIds.length
    ) {
        return res.status(400).json({
            error: 'INVALID_SPEAKER_IDS',
            message: 'speakerIds must be an array of unique positive integers',
        });
    }

    const normalizedTitle = title.trim();
    const normalizedDescription =
        typeof description === 'string' ? description.trim() || null : null;

    const normalizedRoomId = Number(roomId);
    const normalizedSpeakerIds = speakerIds.map(Number);

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Serialize all session event publishing transactions.
        await client.query(
            'SELECT pg_advisory_xact_lock(20261228, 1)'
        );

        // Verify that the room exists.
        const roomResult = await client.query(
            'SELECT id FROM rooms WHERE id = $1',
            [normalizedRoomId]
        );

        if (roomResult.rowCount === 0) {
            await client.query('ROLLBACK');

            return res.status(400).json({
                error: 'ROOM_NOT_FOUND',
                message: 'Room not found',
            });
        }

        // Verify that all speakers exist.
        if (normalizedSpeakerIds.length > 0) {
            const speakerResult = await client.query(
                `
                SELECT id
                FROM speakers
                WHERE id = ANY($1::bigint[])
                `,
                [normalizedSpeakerIds]
            );

            if (speakerResult.rowCount !== normalizedSpeakerIds.length) {
                await client.query('ROLLBACK');

                return res.status(400).json({
                    error: 'SPEAKER_NOT_FOUND',
                    message: 'One or more speakers were not found',
                });
            }
        }

        // Create the session.
        const sessionResult = await client.query(
            `
            INSERT INTO sessions (
                title,
                description,
                room_id,
                starts_at,
                ends_at
            )
            VALUES ($1, $2, $3, $4, $5)
            RETURNING id
            `,
            [
                normalizedTitle,
                normalizedDescription,
                normalizedRoomId,
                startsAt,
                endsAt,
            ]
        );

        const sessionId = sessionResult.rows[0].id;

        // Associate speakers with the new session.
        for (const speakerId of normalizedSpeakerIds) {
            await client.query(
                `
                INSERT INTO session_speakers (
                    session_id,
                    speaker_id
                )
                VALUES ($1, $2)
                `,
                [sessionId, speakerId]
            );
        }

        // Retrieve the complete session snapshot.
        const snapshotResult = await client.query(
            `
            SELECT
                s.id,
                s.title,
                s.description,
                s.room_id,
                s.starts_at,
                s.ends_at,
                s.status,
                s.updated_at,
                jsonb_build_object(
                    'id', r.id,
                    'name', r.name
                ) AS room,
                COALESCE(
                    (
                        SELECT jsonb_agg(
                            jsonb_build_object(
                                'id', sp.id,
                                'name', sp.name,
                                'title', sp.title,
                                'company', sp.company
                            )
                            ORDER BY sp.name, sp.id
                        )
                        FROM session_speakers ss
                        JOIN speakers sp ON sp.id = ss.speaker_id
                        WHERE ss.session_id = s.id
                    ),
                    '[]'::jsonb
                ) AS speakers
            FROM sessions s
            JOIN rooms r ON r.id = s.room_id
            WHERE s.id = $1
            `,
            [sessionId]
        );

        const session = snapshotResult.rows[0];

        // Persist the event in the same transaction.
        const eventResult = await client.query(
            `
            INSERT INTO session_events (
                session_id,
                event_type,
                payload,
                published_by
            )
            VALUES ($1, 'session.created', $2::jsonb, $3)
            RETURNING id, created_at
            `,
            [
                sessionId,
                JSON.stringify(session),
                req.user.id,
            ]
        );

        await client.query('COMMIT');

        res.status(201).json({
            message: 'Session created successfully',
            data: session,
            event: {
                id: eventResult.rows[0].id,
                type: 'session.created',
                createdAt: eventResult.rows[0].created_at,
            },
        });
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
});

// Update a conference session and publish a persistent event.
router.patch('/:id', requireAuth, requireRole('admin'), async (req, res) => {
    const sessionId = Number(req.params.id);
    const body = req.body;

    if (
        !/^[1-9]\d*$/.test(req.params.id)
        || !Number.isSafeInteger(sessionId)
    ) {
        return res.status(400).json({
            error: 'INVALID_SESSION_ID',
            message: 'A valid session ID is required',
        });
    }

    if (
        !body
        || typeof body !== 'object'
        || Array.isArray(body)
    ) {
        return res.status(400).json({
            error: 'INVALID_BODY',
            message: 'Request body must be an object',
        });
    }

    const allowedFields = [
        'title',
        'description',
        'roomId',
        'startsAt',
        'endsAt',
        'speakerIds',
    ];

    const unknownFields = Object.keys(body).filter(
        (field) => !allowedFields.includes(field)
    );

    if (unknownFields.length > 0) {
        return res.status(400).json({
            error: 'INVALID_FIELDS',
            message: 'Request contains unsupported fields',
        });
    }

    const {
        title,
        description,
        roomId,
        startsAt,
        endsAt,
        speakerIds,
    } = body;

    const updateFields = [
        'title',
        'description',
        'roomId',
        'startsAt',
        'endsAt',
        'speakerIds',
    ];

    if (!updateFields.some((field) => field in body)) {
        return res.status(400).json({
            error: 'NO_UPDATE_FIELDS',
            message: 'At least one session field must be provided',
        });
    }

    if (
        'title' in body
        && (
            typeof title !== 'string'
            || !title.trim()
            || title.trim().length > 200
        )
    ) {
        return res.status(400).json({
            error: 'INVALID_TITLE',
            message: 'A valid title is required (maximum 200 characters)',
        });
    }

    if (
        'description' in body
        && description !== null
        && typeof description !== 'string'
    ) {
        return res.status(400).json({
            error: 'INVALID_DESCRIPTION',
            message: 'description must be a string or null',
        });
    }

    if (
        'roomId' in body
        && (
            !Number.isSafeInteger(Number(roomId))
            || Number(roomId) <= 0
        )
    ) {
        return res.status(400).json({
            error: 'INVALID_ROOM_ID',
            message: 'A valid roomId is required',
        });
    }

    const dateTimePattern =
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

    for (const field of ['startsAt', 'endsAt']) {
        if (
            field in body
            && (
                typeof body[field] !== 'string'
                || !dateTimePattern.test(body[field])
                || Number.isNaN(Date.parse(body[field]))
            )
        ) {
            return res.status(400).json({
                error: 'INVALID_DATETIME',
                message: `${field} must be a valid ISO 8601 date-time with timezone`,
            });
        }
    }

    if (
        'speakerIds' in body
        && (
            !Array.isArray(speakerIds)
            || speakerIds.some(
                (id) => !Number.isSafeInteger(Number(id)) || Number(id) <= 0
            )
            || new Set(speakerIds.map(Number)).size !== speakerIds.length
        )
    ) {
        return res.status(400).json({
            error: 'INVALID_SPEAKER_IDS',
            message: 'speakerIds must be an array of unique positive integers',
        });
    }

    const normalizedRoomId =
        'roomId' in body ? Number(roomId) : undefined;
    const normalizedSpeakerIds =
        'speakerIds' in body ? speakerIds.map(Number) : undefined;

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Serialize all session event publishing transactions.
        await client.query(
            'SELECT pg_advisory_xact_lock(20261228, 1)'
        );

        // Lock the session before checking and updating its current state.
        const currentResult = await client.query(
            `
            SELECT
                id,
                title,
                description,
                room_id,
                starts_at,
                ends_at,
                status
            FROM sessions
            WHERE id = $1
            FOR UPDATE
            `,
            [sessionId]
        );

        if (currentResult.rowCount === 0) {
            await client.query('ROLLBACK');

            return res.status(404).json({
                error: 'SESSION_NOT_FOUND',
                message: 'Session not found',
            });
        }

        const currentSession = currentResult.rows[0];

        if (currentSession.status === 'cancelled') {
            await client.query('ROLLBACK');

            return res.status(409).json({
                error: 'SESSION_ALREADY_CANCELLED',
                message: 'Cannot update a cancelled session',
            });
        }

        // Calculate the final session time before updating.
        const finalStartsAt =
            startsAt !== undefined ? startsAt : currentSession.starts_at;

        const finalEndsAt =
            endsAt !== undefined ? endsAt : currentSession.ends_at;

        if (
            new Date(finalStartsAt).getTime()
            >= new Date(finalEndsAt).getTime()
        ) {
            await client.query('ROLLBACK');

            return res.status(400).json({
                error: 'INVALID_SESSION_TIME',
                message: 'startsAt must be earlier than endsAt',
            });
        }

        if (!isValidConferenceSlot(finalStartsAt, finalEndsAt)) {
            await client.query('ROLLBACK');

            return res.status(400).json({
                error: 'INVALID_CONFERENCE_SLOT',
                message: 'Session date and time must match one of the eight conference slots on December 28 or 29, 2026 (Asia/Taipei)',
            });
        }

        // Verify that the new room exists.
        if ('roomId' in body) {
            const roomResult = await client.query(
                'SELECT id FROM rooms WHERE id = $1',
                [normalizedRoomId]
            );

            if (roomResult.rowCount === 0) {
                await client.query('ROLLBACK');

                return res.status(400).json({
                    error: 'ROOM_NOT_FOUND',
                    message: 'Room not found',
                });
            }
        }

        // Verify that all new speakers exist.
        if (
            normalizedSpeakerIds !== undefined
            && normalizedSpeakerIds.length > 0
        ) {
            const speakerResult = await client.query(
                `
                SELECT id
                FROM speakers
                WHERE id = ANY($1::bigint[])
                `,
                [normalizedSpeakerIds]
            );

            if (speakerResult.rowCount !== normalizedSpeakerIds.length) {
                await client.query('ROLLBACK');

                return res.status(400).json({
                    error: 'SPEAKER_NOT_FOUND',
                    message: 'One or more speakers were not found',
                });
            }
        }

        // Update the session while preserving fields not provided.
        await client.query(
            `
            UPDATE sessions
            SET
                title = $1,
                description = $2,
                room_id = $3,
                starts_at = $4,
                ends_at = $5,
                updated_at = NOW()
            WHERE id = $6
            `,
            [
                'title' in body ? title.trim() : currentSession.title,
                'description' in body
                    ? (typeof description === 'string'
                        ? description.trim() || null
                        : null)
                    : currentSession.description,
                normalizedRoomId ?? currentSession.room_id,
                finalStartsAt,
                finalEndsAt,
                sessionId,
            ]
        );

        // Replace the speaker list only when speakerIds is provided.
        if (normalizedSpeakerIds !== undefined) {
            await client.query(
                'DELETE FROM session_speakers WHERE session_id = $1',
                [sessionId]
            );

            for (const speakerId of normalizedSpeakerIds) {
                await client.query(
                    `
                    INSERT INTO session_speakers (
                        session_id,
                        speaker_id
                    )
                    VALUES ($1, $2)
                    `,
                    [sessionId, speakerId]
                );
            }
        }

        // Retrieve the complete updated session snapshot.
        const snapshotResult = await client.query(
            `
            SELECT
                s.id,
                s.title,
                s.description,
                s.room_id,
                s.starts_at,
                s.ends_at,
                s.status,
                s.updated_at,
                jsonb_build_object(
                    'id', r.id,
                    'name', r.name
                ) AS room,
                COALESCE(
                    (
                        SELECT jsonb_agg(
                            jsonb_build_object(
                                'id', sp.id,
                                'name', sp.name,
                                'title', sp.title,
                                'company', sp.company
                            )
                            ORDER BY sp.name, sp.id
                        )
                        FROM session_speakers ss
                        JOIN speakers sp ON sp.id = ss.speaker_id
                        WHERE ss.session_id = s.id
                    ),
                    '[]'::jsonb
                ) AS speakers
            FROM sessions s
            JOIN rooms r ON r.id = s.room_id
            WHERE s.id = $1
            `,
            [sessionId]
        );

        const session = snapshotResult.rows[0];

        // Persist the event in the same transaction.
        const eventResult = await client.query(
            `
            INSERT INTO session_events (
                session_id,
                event_type,
                payload,
                published_by
            )
            VALUES ($1, 'session.updated', $2::jsonb, $3)
            RETURNING id, created_at
            `,
            [
                sessionId,
                JSON.stringify(session),
                req.user.id,
            ]
        );

        await client.query('COMMIT');

        res.json({
            message: 'Session updated successfully',
            data: session,
            event: {
                id: eventResult.rows[0].id,
                type: 'session.updated',
                createdAt: eventResult.rows[0].created_at,
            },
        });
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
});

// Cancel a conference session and publish a persistent event.
router.post('/:id/cancel', requireAuth, requireRole('admin'), async (req, res) => {
    const sessionId = Number(req.params.id);

    if (
        !Number.isSafeInteger(sessionId)
        || sessionId <= 0
    ) {
        return res.status(400).json({
            error: 'INVALID_SESSION_ID',
            message: 'A valid session ID is required',
        });
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Serialize all session event publishing transactions.
        await client.query(
            'SELECT pg_advisory_xact_lock(20261228, 1)'
        );

        // Lock the session row before checking its current status.
        const sessionResult = await client.query(
            `
            SELECT id, status
            FROM sessions
            WHERE id = $1
            FOR UPDATE
            `,
            [sessionId]
        );

        if (sessionResult.rowCount === 0) {
            await client.query('ROLLBACK');

            return res.status(404).json({
                error: 'SESSION_NOT_FOUND',
                message: 'Session not found',
            });
        }

        if (sessionResult.rows[0].status === 'cancelled') {
            await client.query('ROLLBACK');

            return res.status(409).json({
                error: 'SESSION_ALREADY_CANCELLED',
                message: 'Session has already been cancelled',
            });
        }

        // Update the session status.
        await client.query(
            `
            UPDATE sessions
            SET
                status = 'cancelled',
                updated_at = NOW()
            WHERE id = $1
            `,
            [sessionId]
        );

        // Retrieve the complete session snapshot.
        const snapshotResult = await client.query(
            `
            SELECT
                s.id,
                s.title,
                s.description,
                s.room_id,
                s.starts_at,
                s.ends_at,
                s.status,
                s.updated_at,
                jsonb_build_object(
                    'id', r.id,
                    'name', r.name
                ) AS room,
                COALESCE(
                    (
                        SELECT jsonb_agg(
                            jsonb_build_object(
                                'id', sp.id,
                                'name', sp.name,
                                'title', sp.title,
                                'company', sp.company
                            )
                            ORDER BY sp.name, sp.id
                        )
                        FROM session_speakers ss
                        JOIN speakers sp ON sp.id = ss.speaker_id
                        WHERE ss.session_id = s.id
                    ),
                    '[]'::jsonb
                ) AS speakers
            FROM sessions s
            JOIN rooms r ON r.id = s.room_id
            WHERE s.id = $1
            `,
            [sessionId]
        );

        const session = snapshotResult.rows[0];

        // Persist the event in the same transaction.
        const eventResult = await client.query(
            `
            INSERT INTO session_events (
                session_id,
                event_type,
                payload,
                published_by
            )
            VALUES ($1, 'session.cancelled', $2::jsonb, $3)
            RETURNING id, created_at
            `,
            [
                sessionId,
                JSON.stringify(session),
                req.user.id,
            ]
        );

        await client.query('COMMIT');

        res.json({
            message: 'Session cancelled successfully',
            data: session,
            event: {
                id: eventResult.rows[0].id,
                type: 'session.cancelled',
                createdAt: eventResult.rows[0].created_at,
            },
        });
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
});

// Restore a cancelled conference session and publish a persistent event.
router.post('/:id/restore', requireAuth, requireRole('admin'), async (req, res) => {
    const sessionId = Number(req.params.id);

    if (
        !/^[1-9]\\d*$/.test(req.params.id)
        || !Number.isSafeInteger(sessionId)
    ) {
        return res.status(400).json({
            error: 'INVALID_SESSION_ID',
            message: 'A valid session ID is required',
        });
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(20261228, 1)');

        const currentResult = await client.query(
            `
            SELECT id, status, starts_at, ends_at
            FROM sessions
            WHERE id = $1
            FOR UPDATE
            `,
            [sessionId]
        );

        if (currentResult.rowCount === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({
                error: 'SESSION_NOT_FOUND',
                message: 'Session not found',
            });
        }

        const currentSession = currentResult.rows[0];

        if (currentSession.status !== 'cancelled') {
            await client.query('ROLLBACK');
            return res.status(409).json({
                error: 'SESSION_NOT_CANCELLED',
                message: 'Only a cancelled session can be restored',
            });
        }

        if (!isValidConferenceSlot(currentSession.starts_at, currentSession.ends_at)) {
            await client.query('ROLLBACK');
            return res.status(409).json({
                error: 'INVALID_CONFERENCE_SLOT',
                message: 'The cancelled session does not match a valid conference slot',
            });
        }

        await client.query(
            `
            UPDATE sessions
            SET status = 'scheduled', updated_at = NOW()
            WHERE id = $1
            `,
            [sessionId]
        );

        const snapshotResult = await client.query(
            `
            SELECT
                s.id,
                s.title,
                s.description,
                s.room_id,
                s.starts_at,
                s.ends_at,
                s.status,
                s.updated_at,
                jsonb_build_object('id', r.id, 'name', r.name) AS room,
                COALESCE(
                    (
                        SELECT jsonb_agg(
                            jsonb_build_object(
                                'id', sp.id,
                                'name', sp.name,
                                'title', sp.title,
                                'company', sp.company
                            )
                            ORDER BY sp.name, sp.id
                        )
                        FROM session_speakers ss
                        JOIN speakers sp ON sp.id = ss.speaker_id
                        WHERE ss.session_id = s.id
                    ),
                    '[]'::jsonb
                ) AS speakers
            FROM sessions s
            JOIN rooms r ON r.id = s.room_id
            WHERE s.id = $1
            `,
            [sessionId]
        );

        const session = snapshotResult.rows[0];
        const eventResult = await client.query(
            `
            INSERT INTO session_events (
                session_id, event_type, payload, published_by
            )
            VALUES ($1, 'session.restored', $2::jsonb, $3)
            RETURNING id, created_at
            `,
            [sessionId, JSON.stringify(session), req.user.id]
        );

        await client.query('COMMIT');

        res.json({
            message: 'Session restored successfully',
            data: session,
            event: {
                id: eventResult.rows[0].id,
                type: 'session.restored',
                createdAt: eventResult.rows[0].created_at,
            },
        });
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
});

// Stream session events using Server-Sent Events.
router.get('/events', (req, res) => {
    const lastEventIdHeader = req.get('Last-Event-ID');
    const afterQuery = req.query.after;

    let lastEventId = 0n;

    // Last-Event-ID takes precedence during automatic reconnection.
    // The after query parameter is used for the initial connection.
    const cursorValue =
        lastEventIdHeader !== undefined
            ? lastEventIdHeader
            : afterQuery !== undefined
                ? afterQuery
                : '0';

    // Validate the initial or reconnect cursor.
    if (
        typeof cursorValue !== 'string'
        || !/^(0|[1-9]\d*)$/.test(cursorValue)
        || BigInt(cursorValue) > MAX_BIGINT
    ) {
        return res.status(400).json({
            error: 'INVALID_LAST_EVENT_ID',
            message: 'Event cursor must be a valid non-negative BIGINT',
        });
    }

    lastEventId = BigInt(cursorValue);

    res.status(200);

    res.set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
    });

    res.flushHeaders();

    // Each client maintains its own event cursor.
    const client = {
        res,
        lastEventId,
    };

    eventClients.add(client);

    res.write(': connected\n\n');

    if (!eventPollingTimer) {
        eventPollingTimer = setInterval(
            pollSessionEvents,
            1000
        );
    }

    // Check immediately instead of waiting for the first interval.
    pollSessionEvents();

    // Send periodic heartbeat comments to keep the connection alive.
    const heartbeat = setInterval(() => {
        if (!res.destroyed) {
            res.write(': keep-alive\n\n');
        }
    }, 15000);

    res.on('close', () => {
        clearInterval(heartbeat);

        eventClients.delete(client);

        if (eventClients.size === 0 && eventPollingTimer) {
            clearInterval(eventPollingTimer);
            eventPollingTimer = null;
        }
    });
});

// Get conference sessions and a consistent event cursor.
router.get('/', async (req, res) => {
    const date = req.query.date;
    const roomId = req.query.roomId;

    if (
        date !== undefined
        && (
            typeof date !== 'string'
            || !isValidDate(date)
        )
    ) {
        return res.status(400).json({
            error: 'INVALID_DATE',
            message: 'Query parameter date must be a valid date in YYYY-MM-DD format',
        });
    }

    if (
        roomId !== undefined
        && (
            typeof roomId !== 'string'
            || !/^[1-9]\d*$/.test(roomId)
        )
    ) {
        return res.status(400).json({
            error: 'INVALID_ROOM_ID',
            message: 'Query parameter roomId must be a positive integer',
        });
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Wait for any ongoing session publishing transaction
        // and prevent new publishing transactions until the snapshot is complete.
        await client.query(
            'SELECT pg_advisory_xact_lock(20261228, 1)'
        );

        const result = await client.query(
            `
            SELECT
                s.id,
                s.title,
                s.description,
                s.room_id,
                s.starts_at,
                s.ends_at,
                s.status,
                s.updated_at,
                jsonb_build_object(
                    'id', r.id,
                    'name', r.name
                ) AS room,
                COALESCE(
                    (
                        SELECT jsonb_agg(
                            jsonb_build_object(
                                'id', sp.id,
                                'name', sp.name,
                                'title', sp.title,
                                'company', sp.company
                            )
                            ORDER BY sp.name, sp.id
                        )
                        FROM session_speakers ss
                        JOIN speakers sp ON sp.id = ss.speaker_id
                        WHERE ss.session_id = s.id
                    ),
                    '[]'::jsonb
                ) AS speakers
            FROM sessions s
            JOIN rooms r ON r.id = s.room_id
            WHERE
                (
                    $1::date IS NULL
                    OR (
                        s.starts_at < (
                            ($1::date + INTERVAL '1 day')::timestamp
                            AT TIME ZONE 'Asia/Taipei'
                        )
                        AND s.ends_at > (
                            $1::date::timestamp
                            AT TIME ZONE 'Asia/Taipei'
                        )
                    )
                )
                AND (
                    $2::bigint IS NULL
                    OR s.room_id = $2::bigint
                )
            ORDER BY s.starts_at, s.id
            `,
            [date || null, roomId || null]
        );

        // Read the latest committed event ID while holding the same lock.
        const cursorResult = await client.query(
            `
            SELECT COALESCE(MAX(id), 0)::text AS cursor
            FROM session_events
            `
        );

        const eventCursor = cursorResult.rows[0].cursor;

        await client.query('COMMIT');

        res.json({
            data: result.rows,
            eventCursor,
        });
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
});

module.exports = router;
