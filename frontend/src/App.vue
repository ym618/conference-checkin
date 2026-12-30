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
            <v-container class="d-flex align-center py-0">
                <v-app-bar-title class="font-weight-bold">
                    Conference Check-in
                </v-app-bar-title>

                <template v-if="authState.user">
                    <v-btn
                        to="/"
                        variant="text"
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
                    >
                        參加者管理
                    </v-btn>

                    <v-btn
                        v-if="authState.user.role === 'admin'"
                        to="/admin/sessions"
                        variant="text"
                    >
                        議程管理
                    </v-btn>

                    <v-spacer />

                    <div class="text-body-2 text-medium-emphasis mr-3 d-none d-sm-block">
                        {{ authState.user.username }}
                    </div>

                    <v-chip
                        size="small"
                        color="primary"
                        variant="tonal"
                        class="mr-2"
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
