const { requireAuth } = require('../middleware/auth');

const express = require('express');
const pool = require('../db');

const router = express.Router();

const eventClients = new Set();

let eventPollingTimer = null;
let eventPollingInProgress = false;

const MAX_BIGINT = 9223372036854775807n;

// Deliver committed check-in records to each connected staff member.
async function pollCheckInEvents() {
    if (eventPollingInProgress || eventClients.size === 0) {
        return;
    }

    const activeClients = [...eventClients].filter(
        (client) => !client.res.destroyed
    );

    if (activeClients.length === 0) {
        return;
    }

    const minCursor = activeClients.reduce(
        (minimum, client) => (
            minimum === null || client.lastEventId < minimum
                ? client.lastEventId
                : minimum
        ),
        null
    );

    eventPollingInProgress = true;

    try {
        const result = await pool.query(
            `
            SELECT
                ci.id,
                a.ticket_code,
                ci.checked_in_at
            FROM check_ins ci
            JOIN attendees a ON a.id = ci.attendee_id
            WHERE ci.id > $1::bigint
            ORDER BY ci.id ASC
            `,
            [minCursor.toString()]
        );

        for (const event of result.rows) {
            const eventId = BigInt(event.id);
            const message = [
                `id: ${event.id}`,
                'event: check-in',
                `data: ${JSON.stringify({
                    id: event.id,
                    ticketCode: event.ticket_code,
                    checkedInAt: event.checked_in_at,
                })}`,
                '',
                '',
            ].join('\\n');

            for (const client of activeClients) {
                if (
                    client.res.destroyed
                    || eventId <= client.lastEventId
                ) {
                    continue;
                }

                try {
                    client.res.write(message);
                    client.lastEventId = eventId;
                } catch (error) {
                    client.res.destroy();
                    eventClients.delete(client);
                }
            }
        }
    } catch (error) {
        console.error('Failed to poll check-in events:', error);
    } finally {
        eventPollingInProgress = false;
    }
}

// Stream check-in events. A new connection starts at the current high-water
// mark; a reconnect resumes from the browser's Last-Event-ID header.
router.get('/events', requireAuth, async (req, res) => {
    const lastEventHeader = req.get('Last-Event-ID');
    let lastEventId;

    if (lastEventHeader !== undefined) {
        if (
            !/^\\d+$/.test(lastEventHeader)
            || BigInt(lastEventHeader) > MAX_BIGINT
        ) {
            return res.status(400).json({
                error: 'INVALID_EVENT_CURSOR',
                message: 'Last-Event-ID must be a non-negative BIGINT',
            });
        }

        lastEventId = BigInt(lastEventHeader);
    } else {
        const cursorResult = await pool.query(
            'SELECT COALESCE(MAX(id), 0)::text AS cursor FROM check_ins'
        );
        lastEventId = BigInt(cursorResult.rows[0].cursor);
    }

    res.status(200);
    res.set({
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write(': connected\\n\\n');

    const client = {
        res,
        lastEventId,
    };

    eventClients.add(client);

    if (!eventPollingTimer) {
        eventPollingTimer = setInterval(pollCheckInEvents, 1000);
        eventPollingTimer.unref?.();
    }

    const heartbeat = setInterval(() => {
        if (!res.destroyed) {
            res.write(': heartbeat\\n\\n');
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

// Check in an attendee using their ticket code.
router.post('/', requireAuth, async (req, res) => {
    const { ticketCode } = req.body;

    if (
        typeof ticketCode !== 'string'
        || !ticketCode.trim()
        || ticketCode.length > 100
    ) {
        return res.status(400).json({
            error: 'INVALID_TICKET_CODE',
            message: 'A valid ticketCode is required',
        });
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Serialize inserts so BIGSERIAL IDs are observed in commit order.
        await client.query(
            'SELECT pg_advisory_xact_lock(20261230, 1)'
        );

        // Find the attendee by ticket code.
        const attendeeResult = await client.query(
            `
            SELECT id, ticket_code, name
            FROM attendees
            WHERE ticket_code = $1
            `,
            [ticketCode.trim()]
        );

        if (attendeeResult.rowCount === 0) {
            await client.query('ROLLBACK');

            return res.status(404).json({
                error: 'ATTENDEE_NOT_FOUND',
                message: 'Ticket not found',
            });
        }

        const attendee = attendeeResult.rows[0];

        // The UNIQUE constraint prevents duplicate check-ins.
        const checkInResult = await client.query(
            `
            INSERT INTO check_ins (
                attendee_id,
                checked_in_by
            )
            VALUES ($1, $2)
            ON CONFLICT (attendee_id) DO NOTHING
            RETURNING id, checked_in_at
            `,
            [
                attendee.id,
                req.user.id,
            ]
        );

        if (checkInResult.rowCount === 0) {
            const existingResult = await client.query(
                `
                SELECT checked_in_at
                FROM check_ins
                WHERE attendee_id = $1
                `,
                [attendee.id]
            );

            await client.query('COMMIT');

            return res.status(409).json({
                error: 'ALREADY_CHECKED_IN',
                message: 'This attendee has already checked in',
                data: {
                    ticketCode: attendee.ticket_code,
                    name: attendee.name,
                    checkedInAt: existingResult.rows[0].checked_in_at,
                },
            });
        }

        await client.query('COMMIT');

        res.status(201).json({
            message: 'Check-in successful',
            data: {
                ticketCode: attendee.ticket_code,
                name: attendee.name,
                checkedInAt: checkInResult.rows[0].checked_in_at,
            },
        });
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
});

module.exports = router;
