require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');

const express = require('express');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);

const pool = require('./db');

const authRouter = require('./routes/auth');
const attendeesRouter = require('./routes/attendees');
const checkInsRouter = require('./routes/checkIns');
const sessionsRouter = require('./routes/sessions');
const roomsRouter = require('./routes/rooms');
const speakersRouter = require('./routes/speakers');

if (!process.env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET is not configured');
}

const app = express();
const PORT = process.env.PORT || 3000;
const frontendDist = path.resolve(__dirname, '../../frontend/dist');
const frontendIndex = path.join(frontendDist, 'index.html');

if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}

app.use(express.json());

app.use(
    session({
        name: 'conference.sid',
        store: new pgSession({
            pool,
            tableName: 'session',
            createTableIfMissing: false,
        }),
        secret: process.env.SESSION_SECRET,
        resave: false,
        saveUninitialized: false,
        cookie: {
            httpOnly: true,
            sameSite: 'lax',
            secure: process.env.NODE_ENV === 'production',
            maxAge: 8 * 60 * 60 * 1000,
        },
    })
);

app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        message: 'Conference Check-in API is running',
    });
});

app.use('/api/auth', authRouter);
app.use('/api/attendees', attendeesRouter);
app.use('/api/check-ins', checkInsRouter);
app.use('/api/sessions', sessionsRouter);
app.use('/api/rooms', roomsRouter);
app.use('/api/speakers', speakersRouter);

if (fs.existsSync(frontendDist)) {
    app.use(express.static(frontendDist));
}

app.use((req, res, next) => {
    if (
        req.method === 'GET'
        && !req.path.startsWith('/api/')
        && fs.existsSync(frontendIndex)
    ) {
        return res.sendFile(frontendIndex, (error) => {
            if (error) {
                next(error);
            }
        });
    }

    res.status(404).json({
        error: 'NOT_FOUND',
        message: 'API endpoint not found',
    });
});

app.use((error, req, res, next) => {
    console.error('API error:', error);

    if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
        return res.status(400).json({
            error: 'INVALID_JSON',
            message: 'Request body contains invalid JSON',
        });
    }

    res.status(500).json({
        error: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
    });
});

if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`Server running at http://localhost:${PORT}`);
    });
}

module.exports = app;
