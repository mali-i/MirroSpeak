<template>
  <p class="privacy-terms">
    数据的存储、使用及其他处理方式以阿里云的<button type="button" @click="openTerms('privacy')">隐私权政策</button>和<button type="button" @click="openTerms('agreement')">百炼服务协议</button>为准。
    <span v-if="error" role="alert">{{ error }}</span>
  </p>
</template>

<script setup>
import { ref } from 'vue';
import { invokeAI } from '../ai/client.mjs';

const error = ref('');
async function openTerms(document) {
  error.value = '';
  try { await invokeAI(window.electronAPI, 'open-bailian-terms', document); }
  catch { error.value = '无法打开浏览器，请稍后重试。'; }
}
</script>

<style scoped>
.privacy-terms button {
  padding: 0;
  border: 0;
  background: transparent;
  font: inherit;
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
.privacy-terms button:hover { color: var(--accent-hover); }
[role=alert] { display: block; color: var(--danger); }
</style>
