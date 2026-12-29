const express = require('express');
const bcrypt = require('bcryptjs');

const pool = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// Log in a staff user.
router.post('/login', async (req, res, next) => {
    const { username, password } = req.body || {};

    if (
        typeof username !== 'string'
        || !username.trim()
        || typeof password !== 'string'
        || !password
    ) {
        return res.status(400).json({
            error: 'INVALID_CREDENTIALS',
            message: 'Username and password are required',
        });
    }

    try {
        const result = await pool.query(
            `
            SELECT id, username, password_hash, role
            FROM staff_users
            WHERE username = $1
            `,
            [username.trim()]
        );

        const user = result.rows[0];

        const passwordMatches = user
            ? await bcrypt.compare(password, user.password_hash)
            : false;

        if (!passwordMatches) {
            return res.status(401).json({
                error: 'INVALID_CREDENTIALS',
                message: 'Invalid username or password',
            });
        }

        // Regenerate the session ID to prevent session fixation.
        req.session.regenerate((error) => {
            if (error) {
                return next(error);
            }

            req.session.user = {
                id: user.id,
            };

            req.session.save((saveError) => {
                if (saveError) {
                    return next(saveError);
                }

                res.json({
                    message: 'Login successful',
                    data: {
                        id: user.id,
                        username: user.username,
                        role: user.role,
                    },
                });
            });
        });
    } catch (error) {
        next(error);
    }
});

// Log out the current user.
router.post('/logout', (req, res, next) => {
    if (!req.session) {
        return res.json({
            message: 'Logout successful',
        });
    }

    req.session.destroy((error) => {
        if (error) {
            return next(error);
        }

        res.clearCookie('conference.sid');

        res.json({
            message: 'Logout successful',
        });
    });
});

// Get the current authenticated user.
router.get('/me', requireAuth, (req, res) => {
    res.json({
        data: {
            id: req.user.id,
            username: req.user.username,
            role: req.user.role,
        },
    });
});

module.exports = router;
