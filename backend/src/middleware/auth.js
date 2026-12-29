const pool = require('../db');

async function requireAuth(req, res, next) {
    if (!req.session?.user?.id) {
        return res.status(401).json({
            error: 'UNAUTHENTICATED',
            message: 'Please log in to continue',
        });
    }

    try {
        // Reload the user from the database so disabled or deleted
        // accounts cannot continue using an existing session.
        const result = await pool.query(
            `
            SELECT id, username, role
            FROM staff_users
            WHERE id = $1
            `,
            [req.session.user.id]
        );

        if (result.rowCount === 0) {
            req.session.destroy(() => {});

            return res.status(401).json({
                error: 'UNAUTHENTICATED',
                message: 'The account is no longer available',
            });
        }

        req.user = result.rows[0];

        next();
    } catch (error) {
        next(error);
    }
}

function requireRole(role) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                error: 'UNAUTHENTICATED',
                message: 'Please log in to continue',
            });
        }

        if (req.user.role !== role) {
            return res.status(403).json({
                error: 'FORBIDDEN',
                message: 'You do not have permission to perform this action',
            });
        }

        next();
    };
}

module.exports = {
    requireAuth,
    requireRole,
};
