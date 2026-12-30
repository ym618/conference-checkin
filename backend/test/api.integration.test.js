const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const test = require('node:test');

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test('API integration: session publishing and concurrent check-in', {
    skip: testDatabaseUrl
        ? false
        : 'Set TEST_DATABASE_URL to a dedicated disposable PostgreSQL database',
}, async (t) => {
    process.env.DATABASE_URL = testDatabaseUrl;
    process.env.SESSION_SECRET = 'conference-checkin-test-secret';
    process.env.NODE_ENV = 'test';

    const backendDirectory = path.resolve(__dirname, '..');
    const migration = spawnSync(
        process.execPath,
        ['src/migrate.js'],
        {
            cwd: backendDirectory,
            env: {
                ...process.env,
                DATABASE_URL: testDatabaseUrl,
            },
            encoding: 'utf8',
        }
    );

    assert.equal(
        migration.status,
        0,
        `Database migrations failed.\n${migration.stdout}\n${migration.stderr}`
    );

    const pool = require('../src/db');
    const app = require('../src/server');
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
    const username = `test_admin_${suffix}`;
    const ticketCode = `TEST-${suffix}`;
    const companyName = `Test Company ${suffix}`;
    const roomName = `Test Room ${suffix}`;

    let staffId;
    let companyId;
    let attendeeId;
    let onSiteAttendeeId;
    let roomId;
    let createdSessionId;
    let server;

    t.after(async () => {
        if (server) {
            server.closeAllConnections();
            await new Promise((resolve, reject) => {
                server.close((error) => {
                    if (error) {
                        reject(error);
                    } else {
                        resolve();
                    }
                });
            });
        }

        if (createdSessionId) {
            await pool.query(
                'DELETE FROM session_events WHERE session_id = $1',
                [createdSessionId]
            );
            await pool.query(
                'DELETE FROM sessions WHERE id = $1',
                [createdSessionId]
            );
        }

        if (attendeeId) {
            await pool.query(
                'DELETE FROM check_ins WHERE attendee_id = $1',
                [attendeeId]
            );
            await pool.query(
                'DELETE FROM attendee_changes WHERE attendee_id = $1',
                [attendeeId]
            );
            await pool.query(
                'DELETE FROM attendees WHERE id = $1',
                [attendeeId]
            );
        }

        if (onSiteAttendeeId) {
            await pool.query(
                'DELETE FROM attendees WHERE id = $1',
                [onSiteAttendeeId]
            );
        }

        if (roomId) {
            await pool.query('DELETE FROM rooms WHERE id = $1', [roomId]);
        }

        if (companyId) {
            await pool.query('DELETE FROM companies WHERE id = $1', [companyId]);
        }

        if (staffId) {
            await pool.query('DELETE FROM staff_users WHERE id = $1', [staffId]);
        }

        await pool.end();
    });

    const bcrypt = require('bcryptjs');
    const password = 'Test-password-123!';
    const passwordHash = await bcrypt.hash(password, 4);

    const staffResult = await pool.query(
        `
        INSERT INTO staff_users (username, password_hash, role)
        VALUES ($1, $2, 'admin')
        RETURNING id
        `,
        [username, passwordHash]
    );
    staffId = staffResult.rows[0].id;

    const companyResult = await pool.query(
        'INSERT INTO companies (name) VALUES ($1) RETURNING id',
        [companyName]
    );
    companyId = companyResult.rows[0].id;

    const attendeeResult = await pool.query(
        `
        INSERT INTO attendees (
            company_id,
            registered_name,
            name,
            ticket_code
        )
        VALUES ($1, 'Registered Test Attendee', 'Test Attendee', $2)
        RETURNING id
        `,
        [companyId, ticketCode]
    );
    attendeeId = attendeeResult.rows[0].id;

    const roomResult = await pool.query(
        'INSERT INTO rooms (name) VALUES ($1) RETURNING id',
        [roomName]
    );
    roomId = roomResult.rows[0].id;

    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
    });

    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            username,
            password,
        }),
    });

    assert.equal(loginResponse.status, 200);

    const cookie = loginResponse.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie, 'Login should return a session cookie');

    await t.test('session creation and update persist their events', async () => {
        const createResponse = await fetch(`${baseUrl}/api/sessions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Cookie: cookie,
            },
            body: JSON.stringify({
                title: `Test Session ${suffix}`,
                description: 'Created by the automated integration test',
                roomId: Number(roomId),
                startsAt: '2026-12-28T08:00:00+08:00',
                endsAt: '2026-12-28T08:50:00+08:00',
                speakerIds: [],
            }),
        });

        assert.equal(createResponse.status, 201);
        const created = await createResponse.json();
        createdSessionId = created.data.id;

        const createEvent = await pool.query(
            `
            SELECT event_type, payload
            FROM session_events
            WHERE id = $1
            `,
            [created.event.id]
        );

        assert.equal(createEvent.rowCount, 1);
        assert.equal(createEvent.rows[0].event_type, 'session.created');
        assert.equal(
            String(createEvent.rows[0].payload.id),
            String(createdSessionId)
        );

        const updateResponse = await fetch(
            `${baseUrl}/api/sessions/${createdSessionId}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Cookie: cookie,
                },
                body: JSON.stringify({
                    title: `Updated Test Session ${suffix}`,
                }),
            }
        );

        assert.equal(updateResponse.status, 200);

        const updateEvent = await pool.query(
            `
            SELECT event_type, payload
            FROM session_events
            WHERE session_id = $1
            ORDER BY id
            `,
            [createdSessionId]
        );

        assert.deepEqual(
            updateEvent.rows.map((row) => row.event_type),
            ['session.created', 'session.updated']
        );
        assert.equal(
            updateEvent.rows[1].payload.title,
            `Updated Test Session ${suffix}`
        );
    });

    await t.test('staff can create an on-site registration and reuse an existing company', async () => {
        const response = await fetch(`${baseUrl}/api/attendees/on-site`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Cookie: cookie,
            },
            body: JSON.stringify({
                companyName: companyName.toLocaleLowerCase('en'),
                name: 'On-site Test Attendee',
                phone: '0912345678',
            }),
        });

        assert.equal(response.status, 201);
        const result = await response.json();
        onSiteAttendeeId = result.data.id;

        assert.equal(result.data.company_name, companyName);
        assert.equal(result.data.registered_name, 'On-site Test Attendee');
        assert.equal(result.data.name, 'On-site Test Attendee');
        assert.equal(result.data.phone, '0912345678');
        assert.match(result.data.ticket_code, /^ONSITE-\d{8}-[A-F0-9]{16}$/);
        assert.equal(result.data.checked_in_at, null);

        const stored = await pool.query(
            `
            SELECT company_id, registered_name, name, ticket_code
            FROM attendees
            WHERE id = $1
            `,
            [onSiteAttendeeId]
        );

        assert.equal(stored.rowCount, 1);
        assert.equal(String(stored.rows[0].company_id), String(companyId));
        assert.equal(stored.rows[0].registered_name, 'On-site Test Attendee');
        assert.equal(stored.rows[0].name, 'On-site Test Attendee');
    });

    await t.test('check-in events reach connected staff and concurrent requests create one record', async () => {
        const streamController = new AbortController();
        const streamResponse = await fetch(
            `${baseUrl}/api/check-ins/events`,
            {
                headers: {
                    Cookie: cookie,
                },
                signal: streamController.signal,
            }
        );

        assert.equal(streamResponse.status, 200);
        assert.match(
            streamResponse.headers.get('content-type'),
            /text\\/event-stream/
        );

        const reader = streamResponse.body.getReader();
        let streamText = '';

        try {
            const requests = await Promise.all([
                fetch(`${baseUrl}/api/check-ins`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Cookie: cookie,
                    },
                    body: JSON.stringify({ ticketCode }),
                }),
                fetch(`${baseUrl}/api/check-ins`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Cookie: cookie,
                    },
                    body: JSON.stringify({ ticketCode }),
                }),
            ]);

            assert.deepEqual(
                requests.map((response) => response.status).sort(),
                [201, 409]
            );

            let eventFound = false;
            const deadline = Date.now() + 5000;

            while (!eventFound && Date.now() < deadline) {
                const { done, value } = await reader.read();

                if (done) {
                    break;
                }

                streamText += new TextDecoder().decode(value);
                eventFound = streamText.includes('event: check-in');
            }

            assert.equal(
                eventFound,
                true,
                'A committed check-in should be sent through the SSE stream'
            );

            const eventBlock = streamText
                .split('\\n\\n')
                .find((block) => block.includes('event: check-in'));

            assert.ok(eventBlock);
            assert.match(eventBlock, new RegExp(`^id: \\d+const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const test = require('node:test');

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test('API integration: session publishing and concurrent check-in', {
    skip: testDatabaseUrl
        ? false
        : 'Set TEST_DATABASE_URL to a dedicated disposable PostgreSQL database',
}, async (t) => {
    process.env.DATABASE_URL = testDatabaseUrl;
    process.env.SESSION_SECRET = 'conference-checkin-test-secret';
    process.env.NODE_ENV = 'test';

    const backendDirectory = path.resolve(__dirname, '..');
    const migration = spawnSync(
        process.execPath,
        ['src/migrate.js'],
        {
            cwd: backendDirectory,
            env: {
                ...process.env,
                DATABASE_URL: testDatabaseUrl,
            },
            encoding: 'utf8',
        }
    );

    assert.equal(
        migration.status,
        0,
        `Database migrations failed.\n${migration.stdout}\n${migration.stderr}`
    );

    const pool = require('../src/db');
    const app = require('../src/server');
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
    const username = `test_admin_${suffix}`;
    const ticketCode = `TEST-${suffix}`;
    const companyName = `Test Company ${suffix}`;
    const roomName = `Test Room ${suffix}`;

    let staffId;
    let companyId;
    let attendeeId;
    let onSiteAttendeeId;
    let roomId;
    let createdSessionId;
    let server;

    t.after(async () => {
        if (server) {
            server.closeAllConnections();
            await new Promise((resolve, reject) => {
                server.close((error) => {
                    if (error) {
                        reject(error);
                    } else {
                        resolve();
                    }
                });
            });
        }

        if (createdSessionId) {
            await pool.query(
                'DELETE FROM session_events WHERE session_id = $1',
                [createdSessionId]
            );
            await pool.query(
                'DELETE FROM sessions WHERE id = $1',
                [createdSessionId]
            );
        }

        if (attendeeId) {
            await pool.query(
                'DELETE FROM check_ins WHERE attendee_id = $1',
                [attendeeId]
            );
            await pool.query(
                'DELETE FROM attendee_changes WHERE attendee_id = $1',
                [attendeeId]
            );
            await pool.query(
                'DELETE FROM attendees WHERE id = $1',
                [attendeeId]
            );
        }

        if (onSiteAttendeeId) {
            await pool.query(
                'DELETE FROM attendees WHERE id = $1',
                [onSiteAttendeeId]
            );
        }

        if (roomId) {
            await pool.query('DELETE FROM rooms WHERE id = $1', [roomId]);
        }

        if (companyId) {
            await pool.query('DELETE FROM companies WHERE id = $1', [companyId]);
        }

        if (staffId) {
            await pool.query('DELETE FROM staff_users WHERE id = $1', [staffId]);
        }

        await pool.end();
    });

    const bcrypt = require('bcryptjs');
    const password = 'Test-password-123!';
    const passwordHash = await bcrypt.hash(password, 4);

    const staffResult = await pool.query(
        `
        INSERT INTO staff_users (username, password_hash, role)
        VALUES ($1, $2, 'admin')
        RETURNING id
        `,
        [username, passwordHash]
    );
    staffId = staffResult.rows[0].id;

    const companyResult = await pool.query(
        'INSERT INTO companies (name) VALUES ($1) RETURNING id',
        [companyName]
    );
    companyId = companyResult.rows[0].id;

    const attendeeResult = await pool.query(
        `
        INSERT INTO attendees (
            company_id,
            registered_name,
            name,
            ticket_code
        )
        VALUES ($1, 'Registered Test Attendee', 'Test Attendee', $2)
        RETURNING id
        `,
        [companyId, ticketCode]
    );
    attendeeId = attendeeResult.rows[0].id;

    const roomResult = await pool.query(
        'INSERT INTO rooms (name) VALUES ($1) RETURNING id',
        [roomName]
    );
    roomId = roomResult.rows[0].id;

    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
    });

    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            username,
            password,
        }),
    });

    assert.equal(loginResponse.status, 200);

    const cookie = loginResponse.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie, 'Login should return a session cookie');

    await t.test('session creation and update persist their events', async () => {
        const createResponse = await fetch(`${baseUrl}/api/sessions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Cookie: cookie,
            },
            body: JSON.stringify({
                title: `Test Session ${suffix}`,
                description: 'Created by the automated integration test',
                roomId: Number(roomId),
                startsAt: '2026-12-28T08:00:00+08:00',
                endsAt: '2026-12-28T08:50:00+08:00',
                speakerIds: [],
            }),
        });

        assert.equal(createResponse.status, 201);
        const created = await createResponse.json();
        createdSessionId = created.data.id;

        const createEvent = await pool.query(
            `
            SELECT event_type, payload
            FROM session_events
            WHERE id = $1
            `,
            [created.event.id]
        );

        assert.equal(createEvent.rowCount, 1);
        assert.equal(createEvent.rows[0].event_type, 'session.created');
        assert.equal(
            String(createEvent.rows[0].payload.id),
            String(createdSessionId)
        );

        const updateResponse = await fetch(
            `${baseUrl}/api/sessions/${createdSessionId}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Cookie: cookie,
                },
                body: JSON.stringify({
                    title: `Updated Test Session ${suffix}`,
                }),
            }
        );

        assert.equal(updateResponse.status, 200);

        const updateEvent = await pool.query(
            `
            SELECT event_type, payload
            FROM session_events
            WHERE session_id = $1
            ORDER BY id
            `,
            [createdSessionId]
        );

        assert.deepEqual(
            updateEvent.rows.map((row) => row.event_type),
            ['session.created', 'session.updated']
        );
        assert.equal(
            updateEvent.rows[1].payload.title,
            `Updated Test Session ${suffix}`
        );
    });

    await t.test('staff can create an on-site registration and reuse an existing company', async () => {
        const response = await fetch(`${baseUrl}/api/attendees/on-site`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Cookie: cookie,
            },
            body: JSON.stringify({
                companyName: companyName.toLocaleLowerCase('en'),
                name: 'On-site Test Attendee',
                phone: '0912345678',
            }),
        });

        assert.equal(response.status, 201);
        const result = await response.json();
        onSiteAttendeeId = result.data.id;

        assert.equal(result.data.company_name, companyName);
        assert.equal(result.data.registered_name, 'On-site Test Attendee');
        assert.equal(result.data.name, 'On-site Test Attendee');
        assert.equal(result.data.phone, '0912345678');
        assert.match(result.data.ticket_code, /^ONSITE-\d{8}-[A-F0-9]{16}$/);
        assert.equal(result.data.checked_in_at, null);

        const stored = await pool.query(
            `
            SELECT company_id, registered_name, name, ticket_code
            FROM attendees
            WHERE id = $1
            `,
            [onSiteAttendeeId]
        );

        assert.equal(stored.rowCount, 1);
        assert.equal(String(stored.rows[0].company_id), String(companyId));
        assert.equal(stored.rows[0].registered_name, 'On-site Test Attendee');
        assert.equal(stored.rows[0].name, 'On-site Test Attendee');
    });

, 'm'));
            assert.match(
                eventBlock,
                new RegExp(`"ticketCode":"${ticketCode}"`)
            );

            const checkInResult = await pool.query(
                'SELECT id FROM check_ins WHERE attendee_id = $1',
                [attendeeId]
            );

            assert.equal(
                checkInResult.rowCount,
                1,
                'Concurrent requests must leave exactly one check-in record'
            );
        } finally {
            streamController.abort();
            await reader.cancel().catch(() => {});
        }
    });
});
