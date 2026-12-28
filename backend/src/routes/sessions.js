const express = require('express');
const pool = require('../db');

const router = express.Router();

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

// Get conference sessions with room and speaker information.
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

    const result = await pool.query(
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

    res.json({
        data: result.rows,
    });
});

module.exports = router;
