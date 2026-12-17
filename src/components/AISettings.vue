<template>
  <section class="settings-section ai-settings" aria-labelledby="ai-title">
    <header>
      <h2 id="ai-title">AI 服务</h2>
      <span v-if="settings?.hasKey" class="badge">✓ 已配置</span>
    </header>
    <p>通义千问提供正文整理和 AI 问答，费用由阿里云百炼按用量收取。</p>
    <div v-if="settings" class="connection">
      <div>
        <strong>阿里云百炼</strong>
        <p>{{ settings.hasKey ? modelLabel : '使用自己的 API Key，只需配置一次。' }}</p>
      </div>
      <button :class="{ primary: !settings.hasKey }" :disabled="busy" @click="setup.open()">{{ settings.hasKey ? '管理连接' : '连接通义千问' }}</button>
    </div>
    <div v-if="settings?.hasKey" class="actions">
      <button :disabled="busy" @click="test">测试连接</button>
      <button class="delete" :disabled="busy" @click="forget">删除密钥</button>
    </div>
    <button v-if="!settings && !busy" @click="load">重新加载</button>
    <p v-if="message" role="status" :class="{ error: failed }">{{ message }}</p>
    <p>使用 AI 时会按功能发送视频或链接、文本或麦克风音频。正文保存在本机。</p>
    <AISetupDialog ref="setup" @saved="showSuccess" />
  </section>
</template>

<script setup>
import { computed, ref, onMounted } from 'vue';
import AISetupDialog from './AISetupDialog.vue';
import { invokeAI } from '../ai/client.mjs';
import { MODEL_OPTIONS } from '../ai/models.mjs';
import { publishAISettings, refreshAISettings, savedAISettings as settings } from '../ai/settings-state.mjs';

const setup = ref(null), busy = ref(false), message = ref(''), failed = ref(false);
const modelLabel = computed(() => MODEL_OPTIONS.find(item => item.id === settings.value?.model)?.label || '请重新选择模型');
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
  if (!window.confirm('从本机删除密钥？已有正文将保留，百炼账户中的密钥仍然有效。')) return;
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
