<template>
  <section class="preferences" aria-label="正文整理提示词">
    <div class="row">
      <button type="button" aria-haspopup="dialog" @click="showPreview">查看提示词</button>
    </div>
    <dialog ref="viewer" aria-labelledby="preview-title">
      <header class="row">
        <strong id="preview-title">正文整理提示词</strong>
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
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { analysisPrompt } from '../ai/analysis-prompt.mjs';

const props = defineProps({ duration: Number });
const copyStatus = ref('');
const viewer = ref(null);
function showPreview() {
  copyStatus.value = '';
  viewer.value.showModal();
}
const preview = computed(() => {
  if (!props.duration) return '';
  const { system, prompt } = analysisPrompt(props.duration);
  return `【系统指令】\n${system}\n\n【整理指令】\n${prompt}`;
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
.preferences p, .preferences span { font-size: 12px; color: var(--muted); line-height: 1.65; }
.preferences p { margin: 5px 0; }
.row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: 12px; }
.row { justify-content: space-between; }
button { cursor: pointer; }
button { border: 0; background: transparent; color: var(--accent); font: inherit; padding: 4px 0; }
.row button:hover { text-decoration: underline; }
dialog { box-sizing: border-box; width: min(660px, 90vw); max-height: 85vh; margin: auto; padding: 20px 24px; border: 0; border-radius: 14px; background: var(--surface); color: var(--ink); box-shadow: 0 18px 60px #12283c33; }
dialog::backdrop { background: #101b2c66; }
dialog strong { font-size: 16px; }
dialog button { font-size: 13px; }
pre { margin: 14px 0 10px; padding: 16px; max-height: 48vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; background: var(--canvas); border-radius: 8px; font: 13px/1.7 system-ui; user-select: text; }
</style>
