const express = require('express');

const pool = require('../db');

const {
    requireAuth,
    requireRole,
} = require('../middleware/auth');

const router = express.Router();

// Get all conference speakers for session management.
router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
    const result = await pool.query(
        `
        SELECT
            id,
            name,
            title,
            company
        FROM speakers
        ORDER BY name, id
        `
    );

    res.json({
        data: result.rows,
    });
});

module.exports = router;
