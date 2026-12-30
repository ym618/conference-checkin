<script setup>
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { login } from '../stores/auth';

const route = useRoute();
const router = useRouter();

const username = ref('');
const password = ref('');

const passwordVisible = ref(false);
const loading = ref(false);
const errorMessage = ref('');

async function submit() {
    if (loading.value) {
        return;
    }

    const normalizedUsername = username.value.trim();

    if (!normalizedUsername || !password.value) {
        errorMessage.value = '請輸入帳號及密碼。';
        return;
    }

    loading.value = true;
    errorMessage.value = '';

    try {
        await login(normalizedUsername, password.value);

        const redirect = route.query.redirect;

        if (
            typeof redirect === 'string'
            && redirect.startsWith('/')
            && !redirect.startsWith('//')
            && redirect !== '/login'
        ) {
            await router.replace(redirect);
        } else {
            await router.replace('/');
        }
    } catch (error) {
        if (error.status === 401) {
            errorMessage.value = '帳號或密碼錯誤，請重新確認。';
        } else {
            errorMessage.value = error.message
                || '登入失敗，請稍後再試。';
        }
    } finally {
        loading.value = false;
    }
}
</script>

<template>
    <v-container
        class="fill-height d-flex align-center justify-center"
    >
        <v-card
            width="100%"
            max-width="420"
            rounded="lg"
            elevation="2"
        >
            <v-card-text class="pa-6 pa-sm-8">
                <div class="text-center mb-8">
                    <v-icon
                        icon="mdi-account-lock-outline"
                        size="48"
                        color="primary"
                        class="mb-3"
                    />

                    <div class="text-h5 font-weight-bold">
                        Conference Check-in
                    </div>

                    <div class="text-body-2 text-medium-emphasis mt-2">
                        工作人員登入
                    </div>
                </div>

                <v-form @submit.prevent="submit">
                    <v-text-field
                        v-model="username"
                        label="帳號"
                        prepend-inner-icon="mdi-account-outline"
                        variant="outlined"
                        autocomplete="username"
                        autofocus
                        :disabled="loading"
                        class="mb-2"
                    />

                    <v-text-field
                        v-model="password"
                        label="密碼"
                        prepend-inner-icon="mdi-lock-outline"
                        :append-inner-icon="
                            passwordVisible
                                ? 'mdi-eye-off'
                                : 'mdi-eye'
                        "
                        :type="passwordVisible ? 'text' : 'password'"
                        variant="outlined"
                        autocomplete="current-password"
                        :disabled="loading"
                        @click:append-inner="
                            passwordVisible = !passwordVisible
                        "
                        @keyup.enter="submit"
                    />

                    <v-alert
                        v-if="errorMessage"
                        type="error"
                        variant="tonal"
                        density="comfortable"
                        class="mb-4"
                    >
                        {{ errorMessage }}
                    </v-alert>

                    <v-btn
                        type="submit"
                        color="primary"
                        block
                        size="large"
                        :loading="loading"
                        class="mt-2"
                    >
                        登入
                    </v-btn>

                    <v-btn
                        to="/"
                        variant="text"
                        block
                        class="mt-2"
                    >
                        返回公開議程
                    </v-btn>
                </v-form>
            </v-card-text>
        </v-card>
    </v-container>
</template>
