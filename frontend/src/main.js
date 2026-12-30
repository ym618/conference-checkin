import { createApp } from 'vue';

import 'vuetify/styles';
import '@mdi/font/css/materialdesignicons.css';

import App from './App.vue';
import router from './router';
import vuetify from './plugins/vuetify';

import './style.css';

createApp(App)
    .use(vuetify)
    .use(router)
    .mount('#app');

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/service-worker.js')
            .catch((error) => {
                console.error('Service worker registration failed:', error);
            });
    });
}
