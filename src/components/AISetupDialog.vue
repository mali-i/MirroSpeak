<template>
  <dialog ref="dialog" aria-labelledby="setup-title" @cancel="busy && $event.preventDefault()" @close="apiKey = ''">
    <form @submit.prevent="save">
      <h2 id="setup-title">{{ settings?.hasKey ? '管理通义千问连接' : '连接通义千问' }}</h2>
      <p>正文整理和 AI 问答由阿里云百炼按用量计费。视频画面始终留在本机。</p>
      <template v-if="settings">
        <div class="field-heading">
          <label for="ai-key">API Key</label>
          <SettingsHelp label="如何申请和保管 API Key">
            在百炼控制台确认地域和工作空间，点击「创建 API Key」，关闭弹窗前复制完整密钥。<br>
            密钥会加密保存在本机。<template v-if="isMac">如需访问钥匙串，请仅在 macOS 系统弹窗中输入 Mac 登录密码。MirroSpeak 不会读取或保存该密码。</template>
          </SettingsHelp>
          <button type="button" class="link" :disabled="busy" @click="openConsole">前往百炼申请密钥 ↗</button>
        </div>
        <input id="ai-key" v-model.trim="apiKey" type="password" autocomplete="off" :disabled="busy"
          :placeholder="reuseKey ? '留空沿用已保存的密钥' : '粘贴 API Key'" />
        <p v-if="settings.hasKey && !reuseKey" class="warning">更换服务地址后，请重新填写密钥。</p>
        <div class="field-heading">
          <label for="ai-base">服务地址</label>
          <SettingsHelp label="如何填写服务地址">
            在百炼控制台切换到创建密钥的工作空间，复制完整的 OpenAI 兼容地址（API Base URL），包含末尾的 /compatible-mode/v1。
          </SettingsHelp>
        </div>
        <input id="ai-base" v-model.trim="baseUrl" type="url" autocomplete="off" spellcheck="false" :disabled="busy"
          placeholder="https://…/compatible-mode/v1" />
        <p>密钥将发送至此地址，请确认地址来自同一百炼工作空间。</p>
        <div class="model">
          正文模型 · {{ selected?.label }}
          <SettingsHelp label="正文生成和连接验证说明">
            每次生成正文前都会请你确认是否提交音频和提示词。音频经 Base64 编码后须小于 10 MB。<br>
            验证连接只检查密钥和模型目录，不发送音频，也不验证模型权限或额度。
          </SettingsHelp>
        </div>
      </template>
      <BailianPrivacy />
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
import SettingsHelp from './SettingsHelp.vue';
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
dialog { width: min(600px, 92vw); max-height: 92vh; margin: auto; padding: 0; border: none; border-radius: 16px; color: var(--ink); background: var(--surface); box-shadow: 0 18px 60px #12283c33; text-align: left; font-size: 13px; }
dialog::backdrop { background: #101b2c66; }
form { padding: 24px; }
dialog form h2 { margin: 0; font-size: 20px; font-weight: 600; }
p { font-size: 12px; color: var(--muted); line-height: 1.65; margin: 6px 0 0; overflow-wrap: anywhere; }
.field-heading, .model { display: flex; align-items: center; margin: 18px 0 6px; font-weight: 500; }
.model { padding: 10px 12px; background: var(--subtle); border-radius: 8px; margin-bottom: 12px; }
input { box-sizing: border-box; width: 100%; padding: 0 10px; height: 36px; border: 1px solid var(--field-border); border-radius: 7px; background: var(--surface); color: inherit; font: inherit; }
footer { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; }
footer button, .link { cursor: pointer; background: var(--subtle); border: none; border-radius: 7px; padding: 9px 16px; font: inherit; color: inherit; }
.link { color: var(--accent); padding: 0; margin-left: auto; background: transparent; font-weight: 500; }
.link:hover { text-decoration: underline; }
.primary { background: var(--accent); color: white; }
.primary:hover:enabled { background: var(--accent-hover); }
button:disabled { opacity: .5; cursor: default; }
.warning, [role=alert] { color: var(--danger); }
</style>
