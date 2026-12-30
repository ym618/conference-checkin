<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import { qrcode } from 'qrcode-generator';
import QrScanner from 'qr-scanner';
import { useDisplay } from 'vuetify';

import {
    searchAttendees,
    getAttendee,
    updateAttendeeName,
    getAttendeeChanges,
    checkInAttendee,
    createOnSiteAttendee,
} from '../services/attendees';

// Search and pagination
const { xs } = useDisplay();

const keyword = ref('');
const status = ref('all');
const searchResults = ref([]);
const searchLoading = ref(false);
const hasSearched = ref(false);

const currentPage = ref(1);
const pagination = ref({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
});

// Attendee details
const detailDialog = ref(false);
const detailLoading = ref(false);
const selectedAttendee = ref(null);
const selectedTicketCode = ref('');

// Generate a QR image containing the ticket code for sharing or printing.
const attendeeQrCode = computed(() => {
    const ticketCode = selectedAttendee.value?.ticket_code;

    if (!ticketCode) {
        return '';
    }

    const qr = qrcode(0, 'M');
    qr.addData(ticketCode);
    qr.make();

    const svg = qr.createSvgTag({
        cellSize: 6,
        margin: 12,
        scalable: true,
    });

    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
});

// Name change
const nameDialog = ref(false);
const newName = ref('');
const nameSaving = ref(false);

// Name change history
const historyDialog = ref(false);
const historyLoading = ref(false);
const historyRecords = ref([]);

// Check-in
const checkInLoading = ref(false);

// On-site registration
const onSiteDialog = ref(false);
const onSiteSaving = ref(false);
const onSiteCompanyName = ref('');
const onSiteName = ref('');
const onSitePhone = ref('');

// QR code scanning
const qrDialog = ref(false);
const qrVideo = ref(null);
const qrLoading = ref(false);
let qrScanner = null;

// Snackbar
const snackbar = ref(false);
const snackbarMessage = ref('');
const snackbarColor = ref('success');

function showMessage(message, color = 'success') {
    snackbarMessage.value = message;
    snackbarColor.value = color;
    snackbar.value = true;
}

function getErrorMessage(error) {
    if (error.code === 'NETWORK_ERROR') {
        return '無法連線至伺服器，請確認 Backend 是否正常運作。';
    }

    return error.message || '操作失敗，請稍後再試。';
}

function formatDateTime(value) {
    if (!value) {
        return '—';
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return '—';
    }

    return new Intl.DateTimeFormat('zh-TW', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).format(date);
}

// Load attendees using the current search and filter conditions.
async function loadAttendees() {
    const normalizedKeyword = keyword.value.trim();

    if (normalizedKeyword.length > 100) {
        showMessage('搜尋關鍵字不可超過 100 個字元。', 'warning');
        return;
    }

    searchLoading.value = true;
    hasSearched.value = true;

    try {
        const result = await searchAttendees({
            keyword: normalizedKeyword,
            status: status.value,
            page: currentPage.value,
            limit: 20,
        });

        searchResults.value = result.data;
        pagination.value = result.pagination;
    } catch (error) {
        searchResults.value = [];
        pagination.value = {
            page: currentPage.value,
            limit: 20,
            total: 0,
            totalPages: 0,
        };

        showMessage(getErrorMessage(error), 'error');
    } finally {
        searchLoading.value = false;
    }
}

// Search attendees.
async function search() {
    currentPage.value = 1;

    await loadAttendees();
}

// Change check-in status filter.
async function changeStatus(value) {
    status.value = value;
    currentPage.value = 1;

    await loadAttendees();
}

// Change result page.
async function changePage(value) {
    currentPage.value = value;

    await loadAttendees();
}

// Refresh the current result after modifying attendee data.
async function refreshSearchResults() {
    if (!hasSearched.value) {
        return;
    }

    await loadAttendees();
}

// Load attendee details.
async function loadAttendee(ticketCode) {
    detailLoading.value = true;

    try {
        const result = await getAttendee(ticketCode);

        selectedAttendee.value = result.data;
    } catch (error) {
        showMessage(getErrorMessage(error), 'error');
    } finally {
        detailLoading.value = false;
    }
}

// Open attendee details.
async function openAttendee(ticketCode) {
    selectedTicketCode.value = ticketCode;
    selectedAttendee.value = null;
    detailDialog.value = true;

    await loadAttendee(ticketCode);
}

// Open name change dialog.
function openNameDialog() {
    if (!selectedAttendee.value) {
        return;
    }

    newName.value = selectedAttendee.value.name;
    nameDialog.value = true;
}

// Save attendee name.
async function saveName() {
    const normalizedName = newName.value.trim();

    if (!normalizedName) {
        showMessage('請輸入實際出席者姓名。', 'warning');
        return;
    }

    if (normalizedName.length > 200) {
        showMessage('姓名不可超過 200 個字元。', 'warning');
        return;
    }

    nameSaving.value = true;

    try {
        await updateAttendeeName(
            selectedTicketCode.value,
            normalizedName
        );

        nameDialog.value = false;

        await Promise.all([
            loadAttendee(selectedTicketCode.value),
            refreshSearchResults(),
        ]);

        showMessage('實際出席者姓名已更新。');
    } catch (error) {
        if (error.code === 'NAME_UNCHANGED') {
            showMessage('新姓名與目前姓名相同。', 'warning');
        } else {
            showMessage(getErrorMessage(error), 'error');
        }
    } finally {
        nameSaving.value = false;
    }
}

// Load attendee name change history.
async function openHistory() {
    historyDialog.value = true;
    historyLoading.value = true;
    historyRecords.value = [];

    try {
        const result = await getAttendeeChanges(
            selectedTicketCode.value
        );

        historyRecords.value = result.data;
    } catch (error) {
        showMessage(getErrorMessage(error), 'error');
    } finally {
        historyLoading.value = false;
    }
}

// Stop and release the camera when the scanner is closed.
function stopQrScanner() {
    if (qrScanner) {
        qrScanner.destroy();
        qrScanner = null;
    }

    qrLoading.value = false;
}

// Open the camera scanner. A decoded ticket code opens its attendee details;
// staff must still review the record and explicitly perform check-in.
async function openQrScanner() {
    qrDialog.value = true;
    qrLoading.value = true;

    await nextTick();

    try {
        if (!qrVideo.value) {
            throw new Error('無法啟動相機畫面，請重新開啟掃描功能。');
        }

        qrScanner = new QrScanner(
            qrVideo.value,
            async (result) => {
                const ticketCode = String(result.data || '').trim();

                if (!ticketCode) {
                    return;
                }

                stopQrScanner();
                qrDialog.value = false;
                await openAttendee(ticketCode);
            },
            {
                preferredCamera: 'environment',
                highlightScanRegion: true,
                highlightCodeOutline: true,
                returnDetailedScanResult: true,
            }
        );

        await qrScanner.start();
    } catch (error) {
        stopQrScanner();
        showMessage(
            error.message || '無法啟動相機，請確認瀏覽器相機權限。',
            'error'
        );
    } finally {
        qrLoading.value = false;
    }
}

// Create an attendee who registers at the venue.
async function saveOnSiteRegistration() {
    const companyName = onSiteCompanyName.value.trim();
    const name = onSiteName.value.trim();
    const phone = onSitePhone.value.trim();

    if (!companyName || !name) {
        showMessage('請填寫公司名稱及參加者姓名。', 'warning');
        return;
    }

    onSiteSaving.value = true;

    try {
        const result = await createOnSiteAttendee({
            companyName,
            name,
            phone,
        });

        onSiteDialog.value = false;
        onSiteCompanyName.value = '';
        onSiteName.value = '';
        onSitePhone.value = '';

        showMessage('現場報名建立成功，請確認資料並執行報到。');
        await Promise.all([
            refreshSearchResults(),
            openAttendee(result.data.ticket_code),
        ]);
    } catch (error) {
        showMessage(getErrorMessage(error), 'error');
    } finally {
        onSiteSaving.value = false;
    }
}

// Check in attendee.
async function performCheckIn() {
    if (!selectedAttendee.value) {
        return;
    }

    checkInLoading.value = true;

    try {
        await checkInAttendee(selectedTicketCode.value);

        showMessage('報到成功。');

        await Promise.all([
            loadAttendee(selectedTicketCode.value),
            refreshSearchResults(),
        ]);
    } catch (error) {
        if (error.code === 'ALREADY_CHECKED_IN') {
            showMessage('此票券已經報到。', 'warning');

            await Promise.all([
                loadAttendee(selectedTicketCode.value),
                refreshSearchResults(),
            ]);
        } else {
            showMessage(getErrorMessage(error), 'error');
        }
    } finally {
        checkInLoading.value = false;
    }
}


// Keep every staff screen in sync with committed check-ins.
let checkInEventSource = null;

async function refreshCheckInState(ticketCode = '') {
    await refreshSearchResults();

    if (
        ticketCode
        && detailDialog.value
        && selectedTicketCode.value === ticketCode
    ) {
        await loadAttendee(ticketCode);
    }
}

onMounted(() => {
    checkInEventSource = new EventSource('/api/check-ins/events');

    checkInEventSource.addEventListener('check-in', async (event) => {
        try {
            const data = JSON.parse(event.data);

            await refreshCheckInState(data.ticketCode);
        } catch (error) {
            console.error('Failed to process check-in event:', error);
        }
    });

    // Reconcile the current screen after initial connection or reconnection.
    checkInEventSource.addEventListener('open', () => {
        refreshCheckInState(selectedTicketCode.value).catch((error) => {
            console.error('Failed to refresh after check-in stream opened:', error);
        });
    });
});

onUnmounted(() => {
    checkInEventSource?.close();
    checkInEventSource = null;
});

</script>

<template>
    <v-container class="py-6" max-width="960">
        <div class="d-flex align-center justify-space-between flex-wrap ga-3 mb-6">
            <div>
                <div class="text-h5 font-weight-bold mb-2">
                    參加者管理
                </div>

                <div class="text-body-2 text-medium-emphasis">
                    搜尋參加者、管理票券資料及執行報到。
                </div>
            </div>

            <div class="d-flex flex-wrap ga-2">
                <v-btn
                    color="secondary"
                    variant="outlined"
                    prepend-icon="mdi-qrcode-scan"
                    @click="openQrScanner"
                >
                    掃描 QR Code
                </v-btn>

                <v-btn
                    color="primary"
                    prepend-icon="mdi-account-plus"
                    @click="onSiteDialog = true"
                >
                    現場報名
                </v-btn>
            </div>
        </div>

        <!-- Search and filters -->
        <v-card class="mb-6" rounded="lg">
            <v-card-text>
                <v-form @submit.prevent="search">
                    <v-text-field
                        v-model="keyword"
                        label="搜尋參加者"
                        placeholder="姓名、手機、票券編號或公司名稱"
                        prepend-inner-icon="mdi-magnify"
                        variant="outlined"
                        density="comfortable"
                        hide-details
                        clearable
                        maxlength="100"
                        class="mb-3"
                    />

                    <v-select
                        v-model="status"
                        :items="[
                            { title: '全部參加者', value: 'all' },
                            { title: '尚未報到', value: 'pending' },
                            { title: '已完成報到', value: 'checked_in' },
                        ]"
                        label="報到狀態"
                        variant="outlined"
                        density="comfortable"
                        hide-details
                        class="mb-3"
                        @update:model-value="changeStatus"
                    />

                    <v-btn
                        type="submit"
                        color="primary"
                        block
                        :loading="searchLoading"
                    >
                        搜尋
                    </v-btn>
                </v-form>
            </v-card-text>
        </v-card>

        <!-- Search results -->
        <div class="d-flex align-center justify-space-between mb-3">
            <div class="text-h6 font-weight-bold">
                參加者名單
            </div>

            <div
                v-if="hasSearched && !searchLoading"
                class="text-body-2 text-medium-emphasis"
            >
                共 {{ pagination.total }} 筆
            </div>
        </div>

        <div
            v-if="searchLoading"
            class="d-flex justify-center py-8"
        >
            <v-progress-circular
                indeterminate
                color="primary"
            />
        </div>

        <v-alert
            v-else-if="!hasSearched"
            type="info"
            variant="tonal"
            class="mb-4"
        >
            目前沒有載入參加者資料，請按「搜尋」瀏覽名單。
        </v-alert>

        <v-alert
            v-else-if="searchResults.length === 0"
            type="warning"
            variant="tonal"
            class="mb-4"
        >
            目前條件下沒有符合的參加者。
        </v-alert>

        <v-row v-else>
            <v-col
                v-for="attendee in searchResults"
                :key="attendee.id"
                cols="12"
                sm="6"
            >
                <v-card
                    rounded="lg"
                    border
                    elevation="0"
                    class="h-100"
                >
                    <v-card-text>
                        <div class="d-flex align-center justify-space-between mb-3">
                            <div class="text-h6 font-weight-bold">
                                {{ attendee.name }}
                            </div>

                            <v-chip
                                :color="attendee.checked_in_at ? 'success' : 'warning'"
                                size="small"
                                variant="tonal"
                            >
                                {{ attendee.checked_in_at ? '已報到' : '未報到' }}
                            </v-chip>
                        </div>

                        <div class="text-body-2 mb-1">
                            原報名姓名：{{ attendee.registered_name }}
                        </div>

                        <div class="text-body-2 mb-1">
                            公司：{{ attendee.company_name }}
                        </div>

                        <div class="text-body-2 mb-1">
                            票券：{{ attendee.ticket_code }}
                        </div>

                        <div class="text-body-2 text-medium-emphasis">
                            手機：{{ attendee.phone || '—' }}
                        </div>

                        <div
                            v-if="attendee.checked_in_at"
                            class="text-body-2 text-medium-emphasis mt-2"
                        >
                            報到時間：{{ formatDateTime(attendee.checked_in_at) }}
                        </div>
                    </v-card-text>

                    <v-divider />

                    <v-card-actions>
                        <v-btn
                            color="primary"
                            variant="text"
                            block
                            @click="openAttendee(attendee.ticket_code)"
                        >
                            查看票券明細
                        </v-btn>
                    </v-card-actions>
                </v-card>
            </v-col>
        </v-row>

        <!-- Pagination -->
        <div
            v-if="!searchLoading && pagination.totalPages > 1"
            class="pagination-container d-flex justify-center mt-6"
        >
            <v-pagination
                :model-value="currentPage"
                :length="pagination.totalPages"
                :total-visible="xs ? 3 : 5"
                rounded="circle"
                @update:model-value="changePage"
            />
        </div>
    </v-container>

    <!-- QR code scanner dialog -->
    <v-dialog
        v-model="qrDialog"
        max-width="520"
        @after-leave="stopQrScanner"
    >
        <v-card rounded="lg">
            <v-card-title class="py-4">
                掃描參加者 QR Code
            </v-card-title>

            <v-card-text>
                <div class="text-body-2 text-medium-emphasis mb-3">
                    將參加者 QR Code 對準相機。辨識成功後會開啟票券明細，請確認資料再執行報到。
                </div>

                <div class="qr-scanner-frame">
                    <video
                        ref="qrVideo"
                        class="qr-scanner-video"
                        muted
                        playsinline
                    />
                </div>

                <div
                    v-if="qrLoading"
                    class="d-flex align-center justify-center ga-2 mt-3"
                >
                    <v-progress-circular
                        indeterminate
                        size="18"
                        width="2"
                    />
                    <span class="text-body-2">正在啟動相機…</span>
                </div>
            </v-card-text>

            <v-card-actions class="pa-4 pt-0">
                <v-spacer />

                <v-btn
                    variant="text"
                    @click="qrDialog = false"
                >
                    關閉
                </v-btn>
            </v-card-actions>
        </v-card>
    </v-dialog>

    <!-- On-site registration dialog -->
    <v-dialog
        v-model="onSiteDialog"
        max-width="480"
    >
        <v-card rounded="lg">
            <v-card-title class="py-4">
                現場臨時報名
            </v-card-title>

            <v-card-text>
                <div class="text-body-2 text-medium-emphasis mb-4">
                    請填寫公司及實際出席者資料。若公司已存在，系統會沿用既有公司資料。
                </div>

                <v-text-field
                    v-model="onSiteCompanyName"
                    label="公司名稱"
                    variant="outlined"
                    maxlength="200"
                    required
                    autofocus
                />

                <v-text-field
                    v-model="onSiteName"
                    label="參加者姓名"
                    variant="outlined"
                    maxlength="200"
                    required
                />

                <v-text-field
                    v-model="onSitePhone"
                    label="手機（選填）"
                    variant="outlined"
                    maxlength="30"
                    inputmode="tel"
                />
            </v-card-text>

            <v-card-actions class="pa-4 pt-0">
                <v-spacer />

                <v-btn
                    variant="text"
                    :disabled="onSiteSaving"
                    @click="onSiteDialog = false"
                >
                    取消
                </v-btn>

                <v-btn
                    color="primary"
                    :loading="onSiteSaving"
                    @click="saveOnSiteRegistration"
                >
                    建立報名
                </v-btn>
            </v-card-actions>
        </v-card>
    </v-dialog>

    <!-- Attendee details dialog -->
    <v-dialog
        v-model="detailDialog"
        max-width="600"
        scrollable
    >
        <v-card rounded="lg">
            <v-card-title class="d-flex align-center justify-space-between py-4">
                <span>票券明細</span>

                <v-btn
                    icon="mdi-close"
                    variant="text"
                    aria-label="關閉"
                    @click="detailDialog = false"
                />
            </v-card-title>

            <v-divider />

            <v-card-text class="py-4">
                <div
                    v-if="detailLoading"
                    class="d-flex justify-center py-8"
                >
                    <v-progress-circular
                        indeterminate
                        color="primary"
                    />
                </div>

                <div v-else-if="selectedAttendee">
                    <div class="text-subtitle-1 font-weight-bold mb-3">
                        參加者資料
                    </div>

                    <v-list
                        density="comfortable"
                        class="pa-0"
                    >
                        <v-list-item
                            title="票券編號"
                            :subtitle="selectedAttendee.ticket_code"
                        />

                        <v-list-item
                            title="公司"
                            :subtitle="selectedAttendee.company_name"
                        />

                        <v-list-item
                            title="原始報名姓名"
                            :subtitle="selectedAttendee.registered_name"
                        />

                        <v-list-item
                            title="實際出席者姓名"
                            :subtitle="selectedAttendee.name"
                        />

                        <v-list-item
                            title="手機"
                            :subtitle="selectedAttendee.phone || '—'"
                        />
                    </v-list>

                    <v-divider class="my-4" />

                    <div class="text-subtitle-1 font-weight-bold mb-3">
                        參加者 QR Code
                    </div>

                    <div class="d-flex flex-column align-center ga-2 mb-4">
                        <img
                            :src="attendeeQrCode"
                            :alt="`票券 ${selectedAttendee.ticket_code} QR Code`"
                            class="attendee-qr-code"
                        />

                        <v-btn
                            :href="attendeeQrCode"
                            :download="`${selectedAttendee.ticket_code}.svg`"
                            prepend-icon="mdi-download"
                            variant="outlined"
                            color="primary"
                        >
                            下載 QR Code
                        </v-btn>

                        <div class="text-caption text-medium-emphasis text-center">
                            QR Code 僅包含票券編號；掃描後仍須由櫃台確認票券資料並執行報到。
                        </div>
                    </div>

                    <v-divider class="my-4" />

                    <div class="text-subtitle-1 font-weight-bold mb-3">
                        報到狀態
                    </div>

                    <div class="mb-2">
                        <v-chip
                            :color="selectedAttendee.checked_in_at ? 'success' : 'warning'"
                            variant="tonal"
                        >
                            {{ selectedAttendee.checked_in_at ? '已報到' : '尚未報到' }}
                        </v-chip>
                    </div>

                    <div
                        v-if="selectedAttendee.checked_in_at"
                        class="text-body-2 text-medium-emphasis"
                    >
                        報到時間：
                        {{ formatDateTime(selectedAttendee.checked_in_at) }}
                    </div>

                    <div
                        v-if="selectedAttendee.checked_in_by"
                        class="text-body-2 text-medium-emphasis mt-1"
                    >
                        工作人員：{{ selectedAttendee.checked_in_by }}
                    </div>
                </div>
            </v-card-text>

            <v-divider />

            <v-card-actions class="flex-wrap pa-4">
                <template v-if="selectedAttendee">
                    <v-btn
                        color="primary"
                        variant="outlined"
                        @click="openNameDialog"
                    >
                        修改姓名
                    </v-btn>

                    <v-btn
                        color="secondary"
                        variant="outlined"
                        @click="openHistory"
                    >
                        異動歷程
                    </v-btn>

                    <v-spacer />

                    <v-btn
                        v-if="!selectedAttendee.checked_in_at"
                        color="success"
                        :loading="checkInLoading"
                        @click="performCheckIn"
                    >
                        確認報到
                    </v-btn>
                </template>




            </v-card-actions>
        </v-card>
    </v-dialog>

    <!-- Change attendee name dialog -->
    <v-dialog
        v-model="nameDialog"
        max-width="420"
    >
        <v-card rounded="lg">
            <v-card-title class="py-4">
                修改實際出席者姓名
            </v-card-title>

            <v-card-text>
                <div class="text-body-2 text-medium-emphasis mb-4">
                    原始報名姓名不會變更，此操作會保留姓名異動紀錄。
                </div>

                <v-text-field
                    v-model="newName"
                    label="實際出席者姓名"
                    variant="outlined"
                    maxlength="200"
                    autofocus
                    @keyup.enter="saveName"
                />
            </v-card-text>

            <v-card-actions class="pa-4 pt-0">
                <v-spacer />

                <v-btn
                    variant="text"
                    :disabled="nameSaving"
                    @click="nameDialog = false"
                >
                    取消
                </v-btn>

                <v-btn
                    color="primary"
                    :loading="nameSaving"
                    @click="saveName"
                >
                    儲存
                </v-btn>
            </v-card-actions>
        </v-card>
    </v-dialog>

    <!-- Name change history dialog -->
    <v-dialog
        v-model="historyDialog"
        max-width="560"
        scrollable
    >
        <v-card rounded="lg">
            <v-card-title class="py-4">
                姓名異動歷程
            </v-card-title>

            <v-divider />

            <v-card-text class="py-4">
                <div
                    v-if="historyLoading"
                    class="d-flex justify-center py-8"
                >
                    <v-progress-circular
                        indeterminate
                        color="primary"
                    />
                </div>

                <v-alert
                    v-else-if="historyRecords.length === 0"
                    type="info"
                    variant="tonal"
                >
                    此票券尚無姓名異動紀錄。
                </v-alert>

                <v-timeline
                    v-else
                    density="compact"
                    side="end"
                >
                    <v-timeline-item
                        v-for="record in historyRecords"
                        :key="record.id"
                        dot-color="primary"
                        size="small"
                    >
                        <div class="text-body-1 font-weight-medium">
                            {{ record.old_name }}
                            <span class="mx-1">→</span>
                            {{ record.new_name }}
                        </div>

                        <div class="text-body-2 text-medium-emphasis mt-1">
                            {{ formatDateTime(record.changed_at) }}
                        </div>

                        <div class="text-body-2 text-medium-emphasis">
                            操作人員：{{ record.changed_by }}
                        </div>
                    </v-timeline-item>
                </v-timeline>
            </v-card-text>

            <v-divider />

            <v-card-actions class="pa-4">
                <v-spacer />

                <v-btn
                    variant="text"
                    @click="historyDialog = false"
                >
                    關閉
                </v-btn>
            </v-card-actions>
        </v-card>
    </v-dialog>

    <!-- Snackbar -->
    <v-snackbar
        v-model="snackbar"
        :color="snackbarColor"
        :timeout="10000"
        location="bottom"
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
</template>
<style scoped>
.pagination-container {
    min-width: 0;
    max-width: 100%;
    overflow-x: auto;
}

.pagination-container :deep(.v-pagination) {
    min-width: 0;
    max-width: 100%;
}

.qr-scanner-frame {
    width: 100%;
    overflow: hidden;
    border-radius: 12px;
    background: #111;
    aspect-ratio: 4 / 3;
}

.qr-scanner-video {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.attendee-qr-code {
    display: block;
    width: min(240px, 100%);
    height: auto;
    image-rendering: pixelated;
}
</style>
