const express = require('express');
const pool = require('../db');

const router = express.Router();

// Search attendees by name, phone, ticket code, or company name.
router.get('/', async (req, res) => {
    const keyword = String(req.query.q || '').trim();

    if (!keyword) {
        return res.status(400).json({
            error: 'MISSING_KEYWORD',
            message: 'Query parameter q is required',
        });
    }

    if (keyword.length > 100) {
        return res.status(400).json({
            error: 'KEYWORD_TOO_LONG',
            message: 'Query parameter q must not exceed 100 characters',
        });
    }

    const searchPattern = `%${keyword}%`;

    const result = await pool.query(
        `
        SELECT
            a.id,
            a.ticket_code,
            a.registered_name,
            a.name,
            a.phone,
            c.name AS company_name,
            ci.checked_in_at
        FROM attendees a
        JOIN companies c ON c.id = a.company_id
        LEFT JOIN check_ins ci ON ci.attendee_id = a.id
        WHERE
            a.name ILIKE $1
            OR a.registered_name ILIKE $1
            OR a.phone ILIKE $1
            OR a.ticket_code ILIKE $1
            OR c.name ILIKE $1
        ORDER BY a.id
        LIMIT 20
        `,
        [searchPattern]
    );

    res.json({
        data: result.rows,
    });
});

// Get attendee details by ticket code.
router.get('/:ticketCode', async (req, res) => {
    const ticketCode = req.params.ticketCode.trim();

    if (!ticketCode || ticketCode.length > 100) {
        return res.status(400).json({
            error: 'INVALID_TICKET_CODE',
            message: 'Invalid ticket code',
        });
    }

    const result = await pool.query(
        `
        SELECT
            a.id,
            a.ticket_code,
            a.registered_name,
            a.name,
            a.phone,
            c.name AS company_name,
            ci.checked_in_at,
            su.username AS checked_in_by
        FROM attendees a
        JOIN companies c ON c.id = a.company_id
        LEFT JOIN check_ins ci ON ci.attendee_id = a.id
        LEFT JOIN staff_users su ON su.id = ci.checked_in_by
        WHERE a.ticket_code = $1
        `,
        [ticketCode]
    );

    if (result.rowCount === 0) {
        return res.status(404).json({
            error: 'ATTENDEE_NOT_FOUND',
            message: 'Ticket not found',
        });
    }

    res.json({
        data: result.rows[0],
    });
});

// Change the actual attendee's name while keeping the original registration.
router.patch('/:ticketCode/name', async (req, res) => {
    const ticketCode = req.params.ticketCode.trim();
    const { newName, staffUserId } = req.body;

    if (!ticketCode || ticketCode.length > 100) {
        return res.status(400).json({
            error: 'INVALID_TICKET_CODE',
            message: 'Invalid ticket code',
        });
    }

    if (
        typeof newName !== 'string'
        || !newName.trim()
        || newName.trim().length > 200
    ) {
        return res.status(400).json({
            error: 'INVALID_NAME',
            message: 'A valid newName is required (maximum 200 characters)',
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

    const normalizedName = newName.trim();
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Lock the attendee row to prevent concurrent name changes.
        const attendeeResult = await client.query(
            `
            SELECT
                id,
                ticket_code,
                registered_name,
                name,
                company_id
            FROM attendees
            WHERE ticket_code = $1
            FOR UPDATE
            `,
            [ticketCode]
        );

        if (attendeeResult.rowCount === 0) {
            await client.query('ROLLBACK');

            return res.status(404).json({
                error: 'ATTENDEE_NOT_FOUND',
                message: 'Ticket not found',
            });
        }

        const attendee = attendeeResult.rows[0];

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

        if (attendee.name === normalizedName) {
            await client.query('ROLLBACK');

            return res.status(409).json({
                error: 'NAME_UNCHANGED',
                message: 'The new name is the same as the current name',
            });
        }

        // Update the actual attendee's name.
        await client.query(
            `
            UPDATE attendees
            SET
                name = $1,
                updated_at = NOW()
            WHERE id = $2
            `,
            [normalizedName, attendee.id]
        );

        // Record the name change in the audit history.
        const changeResult = await client.query(
            `
            INSERT INTO attendee_changes (
                attendee_id,
                old_name,
                new_name,
                changed_by
            )
            VALUES ($1, $2, $3, $4)
            RETURNING changed_at
            `,
            [
                attendee.id,
                attendee.name,
                normalizedName,
                staffUserId,
            ]
        );

        await client.query('COMMIT');

        res.json({
            message: 'Attendee name updated successfully',
            data: {
                ticketCode: attendee.ticket_code,
                registeredName: attendee.registered_name,
                previousName: attendee.name,
                name: normalizedName,
                changedAt: changeResult.rows[0].changed_at,
            },
        });
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
});

// Get attendee name change history by ticket code.
router.get('/:ticketCode/changes', async (req, res) => {
    const ticketCode = req.params.ticketCode.trim();

    if (!ticketCode || ticketCode.length > 100) {
        return res.status(400).json({
            error: 'INVALID_TICKET_CODE',
            message: 'Invalid ticket code',
        });
    }

    // Verify that the ticket exists.
    const attendeeResult = await pool.query(
        `
        SELECT id
        FROM attendees
        WHERE ticket_code = $1
        `,
        [ticketCode]
    );

    if (attendeeResult.rowCount === 0) {
        return res.status(404).json({
            error: 'ATTENDEE_NOT_FOUND',
            message: 'Ticket not found',
        });
    }

    const attendeeId = attendeeResult.rows[0].id;

    // Retrieve the attendee's name change history.
    const historyResult = await pool.query(
        `
        SELECT
            ac.id,
            ac.old_name,
            ac.new_name,
            ac.changed_at,
            su.username AS changed_by
        FROM attendee_changes ac
        JOIN staff_users su ON su.id = ac.changed_by
        WHERE ac.attendee_id = $1
        ORDER BY ac.changed_at DESC, ac.id DESC
        `,
        [attendeeId]
    );

    res.json({
        data: historyResult.rows,
    });
});

module.exports = router;
