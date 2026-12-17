<template>
  <dialog ref="dialog" aria-labelledby="setup-title" @cancel="busy && $event.preventDefault()" @close="apiKey = ''">
    <form @submit.prevent="save">
      <h2 id="setup-title">{{ settings?.hasKey ? '管理 AI 连接' : '添加 AI 连接' }}</h2>
      <p>生成视频正文时会发送音频和提示词，服务商可能按用量计费。</p>
      <template v-if="settings">
        <label class="field-heading" for="ai-provider">服务提供商</label>
        <select id="ai-provider" :value="provider" :disabled="busy" @change="changeProvider($event.target.value)">
          <option value="" disabled>请选择服务提供商</option>
          <option v-for="item in PROVIDERS" :key="item.id" :value="item.id">{{ item.label }}</option>
        </select>
      </template>
      <template v-if="settings && provider">
        <div class="field-heading">
          <label for="ai-base">服务地址</label>
          <SettingsHelp label="如何填写服务地址">
            <template v-if="bailian">从密钥所属的百炼工作空间复制完整的 OpenAI 兼容地址，包含 /compatible-mode/v1。</template>
            <template v-else>填写服务商提供的 API Base URL，保留版本路径。服务须支持 /models 和流式 /chat/completions。请先查阅服务商的计费和隐私条款。</template>
          </SettingsHelp>
        </div>
        <input id="ai-base" v-model.trim="baseUrl" type="url" autocomplete="off" spellcheck="false" :disabled="busy"
          :placeholder="bailian ? 'https://…/compatible-mode/v1' : 'https://…/v1'" />
        <p>读取模型和验证时会将密钥发送至此地址，请确认来源可信。</p>
        <div class="field-heading">
          <label for="ai-key">API Key</label>
          <SettingsHelp label="如何申请和保管 API Key">
            <template v-if="bailian">在百炼控制台确认地域和工作空间，点击「创建 API Key」，关闭弹窗前复制完整密钥。</template>
            <template v-else>请在所选服务商的控制台创建密钥。</template>
            密钥会加密保存在本机。<template v-if="isMac">如需访问钥匙串，请仅在 macOS 系统弹窗中输入 Mac 登录密码。</template>
          </SettingsHelp>
          <button v-if="bailian" type="button" class="link" :disabled="busy" @click="openConsole">前往百炼申请密钥 ↗</button>
        </div>
        <input id="ai-key" v-model.trim="apiKey" type="password" autocomplete="off" :disabled="busy"
          :placeholder="reuseKey ? '留空沿用已保存的密钥' : '粘贴 API Key'" />
        <p v-if="settings.hasKey && !reuseKey">更换连接需重新填写密钥。验证成功后将替换原连接。</p>
        <div class="field-heading">
          <label for="ai-model">正文模型</label>
          <SettingsHelp label="模型要求和验证范围">
            模型需支持音频输入和文本输出。验证只检查密钥和模型目录，不发送音频，也不验证生成权限或额度。
          </SettingsHelp>
          <button v-if="!bailian" type="button" class="link" :disabled="busy || !ready" @click="loadModels">{{ listing ? '读取中…' : '读取模型列表' }}</button>
        </div>
        <select id="ai-model" v-model="model" :disabled="busy || bailian || !models.length">
          <option v-if="bailian" :value="DEFAULT_MODEL">{{ getModelProfile(DEFAULT_MODEL).label }}</option>
          <template v-else>
            <option value="" disabled>{{ models.length ? '请选择正文模型' : '请先读取模型列表' }}</option>
            <optgroup v-for="group in modelGroups" :key="group.label" :label="group.label">
              <option v-for="item in group.items" :key="item.id" :value="item.id">{{ item.id }}</option>
            </optgroup>
          </template>
        </select>
        <p>{{ bailian ? 'AAC 音频最长 3 小时' : 'WAV 音频最长 3 分 50 秒' }}，编码后须小于 10 MB。</p>
        <label v-if="needsConfirmation" class="confirm"><input type="checkbox" v-model="confirmed" :disabled="busy" /> 我已确认该模型支持 WAV 音频输入和文本输出</label>
        <BailianPrivacy v-if="bailian" />
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
      <footer>
        <button type="button" :disabled="busy" @click="dialog.close()">取消</button>
        <button v-if="settings" class="primary" :disabled="busy || !ready || !model || (needsConfirmation && !confirmed)">
          {{ busy && !listing ? '正在验证…' : '验证并保存' }}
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
import { PROVIDERS, getModelProfile } from '../ai/models.mjs';
import { DEFAULT_MODEL, normalizeBaseUrl } from '../ai/endpoint.mjs';
import { publishAISettings, refreshAISettings } from '../ai/settings-state.mjs';

const emit = defineEmits(['saved']);
const isMac = window.electronAPI?.isMac;
const dialog = ref(null), settings = ref(null), error = ref(''), busy = ref(false);
const apiKey = ref(''), model = ref(''), baseUrl = ref('');
const provider = ref(''), models = ref([]), listing = ref(false), confirmed = ref(false);
const bailian = computed(() => provider.value === 'bailian');
const modelGroups = computed(() => [
  { label: '音频模型', items: models.value.filter(item => item.recognized) },
  { label: '需确认音频能力', items: models.value.filter(item => !item.recognized) },
].filter(group => group.items.length));
const needsConfirmation = computed(() => models.value.some(item => item.id === model.value && !item.recognized));
const ready = computed(() => provider.value && baseUrl.value && (apiKey.value || reuseKey.value));
const reuseKey = computed(() => {
  try { return settings.value?.hasKey && provider.value === settings.value.provider && normalizeBaseUrl(baseUrl.value) === settings.value.baseUrl; }
  catch { return false; }
});
watch(model, () => { confirmed.value = false; error.value = ''; }, { flush: 'sync' });
watch([provider, baseUrl, apiKey], () => {
  error.value = '';
  models.value = [];
  confirmed.value = false;
  model.value = bailian.value ? DEFAULT_MODEL : '';
}, { flush: 'sync' });
watch(baseUrl, () => { apiKey.value = ''; }, { flush: 'sync' });

function changeProvider(id) {
  provider.value = id;
  apiKey.value = '';
  const saved = provider.value === settings.value.provider && settings.value.hasKey;
  baseUrl.value = saved ? settings.value.baseUrl : '';
  if (saved && !bailian.value) {
    model.value = settings.value.model;
    models.value = [{ id: model.value, recognized: true }];
  }
}
function connection() {
  return { baseUrl: baseUrl.value, apiKey: apiKey.value, provider: provider.value };
}
async function loadModels() {
  listing.value = busy.value = true;
  error.value = '';
  try {
    models.value = await invokeAI(window.electronAPI, 'list-models', connection());
    if (!models.value.some(item => item.id === model.value)) model.value = '';
    if (!models.value.length) error.value = '目录中未找到可用于生成正文的音频模型。';
  } catch (e) { error.value = e.message; }
  finally { listing.value = busy.value = false; }
}

async function open() {
  settings.value = null;
  error.value = apiKey.value = '';
  busy.value = true;
  if (!dialog.value.open) dialog.value.showModal();
  try {
    settings.value = await refreshAISettings(window.electronAPI);
    changeProvider(settings.value.hasKey ? settings.value.provider : '');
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
      ...connection(), model: model.value, audioConfirmed: confirmed.value || (reuseKey.value && model.value === settings.value.model),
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
.field-heading { display: flex; align-items: center; margin: 18px 0 6px; font-weight: 500; }
.confirm { display: flex; align-items: center; gap: 6px; margin-top: 10px; }
input:not([type=checkbox]), select { box-sizing: border-box; width: 100%; padding: 0 10px; height: 36px; border: 1px solid var(--field-border); border-radius: 7px; background: var(--surface); color: inherit; font: inherit; }
footer { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; }
footer button, .link { cursor: pointer; background: var(--subtle); border: none; border-radius: 7px; padding: 9px 16px; font: inherit; color: inherit; }
.link { color: var(--accent); padding: 0; margin-left: auto; background: transparent; font-weight: 500; }
.link:hover { text-decoration: underline; }
.primary { background: var(--accent); color: white; }
.primary:hover:enabled { background: var(--accent-hover); }
button:disabled { opacity: .5; cursor: default; }
.warning, [role=alert] { color: var(--danger); }
</style>
