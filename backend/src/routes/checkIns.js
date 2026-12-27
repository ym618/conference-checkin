const express = require('express');
const pool = require('../db');

const router = express.Router();

// Check in an attendee using their ticket code.
router.post('/', async (req, res) => {
    const { ticketCode, staffUserId } = req.body;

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

    if (
        !Number.isSafeInteger(Number(staffUserId))
        || Number(staffUserId) <= 0
    ) {
        return res.status(400).json({
            error: 'INVALID_STAFF_USER_ID',
            message: 'A valid staffUserId is required',
        });
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Verify the staff user exists.
        const staffResult = await client.query(
            'SELECT id FROM staff_users WHERE id = $1',
            [staffUserId]
        );

        if (staffResult.rowCount === 0) {
            await client.query('ROLLBACK');

            return res.status(400).json({
                error: 'STAFF_USER_NOT_FOUND',
                message: 'Staff user not found',
            });
        }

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

        // Insert the check-in record.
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
            [attendee.id, staffUserId]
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
