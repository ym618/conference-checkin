export async function getSessions(date) {
    const params = new URLSearchParams();

    if (date) {
        params.set('date', date);
    }

    const response = await fetch(`/api/sessions?${params.toString()}`);

    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }

    const result = await response.json();

    if (
        !Array.isArray(result.data)
        || typeof result.eventCursor !== 'string'
    ) {
        throw new Error('Invalid sessions response');
    }

    return {
        data: result.data,
        eventCursor: result.eventCursor,
    };
}

export function createSessionEventSource(eventCursor) {
    return new EventSource(
        `/api/sessions/events?after=${encodeURIComponent(eventCursor)}`
    );
}
