<template>
  <section class="settings-section ai-settings" aria-labelledby="ai-title">
    <header>
      <h2 class="section-label" id="ai-title">AI 服务</h2>
      <SettingsHelp label="AI 服务使用说明">
        录制、回放和批注无需连接 AI 服务。每次生成正文前会请你确认发送音频和提示词，服务商可能收取费用。视频画面留在本机。
      </SettingsHelp>
      <span v-if="settings" class="badge" :class="{ configured: settings.hasKey }">{{ settings.hasKey ? '已配置' : '可选' }}</span>
    </header>
    <div class="connection">
      <span class="purpose">正文生成</span>
      <div class="details">
        <p v-if="settings?.hasKey"><strong>{{ getProvider(settings.provider).label }}</strong> · {{ modelLabel }}</p>
        <p v-else-if="settings">连接后，可将视频中的口述整理成文字。</p>
        <p v-else-if="busy">正在读取连接信息…</p>
      </div>
      <div v-if="settings" class="actions">
        <button v-if="settings.hasKey" class="test" :disabled="busy" @click="test">测试连接</button>
        <button class="settings-action" :disabled="busy" @click="setup.open()">{{ settings.hasKey ? '管理连接' : '添加连接' }}</button>
      </div>
      <button v-else-if="!busy" class="settings-action" @click="load">重新加载</button>
    </div>
    <div v-if="settings?.hasKey || message" class="feedback">
      <p v-if="message" role="status" :class="{ error: failed }">{{ message }}</p>
      <button v-if="settings?.hasKey" class="delete" :disabled="busy" @click="forget">删除密钥</button>
    </div>
    <AISetupDialog ref="setup" @saved="showSuccess" />
  </section>
</template>

<script setup>
import { computed, ref, onMounted } from 'vue';
import SettingsHelp from './SettingsHelp.vue';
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
header, .actions, .feedback { display: flex; align-items: center; }
.connection {
  display: grid;
  grid-template-columns: var(--setting-column) minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--setting-gap);
  margin-top: var(--section-gap);
}
.purpose { color: var(--body-text); }
.details strong { font-weight: 500; color: var(--body-text); }
.details { min-width: 0; }
.badge { margin-left: 10px; color: var(--muted); font-size: 12px; }
.configured { color: var(--accent); }
.details p, .feedback p { margin: 0; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
.actions { flex: none; gap: 16px; }
.test, .delete { cursor: pointer; border: 0; padding: 3px 0; background: transparent; flex: none; font-size: 13px; color: var(--accent); }
.feedback { gap: 14px; margin: 12px 0 0 calc(var(--setting-column) + var(--setting-gap)); }
.feedback .error, .delete { color: var(--danger); }
.delete { margin-left: auto; }
.test:hover, .delete:hover { text-decoration: underline; }
button:disabled { opacity: .5; cursor: default; }
@container (max-width: 580px) {
  .connection { grid-template-columns: 1fr auto; row-gap: 10px; }
  .details { grid-column: 1 / -1; grid-row: 2; }
  .feedback { margin-left: 0; }
}
@container (max-width: 310px) {
  .connection { grid-template-columns: minmax(0, 1fr); justify-items: start; }
}
</style>
