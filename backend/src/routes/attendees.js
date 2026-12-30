const { requireAuth } = require('../middleware/auth');

const express = require('express');
const pool = require('../db');

const router = express.Router();
router.use(requireAuth);

// Search attendees with optional keyword, check-in status, and pagination.
router.get('/', async (req, res) => {
    const keyword = String(req.query.q || '').trim();
    const status = String(req.query.status || 'all');
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);

    if (keyword.length > 100) {
        return res.status(400).json({
            error: 'KEYWORD_TOO_LONG',
            message: 'Query parameter q must not exceed 100 characters',
        });
    }

    if (!['all', 'pending', 'checked_in'].includes(status)) {
        return res.status(400).json({
            error: 'INVALID_STATUS',
            message: 'Status must be all, pending, or checked_in',
        });
    }

    if (!Number.isSafeInteger(page) || page < 1) {
        return res.status(400).json({
            error: 'INVALID_PAGE',
            message: 'Page must be a positive integer',
        });
    }

    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        return res.status(400).json({
            error: 'INVALID_LIMIT',
            message: 'Limit must be an integer between 1 and 100',
        });
    }

    const conditions = [];
    const values = [];

    if (keyword) {
        values.push(`%${keyword}%`);
        conditions.push(`
            (
                a.name ILIKE $${values.length}
                OR a.registered_name ILIKE $${values.length}
                OR a.phone ILIKE $${values.length}
                OR a.ticket_code ILIKE $${values.length}
                OR c.name ILIKE $${values.length}
            )
        `);
    }

    if (status === 'pending') {
        conditions.push('ci.id IS NULL');
    } else if (status === 'checked_in') {
        conditions.push('ci.id IS NOT NULL');
    }

    const whereClause = conditions.length
        ? `WHERE ${conditions.join(' AND ')}`
        : '';

    const countResult = await pool.query(
        `
        SELECT COUNT(*)::int AS total
        FROM attendees a
        JOIN companies c ON c.id = a.company_id
        LEFT JOIN check_ins ci ON ci.attendee_id = a.id
        ${whereClause}
        `,
        values
    );

    const total = countResult.rows[0].total;
    const totalPages = Math.ceil(total / limit);
    const offset = (page - 1) * limit;

    const resultValues = [...values, limit, offset];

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
        ${whereClause}
        ORDER BY a.id
        LIMIT $${resultValues.length - 1}
        OFFSET $${resultValues.length}
        `,
        resultValues
    );

    res.json({
        data: result.rows,
        pagination: {
            page,
            limit,
            total,
            totalPages,
        },
    });
});


const { randomBytes } = require('node:crypto');

// Create an on-site registration. Existing company names are reused
// case-insensitively; a new company is created when no match exists.
router.post('/on-site', async (req, res) => {
    const companyName = typeof req.body.companyName === 'string'
        ? req.body.companyName.trim()
        : '';
    const attendeeName = typeof req.body.name === 'string'
        ? req.body.name.trim()
        : '';
    const phone = typeof req.body.phone === 'string'
        ? req.body.phone.trim()
        : '';

    if (!companyName || companyName.length > 200) {
        return res.status(400).json({
            error: 'INVALID_COMPANY_NAME',
            message: '請輸入公司名稱（最多 200 個字元）。',
        });
    }

    if (!attendeeName || attendeeName.length > 200) {
        return res.status(400).json({
            error: 'INVALID_NAME',
            message: '請輸入參加者姓名（最多 200 個字元）。',
        });
    }

    if (phone.length > 30) {
        return res.status(400).json({
            error: 'INVALID_PHONE',
            message: '手機號碼不可超過 30 個字元。',
        });
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Serialize registrations for the same normalized company name.
        await client.query(
            'SELECT pg_advisory_xact_lock(hashtext($1))',
            [companyName.toLocaleLowerCase('en')]
        );

        let companyResult = await client.query(
            `
            SELECT id, name
            FROM companies
            WHERE LOWER(name) = LOWER($1)
            ORDER BY id
            LIMIT 1
            FOR UPDATE
            `,
            [companyName]
        );

        let company = companyResult.rows[0];

        if (!company) {
            companyResult = await client.query(
                `
                INSERT INTO companies (name)
                VALUES ($1)
                RETURNING id, name
                `,
                [companyName]
            );

            company = companyResult.rows[0];
        }

        const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const ticketCode = `ONSITE-${datePart}-${randomBytes(8).toString('hex').toUpperCase()}`;

        const attendeeResult = await client.query(
            `
            INSERT INTO attendees (
                company_id,
                registered_name,
                name,
                phone,
                ticket_code
            )
            VALUES ($1, $2, $2, $3, $4)
            RETURNING
                id,
                ticket_code,
                registered_name,
                name,
                phone,
                created_at
            `,
            [company.id, attendeeName, phone || null, ticketCode]
        );

        await client.query('COMMIT');

        res.status(201).json({
            message: '現場報名建立成功',
            data: {
                ...attendeeResult.rows[0],
                company_name: company.name,
                checked_in_at: null,
                checked_in_by: null,
            },
        });
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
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
    const { newName } = req.body;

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
                req.user.id,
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
