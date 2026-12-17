<template>
  <dialog ref="dialog" aria-labelledby="setup-title" @cancel="busy && $event.preventDefault()" @close="apiKey = ''">
    <form @submit.prevent="save">
      <h2 id="setup-title">{{ settings?.hasKey ? '管理通义千问连接' : '连接通义千问' }}</h2>
      <p>正文整理和 AI 问答由阿里云百炼按用量计费。</p>
      <p>录制视频默认保存在本机。每次生成正文前，你都需要确认是否将视频交由阿里云百炼整理正文。</p>
      <BailianPrivacy />
      <template v-if="settings">
        <section>
          <h3><span>1</span>获取百炼密钥</h3>
          <p>已有密钥可跳到第 2 步。控制台默认打开北京地域。确认地域后，点击「创建 API Key」，在关闭弹窗前复制完整密钥。</p>
          <button type="button" class="link" :disabled="busy" @click="openConsole">前往百炼申请 API Key ↗</button>
        </section>
        <h3><span>2</span>填写同一工作空间的连接信息</h3>
        <label for="ai-key">API Key</label>
        <input id="ai-key" v-model.trim="apiKey" type="password" autocomplete="off" :disabled="busy"
          :placeholder="reuseKey ? '留空沿用已保存的密钥' : '粘贴 API Key'" />
        <p v-if="settings.hasKey && !reuseKey">更换地址后需要重新填写密钥。</p>
        <label for="ai-base">服务地址</label>
        <input id="ai-base" v-model.trim="baseUrl" type="url" autocomplete="off" spellcheck="false" :disabled="busy"
          placeholder="https://…/compatible-mode/v1" />
        <p>请从百炼控制台复制完整的 OpenAI 兼容地址。密钥将发送至此地址。</p>
        <details :open="!validModel">
          <summary>高级设置 · {{ selected?.label || '请重新选择模型' }}</summary>
          <label for="ai-model">正文生成模型</label>
          <select id="ai-model" v-model="model" :disabled="busy">
            <option v-for="item in MODEL_OPTIONS" :key="item.id" :value="item.id">{{ item.label }}</option>
          </select>
        </details>
        <p>验证只检查密钥和模型目录，不发送视频，也不验证剩余额度。</p>
        <aside>
          <strong>密钥安全说明</strong>
          <p>你的 API Key 会加密保存在本机。</p>
          <p v-if="isMac">如果 macOS 提示 MirroSpeak 需要访问钥匙串，请仅在系统弹窗中输入 Mac 登录密码。MirroSpeak 不会读取或保存你的登录密码。</p>
        </aside>
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
      <footer>
        <button type="button" :disabled="busy" @click="dialog.close()">{{ settings?.hasKey ? '取消' : '暂时跳过' }}</button>
        <button v-if="settings" class="primary" :disabled="busy || !validModel || !baseUrl || (!apiKey && !reuseKey)">
          {{ busy ? '正在验证…' : '验证并保存' }}
        </button>
        <button v-else type="button" :disabled="busy" @click="open">{{ busy ? '读取中…' : '重试' }}</button>
      </footer>
    </form>
  </dialog>
</template>

<script setup>
import BailianPrivacy from './BailianPrivacy.vue';
import { computed, ref, watch } from 'vue';
import { invokeAI } from '../ai/client.mjs';
import { MODEL_OPTIONS } from '../ai/models.mjs';
import { normalizeBaseUrl } from '../ai/endpoint.mjs';
import { publishAISettings, refreshAISettings } from '../ai/settings-state.mjs';

const emit = defineEmits(['saved']);
const isMac = window.electronAPI?.isMac;
const dialog = ref(null), settings = ref(null), error = ref(''), busy = ref(false);
const apiKey = ref(''), model = ref(''), baseUrl = ref('');
const selected = computed(() => MODEL_OPTIONS.find(item => item.id === model.value));
const validModel = computed(() => !!selected.value);
const reuseKey = computed(() => {
  try { return settings.value?.hasKey && normalizeBaseUrl(baseUrl.value) === settings.value.baseUrl; }
  catch { return false; }
});
watch([apiKey, model, baseUrl], () => { error.value = ''; });

async function open() {
  settings.value = null;
  error.value = apiKey.value = '';
  busy.value = true;
  if (!dialog.value.open) dialog.value.showModal();
  try {
    settings.value = await refreshAISettings(window.electronAPI);
    baseUrl.value = settings.value.hasKey ? settings.value.baseUrl : '';
    model.value = settings.value.model;
  } catch (e) { error.value = e.message; }
  finally { busy.value = false; }
}
async function openConsole() {
  try { await invokeAI(window.electronAPI, 'open-key-console'); }
  catch { error.value = '无法打开浏览器，请登录阿里云百炼控制台，进入 API Key 管理页面。'; }
}
async function save() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const saved = await invokeAI(window.electronAPI, 'configure', {
      baseUrl: baseUrl.value, apiKey: apiKey.value, model: model.value,
    });
    apiKey.value = '';
    publishAISettings(saved);
    dialog.value?.close();
    emit('saved');
  } catch (e) { error.value = e.message; }
  finally { busy.value = false; }
}
defineExpose({ open });
</script>

<style scoped>
dialog { width: min(460px, 92vw); max-height: 92vh; margin: auto; padding: 0; border: none; border-radius: 16px; color: var(--ink); background: var(--surface); box-shadow: 0 18px 60px #12283c33; text-align: left; font-size: 13px; }
dialog::backdrop { background: #101b2c66; }
form { padding: 24px; }
h2, h3 { margin: 0; font-weight: 600; }
dialog form h2 { font-size: 20px; }
h3 { display: flex; align-items: center; gap: 8px; font-size: 14px; }
span { display: grid; place-items: center; width: 21px; height: 21px; border-radius: 50%; color: white; background: var(--accent); font-size: 12px; }
p { font-size: 12px; color: var(--muted); line-height: 1.65; margin: 6px 0 0; overflow-wrap: anywhere; }
section { padding: 14px; margin: 18px 0; border-radius: 10px; background: var(--accent-soft); }
aside { margin-top: 14px; padding: 12px 14px; border-radius: 10px; background: var(--subtle); }
aside p { margin-top: 3px; color: var(--body-text); }
label { display: block; margin: 12px 0 5px; font-weight: 500; }
input, select { box-sizing: border-box; width: 100%; padding: 0 10px; height: 36px; border: 1px solid var(--field-border); border-radius: 7px; background: var(--surface); color: inherit; font: inherit; }
details { margin: 16px 0 10px; }
summary, button { cursor: pointer; }
summary { color: var(--body-text); }
footer { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; }
button { background: var(--subtle); border: none; border-radius: 7px; padding: 9px 16px; font: inherit; color: inherit; }
.link { color: var(--accent); padding: 0; margin-top: 8px; background: transparent; font-weight: 500; }
.link:hover { text-decoration: underline; }
.primary { background: var(--accent); color: white; }
.primary:hover:enabled { background: var(--accent-hover); }
button:disabled { opacity: .5; cursor: default; }
[role=alert] { color: var(--danger); }
</style>
