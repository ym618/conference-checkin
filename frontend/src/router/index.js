import { createRouter, createWebHistory } from 'vue-router';

import ScheduleView from '../views/ScheduleView.vue';
import AttendeesView from '../views/AttendeesView.vue';

const router = createRouter({
    history: createWebHistory(),
    routes: [
        {
            path: '/',
            name: 'schedule',
            component: ScheduleView,
        },
        {
            path: '/staff/attendees',
            name: 'staff-attendees',
            component: AttendeesView,
        },
    ],
});

export default router;
