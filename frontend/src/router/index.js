import { createRouter, createWebHistory } from 'vue-router';
import { initializeAuth, authState } from '../stores/auth';

import LoginView from '../views/LoginView.vue';
import ScheduleView from '../views/ScheduleView.vue';
import AttendeesView from '../views/AttendeesView.vue';
import AdminSessionsView from '../views/AdminSessionsView.vue';

const router = createRouter({
    history: createWebHistory(),
    routes: [
        {
            path: '/login',
            name: 'login',
            component: LoginView,
            meta: {
                guestOnly: true,
            },
        },
        {
            path: '/',
            name: 'schedule',
            component: ScheduleView,
        },
        {
            path: '/staff/attendees',
            name: 'staff-attendees',
            component: AttendeesView,
            meta: {
                requiresAuth: true,
                roles: ['admin', 'staff'],
            },
        },
        {
            path: '/admin/sessions',
            name: 'admin-sessions',
            component: AdminSessionsView,
            meta: {
                requiresAuth: true,
                roles: ['admin'],
            },
        },
    ],
});

router.beforeEach(async (to) => {
    try {
        await initializeAuth();
    } catch (error) {
        // Public pages, including the schedule, must remain accessible offline.
        // Protected pages still require a successful authentication check.
        console.warn('Unable to initialize authentication:', error);

        if (to.meta.requiresAuth) {
            return {
                name: 'login',
                query: {
                    redirect: to.fullPath,
                },
            };
        }

        return true;
    }

    const isAuthenticated = Boolean(authState.user);

    if (to.meta.requiresAuth && !isAuthenticated) {
        return {
            name: 'login',
            query: {
                redirect: to.fullPath,
            },
        };
    }

    if (to.meta.guestOnly && isAuthenticated) {
        return {
            name: 'schedule',
        };
    }

    if (
        to.meta.roles
        && !to.meta.roles.includes(authState.user?.role)
    ) {
        return {
            name: 'schedule',
        };
    }

    return true;
});

export default router;
