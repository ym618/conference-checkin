<script setup>
import { computed, onMounted, ref, watch } from 'vue';

import { getSessions } from '../services/sessions';

import {
    cancelSession,
    createSession,
    getRooms,
    getSpeakers,
    restoreSession,
    updateSession,
} from '../services/adminSessions';

const timeZone = 'Asia/Taipei';

const sessions = ref([]);
const selectedDate = ref(null);
const selectedTimeSlot = ref('all');
const selectedRoomId = ref(null);
const rooms = ref([]);
const speakers = ref([]);

const loading = ref(false);
const saving = ref(false);
const errorMessage = ref('');

const dialog = ref(false);
const editingSessionId = ref(null);

const form = ref({
    title: '',
    description: '',
    roomId: null,
    date: '2026-12-28',
    timeSlot: '08:00-08:50',
    speakerIds: [],
});

const dateOptions = [
    { title: '2026/12/28（第一天）', value: '2026-12-28' },
    { title: '2026/12/29（第二天）', value: '2026-12-29' },
];

const timeSlotOptions = [
    { title: '08:00–08:50', value: '08:00-08:50', startsAt: '08:00', endsAt: '08:50' },
    { title: '09:00–09:50', value: '09:00-09:50', startsAt: '09:00', endsAt: '09:50' },
    { title: '10:10–11:00', value: '10:10-11:00', startsAt: '10:10', endsAt: '11:00' },
    { title: '11:10–12:00', value: '11:10-12:00', startsAt: '11:10', endsAt: '12:00' },
    { title: '14:00–14:50', value: '14:00-14:50', startsAt: '14:00', endsAt: '14:50' },
    { title: '15:00–15:50', value: '15:00-15:50', startsAt: '15:00', endsAt: '15:50' },
    { title: '16:10–17:00', value: '16:10-17:00', startsAt: '16:10', endsAt: '17:00' },
    { title: '17:10–18:00', value: '17:10-18:00', startsAt: '17:10', endsAt: '18:00' },
];

const snackbar = ref(false);
const snackbarMessage = ref('');
const snackbarColor = ref('success');

const isEditing = computed(() => editingSessionId.value !== null);

const sortedSessions = computed(() => {
    return [...sessions.value].sort((a, b) => {
        return new Date(a.starts_at) - new Date(b.starts_at);
    });
});

const activityDates = computed(() => {
    return [...new Set(
        sessions.value.map((session) => getSessionDate(session.starts_at))
    )].sort();
});

function formatShortDate(value) {
    return new Intl.DateTimeFormat('zh-TW', {
        timeZone,
        month: '2-digit',
        day: '2-digit',
    }).format(new Date(value + 'T00:00:00+08:00'));
}

const scheduleDateOptions = computed(() => {
    const labels = ['活動第一天', '活動第二天'];

    return activityDates.value.slice(0, 2).map((date, index) => ({
        title: labels[index] + '（' + formatShortDate(date) + '）',
        value: date,
    }));
});

const scheduleTimeSlotOptions = [
    { title: '全部時段', value: 'all' },
    ...timeSlotOptions.map((slot) => ({
        title: slot.title,
        value: slot.startsAt,
    })),
];

watch(selectedDate, () => {
    selectedTimeSlot.value = 'all';
    selectedRoomId.value = null;
});

const dateFilteredSessions = computed(() => {
    if (!selectedDate.value) {
        return sessions.value;
    }

    const dayStart = new Date(selectedDate.value + 'T00:00:00+08:00').getTime();
    const dayEnd = dayStart + 24 * 60 * 60 * 1000;

    return sessions.value.filter((session) => {
        const startsAt = new Date(session.starts_at).getTime();
        const endsAt = new Date(session.ends_at).getTime();

        return startsAt < dayEnd && endsAt > dayStart;
    });
});

const filterRoomOptions = computed(() => {
    const availableRooms = new Map();

    for (const session of dateFilteredSessions.value) {
        if (session.room) {
            availableRooms.set(session.room.id, {
                title: session.room.name,
                value: session.room.id,
            });
        }
    }

    return [
        { title: '全部會議室', value: null },
        ...Array.from(availableRooms.values()),
    ];
});

const filteredSessions = computed(() => {
    return dateFilteredSessions.value.filter((session) => {
        const start = getTaipeiParts(session.starts_at);
        const matchesTimeSlot = (
            selectedTimeSlot.value === 'all'
            || start.hour + ':' + start.minute === selectedTimeSlot.value
        );
        const matchesRoom = (
            selectedRoomId.value === null
            || String(session.room?.id) === String(selectedRoomId.value)
        );

        return matchesTimeSlot && matchesRoom;
    });
});

const roomOptions = computed(() => {
    return rooms.value.map((room) => ({
        title: room.name,
        value: room.id,
    }));
});

const speakerOptions = computed(() => {
    return speakers.value.map((speaker) => ({
        title: [
            speaker.name,
            speaker.title,
            speaker.company,
        ].filter(Boolean).join(' · '),
        value: speaker.id,
    }));
});

function showSnackbar(message, color = 'success') {
    snackbarMessage.value = message;
    snackbarColor.value = color;
    snackbar.value = true;
}

function getTaipeiParts(value) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(new Date(value));

    return Object.fromEntries(
        parts.map(({ type, value }) => [type, value])
    );
}

function getSessionDate(value) {
    const parts = getTaipeiParts(value);
    return `${parts.year}-${parts.month}-${parts.day}`;
}

function getSessionTimeSlot(session) {
    const start = getTaipeiParts(session.starts_at);
    const end = getTaipeiParts(session.ends_at);
    const value = `${start.hour}:${start.minute}-${end.hour}:${end.minute}`;

    return timeSlotOptions.some((slot) => slot.value === value)
        ? value
        : '';
}

function toApiDateTime(date, time) {
    return `${date}T${time}:00+08:00`;
}

function formatDateTime(value) {
    return new Intl.DateTimeFormat('zh-TW', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).format(new Date(value));
}

function resetForm() {
    form.value = {
        title: '',
        description: '',
        roomId: rooms.value[0]?.id ?? null,
        date: '2026-12-28',
        timeSlot: '08:00-08:50',
        speakerIds: [],
    };

    editingSessionId.value = null;
}

function openCreateDialog() {
    resetForm();
    dialog.value = true;
}

function openEditDialog(session) {
    if (session.status === 'cancelled') {
        return;
    }

    editingSessionId.value = String(session.id);

    form.value = {
        title: session.title,
        description: session.description || '',
        roomId: String(session.room_id),
        date: getSessionDate(session.starts_at),
        timeSlot: getSessionTimeSlot(session),
        speakerIds: (session.speakers || []).map(
            (speaker) => String(speaker.id)
        ),
    };

    dialog.value = true;
}

function validateForm() {
    if (!form.value.title.trim()) {
        throw new Error('請輸入場次名稱。');
    }

    if (form.value.title.trim().length > 200) {
        throw new Error('場次名稱不可超過 200 個字元。');
    }

    if (!form.value.roomId) {
        throw new Error('請選擇會議室。');
    }

    const selectedSlot = timeSlotOptions.find(
        (slot) => slot.value === form.value.timeSlot
    );

    if (
        !dateOptions.some((option) => option.value === form.value.date)
        || !selectedSlot
    ) {
        throw new Error('請選擇有效的活動日期與時段；原場次時間不符合固定時段時，請重新選擇。');
    }

    const startsAt = toApiDateTime(form.value.date, selectedSlot.startsAt);
    const endsAt = toApiDateTime(form.value.date, selectedSlot.endsAt);

    return {
        title: form.value.title.trim(),
        description: form.value.description.trim() || null,
        roomId: form.value.roomId,
        startsAt,
        endsAt,
        speakerIds: form.value.speakerIds,
    };
}

async function submitForm() {
    if (saving.value) {
        return;
    }

    saving.value = true;

    try {
        const payload = validateForm();

        if (isEditing.value) {
            await updateSession(editingSessionId.value, payload);
            showSnackbar('場次已更新。');
        } else {
            await createSession(payload);
            showSnackbar('場次已新增。');
        }

        dialog.value = false;

        await loadSessions();
    } catch (error) {
        showSnackbar(error.message, 'error');
    } finally {
        saving.value = false;
    }
}

async function handleCancel(session) {
    if (
        session.status === 'cancelled'
        || !window.confirm(
            `確定要取消場次「${session.title}」嗎？`
        )
    ) {
        return;
    }

    try {
        await cancelSession(session.id);

        showSnackbar('場次已取消。');

        await loadSessions();
    } catch (error) {
        showSnackbar(error.message, 'error');
    }
}

async function handleRestore(session) {
    if (
        session.status !== 'cancelled'
        || !window.confirm(`確定要恢復場次「${session.title}」嗎？`)
    ) {
        return;
    }

    try {
        await restoreSession(session.id);
        showSnackbar('場次已恢復。');
        await loadSessions();
    } catch (error) {
        showSnackbar(error.message, 'error');
    }
}

async function loadSessions() {
    loading.value = true;
    errorMessage.value = '';

    try {
        const result = await getSessions();

        sessions.value = result.data;
    } catch (error) {
        errorMessage.value = error.message;
        showSnackbar(`無法取得議程資料：${error.message}`, 'error');
    } finally {
        loading.value = false;
    }
}

async function initialize() {
    loading.value = true;
    errorMessage.value = '';

    try {
        const [roomData, speakerData, sessionData] = await Promise.all([
            getRooms(),
            getSpeakers(),
            getSessions(),
        ]);

        rooms.value = roomData;
        speakers.value = speakerData;
        sessions.value = sessionData.data;
    } catch (error) {
        errorMessage.value = error.message;
        showSnackbar(`無法載入管理資料：${error.message}`, 'error');
    } finally {
        loading.value = false;
    }
}

onMounted(initialize);
</script>

<template>
    <v-container class="py-6 py-sm-8" max-width="1440">
        <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-6">
            <div>
                <h1 class="text-h4 font-weight-bold">
                    議程管理
                </h1>

                <p class="text-body-2 text-medium-emphasis mt-2">
                    新增、修改及取消研討會場次
                </p>
            </div>

            <v-btn
                color="primary"
                prepend-icon="mdi-plus"
                :disabled="rooms.length === 0"
                @click="openCreateDialog"
            >
                新增場次
            </v-btn>
        </div>

        <v-alert
            v-if="rooms.length === 0 && !loading && !errorMessage"
            type="warning"
            variant="tonal"
            class="mb-4"
        >
            目前沒有可用的會議室，無法新增場次。
        </v-alert>

        <v-alert
            v-if="errorMessage"
            type="error"
            variant="tonal"
            class="mb-4"
        >
            {{ errorMessage }}

            <template #append>
                <v-btn
                    variant="text"
                    color="error"
                    @click="initialize"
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

        <v-row v-if="!loading && !errorMessage && sessions.length > 0" class="mb-4" align="center">
            <v-col cols="12" sm="6" md="4">
                <v-select
                    v-model="selectedDate"
                    :items="scheduleDateOptions"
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
                    :items="scheduleTimeSlotOptions"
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
                    :items="filterRoomOptions"
                    label="會議室"
                    prepend-inner-icon="mdi-door"
                    variant="outlined"
                    density="comfortable"
                    hide-details
                />
            </v-col>
        </v-row>

        <v-row v-if="!loading && !errorMessage && filteredSessions.length > 0">
            <v-col
                v-for="session in filteredSessions"
                :key="session.id"
                cols="12"
                sm="6"
                xl="4"
            >
                <v-card
                    variant="outlined"
                    rounded="lg"
                    :class="{
                        'session-cancelled': session.status === 'cancelled',
                    }"
                >
                    <v-card-text>
                        <div class="d-flex flex-wrap align-center ga-2 mb-3">
                            <div class="text-subtitle-2 font-weight-medium">
                                {{ formatDateTime(session.starts_at) }}
                                –
                                {{ formatDateTime(session.ends_at) }}
                            </div>

                            <v-spacer />

                            <v-chip
                                :color="
                                    session.status === 'cancelled'
                                        ? 'error'
                                        : 'success'
                                "
                                size="small"
                                variant="tonal"
                            >
                                {{ session.status === 'cancelled' ? '已取消' : '正常' }}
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

                        <div class="text-body-2 mb-2">
                            <v-icon
                                icon="mdi-map-marker"
                                size="small"
                                class="mr-1"
                            />

                            {{ session.room?.name || '未指定會議室' }}
                        </div>

                        <div
                            v-if="session.speakers?.length"
                            class="text-body-2 text-medium-emphasis"
                        >
                            <v-icon
                                icon="mdi-account-group"
                                size="small"
                                class="mr-1"
                            />

                            {{ session.speakers.map((speaker) => speaker.name).join('、') }}
                        </div>

                        <div class="d-flex justify-end ga-2 mt-4">
                            <v-btn
                                variant="tonal"
                                color="primary"
                                prepend-icon="mdi-pencil"
                                :disabled="session.status === 'cancelled'"
                                @click="openEditDialog(session)"
                            >
                                編輯
                            </v-btn>

                            <v-btn
                                v-if="session.status === 'cancelled'"
                                variant="tonal"
                                color="success"
                                prepend-icon="mdi-restore"
                                @click="handleRestore(session)"
                            >
                                恢復場次
                            </v-btn>

                            <v-btn
                                v-else
                                variant="tonal"
                                color="error"
                                prepend-icon="mdi-cancel"
                                @click="handleCancel(session)"
                            >
                                取消場次
                            </v-btn>
                        </div>
                    </v-card-text>
                </v-card>
            </v-col>
        </v-row>

        <v-dialog
            v-model="dialog"
            max-width="700"
            persistent
            scrollable
        >
            <v-card>
                <v-card-title class="text-h6 font-weight-bold pa-5">
                    {{ isEditing ? '編輯場次' : '新增場次' }}
                </v-card-title>

                <v-divider />

                <v-card-text class="pa-5">
                    <v-form @submit.prevent="submitForm">
                        <v-text-field
                            v-model="form.title"
                            label="場次名稱"
                            maxlength="200"
                            counter
                            variant="outlined"
                            class="mb-2"
                            required
                        />

                        <v-textarea
                            v-model="form.description"
                            label="場次說明"
                            rows="3"
                            auto-grow
                            variant="outlined"
                            class="mb-2"
                        />

                        <v-select
                            v-model="form.roomId"
                            :items="roomOptions"
                            label="會議室"
                            variant="outlined"
                            class="mb-2"
                            :disabled="rooms.length === 0"
                            required
                        />

                        <v-row>
                            <v-col cols="12" sm="6">
                                <v-select
                                    v-model="form.date"
                                    :items="dateOptions"
                                    label="活動日期"
                                    variant="outlined"
                                    required
                                />
                            </v-col>

                            <v-col cols="12" sm="6">
                                <v-select
                                    v-model="form.timeSlot"
                                    :items="timeSlotOptions"
                                    label="活動時段"
                                    variant="outlined"
                                    required
                                />
                            </v-col>
                        </v-row>

                        <v-select
                            v-model="form.speakerIds"
                            :items="speakerOptions"
                            label="講師"
                            multiple
                            chips
                            closable-chips
                            variant="outlined"
                            :hint="
                                speakers.length === 0
                                    ? '目前沒有可選擇的講師'
                                    : '可選擇多位講師'
                            "
                            persistent-hint
                        />
                    </v-form>
                </v-card-text>

                <v-divider />

                <v-card-actions class="pa-4">
                    <v-spacer />

                    <v-btn
                        variant="text"
                        :disabled="saving"
                        @click="dialog = false"
                    >
                        取消
                    </v-btn>

                    <v-btn
                        color="primary"
                        variant="flat"
                        :loading="saving"
                        :disabled="rooms.length === 0"
                        @click="submitForm"
                    >
                        {{ isEditing ? '儲存修改' : '新增場次' }}
                    </v-btn>
                </v-card-actions>
            </v-card>
        </v-dialog>

        <v-snackbar
            v-model="snackbar"
            :color="snackbarColor"
            :timeout="10000"
            location="bottom end"
        >
            {{ snackbarMessage }}

            <template #actions>
                <v-btn
                    variant="text"
                    @click="snackbar = false"
                >
                    關閉
                </v-btn>
            </template>
        </v-snackbar>
    </v-container>
</template>

<style scoped>
.session-cancelled {
    opacity: 0.65;
}
</style>
