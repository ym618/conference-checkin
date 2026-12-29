import { reactive } from 'vue';

import {
    getCurrentUser,
    login as loginRequest,
    logout as logoutRequest,
} from '../services/auth';

const state = reactive({
    user: null,
    initialized: false,
    loading: false,
});

let initializationPromise = null;

export async function initializeAuth() {
    if (state.initialized) {
        return state.user;
    }

    if (initializationPromise) {
        return initializationPromise;
    }

    initializationPromise = (async () => {
        try {
            const result = await getCurrentUser();

            state.user = result.data;
            state.initialized = true;
        } catch (error) {
            if (error.status === 401) {
                state.user = null;
                state.initialized = true;
            } else {
                throw error;
            }
        } finally {
            initializationPromise = null;
        }

        return state.user;
    })();

    return initializationPromise;
}

export async function login(username, password) {
    state.loading = true;

    try {
        await loginRequest(username, password);

        const result = await getCurrentUser();

        state.user = result.data;
        state.initialized = true;

        return state.user;
    } finally {
        state.loading = false;
    }
}

export async function logout() {
    state.loading = true;

    try {
        await logoutRequest();
    } finally {
        state.user = null;
        state.initialized = true;
        state.loading = false;
    }
}

export function hasRole(...roles) {
    return Boolean(
        state.user && roles.includes(state.user.role)
    );
}

export { state as authState };
