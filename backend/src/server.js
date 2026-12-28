require('dotenv').config();

const express = require('express');

const attendeesRouter = require('./routes/attendees');
const checkInsRouter = require('./routes/checkIns');
const sessionsRouter = require('./routes/sessions');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        message: 'Conference Check-in API is running',
    });
});

app.use('/api/attendees', attendeesRouter);
app.use('/api/check-ins', checkInsRouter);
app.use('/api/sessions', sessionsRouter);

// Handle requests that do not match any route.
app.use((req, res) => {
    res.status(404).json({
        error: 'NOT_FOUND',
        message: 'API endpoint not found',
    });
});

// Centralized error handler.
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

app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});
