<script setup>
import { useRouter } from 'vue-router';

import {
    authState,
    logout,
} from './stores/auth';

const router = useRouter();

async function handleLogout() {
    try {
        await logout();
    } catch (error) {
        console.error('Logout request failed:', error);
    }

    await router.replace({
        name: 'login',
    });
}
</script>

<template>
    <v-app>
        <v-app-bar
            color="surface"
            elevation="1"
        >
            <v-container class="d-flex align-center py-0 app-bar-content">
                <v-app-bar-title class="font-weight-bold app-bar-title">
                    大橡研討會
                </v-app-bar-title>

                <template v-if="authState.user">
                    <v-btn
                        to="/"
                        variant="text"
                        class="app-nav-button"
                    >
                        議程
                    </v-btn>

                    <v-btn
                        v-if="
                            authState.user.role === 'admin'
                            || authState.user.role === 'staff'
                        "
                        to="/staff/attendees"
                        variant="text"
                        class="app-nav-button"
                    >
                        參加者管理
                    </v-btn>

                    <v-btn
                        v-if="authState.user.role === 'admin'"
                        to="/admin/sessions"
                        variant="text"
                        class="app-nav-button"
                    >
                        議程管理
                    </v-btn>

                    <v-spacer />

                    <div class="app-username text-body-2 text-medium-emphasis mr-3">
                        {{ authState.user.username }}
                    </div>

                    <v-chip
                        size="small"
                        color="primary"
                        variant="tonal"
                        class="app-role-chip mr-2"
                    >
                        {{ authState.user.role === 'admin' ? 'Admin' : 'Staff' }}
                    </v-chip>

                    <v-btn
                        icon="mdi-logout"
                        variant="text"
                        aria-label="登出"
                        @click="handleLogout"
                    />
                </template>


                <template v-else>
                    <v-spacer />

                    <v-btn
                        to="/login"
                        color="primary"
                        variant="text"
                    >
                        工作人員登入
                    </v-btn>
                </template>
            </v-container>
        </v-app-bar>

        <v-main>
            <router-view />
        </v-main>
    </v-app>
</template>

<style scoped>
.app-bar-content {
    min-width: 0;
}

@media (max-width: 599px) {
    .app-bar-title {
        display: none;
    }

    .app-nav-button {
        min-width: 0;
        padding-inline: 6px;
        font-size: 0.8125rem;
        letter-spacing: 0;
    }

    .app-username {
        margin-right: 6px !important;
        font-size: 0.75rem !important;
    }

    .app-role-chip {
        margin-right: 0 !important;
        padding-inline: 6px;
    }
}
</style>
