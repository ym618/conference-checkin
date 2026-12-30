const API_BASE_URL = '/api';

class ApiError extends Error {
    constructor(message, status, code, data = null) {
        super(message);

        this.name = 'ApiError';
        this.status = status;
        this.code = code;
        this.data = data;
    }
}

async function request(url, options = {}) {
    let response;

    try {
        response = await fetch(url, {
            ...options,
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json',
                ...options.headers,
            },
        });
    } catch (error) {
        throw new ApiError(
            '無法連線至伺服器，請確認 Backend 是否正常運作。',
            0,
            'NETWORK_ERROR'
        );
    }

    let result;
    const responseText = await response.text();

    try {
        result = responseText ? JSON.parse(responseText) : null;
    } catch (error) {
        if (!response.ok) {
            throw new ApiError(
                '伺服器暫時無法處理請求，請確認 Backend 是否正常運作。',
                response.status,
                'SERVER_ERROR'
            );
        }

        throw new ApiError(
            '伺服器回應格式錯誤。',
            response.status,
            'INVALID_RESPONSE'
        );
    }

    if (!response.ok) {
        if ([502, 503, 504].includes(response.status)) {
            throw new ApiError(
                '目前無法連線至伺服器，請確認 Backend 是否正常運作。',
                response.status,
                'SERVER_UNAVAILABLE'
            );
        }

        throw new ApiError(
            result?.message || '請求失敗。',
            response.status,
            result?.error || 'REQUEST_FAILED',
            result?.data || null
        );
    }

    if (!result || typeof result !== 'object') {
        throw new ApiError(
            '伺服器回應格式錯誤。',
            response.status,
            'INVALID_RESPONSE'
        );
    }

    return result;
}

// Search attendees with optional keyword, status, and pagination.
export function searchAttendees({
    keyword = '',
    status = 'all',
    page = 1,
    limit = 20,
} = {}) {
    const params = new URLSearchParams({
        q: keyword,
        status,
        page: String(page),
        limit: String(limit),
    });

    return request(`${API_BASE_URL}/attendees?${params}`);
}

// Create an on-site registration.
export function createOnSiteAttendee({ companyName, name, phone = '' }) {
    return request(`${API_BASE_URL}/attendees/on-site`, {
        method: 'POST',
        body: JSON.stringify({
            companyName,
            name,
            phone,
        }),
    });
}

// Get attendee details by ticket code.
export function getAttendee(ticketCode) {
    return request(
        `${API_BASE_URL}/attendees/${encodeURIComponent(ticketCode)}`
    );
}

// Update the actual attendee's name.
export function updateAttendeeName(ticketCode, newName) {
    return request(
        `${API_BASE_URL}/attendees/${encodeURIComponent(ticketCode)}/name`,
        {
            method: 'PATCH',
            body: JSON.stringify({
                newName,
            }),
        }
    );
}

// Get attendee name change history.
export function getAttendeeChanges(ticketCode) {
    return request(
        `${API_BASE_URL}/attendees/${encodeURIComponent(ticketCode)}/changes`
    );
}

// Check in an attendee.
export function checkInAttendee(ticketCode) {
    return request(`${API_BASE_URL}/check-ins`, {
        method: 'POST',
        body: JSON.stringify({
            ticketCode,
        }),
    });
}
