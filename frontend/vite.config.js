import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import vuetify from 'vite-plugin-vuetify';

export default defineConfig({
    plugins: [
        vue(),
        vuetify({
            autoImport: true,
        }),
    ],
    server: {
        proxy: {
            '/api': {
                target: 'http://localhost:3000',
                changeOrigin: true,
                configure: (proxy) => {
                    proxy.on('error', (_error, request, response) => {
                        if (
                            !request.url?.startsWith('/api/sessions/events')
                            || response.writableEnded
                        ) {
                            return;
                        }

                        if (!response.headersSent) {
                            response.writeHead(200, {
                                'Content-Type': 'text/event-stream; charset=utf-8',
                                'Cache-Control': 'no-cache, no-transform',
                                'Connection': 'keep-alive',
                            });
                        }

                        response.end();
                    });
                },
            },
        },
    },
});
