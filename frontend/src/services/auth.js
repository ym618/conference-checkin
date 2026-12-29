const API_BASE_URL = '/api';

class AuthError extends Error {
    constructor(message, status, code) {
        super(message);

        this.name = 'AuthError';
        this.status = status;
        this.code = code;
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
        throw new AuthError(
            '無法連線至伺服器，請確認 Backend 是否正常運作。',
            0,
            'NETWORK_ERROR'
        );
    }

    let result;

    try {
        const responseText = await response.text();
        result = responseText ? JSON.parse(responseText) : null;
    } catch (error) {
        throw new AuthError(
            '伺服器回應格式錯誤。',
            response.status,
            'INVALID_RESPONSE'
        );
    }

    if (!response.ok) {
        throw new AuthError(
            result?.message || '請求失敗。',
            response.status,
            result?.error || 'REQUEST_FAILED'
        );
    }

    if (!result || typeof result !== 'object') {
        throw new AuthError(
            '伺服器回應格式錯誤。',
            response.status,
            'INVALID_RESPONSE'
        );
    }

    return result;
}

export function login(username, password) {
    return request(`${API_BASE_URL}/auth/login`, {
        method: 'POST',
        body: JSON.stringify({
            username,
            password,
        }),
    });
}

export function logout() {
    return request(`${API_BASE_URL}/auth/logout`, {
        method: 'POST',
    });
}

export function getCurrentUser() {
    return request(`${API_BASE_URL}/auth/me`);
}
