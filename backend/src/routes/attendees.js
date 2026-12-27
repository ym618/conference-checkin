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

module.exports = router;
