
require('dotenv').config();

const fs = require('node:fs/promises');
const path = require('node:path');

const pool = require('./db');

const MIGRATIONS_DIR = path.join(
    __dirname,
    '../database/migrations'
);

async function runMigrations() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version VARCHAR(255) PRIMARY KEY,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `);

        const files = await fs.readdir(MIGRATIONS_DIR);

        const migrations = files
            .filter((file) => /^\d+.*\.sql$/i.test(file))
            .sort();

        if (migrations.length === 0) {
            console.log('No migrations found');
            return;
        }

        for (const migration of migrations) {
            const client = await pool.connect();

            try {
                await client.query('BEGIN');

                const existing = await client.query(
                    `
                        SELECT version
                        FROM schema_migrations
                        WHERE version = $1
                    `,
                    [migration]
                );

                if (existing.rowCount > 0) {
                    await client.query('COMMIT');

                    console.log(`Skipped: ${migration}`);
                    continue;
                }

                const migrationPath = path.join(
                    MIGRATIONS_DIR,
                    migration
                );

                const sql = await fs.readFile(
                    migrationPath,
                    'utf8'
                );

                if (!sql.trim()) {
                    throw new Error(
                        `Migration file is empty: ${migration}`
                    );
                }

                console.log(`Running: ${migration}`);

                await client.query(sql);

                await client.query(
                    `
                        INSERT INTO schema_migrations (version)
                        VALUES ($1)
                    `,
                    [migration]
                );

                await client.query('COMMIT');

                console.log(`Completed: ${migration}`);
            } catch (error) {
                await client.query('ROLLBACK');

                throw error;
            } finally {
                client.release();
            }
        }

        console.log('All migrations completed');
    } finally {
        await pool.end();
    }
}

runMigrations().catch((error) => {
    console.error('Migration failed:', error);
    process.exitCode = 1;
});
