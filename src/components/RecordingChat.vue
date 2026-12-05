<template>
  <section class="chat-view" :aria-label="project ? '口播对话' : '视频问答'">
    <div class="transcript-frame">
      <div ref="transcript" class="transcript" @scroll.passive="updateScrollPosition">
        <p v-if="loading && !turns.length" class="chat-empty" role="status">正在加载视频会话…</p>
        <div v-else-if="loadError && !turns.length" class="chat-empty">
          <p role="alert">{{ loadError }}</p>
          <button type="button" class="prepare-video" @click="loadVideoChat">重新加载</button>
        </div>
        <div v-else-if="!turns.length && !pendingQuestion && !voiceDrafts.length" class="chat-empty">
          <span class="assistant-mark" aria-hidden="true">✦</span>
          <h3>{{ project ? '今天想怎么打磨这条口播？' : '想了解这段视频的什么内容？' }}</h3>
          <button v-if="canPrepare && !hasVideoMaterial" type="button" class="prepare-video" @click="$emit('prepare')">生成视频笔记</button>
          <div v-if="!voiceActive" class="suggestions">
            <button v-for="suggestion in suggestions" :key="suggestion.label" type="button"
              :disabled="!!question.trim() || !!busy" @click="useSuggestion(suggestion.prompt)">
              <span>{{ suggestion.label }}</span><span aria-hidden="true">↗</span>
            </button>
          </div>
        </div>
        <ol v-else class="conversation" aria-label="对话记录">
          <li v-for="turn in turns" :key="turn.id" class="turn">
            <p class="question"><span class="sr-only">你：</span>{{ turn.question }}</p>
            <article class="assistant-message" aria-label="千问回复">
              <header class="assistant-header">
                <span class="assistant-mark" aria-hidden="true">✦</span><strong>千问</strong>
                <span v-if="turn.mode === 'voice'" class="voice-label">语音</span>
              </header>
              <ChatReply :text="turn.answer" />
              <div class="reply-actions">
                <button type="button" class="quiet" @click="copyReply(turn)">{{ copiedTurn === turn.id ? '已复制' : '复制回复' }}</button>
                <button type="button" class="quiet" :disabled="!!busy" @click="$emit('use-script', turn.answer)">用作口播稿</button>
                <details v-if="turn.sources?.reports?.length || turn.sources?.subtitles?.length || turn.sources?.scriptVersionId" class="reply-sources">
                  <summary>本轮引用</summary>
                  <ul>
                    <li v-for="source in turn.sources.reports" :key="source.reportId">{{ source.name }} · {{ source.title }}</li>
                    <li v-for="source in turn.sources.subtitles" :key="source.videoId">原字幕 · {{ source.name }}</li>
                    <li v-if="turn.sources.scriptVersionId">脚本 {{ versionName(turn.sources.scriptVersionId) }}</li>
                  </ul>
                </details>
              </div>
            </article>
          </li>
          <li v-for="turn in voiceDrafts" :key="turn.id" class="turn">
            <p v-if="turn.question" class="question"><span class="sr-only">你：</span>{{ turn.question }}</p>
            <article v-if="turn.answer" class="assistant-message" aria-label="千问语音回复">
              <header class="assistant-header">
                <span class="assistant-mark" aria-hidden="true">✦</span><strong>千问</strong><span class="voice-label">语音</span>
              </header>
              <p class="voice-draft">{{ turn.answer }}</p>
            </article>
          </li>
          <li v-if="pendingQuestion" class="turn">
            <p class="question"><span class="sr-only">你：</span>{{ pendingQuestion }}</p>
            <div class="assistant-header" role="status">
              <span class="assistant-mark" aria-hidden="true">✦</span>
              <span class="pending">{{ cancelling ? '正在停止…' : '千问正在生成回复…' }}</span>
            </div>
          </li>
        </ol>
      </div>
      <button v-if="showLatest" type="button" class="jump-latest" @click="scrollToLatest">↓ 最新消息</button>
    </div>

    <div class="composer-area">
      <p v-if="error" class="project-error" role="alert">{{ error }}</p>
      <p v-if="voiceFeedback" :class="voiceFeedback.error ? 'project-error' : 'voice-feedback'"
        :role="voiceFeedback.error ? 'alert' : 'status'">{{ voiceFeedback.message }}</p>
      <p v-if="loadError && turns.length" class="project-error" role="alert">
        {{ loadError }} <button type="button" @click="loadVideoChat">重新加载</button>
      </p>
      <form class="chat-form" :class="{ 'chat-form-live': voiceActive }" @submit.prevent="ask">
        <textarea v-show="!voiceActive" ref="questionInput" v-model="question" rows="2" maxlength="4000" aria-label="提问"
          :readonly="!!busy" :placeholder="pendingQuestion ? '正在等待回复' : project ? '继续问这条口播…' : '问问这段视频…'"
          @keydown.enter="onEnter" />
        <div class="composer-toolbar">
          <div v-show="!voiceActive" class="context" aria-label="本轮上下文">
            <span v-if="report" class="context-chip" :title="report.title">笔记{{ reportVersion ? ` v${reportVersion}` : '' }} · {{ report.title }}</span>
            <span v-if="!project && hasSubtitle && currentSubtitle" class="context-chip">当前视频原字幕</span>
            <span v-if="selectedScript" class="context-chip">脚本 {{ versionName(selectedScript.id) }}</span>
            <div v-if="comparisonChoices.length" class="comparison-picker">
              <select v-model="comparisonId" aria-label="对比其他录制的分析" :disabled="!!busy" :title="comparison?.reportTitle">
                <option value="">{{ comparison ? '清除对比分析' : '+ 对比分析' }}</option>
                <option v-for="item in comparisonChoices" :key="item.videoId" :value="item.videoId">{{ item.name }} · {{ item.reportTitle }}</option>
              </select>
            </div>
          </div>
          <VideoVoiceChat v-if="getVoicePosition" ref="voiceControl" :video-id="videoId" :report-id="report?.id"
            :has-subtitle="hasSubtitle && currentSubtitle" :has-key="hasKey" :disabled="(!voiceActive && busy) || !!loadError"
            :get-position="getVoicePosition" @active-change="voiceChanged" @feedback="voiceFeedback = $event"
            @draft="updateVoiceDraft" @turn="saveVoiceTurn" />
          <button v-if="pendingQuestion" type="button" class="send-button" aria-label="停止生成" title="停止生成"
            :disabled="cancelling" @click="cancelChat"><span class="stop-symbol" aria-hidden="true"></span></button>
          <button v-else v-show="!voiceActive" class="send-button" :disabled="!canSend" aria-label="发送" title="发送 (Enter)">
            <span aria-hidden="true">↑</span>
          </button>
        </div>
        <details v-show="!voiceActive" ref="subtitlePicker" class="subtitle-picker">
          <summary>选择原字幕<span v-if="selectedSubtitles.length"> · 已选 {{ selectedSubtitles.length }} 段</span></summary>
          <fieldset v-if="subtitleChoices.length" class="subtitle-choices" :disabled="!!busy">
            <legend class="sr-only">选择本轮要附加原字幕的视频</legend>
            <label v-for="item in subtitleChoices" :key="item.videoId" :title="item.name">
              <input :checked="selectedSubtitles.some(source => source.videoId === item.videoId)" @change="toggleSubtitle(item.videoId, $event.target.checked)" type="checkbox" :value="item.videoId" />
              <span>{{ item.name }}</span>
              <small>{{ item.videoId === videoId ? '当前视频' : date(item.recordedAt) }}</small>
            </label>
          </fieldset>
          <p v-else>暂无可附加的原字幕，可重新分析视频以获取。</p>
        </details>
      </form>
      <div class="composer-note">
        <span v-if="!hasKey">请先在设置中配置百炼。</span>
        <span v-else-if="!hasContext">{{ project ? '先生成视频笔记，或选择原字幕或脚本。' : '请为当前视频生成笔记或选用原字幕。' }}</span>
        <template v-else>
          <span>{{ getVoicePosition ? '文字和麦克风音频发送至百炼，语音转写保存在本机' : '发送文本到百炼' }}，可能产生费用</span>
          <span v-if="!voiceActive" class="shortcut">Enter 发送 · Shift + Enter 换行</span>
        </template>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import ChatReply from './ChatReply.vue';
import VideoVoiceChat from './VideoVoiceChat.vue';

const props = defineProps({
  videoId: { type: String, required: true },
  videoName: String,
  project: Object,
  report: Object,
  reportVersion: Number,
  hasSubtitle: Boolean,
  hasKey: Boolean,
  selectedScript: Object,
  active: Boolean,
  disabled: Boolean,
  canPrepare: Boolean,
  getVoicePosition: Function,
});
const emit = defineEmits(['busy', 'project-update', 'prepare', 'use-script']);
const videoTurns = ref([]);
const relatedRecordings = ref([]);
const loading = ref(false);
const loadError = ref('');
const error = ref('');
const question = ref('');
const comparisonId = ref('');
const subtitlePicker = ref(null);
const selectedSubtitleIds = ref([]);
const currentSubtitle = ref(true);
const transcript = ref(null);
const questionInput = ref(null);
const pendingQuestion = ref('');
const cancelling = ref(false);
const showLatest = ref(false);
const copiedTurn = ref('');
const voiceControl = ref(null), voiceActive = ref(false), voiceFeedback = ref(null), voiceDrafts = ref([]);
const turns = computed(() => props.project ? props.project.turns : videoTurns.value);
const recordings = computed(() => props.project?.recordings || relatedRecordings.value);
const comparisonChoices = computed(() => recordings.value.filter(item => item.videoId !== props.videoId && item.reportId));
const comparison = computed(() => comparisonChoices.value.find(item => item.videoId === comparisonId.value));
const subtitleChoices = computed(() => {
  const choices = recordings.value.filter(item => item.videoId !== props.videoId && item.hasSubtitle);
  if (props.hasSubtitle) choices.unshift({ videoId: props.videoId, name: props.videoName || recordings.value.find(item => item.videoId === props.videoId)?.name });
  return choices;
});
const selectedSubtitles = computed(() => subtitleChoices.value.filter(item =>
  !props.project && item.videoId === props.videoId ? currentSubtitle.value : selectedSubtitleIds.value.includes(item.videoId)));
const hasVideoMaterial = computed(() => !!(props.report || props.hasSubtitle));
const hasContext = computed(() => props.project
  ? !!(props.report || comparison.value || props.selectedScript || selectedSubtitles.value.length)
  : !!(props.report || (props.hasSubtitle && currentSubtitle.value)));
const busy = computed(() => loading.value || !!pendingQuestion.value || props.disabled || voiceActive.value);
const canSend = computed(() => !busy.value && !loadError.value && props.hasKey && hasContext.value && !!question.value.trim());
const suggestions = computed(() => props.project ? [
  { label: '整理一份 60 秒口播稿', prompt: '请把这次试讲整理成一份 60 秒口播稿，保留我的核心观点和例子。' },
  { label: '提炼开场和核心观点', prompt: '请提炼这次口播的核心观点，给我两个可以直接念的开场。' },
] : [
  { label: '总结视频', prompt: '请总结这段视频的主要内容和结论。' },
  { label: '提炼要点', prompt: '这段视频最值得记下的要点有哪些？请结合具体例子。' },
  { label: '整理成口播稿', prompt: '请把这段视频的核心内容整理成一段可以直接朗读的口播稿。' },
]);
const action = computed(() => props.project ? 'project-chat' : 'video-chat');
const requestTarget = computed(() => ({
  videoId: props.videoId,
  ...(props.project && { id: props.project.id }),
}));

watch(transcript, (element, _, onCleanup) => {
  if (!element) return;
  const observer = new ResizeObserver(updateScrollPosition);
  observer.observe(element);
  onCleanup(() => observer.disconnect());
});
watch(() => props.active, async active => {
  if (!active) { stopVoice(); return; }
  if (!props.project && !pendingQuestion.value) await loadVideoChat();
  await scrollToLatest();
}, { immediate: true });

function stopVoice(message) {
  voiceControl.value?.stop(message);
}
async function voiceChanged(active) {
  voiceActive.value = active;
  if (active) {
    error.value = '';
    await scrollToLatest();
    return;
  }
  voiceDrafts.value = [];
  if (props.active && voiceControl.value?.$el.contains(document.activeElement)) {
    await nextTick();
    questionInput.value?.focus();
  }
}
function updateVoiceDraft(draft) {
  const follow = !showLatest.value;
  const index = voiceDrafts.value.findIndex(turn => turn.id === draft.id);
  if (draft.discard) {
    if (index !== -1) voiceDrafts.value.splice(index, 1);
  } else if (index === -1) voiceDrafts.value.push(draft);
  else voiceDrafts.value[index] = draft;
  if (follow) scrollToLatest();
}
function saveVoiceTurn(turn) {
  if (!videoTurns.value.some(item => item.id === turn.id)) videoTurns.value.push(turn);
  updateVoiceDraft({ id: turn.id, discard: true });
}
function versionName(id) {
  const index = props.project?.scripts.findIndex(item => item.id === id) ?? -1;
  return index < 0 ? '已不可用' : `v${index + 1}`;
}
const date = value => new Date(value).toLocaleString();

async function call(name, data) {
  const result = await window.electronAPI.ai(name, data);
  if (!result.success) throw new Error(result.error);
  return result.data;
}
async function loadVideoChat() {
  if (loading.value) return;
  loading.value = true;
  loadError.value = '';
  try {
    const result = await call('video-chat-open', { videoId: props.videoId });
    videoTurns.value = result.turns;
    relatedRecordings.value = result.recordings;
    if (!comparison.value) comparisonId.value = '';
    selectedSubtitleIds.value = selectedSubtitles.value.map(item => item.videoId).filter(id => id !== props.videoId);
  } catch (e) {
    loadError.value = e.message;
  } finally {
    loading.value = false;
  }
}
function toggleSubtitle(id, checked) {
  if (!props.project && id === props.videoId) {
    currentSubtitle.value = checked;
  } else {
    selectedSubtitleIds.value = checked
      ? [...selectedSubtitleIds.value, id]
      : selectedSubtitleIds.value.filter(selected => selected !== id);
  }
}
function updateScrollPosition() {
  const el = transcript.value;
  if (el?.clientHeight) showLatest.value = el.scrollHeight - el.scrollTop - el.clientHeight > 72;
}
async function scrollToLatest() {
  await nextTick();
  const el = transcript.value;
  if (el?.clientHeight) {
    el.scrollTop = el.scrollHeight;
    updateScrollPosition();
  }
}
function useSuggestion(prompt) {
  question.value = prompt;
  questionInput.value?.focus();
}
function onEnter(event) {
  if (event.isComposing || event.keyCode === 229 || event.shiftKey) return;
  event.preventDefault();
  if (!event.repeat) ask();
}
async function ask() {
  if (!canSend.value) return;
  const submitted = question.value;
  pendingQuestion.value = submitted.trim();
  question.value = '';
  error.value = '';
  emit('busy', true);
  scrollToLatest();
  try {
    const result = await call(action.value, {
      ...requestTarget.value,
      reportId: props.report?.id,
      comparisonVideoId: comparison.value?.videoId,
      comparisonReportId: comparison.value?.reportId,
      subtitleVideoIds: selectedSubtitles.value.map(item => item.videoId),
      scriptVersionId: props.selectedScript?.id,
      question: pendingQuestion.value,
    });
    if (props.project) emit('project-update', result);
    else videoTurns.value = result;
    selectedSubtitleIds.value = [];
    if (subtitlePicker.value) subtitlePicker.value.open = false;
  } catch (e) {
    error.value = e.message;
    question.value = submitted;
  } finally {
    pendingQuestion.value = '';
    cancelling.value = false;
    emit('busy', false);
    await scrollToLatest();
  }
}
async function cancelChat() {
  if (cancelling.value || !pendingQuestion.value) return;
  cancelling.value = true;
  try {
    await call(`${action.value}-cancel`, requestTarget.value);
  } catch (e) {
    error.value = e.message;
    cancelling.value = false;
  }
}
async function copyReply(turn) {
  try {
    await navigator.clipboard.writeText(turn.answer);
    copiedTurn.value = turn.id;
  } catch {
    error.value = '复制失败，请选中文本后手动复制。';
  }
}
onBeforeUnmount(() => {
  if (pendingQuestion.value) call(`${action.value}-cancel`, requestTarget.value).catch(() => {});
});
defineExpose({ canLeave: () => !pendingQuestion.value, stopVoice });
</script>

<style scoped>
.chat-view {
  --chat-ink: #20332c;
  --chat-muted: #576960;
  --chat-line: #e4ebe6;
  --chat-accent: #235842;
  --chat-tint: #edf4ef;
  --chat-gutter: clamp(14px, 3vw, 32px);
  color: var(--chat-ink);
  background: #fff;
  overflow: hidden;
}
.chat-view :is(button, input, select, textarea) { min-width: 0; color: inherit; font: inherit; font-size: 13px; }
.chat-view button { cursor: pointer; }
.chat-view button:disabled { cursor: default; opacity: .55; }
.chat-view :is(button, input, select, textarea, summary):focus-visible { outline: 2px solid #367553; outline-offset: 2px; }
.assistant-header, .reply-actions, .composer-toolbar, .context, .composer-note { display: flex; align-items: center; }
.voice-label { color: var(--chat-muted); font-size: 11px; font-weight: 400; }
.voice-draft { margin: 10px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.7; }
.voice-feedback { margin: 0 0 6px; color: var(--chat-muted); font-size: 12px; }
.chat-form.chat-form-live { border-color: #bfd6c8; background: #f7faf8; }
.composer-toolbar, .composer-note { justify-content: space-between; }
.prepare-video { margin: 0 0 12px; padding: 6px 10px; border: 1px solid var(--chat-line); border-radius: 7px; background: var(--chat-tint); }
.chat-view, .transcript-frame, .transcript { flex: 1; min-height: 0; min-width: 0; }
.chat-view { display: flex; flex-direction: column; }
.transcript-frame { position: relative; display: flex; }
.transcript {
  display: flex;
  flex-direction: column;
  padding-inline: var(--chat-gutter);
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
.chat-empty {
  width: min(100%, 450px);
  margin: auto;
  padding-block: 20px;
  text-align: center;
}
.chat-empty h3 { margin: 12px 0 20px; font-size: clamp(17px, 2.1vw, 23px); font-weight: 650; }
.assistant-mark {
  display: inline-grid;
  flex-shrink: 0;
  place-items: center;
  width: 25px;
  height: 25px;
  border-radius: 8px;
  background: #e6efe9;
  color: var(--chat-accent);
  font-size: 16px;
  line-height: 1;
}
.chat-empty .assistant-mark { width: 38px; height: 38px; font-size: 22px; border-radius: 11px; }
.suggestions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.suggestions button {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 11px;
  border: 1px solid var(--chat-line);
  border-radius: 9px;
  background: #fff;
}
.suggestions button:hover:not(:disabled) { border-color: #b7cfbf; background: var(--chat-tint); }
.suggestions button span:last-child { color: var(--chat-muted); }

.conversation {
  width: min(100%, 620px);
  margin: 0 auto;
  padding: 20px 0 24px;
  list-style: none;
}
.turn + .turn { margin-top: 24px; }
.question {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 14px;
  line-height: 1.75;
  width: fit-content;
  max-width: min(86%, 490px);
  margin: 0 0 16px auto;
  padding: 8px 13px;
  border-radius: 16px 16px 5px 16px;
  background: #eaf3ec;
}
.assistant-header { gap: 8px; font-size: 13px; }
.pending { color: var(--chat-muted); }
.reply-actions { flex-wrap: wrap; gap: 4px; }
.chat-view .quiet, .reply-sources summary {
  padding: 4px 7px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--chat-muted);
  font-size: 12px;
}
.quiet:hover:not(:disabled), .reply-sources summary:hover { background: var(--chat-tint); color: var(--chat-accent); }
.reply-sources { font-size: 12px; color: var(--chat-muted); }
.reply-sources summary { cursor: pointer; }
.reply-sources[open] { width: 100%; }
.reply-sources ul { margin: 3px 0 0; padding-inline-start: 23px; overflow-wrap: anywhere; }
.jump-latest {
  position: absolute;
  bottom: 8px;
  left: 50%;
  transform: translateX(-50%);
  padding: 5px 11px;
  white-space: nowrap;
  border: 1px solid var(--chat-line);
  border-radius: 999px;
  background: #fff;
  box-shadow: 0 3px 14px #263e3018;
}

.composer-area { flex: 0 0 auto; padding: 4px var(--chat-gutter) 9px; }
.chat-form, .composer-note, .composer-area .project-error { max-width: 620px; margin-inline: auto; }
.chat-form {
  padding: 7px 8px 7px 12px;
  border: 1px solid #dce6df;
  border-radius: 17px;
  background: #fff;
  box-shadow: 0 3px 14px #283e3010;
}
.chat-form:focus-within { border-color: #83a892; }
.chat-view .chat-form textarea {
  display: block;
  width: 100%;
  padding: 4px 4px 4px 0;
  border: 0;
  background: transparent;
  outline: none;
  resize: none;
  line-height: 1.5;
}
.chat-form textarea::placeholder { color: var(--chat-muted); }
.composer-toolbar { align-items: end; gap: 7px; }
.context { flex: 1; flex-wrap: wrap; min-width: 0; gap: 4px; }
.context-chip, .comparison-picker select {
  max-width: 100%;
  overflow: hidden;
  padding: 3px 7px;
  border: 1px solid var(--chat-line);
  border-radius: 7px;
  color: var(--chat-muted);
  font-size: 11px;
  white-space: nowrap;
  text-overflow: ellipsis;
  background: #f8faf8;
}
.context-chip { max-width: min(100%, 205px); }
.comparison-picker { min-width: 0; max-width: min(100%, 170px); }
.comparison-picker select { cursor: pointer; }
.subtitle-picker { margin-top: 4px; color: var(--chat-muted); font-size: 12px; }
.subtitle-picker summary { width: fit-content; padding: 3px 7px; cursor: pointer; }
.subtitle-picker summary span { color: var(--chat-accent); }
.subtitle-picker p { margin: 4px 7px; }
.subtitle-choices {
  max-height: 120px;
  min-width: 0;
  overflow-y: auto;
  margin: 3px 0 0;
  padding: 3px 7px;
  border: 1px solid var(--chat-line);
  border-radius: 7px;
}
.subtitle-choices label { display: flex; align-items: center; gap: 7px; padding: 3px 0; }
.subtitle-choices label span { min-width: 0; overflow-wrap: anywhere; }
.subtitle-choices small { margin-left: auto; flex-shrink: 0; }
.subtitle-choices input { flex-shrink: 0; accent-color: var(--chat-accent); }
.chat-view .send-button {
  display: grid;
  flex: 0 0 32px;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--chat-accent);
  color: white;
  font-size: 21px;
  line-height: 1;
}
.send-button:hover:not(:disabled) { background: #174330; }
.chat-view .send-button:disabled { background: #dbe5de; color: #52675b; opacity: 1; }
.stop-symbol { width: 9px; height: 9px; border-radius: 2px; background: currentColor; }
.composer-note {
  flex-wrap: wrap;
  gap: 2px 8px;
  margin-top: 5px;
  padding-inline: 2px;
  font-size: 10px;
  color: var(--chat-muted);
}

.project-error { margin-block: 0 5px; color: #a82b22; font-size: 12px; overflow-wrap: anywhere; }
@media (max-width: 800px), (max-height: 720px) {
  .shortcut { display: none; }
  .chat-empty { padding-block: 12px; }
  .chat-empty h3 { margin-block: 7px 12px; }
}
</style>
