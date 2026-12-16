<template>
  <section class="preferences" aria-labelledby="focus-title">
    <label id="focus-title" for="analysis-focus">你希望 AI 重点关注什么？<span>选填</span></label>
    <div class="editor">
      <textarea id="analysis-focus" v-model="focus" :disabled="disabled" rows="3" :maxlength="MAX_ANALYSIS_FOCUS"
        placeholder="留空即可智能整理。也可以提问，例如「哪些地方可以说得更简洁？」" />
      <div v-if="!focus" class="suggestions" aria-label="常用分析要求">
        <button v-for="item in suggestions" :key="item.label" type="button" :disabled="disabled" :title="item.text" @click="focus = item.text">{{ item.label }}</button>
      </div>
      <div v-else class="row tools">
        <span>{{ focus.length }} / {{ MAX_ANALYSIS_FOCUS }}</span>
        <button type="button" :disabled="disabled" @click="focus = ''">清空</button>
      </div>
    </div>
    <div class="row">
      <div class="remember-option">
        <label class="remember"><input v-model="remember" :disabled="disabled" type="checkbox" />在本机记住分析要求</label>
        <SettingsHelp label="记住分析要求说明">下次自动填入，取消勾选即可清除本机偏好。</SettingsHelp>
      </div>
      <button type="button" aria-haspopup="dialog" @click="showPreview">查看提示词</button>
    </div>
    <p v-if="storageError" role="alert">{{ storageError }}</p>
    <dialog ref="viewer" aria-labelledby="preview-title">
      <header class="row">
        <strong id="preview-title">AI 分析提示词</strong>
        <button type="button" @click="viewer.close()">关闭</button>
      </header>
      <p>以下是将发送给模型的完整文字指令，不含视频或链接。</p>
      <template v-if="preview">
        <pre tabindex="0">{{ preview }}</pre>
        <div class="row">
          <span role="status">{{ copyStatus }}</span>
          <button type="button" @click="copy">复制提示词</button>
        </div>
      </template>
      <p v-else>读取视频时长后即可预览提示词。</p>
    </dialog>
    <p v-if="focus.trim()">分析要求将一并发送至百炼，回答会优先显示在第一条主题笔记中。</p>
  </section>
</template>

<script setup>
import SettingsHelp from './SettingsHelp.vue';
import { computed, ref, watch } from 'vue';
import { analysisPrompt, MAX_ANALYSIS_FOCUS } from '../ai/analysis-prompt.mjs';

const props = defineProps({ duration: Number, disabled: Boolean });
const focus = defineModel({ type: String, required: true });
const suggestions = [
  { label: '精简表达', text: '哪些地方说得重复或不够简洁？请列出原话、时间点和更简洁的说法。' },
  { label: '找出口头禅', text: '我经常使用哪些口头禅？请标出具体片段，并给出改进建议。' },
  { label: '梳理逻辑', text: '请梳理我的表达逻辑，指出跳跃或难以理解的地方，并建议如何调整顺序。' },
];
const viewer = ref(null);
function showPreview() {
  copyStatus.value = '';
  viewer.value.showModal();
}
const storageKey = 'mirrospeak.analysisFocus';
const remember = ref(false), storageError = ref(''), copyStatus = ref('');
try {
  const saved = localStorage.getItem(storageKey);
  if (saved !== null && saved.length <= MAX_ANALYSIS_FOCUS) {
    remember.value = true;
    if (!focus.value) focus.value = saved;
  }
} catch { storageError.value = '无法读取本机偏好，本次仍可填写分析要求。'; }

watch([remember, focus], ([enabled, text], [wasEnabled]) => {
  if (!enabled && !wasEnabled) return;
  try {
    if (enabled) localStorage.setItem(storageKey, text);
    else localStorage.removeItem(storageKey);
    storageError.value = '';
  } catch { storageError.value = '无法更新本机偏好，原先的设置可能仍然保留。'; }
});

const preview = computed(() => {
  if (!props.duration) return '';
  const { system, prompt } = analysisPrompt(props.duration, focus.value);
  return `【系统指令】\n${system}\n\n【分析指令】\n${prompt}`;
});
watch(preview, () => { copyStatus.value = ''; });
async function copy() {
  try {
    await navigator.clipboard.writeText(preview.value);
    copyStatus.value = '已复制';
  } catch { copyStatus.value = '复制失败，请手动复制'; }
}
</script>

<style scoped>
.preferences { margin-top: 6px; padding-top: 14px; border-top: 1px solid var(--line); color: var(--body-text); }
#focus-title { font-size: 14px; font-weight: 600; color: var(--ink); }
#focus-title span { margin-left: 6px; font-weight: 400; }
.preferences p, .preferences span { font-size: 12px; color: var(--muted); line-height: 1.65; }
.preferences p { margin: 5px 0; }
.preferences p[role=alert] { color: var(--danger); }
.editor { margin: 10px 0 6px; padding: 10px 12px; border: 1px solid var(--field-border); border-radius: 10px; background: var(--surface); }
.editor:focus-within { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
.editor textarea { display: block; resize: vertical; box-sizing: border-box; min-height: 60px; width: 100%; padding: 0; border: 0; background: transparent; color: var(--ink); font: inherit; line-height: 1.6; outline: none; }
.row, .remember, .suggestions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: 12px; }
.row { justify-content: space-between; }
.remember-option { display: flex; align-items: center; }
.remember, button { cursor: pointer; }
.remember input { margin: 0; }
button { border: 0; background: transparent; color: var(--accent); font: inherit; padding: 4px 0; }
.row button:hover { text-decoration: underline; }
.suggestions, .tools { margin-top: 6px; }
.suggestions button { color: var(--accent); background: var(--accent-soft); padding: 4px 10px; border-radius: 6px; }
.suggestions button:hover { background: var(--accent-border); }
dialog { box-sizing: border-box; width: min(660px, 90vw); max-height: 85vh; margin: auto; padding: 20px 24px; border: 0; border-radius: 14px; background: var(--surface); color: var(--ink); box-shadow: 0 18px 60px #12283c33; }
dialog::backdrop { background: #101b2c66; }
dialog strong { font-size: 16px; }
dialog button { font-size: 13px; }
pre { margin: 14px 0 10px; padding: 16px; max-height: 48vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; background: var(--canvas); border-radius: 8px; font: 13px/1.7 system-ui; user-select: text; }
</style>
