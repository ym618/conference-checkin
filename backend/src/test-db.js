require('dotenv').config();

const pool = require('./db');

async function testDatabaseConnection() {
    try {
        const result = await pool.query(`
            SELECT
                NOW() AS current_time,
                current_database() AS database_name,
                current_user AS database_user
        `);

        console.log('Database connection successful');
        console.log(result.rows[0]);
    } catch (error) {
        console.error('Database connection failed:', error);
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

testDatabaseConnection();
