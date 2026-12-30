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

    const responseText = await response.text();

    let result;

    try {
        result = responseText ? JSON.parse(responseText) : null;
    } catch (error) {
        throw new ApiError(
            '伺服器回應格式錯誤。',
            response.status,
            'INVALID_RESPONSE'
        );
    }

    if (!response.ok) {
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

export async function getRooms() {
    const result = await request(`${API_BASE_URL}/rooms`);

    if (!Array.isArray(result.data)) {
        throw new ApiError(
            '會議室資料格式錯誤。',
            200,
            'INVALID_RESPONSE'
        );
    }

    return result.data.map((room) => ({
        ...room,
        id: String(room.id),
    }));
}

export async function getSpeakers() {
    const result = await request(`${API_BASE_URL}/speakers`);

    if (!Array.isArray(result.data)) {
        throw new ApiError(
            '講師資料格式錯誤。',
            200,
            'INVALID_RESPONSE'
        );
    }

    return result.data.map((speaker) => ({
        ...speaker,
        id: String(speaker.id),
    }));
}

export async function createSession(payload) {
    return request(`${API_BASE_URL}/sessions`, {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export async function updateSession(sessionId, payload) {
    return request(
        `${API_BASE_URL}/sessions/${encodeURIComponent(sessionId)}`,
        {
            method: 'PATCH',
            body: JSON.stringify(payload),
        }
    );
}

export async function cancelSession(sessionId) {
    return request(
        `${API_BASE_URL}/sessions/${encodeURIComponent(sessionId)}/cancel`,
        {
            method: 'POST',
        }
    );
}

export async function restoreSession(sessionId) {
    return request(
        `${API_BASE_URL}/sessions/${encodeURIComponent(sessionId)}/restore`,
        {
            method: 'POST',
        }
    );
}
