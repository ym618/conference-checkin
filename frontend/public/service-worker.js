const STATIC_CACHE = 'conference-static-v2';
const SCHEDULE_CACHE = 'conference-schedule-v2';

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        await caches.delete(STATIC_CACHE);
        const cache = await caches.open(STATIC_CACHE);
        const response = await fetch('/');
        const html = await response.text();

        await cache.put('/', new Response(html, {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
        }));

        const assets = [
            ...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g),
        ].map((match) => match[1]);

        await Promise.all(
            assets.map(async (asset) => {
                try {
                    await cache.add(asset);
                } catch (error) {
                    // A failed optional asset cache must not block installation.
                }
            })
        );

        // Warm the public agenda cache during installation. The first page load
        // may have requested the agenda before this worker took control.
        try {
            const scheduleRequest = new Request('/api/sessions?');
            const scheduleResponse = await fetch(scheduleRequest);

            if (scheduleResponse.ok) {
                const scheduleHeaders = new Headers(scheduleResponse.headers);
                scheduleHeaders.set('X-Cached-At', new Date().toISOString());

                await caches.open(SCHEDULE_CACHE).then((scheduleCache) => {
                    return scheduleCache.put(
                        scheduleRequest,
                        new Response(scheduleResponse.body, {
                            status: scheduleResponse.status,
                            statusText: scheduleResponse.statusText,
                            headers: scheduleHeaders,
                        })
                    );
                });
            }
        } catch (error) {
            // The app can still install; a later online request can warm the cache.
        }
    })());

    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) => Promise.all(
            keys
                .filter((key) => ![STATIC_CACHE, SCHEDULE_CACHE].includes(key))
                .map((key) => caches.delete(key))
        ))
    );

    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    const url = new URL(request.url);

    if (
        request.method !== 'GET'
        || url.origin !== self.location.origin
    ) {
        return;
    }

    if (url.pathname === '/api/sessions/events') {
        return;
    }

    if (url.pathname === '/api/sessions') {
        event.respondWith((async () => {
            const cache = await caches.open(SCHEDULE_CACHE);

            try {
                const response = await fetch(request);

                if (!response.ok) {
                    return response;
                }

                const headers = new Headers(response.headers);
                headers.set('X-Cached-At', new Date().toISOString());

                const cacheableResponse = new Response(
                    await response.clone().arrayBuffer(),
                    {
                        status: response.status,
                        statusText: response.statusText,
                        headers,
                    }
                );

                await cache.put(request, cacheableResponse.clone());

                return cacheableResponse;
            } catch (error) {
                const cached = await cache.match(request);

                if (!cached) {
                    throw error;
                }

                const headers = new Headers(cached.headers);
                headers.set('X-Offline-Cache', 'true');

                return new Response(await cached.arrayBuffer(), {
                    status: cached.status,
                    statusText: cached.statusText,
                    headers,
                });
            }
        })());

        return;
    }

    if (url.pathname.startsWith('/api/')) {
        return;
    }

    if (request.mode === 'navigate') {
        event.respondWith((async () => {
            try {
                const response = await fetch(request);

                if (response.ok) {
                    const cache = await caches.open(STATIC_CACHE);
                    await cache.put('/', response.clone());
                }

                return response;
            } catch (error) {
                const cache = await caches.open(STATIC_CACHE);
                const cached = await cache.match('/');

                if (cached) {
                    return cached;
                }

                throw error;
            }
        })());

        return;
    }

    if (
        ['script', 'style', 'font', 'image'].includes(request.destination)
    ) {
        event.respondWith((async () => {
            const cache = await caches.open(STATIC_CACHE);
            const cached = await cache.match(request);

            if (cached) {
                return cached;
            }

            const response = await fetch(request);

            if (response.ok) {
                await cache.put(request, response.clone());
            }

            return response;
        })());
    }
});
