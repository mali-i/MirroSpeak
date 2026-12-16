<template>
  <section class="settings-section ai-settings">
    <header>
      <h3>AI 个人笔记 <SettingsHelp label="数据与计费说明">生成笔记时提交原视频或链接，笔记保存在本机。朗读和语音对话也使用此 Key，分别提交文字和麦克风音频，按调用计费。</SettingsHelp></h3>
      <span v-if="ready" class="badge" :class="{ active: hasKey }">{{ hasKey ? '已保存 Key' : '未配置 Key' }}</span>
    </header>
    <p>阿里云百炼 · 使用自己的 API Key，费用计入你的账户。</p>

    <div class="field">
      <label for="ai-base">API Base URL</label>
      <SettingsHelp label="如何填写服务地址">从百炼控制台复制工作空间的完整 OpenAI 兼容地址，通常以 /compatible-mode/v1 结尾。地址、Key 和模型需属于同一地域。请仅使用可信地址。</SettingsHelp>
      <input id="ai-base" v-model="baseUrl" :disabled="busy || !ready" placeholder="https://工作空间ID.cn-beijing.maas.aliyuncs.com/compatible-mode/v1" autocomplete="off" />
    </div>
    <div class="field">
      <label for="ai-key">API Key</label>
      <SettingsHelp label="密钥保存说明">Key 由系统安全存储加密。地址不变时，留空可继续使用已保存的 Key。删除 Key 会停用相关 AI 服务，已保存的笔记仍可查看。</SettingsHelp>
      <input id="ai-key" v-model="apiKey" :disabled="busy || !ready" type="password" :placeholder="reuseKey ? '留空沿用已保存的 Key' : '输入此工作空间的 API Key'" autocomplete="off" />
      <p v-if="hasKey && !reuseKey && !apiKey.trim()">地址已更改，请重新填写对应的 Key。</p>
    </div>
    <div class="field">
      <label for="ai-model">视频模型</label>
      <SettingsHelp label="视频分析说明">模型联合理解画面与声音。超过直传限制时，macOS 会尝试压缩副本。可填写 HTTPS 公网链接以保留原始质量。保存后新配置生效。</SettingsHelp>
      <select id="ai-model" v-model="model" :disabled="busy || !ready">
        <option v-if="!selectedProfile" :value="model" disabled>{{ model }}（请重新选择）</option>
        <option v-for="option in MODEL_OPTIONS" :key="option.id" :value="option.id">{{ option.label }}</option>
      </select>
      <p v-if="!selectedProfile" role="alert">请重新选择支持的模型并保存。</p>
    </div>
    <p v-if="secureStorage === false" role="alert">系统安全存储不可用，暂不能保存或读取 Key。</p>
    <p v-if="loading">正在读取配置…</p>
    <div v-else-if="ready" class="actions">
      <button class="primary" :disabled="!canSubmit || !secureStorage" @click="save">保存配置</button>
      <span><button :disabled="!canSubmit" @click="test">测试连接</button>
        <SettingsHelp label="连接测试说明">使用当前填写的地址和 Key 查询模型目录，不保存更改、不发送视频。测试通过仅表示认证成功且目录中有所选模型。</SettingsHelp>
      </span>
      <button v-if="hasKey" class="delete" :disabled="busy" @click="forget">删除 Key</button>
    </div>
    <button v-else @click="loadSettings">重新加载</button>
    <p v-if="message" role="status" :class="{ error: failed }">{{ message }}</p>
  </section>
</template>

<script setup>
import { computed, ref, onMounted, watch } from 'vue';
import SettingsHelp from './SettingsHelp.vue';
import { invokeAI } from '../ai/client.mjs';
import { MODEL_OPTIONS } from '../ai/models.mjs';
import { publishAISettings } from '../ai/settings-state.mjs';
import { DEFAULT_MODEL, normalizeBaseUrl } from '../ai/endpoint.mjs';

const baseUrl = ref(''), savedUrl = ref(''), model = ref(DEFAULT_MODEL), apiKey = ref('');
const hasKey = ref(false), secureStorage = ref(null), busy = ref(false);
const ready = ref(false), loading = ref(true), message = ref(''), failed = ref(false);
const selectedProfile = computed(() => MODEL_OPTIONS.find(option => option.id === model.value));
const reuseKey = computed(() => {
  try { return hasKey.value && normalizeBaseUrl(baseUrl.value) === savedUrl.value; }
  catch { return false; }
});
const canSubmit = computed(() => ready.value && !busy.value && selectedProfile.value &&
  baseUrl.value.trim() && (apiKey.value.trim() || (reuseKey.value && secureStorage.value)));
const draft = () => ({ baseUrl: baseUrl.value, model: model.value, apiKey: apiKey.value });
watch([baseUrl, apiKey, model], () => { message.value = ''; }, { flush: 'sync' });

function apply(settings) {
  publishAISettings(settings);
  savedUrl.value = baseUrl.value = settings.baseUrl;
  model.value = settings.model;
  hasKey.value = settings.hasKey;
  secureStorage.value = settings.secureStorage;
  apiKey.value = '';
  ready.value = true;
}
async function run(action, work) {
  busy.value = true;
  failed.value = false;
  message.value = action;
  try { await work(); }
  catch (error) { failed.value = true; message.value = error.message; }
  finally { busy.value = false; }
}
const call = (action, data) => invokeAI(window.electronAPI, action, data);
function save() {
  return run('正在保存…', async () => {
    apply(await call('configure', draft()));
    message.value = '配置已保存。';
  });
}
function test() {
  return run('正在验证 Key 和模型目录…', async () => {
    message.value = (await call('test', draft())).message;
  });
}
function forget() {
  if (!window.confirm('删除已保存的 API Key？本地笔记将保留。')) return;
  return run('正在删除…', async () => {
    apply(await call('forget-key'));
    message.value = 'Key 已删除。';
  });
}
async function loadSettings() {
  loading.value = true;
  await run('', async () => apply(await call('settings')));
  loading.value = false;
}
onMounted(loadSettings);
</script>

<style scoped>
.ai-settings { margin-top: 24px; color: var(--ink); }
header, .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
header { justify-content: space-between; }
h3 { margin: 0; font-size: 17px; font-weight: 600; }
.badge { padding: 4px 9px; font-size: 12px; border-radius: 12px; color: var(--muted); background: var(--subtle); }
.active { color: var(--accent); background: var(--accent-soft); }
p { margin: 6px 0 0; line-height: 1.6; font-size: 13px; color: var(--muted); }
.field { margin: 15px 0; font-size: 14px; }
label { font-weight: 600; }
input, select { display: block; box-sizing: border-box; width: 100%; padding: 10px; margin-top: 6px; border: 1px solid var(--field-border); border-radius: 7px; background: white; }
input:focus, select:focus { outline: 2px solid var(--accent); }
button { padding: 9px 14px; border: 0; border-radius: 7px; background: var(--accent-soft); color: var(--accent-hover); cursor: pointer; font-size: 14px; }
.actions button:hover:not(:disabled) { background: var(--accent-border); }
.actions .primary:hover:not(:disabled) { background: var(--accent-hover); }
.actions .delete:hover:not(:disabled) { background: var(--danger-soft); }
.primary { background: var(--accent); color: white; }
.delete { margin-left: auto; background: transparent; }
.delete, .error, [role="alert"] { color: var(--danger); }
button:disabled { opacity: .5; cursor: default; }
.primary:disabled { background: var(--line); border-color: transparent; color: var(--muted); opacity: 1; cursor: not-allowed; }
</style>
