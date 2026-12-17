<template>
  <section class="settings-section ai-settings" aria-labelledby="ai-title">
    <header>
      <h2 id="ai-title">AI 服务</h2>
      <span v-if="settings?.hasKey" class="badge">已配置</span>
    </header>
    <p>AI 生成视频正文为可选功能。录制、回放和批注无需连接 AI 服务。</p>
    <div v-if="settings" class="connection">
      <div>
        <strong>{{ settings.hasKey ? getProvider(settings.provider).label : '尚未连接 AI 服务' }}</strong>
        <p>{{ settings.hasKey ? modelLabel : '添加连接后，可在视频详情页生成正文。' }}</p>
      </div>
      <button :class="{ primary: !settings.hasKey }" :disabled="busy" @click="setup.open()">{{ settings.hasKey ? '管理连接' : '添加连接' }}</button>
    </div>
    <div v-if="settings?.hasKey" class="actions">
      <button :disabled="busy" @click="test">测试连接</button>
      <button class="delete" :disabled="busy" @click="forget">删除密钥</button>
    </div>
    <button v-if="!settings && !busy" @click="load">重新加载</button>
    <p v-if="message" role="status" :class="{ error: failed }">{{ message }}</p>
    <p>生成前会请你确认发送音频和提示词，服务商可能收取费用。视频画面留在本机。</p>
    <AISetupDialog ref="setup" @saved="showSuccess" />
  </section>
</template>

<script setup>
import { computed, ref, onMounted } from 'vue';
import AISetupDialog from './AISetupDialog.vue';
import { invokeAI } from '../ai/client.mjs';
import { getProvider, getModelProfile } from '../ai/models.mjs';
import { publishAISettings, refreshAISettings, savedAISettings as settings } from '../ai/settings-state.mjs';

const setup = ref(null), busy = ref(false), message = ref(''), failed = ref(false);
const modelLabel = computed(() => getModelProfile(settings.value.model, settings.value.provider).label);
function showSuccess() {
  failed.value = false;
  message.value = '密钥和模型目录验证通过，配置已保存。';
}
async function run(action, work) {
  busy.value = true;
  failed.value = false;
  message.value = action;
  try { await work(); }
  catch (error) { failed.value = true; message.value = error.message; }
  finally { busy.value = false; }
}
function test() {
  return run('正在验证密钥和模型目录…', async () => {
    message.value = (await invokeAI(window.electronAPI, 'test')).message;
  });
}
function forget() {
  if (!window.confirm('从本机删除密钥？已有正文将保留，服务商账户中的密钥仍然有效。')) return;
  return run('正在删除…', async () => {
    publishAISettings(await invokeAI(window.electronAPI, 'forget-key'));
    message.value = '已从本机删除密钥。';
  });
}
function load() {
  return run('', () => refreshAISettings(window.electronAPI));
}
onMounted(load);
</script>

<style scoped>
.badge { color: var(--accent); font-size: 12px; }
.connection, .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
.connection { justify-content: space-between; margin: 14px 0 8px; padding: 14px 16px; border-radius: 10px; background: var(--canvas); border: 1px solid var(--line); }
.connection > div { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.connection strong { font-weight: 600; }
button { padding: 7px 13px; border: 1px solid var(--field-border); border-radius: 7px; background: var(--surface); color: var(--body-text); cursor: pointer; font-size: 13px; }
button:hover:enabled { background: var(--accent-soft); color: var(--accent); }
.primary { background: var(--accent); border-color: transparent; color: white; }
.primary:hover:enabled { background: var(--accent-hover); color: white; }
.actions button { border: none; background: transparent; color: var(--accent); padding: 4px 0; }
.actions .delete { margin-left: auto; color: var(--danger); }
.actions button:hover { text-decoration: underline; }
button:disabled { opacity: .5; cursor: default; }
</style>
