<script setup>
import { onMounted, ref } from 'vue';

const apiStatus = ref('checking');
const apiMessage = ref('');

async function checkApi() {
    apiStatus.value = 'checking';
    apiMessage.value = '';

    try {
        const response = await fetch('/api/health');

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const data = await response.json();

        apiStatus.value = 'connected';
        apiMessage.value = data.message;
    } catch (error) {
        apiStatus.value = 'error';
        apiMessage.value = error.message;
    }
}

onMounted(checkApi);
</script>

<template>
    <v-app>
        <v-main>
            <v-container class="py-8">
                <v-card
                    class="mx-auto"
                    max-width="600"
                    rounded="lg"
                >
                    <v-card-title>
                        Conference Check-in
                    </v-card-title>

                    <v-card-subtitle>
                        Development Environment
                    </v-card-subtitle>

                    <v-card-text>
                        <v-alert
                            v-if="apiStatus === 'checking'"
                            type="info"
                            variant="tonal"
                        >
                            正在連線至 Backend...
                        </v-alert>

                        <v-alert
                            v-else-if="apiStatus === 'connected'"
                            type="success"
                            variant="tonal"
                        >
                            Backend 連線成功
                            <div class="mt-2">
                                {{ apiMessage }}
                            </div>
                        </v-alert>

                        <v-alert
                            v-else
                            type="error"
                            variant="tonal"
                        >
                            Backend 連線失敗
                            <div class="mt-2">
                                {{ apiMessage }}
                            </div>
                        </v-alert>
                    </v-card-text>

                    <v-card-actions>
                        <v-spacer />

                        <v-btn
                            color="primary"
                            variant="flat"
                            @click="checkApi"
                        >
                            重新測試
                        </v-btn>
                    </v-card-actions>
                </v-card>
            </v-container>
        </v-main>
    </v-app>
</template>