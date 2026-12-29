require('dotenv').config();

const readline = require('node:readline/promises');
const bcrypt = require('bcryptjs');

const pool = require('./db');

async function main() {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
    });

    try {
        const username = (await rl.question('Username: ')).trim();

        if (!username) {
            throw new Error('Username is required');
        }

        const roleInput = (
            await rl.question('Role (admin/staff) [staff]: ')
        ).trim().toLowerCase();

        const role = roleInput || 'staff';

        if (!['admin', 'staff'].includes(role)) {
            throw new Error('Role must be admin or staff');
        }

        const password = await rl.question('Password: ');
        const confirmPassword = await rl.question('Confirm password: ');

        if (!password) {
            throw new Error('Password is required');
        }

        if (password.length < 8) {
            throw new Error('Password must be at least 8 characters');
        }

        if (password !== confirmPassword) {
            throw new Error('Passwords do not match');
        }

        const existingUser = await pool.query(
            'SELECT id FROM staff_users WHERE username = $1',
            [username]
        );

        if (existingUser.rowCount > 0) {
            throw new Error('Username already exists');
        }

        const passwordHash = await bcrypt.hash(password, 10);

        const result = await pool.query(
            `
            INSERT INTO staff_users (username, password_hash, role)
            VALUES ($1, $2, $3)
            RETURNING id, username, role
            `,
            [username, passwordHash, role]
        );

        console.log('\nStaff account created successfully:');
        console.log(result.rows[0]);
    } finally {
        rl.close();
        await pool.end();
    }
}

main().catch((error) => {
    console.error('\nFailed to create staff account:', error.message);
    process.exitCode = 1;
});
