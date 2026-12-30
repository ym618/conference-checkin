<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';

import {
    createSessionEventSource,
    getSessions,
} from '../services/sessions';

const timeZone = 'Asia/Taipei';

const selectedDate = ref(null);
const selectedTimeSlot = ref('all');
const selectedRoomId = ref(null);

const sessions = ref([]);
const eventCursor = ref('0');

const loading = ref(false);
const errorMessage = ref('');
const connectionStatus = ref('disconnected');
const lastUpdatedAt = ref(null);
const isOnline = ref(typeof navigator === 'undefined' ? true : navigator.onLine);
const usingOfflineCache = ref(false);

let requestId = 0;
let eventSource = null;
let highlightTimer = null;
let offlineCacheRetryTimer = null;
let offlineCacheRetryAttempt = 0;

const offlineCacheRetryDelays = [3000, 5000, 10000, 20000, 30000];

const snackbarSession = ref(null);
const highlightedSessionId = ref(null);
const previewSession = ref(null);

function closeEventSource() {
    if (eventSource) {
        eventSource.close();
        eventSource = null;
    }

    connectionStatus.value = 'disconnected';
}

function getTaipeiDateFrom(value) {
    const parts = new Intl.DateTimeFormat('en', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(new Date(value));

    const values = Object.fromEntries(
        parts.map(({ type, value }) => [type, value])
    );

    return `${values.year}-${values.month}-${values.day}`;
}

function isSessionOnDate(session, date) {
    const dayStart = new Date(`${date}T00:00:00+08:00`).getTime();
    const dayEnd = dayStart + 24 * 60 * 60 * 1000;
    const startsAt = new Date(session.starts_at).getTime();
    const endsAt = new Date(session.ends_at).getTime();

    return startsAt < dayEnd && endsAt > dayStart;
}

function sortSessions(items) {
    return [...items].sort((a, b) => {
        return new Date(a.starts_at) - new Date(b.starts_at);
    });
}

function applySessionEvent(event) {
    try {
        const data = JSON.parse(event.data);
        const session = data.payload;

        if (
            !session
            || session.id === undefined
        ) {
            return;
        }

        const eventMessages = {
            'session.created': '議程已新增',
            'session.updated': '議程已更新',
            'session.cancelled': '場次已取消',
            'session.restored': '場次已恢復',
        };

        const eventMessage = eventMessages[event.type];

        if (eventMessage) {
            const dateText = new Intl.DateTimeFormat('zh-TW', {
                timeZone,
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).format(new Date(session.starts_at));
            const timeText = `${formatTime(session.starts_at)}–${formatTime(session.ends_at)}`;
            const roomName = session.room?.name || '未指定會議室';

            showSnackbar(
                `${eventMessage}：${session.title}｜${dateText} ${timeText}｜${roomName}`,
                'success',
                session
            );
        }

        const sessionId = String(session.id);

        const existingIndex = sessions.value.findIndex(
            (item) => String(item.id) === sessionId
        );

        const updatedSessions = [...sessions.value];

        if (existingIndex === -1) {
            updatedSessions.push(session);
        } else {
            updatedSessions[existingIndex] = session;
        }

        sessions.value = sortSessions(updatedSessions);
        lastUpdatedAt.value = new Date();
    } catch (error) {
        console.error('Failed to process session event:', error);
    }
}

function connectEventSource(cursor) {
    closeEventSource();

    const source = createSessionEventSource(cursor);

    eventSource = source;
    connectionStatus.value = 'connecting';

    const eventTypes = [
        'session.created',
        'session.updated',
        'session.cancelled',
        'session.restored',
    ];

    for (const eventType of eventTypes) {
        source.addEventListener(eventType, (event) => {
            if (eventSource !== source) {
                return;
            }

            applySessionEvent(event);
        });
    }

    source.onopen = () => {
        if (eventSource === source) {
            connectionStatus.value = 'connected';
        }
    };

    source.onerror = () => {
        if (eventSource === source) {
            connectionStatus.value = 'reconnecting';
        }
    };
}

function clearOfflineCacheRetry() {
    if (offlineCacheRetryTimer) {
        window.clearTimeout(offlineCacheRetryTimer);
        offlineCacheRetryTimer = null;
    }
}

function scheduleOfflineCacheRetry() {
    clearOfflineCacheRetry();

    if (!usingOfflineCache.value || !navigator.onLine) {
        return;
    }

    const delayIndex = Math.min(
        offlineCacheRetryAttempt,
        offlineCacheRetryDelays.length - 1
    );
    const delay = offlineCacheRetryDelays[delayIndex];
    offlineCacheRetryAttempt += 1;

    offlineCacheRetryTimer = window.setTimeout(() => {
        offlineCacheRetryTimer = null;

        if (usingOfflineCache.value && navigator.onLine) {
            loadSessions();
        }
    }, delay);
}

async function loadSessions() {
    clearOfflineCacheRetry();

    const currentRequestId = ++requestId;

    closeEventSource();

    loading.value = sessions.value.length === 0 && !usingOfflineCache.value;
    errorMessage.value = '';

    try {
        const result = await getSessions();

        if (currentRequestId !== requestId) {
            return;
        }

        sessions.value = sortSessions(result.data);
        eventCursor.value = result.eventCursor;
        usingOfflineCache.value = result.fromCache;

        if (result.fromCache) {
            scheduleOfflineCacheRetry();
            if (result.cachedAt) {
                lastUpdatedAt.value = result.cachedAt;
            }
        } else {
            offlineCacheRetryAttempt = 0;
            lastUpdatedAt.value = new Date();
        }

        connectEventSource(result.eventCursor);
    } catch (error) {
        if (currentRequestId !== requestId) {
            return;
        }

        errorMessage.value = error.message;
        sessions.value = [];
        usingOfflineCache.value = false;
        showSnackbar(`無法取得議程資料：${error.message}`, 'error');
    } finally {
        if (currentRequestId === requestId) {
            loading.value = false;
        }
    }
}

watch(selectedDate, () => {
    selectedTimeSlot.value = 'all';
    selectedRoomId.value = null;
});

const activityDates = computed(() => {
    return [...new Set(
        sessions.value.map((session) => getTaipeiDateFrom(session.starts_at))
    )].sort();
});

const dateOptions = computed(() => {
    const labels = ['活動第一天', '活動第二天'];

    return activityDates.value.slice(0, 2).map((date, index) => ({
            title: `${labels[index]}（${formatShortDate(date)}）`,
            value: date,
        }));
});

const dateColorMap = computed(() => {
    return Object.fromEntries(
        activityDates.value.slice(0, 2).map((date, index) => [
            date,
            index === 0 ? 'primary' : 'deep-purple',
        ])
    );
});

const timeSlotOptions = [
    { title: '全部時段', value: 'all' },
    { title: '08:00–08:50', value: '08:00' },
    { title: '09:00–09:50', value: '09:00' },
    { title: '10:10–11:00', value: '10:10' },
    { title: '11:10–12:00', value: '11:10' },
    { title: '14:00–14:50', value: '14:00' },
    { title: '15:00–15:50', value: '15:00' },
    { title: '16:10–17:00', value: '16:10' },
    { title: '17:10–18:00', value: '17:10' },
];

const dateFilteredSessions = computed(() => {
    if (!selectedDate.value) {
        return sessions.value;
    }

    return sessions.value.filter((session) => {
        return isSessionOnDate(session, selectedDate.value);
    });
});

const roomOptions = computed(() => {
    const rooms = new Map();

    for (const session of dateFilteredSessions.value) {
        if (session.room) {
            rooms.set(session.room.id, {
                title: session.room.name,
                value: session.room.id,
            });
        }
    }

    return [
        {
            title: '全部會議室',
            value: null,
        },
        ...Array.from(rooms.values()),
    ];
});

const filteredSessions = computed(() => {
    return dateFilteredSessions.value.filter((session) => {
        const matchesTimeSlot = (
            selectedTimeSlot.value === 'all'
            || formatTime(session.starts_at) === selectedTimeSlot.value
        );
        const matchesRoom = (
            selectedRoomId.value === null
            || String(session.room?.id) === String(selectedRoomId.value)
        );

        return matchesTimeSlot && matchesRoom;
    });
});

function formatTime(value) {
    return new Intl.DateTimeFormat('zh-TW', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).format(new Date(value));
}

function formatLastUpdated(value) {
    return new Intl.DateTimeFormat('zh-TW', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
    }).format(value);
}

function formatShortDate(value) {
    return new Intl.DateTimeFormat('zh-TW', {
        timeZone,
        month: '2-digit',
        day: '2-digit',
    }).format(new Date(`${value}T00:00:00+08:00`));
}

function formatSessionDate(value) {
    const date = new Date(value);
    const dateText = new Intl.DateTimeFormat('zh-TW', {
        timeZone,
        month: '2-digit',
        day: '2-digit',
    }).format(date);
    const weekday = new Intl.DateTimeFormat('en-US', {
        timeZone,
        weekday: 'short',
    }).format(date);
    const weekdayLabels = {
        Sun: '日',
        Mon: '一',
        Tue: '二',
        Wed: '三',
        Thu: '四',
        Fri: '五',
        Sat: '六',
    };

    return `${dateText} (${weekdayLabels[weekday]})`;
}

function getSessionDateColor(session) {
    const date = getTaipeiDateFrom(session.starts_at);
    return dateColorMap.value[date] || 'primary';
}

const snackbar = ref(false);
const snackbarMessage = ref('');
const snackbarColor = ref('success');

function showSnackbar(message, color = 'success', session = null) {
    snackbarMessage.value = message;
    snackbarColor.value = color;
    snackbarSession.value = session;
    snackbar.value = true;
}

function clearHighlight() {
    if (highlightTimer) {
        window.clearTimeout(highlightTimer);
        highlightTimer = null;
    }

    highlightedSessionId.value = null;
}

function highlightSession(sessionId) {
    clearHighlight();
    highlightedSessionId.value = String(sessionId);

    highlightTimer = window.setTimeout(() => {
        highlightedSessionId.value = null;
        highlightTimer = null;
    }, 5000);
}

function showPreviewSession(session) {
    previewSession.value = session;
}

async function handleSnackbarClick() {
    const session = snackbarSession.value;

    if (!session) {
        return;
    }

    snackbar.value = false;

    const isVisibleInCurrentFilter = filteredSessions.value.some(
        (item) => String(item.id) === String(session.id)
    );

    if (!isVisibleInCurrentFilter) {
        showPreviewSession(session);
        return;
    }

    await nextTick();

    const card = document.getElementById(`session-card-${session.id}`);

    if (!card) {
        showPreviewSession(session);
        return;
    }

    card.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
    });

    highlightSession(session.id);
}

function handleOnline() {
    isOnline.value = true;
    loadSessions();
}

function handleOffline() {
    isOnline.value = false;
    clearOfflineCacheRetry();
}

onMounted(() => {
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    loadSessions();
});

onUnmounted(() => {
    clearOfflineCacheRetry();
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    closeEventSource();

    if (highlightTimer) {
        window.clearTimeout(highlightTimer);
    }
});
</script>

<template>
    <v-container class="py-6 py-sm-8" max-width="1440">
        <div class="mb-6">
            <h1 class="text-h4 font-weight-bold">
                Conference Schedule
            </h1>

            <p class="text-body-2 text-medium-emphasis mt-2">
                查看研討會場次與講者資訊
            </p>
        </div>

        <div class="d-flex flex-wrap align-center justify-end ga-2 mb-3">
            <span
                v-if="lastUpdatedAt"
                class="text-caption text-medium-emphasis"
                aria-live="polite"
            >
                最後更新：{{ formatLastUpdated(lastUpdatedAt) }}
            </span>
            <v-chip
                v-if="connectionStatus === 'connected'"
                color="success"
                size="small"
                variant="tonal"
            >
                即時更新已連線
            </v-chip>

            <v-chip
                v-else-if="connectionStatus === 'reconnecting'"
                color="warning"
                size="small"
                variant="tonal"
            >
                即時更新重新連線中
            </v-chip>

            <v-chip
                v-else-if="connectionStatus === 'connecting'"
                color="info"
                size="small"
                variant="tonal"
            >
                即時更新連線中
            </v-chip>
        </div>

        <v-row class="mb-4" align="center">
            <v-col cols="12" sm="6" md="4">
                <v-select
                    v-model="selectedDate"
                    :items="dateOptions"
                    label="選擇日期"
                    placeholder="請先選擇日期"
                    prepend-inner-icon="mdi-calendar"
                    variant="outlined"
                    density="comfortable"
                    hide-details
                />
            </v-col>

            <v-col cols="12" sm="6" md="4">
                <v-select
                    v-model="selectedTimeSlot"
                    :items="timeSlotOptions"
                    :disabled="!selectedDate"
                    label="選擇時段"
                    prepend-inner-icon="mdi-clock-outline"
                    variant="outlined"
                    density="comfortable"
                    hide-details
                />
            </v-col>

            <v-col cols="12" sm="6" md="4">
                <v-select
                    v-model="selectedRoomId"
                    :items="roomOptions"
                    label="會議室"
                    prepend-inner-icon="mdi-door"
                    variant="outlined"
                    density="comfortable"
                    hide-details
                />
            </v-col>
        </v-row>

        <v-alert
            v-if="usingOfflineCache || !isOnline"
            type="warning"
            variant="tonal"
            class="mb-4"
        >
            目前顯示的是上次成功載入的議程快取，可能不是最新版本。
            <span v-if="lastUpdatedAt">
                快取時間：{{ formatLastUpdated(lastUpdatedAt) }}。
            </span>
            網路恢復後會自動重新取得最新議程。
        </v-alert>

        <v-alert
            v-if="errorMessage"
            type="error"
            variant="tonal"
            class="mb-4"
        >
            無法取得議程資料：{{ errorMessage }}

            <template #append>
                <v-btn
                    variant="text"
                    color="error"
                    @click="loadSessions"
                >
                    重試
                </v-btn>
            </template>
        </v-alert>

        <div
            v-if="loading"
            class="d-flex justify-center py-12"
        >
            <v-progress-circular
                indeterminate
                color="primary"
            />
        </div>

        <v-alert
            v-else-if="!errorMessage && filteredSessions.length === 0"
            type="info"
            variant="tonal"
        >
            目前沒有符合條件的議程。
        </v-alert>

        <v-row v-else-if="!errorMessage">
            <v-col
                v-for="session in filteredSessions"
                :key="session.id"
                cols="12"
                sm="6"
                xl="4"
            >
                <v-card
                    :id="`session-card-${session.id}`"
                    variant="outlined"
                    rounded="lg"
                    :class="{
                        'session-cancelled': session.status === 'cancelled',
                        'session-highlighted': highlightedSessionId === String(session.id),
                    }"
                >
                    <v-card-text>
                        <div class="d-flex flex-wrap align-center ga-2 mb-3">
                            <div class="d-flex flex-wrap align-center ga-2">
                                <span class="text-subtitle-1 font-weight-bold">
                                    {{ formatTime(session.starts_at) }}
                                    –
                                    {{ formatTime(session.ends_at) }}
                                </span>

                                <v-chip
                                    :color="getSessionDateColor(session)"
                                    size="small"
                                    variant="tonal"
                                >
                                    {{ formatSessionDate(session.starts_at) }}
                                </v-chip>
                            </div>

                            <v-spacer />

                            <v-chip
                                v-if="session.status === 'cancelled'"
                                color="error"
                                size="small"
                                variant="tonal"
                            >
                                已取消
                            </v-chip>

                            <v-chip
                                v-else
                                color="success"
                                size="small"
                                variant="tonal"
                            >
                                正常
                            </v-chip>
                        </div>

                        <div class="text-h6 font-weight-bold mb-2">
                            {{ session.title }}
                        </div>

                        <p
                            v-if="session.description"
                            class="text-body-2 text-medium-emphasis mb-3"
                        >
                            {{ session.description }}
                        </p>

                        <div
                            v-if="session.speakers?.length || session.room"
                            class="d-flex align-start justify-space-between ga-4 text-body-2 mt-3"
                        >
                            <div
                                v-if="session.speakers?.length"
                                class="d-flex align-start flex-grow-1 session-speakers"
                            >
                                <v-icon
                                    icon="mdi-account-group"
                                    size="small"
                                    class="mr-2 mt-1 flex-shrink-0"
                                />

                                <div>
                                    <div
                                        v-for="speaker in session.speakers"
                                        :key="speaker.id"
                                        class="mb-1"
                                    >
                                        <span class="font-weight-medium">
                                            {{ speaker.name }}
                                        </span>

                                        <span
                                            v-if="speaker.title"
                                            class="text-medium-emphasis d-none d-sm-inline"
                                        >
                                            · {{ speaker.title }}
                                        </span>

                                        <span
                                            v-if="speaker.company"
                                            class="text-medium-emphasis"
                                        >
                                            · {{ speaker.company }}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            <div
                                v-if="session.room"
                                class="d-flex align-start flex-shrink-0 text-right"
                            >
                                <v-icon
                                    icon="mdi-map-marker"
                                    size="small"
                                    class="mr-1 mt-1"
                                />

                                <span>{{ session.room.name }}</span>
                            </div>
                        </div>
                    </v-card-text>
                </v-card>
            </v-col>
        </v-row>
        <v-snackbar
            v-model="snackbar"
            :color="snackbarColor"
            :timeout="10000"
            location="bottom end"
            :class="{ 'snackbar-clickable': snackbarSession }"
            @click="handleSnackbarClick"
        >
            {{ snackbarMessage }}

            <template #actions>
                <v-btn
                    variant="text"
                    @click.stop="snackbar = false"
                >
                    關閉
                </v-btn>
            </template>
        </v-snackbar>

        <div
            v-if="previewSession"
            class="session-preview-container"
        >
            <v-card
                class="session-preview-card"
                rounded="lg"
                elevation="8"
            >
                <v-card-text class="py-3">
                    <div class="d-flex align-start justify-space-between ga-3">
                        <div class="min-width-0">
                            <div class="text-caption text-medium-emphasis mb-1">
                                此場次目前不符合上方篩選條件
                            </div>

                            <div class="text-subtitle-1 font-weight-bold">
                                {{ previewSession.title }}
                            </div>

                            <div class="text-body-2 mt-1">
                                {{ formatSessionDate(previewSession.starts_at) }}
                                · {{ formatTime(previewSession.starts_at) }}–{{ formatTime(previewSession.ends_at) }}
                            </div>

                            <div class="text-body-2 text-medium-emphasis mt-1">
                                {{ previewSession.room?.name || '未指定會議室' }}
                            </div>

                            <div
                                v-if="previewSession.speakers?.length"
                                class="text-body-2 text-medium-emphasis mt-1"
                            >
                                講師：
                                {{ previewSession.speakers.map((speaker) => [speaker.name, speaker.company].filter(Boolean).join(' ')).join('、') }}
                            </div>

                            <div
                                v-if="previewSession.description"
                                class="text-body-2 mt-2"
                            >
                                {{ previewSession.description }}
                            </div>
                        </div>

                        <v-btn
                            icon="mdi-close"
                            variant="text"
                            size="small"
                            aria-label="關閉場次資訊"
                            @click="previewSession = null"
                        />
                    </div>
                </v-card-text>
            </v-card>
        </div>
    </v-container>
</template>

<style scoped>
.session-cancelled {
    opacity: 0.65;
}

.session-speakers {
    min-width: 0;
}

.session-highlighted {
    border-color: rgb(var(--v-theme-primary)) !important;
    background-color: rgba(var(--v-theme-primary), 0.12) !important;
    box-shadow: 0 0 0 3px rgba(var(--v-theme-primary), 0.24) !important;
    transition:
        background-color 0.25s ease,
        box-shadow 0.25s ease,
        border-color 0.25s ease;
}

.snackbar-clickable {
    cursor: pointer;
}

.session-preview-container {
    position: fixed;
    z-index: 2000;
    right: 0;
    bottom: 0;
    left: 0;
    max-width: 752px;
    margin-inline: auto;
    padding: 16px;
    background-color: rgba(var(--v-theme-primary), 0.55);
}

.session-preview-card {
    border: 1px solid rgb(var(--v-theme-primary));
    background-color: #fff;
    color: #212121;
}
</style>
