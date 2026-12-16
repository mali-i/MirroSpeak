<template>
  <section class="chat-view" aria-label="视频问答">
    <div class="transcript-frame">
      <div ref="transcript" class="transcript" @scroll.passive="updateScrollPosition">
        <p v-if="loading && !turns.length" class="chat-empty" role="status">正在加载视频会话…</p>
        <div v-else-if="loadError && !turns.length" class="chat-empty">
          <p role="alert">{{ loadError }}</p>
          <button type="button" class="quiet" @click="loadVideoChat">重新加载</button>
        </div>
        <div v-else-if="!turns.length && !pendingQuestion && !voiceDrafts.length" class="chat-empty">
          <span class="assistant-mark" aria-hidden="true">✦</span>
          <h3>想了解这段视频的什么内容？</h3>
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
                <details v-if="turn.sources?.reports?.length || turn.sources?.subtitles?.length" class="reply-sources">
                  <summary>本轮引用</summary>
                  <ul>
                    <li v-for="source in turn.sources.reports" :key="source.reportId">{{ source.name }} · {{ source.title }}</li>
                    <li v-for="source in turn.sources.subtitles" :key="source.videoId">视频正文 · {{ source.name }}</li>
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
      <p v-if="error" class="chat-error" role="alert">{{ error }}</p>
      <p v-if="voiceFeedback" :class="voiceFeedback.error ? 'chat-error' : 'voice-feedback'"
        :role="voiceFeedback.error ? 'alert' : 'status'">{{ voiceFeedback.message }}</p>
      <p v-if="loadError && turns.length" class="chat-error" role="alert">
        {{ loadError }} <button type="button" @click="loadVideoChat">重新加载</button>
      </p>
      <form class="chat-form" :class="{ 'chat-form-live': voiceActive }" @submit.prevent="ask">
        <textarea v-show="!voiceActive" ref="questionInput" v-model="question" rows="2" maxlength="4000" aria-label="提问"
          :readonly="!!busy" :placeholder="pendingQuestion ? '正在等待回复' : '问问这段视频…'"
          @keydown.enter="onEnter" />
        <div class="composer-toolbar">
          <div v-show="!voiceActive" class="context" aria-label="本轮上下文">
            <span v-if="report" class="context-chip" :title="report.title">笔记{{ reportVersion ? ` v${reportVersion}` : '' }} · {{ report.title }}</span>
            <label v-if="hasSubtitle" class="context-chip subtitle-toggle">
              <input v-model="currentSubtitle" type="checkbox" :disabled="busy" /> {{ draftDirty ? '已保存的正文' : '视频正文' }}
            </label>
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
      </form>
      <div class="composer-note">
        <button v-if="!hasKey" class="connect" @click="$emit('setup')">连接通义千问，开启文字和语音对话 →</button>
        <span v-else-if="!hasContext">勾选视频正文后即可提问。</span>
        <template v-else>
          <span>{{ getVoicePosition ? '文字和麦克风音频发送至百炼，语音转写保存在本机' : '发送文本到百炼' }}，可能产生费用</span>
          <span v-if="!voiceActive" class="shortcut">Enter 发送 · Shift + Enter 换行</span>
        </template>
      </div>
    </div>
  </section>
</template>

<script setup>
defineEmits(['setup']);
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import ChatReply from './ChatReply.vue';
import VideoVoiceChat from './VideoVoiceChat.vue';

const props = defineProps({
  videoId: { type: String, required: true },
  report: Object,
  reportVersion: Number,
  hasSubtitle: Boolean,
  hasKey: Boolean,
  active: Boolean,
  draftDirty: Boolean,
  getVoicePosition: Function,
});

const turns = ref([]);
const loading = ref(false);
const loadError = ref('');
const error = ref('');
const question = ref('');
const currentSubtitle = ref(true);
const transcript = ref(null);
const questionInput = ref(null);
const pendingQuestion = ref('');
const cancelling = ref(false);
const showLatest = ref(false);
const copiedTurn = ref('');
const voiceControl = ref(null), voiceActive = ref(false), voiceFeedback = ref(null), voiceDrafts = ref([]);

const hasContext = computed(() => !!(props.report || (props.hasSubtitle && currentSubtitle.value)));
const busy = computed(() => loading.value || !!pendingQuestion.value || voiceActive.value);
const canSend = computed(() => !busy.value && !loadError.value && props.hasKey && hasContext.value && !!question.value.trim());
const suggestions = [
  { label: '总结视频', prompt: '请总结这段视频的主要内容和结论。' },
  { label: '提炼要点', prompt: '这段视频最值得记下的要点有哪些？请结合具体例子。' },
];

watch(transcript, (element, _, onCleanup) => {
  if (!element) return;
  const observer = new ResizeObserver(updateScrollPosition);
  observer.observe(element);
  onCleanup(() => observer.disconnect());
});
watch(() => props.active, async active => {
  if (!active) { stopVoice(); return; }
  if (!pendingQuestion.value) await loadVideoChat();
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
  if (!turns.value.some(item => item.id === turn.id)) turns.value.push(turn);
  updateVoiceDraft({ id: turn.id, discard: true });
}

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
    turns.value = result.turns;
  } catch (e) {
    loadError.value = e.message;
  } finally {
    loading.value = false;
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
  scrollToLatest();
  try {
    turns.value = await call('video-chat', {
      videoId: props.videoId,
      reportId: props.report?.id,
      subtitleVideoIds: props.hasSubtitle && currentSubtitle.value ? [props.videoId] : [],
      question: pendingQuestion.value,
    });
  } catch (e) {
    error.value = e.message;
    question.value = submitted;
  } finally {
    pendingQuestion.value = '';
    cancelling.value = false;
    await scrollToLatest();
  }
}
async function cancelChat() {
  if (cancelling.value || !pendingQuestion.value) return;
  cancelling.value = true;
  try {
    await call('video-chat-cancel', { videoId: props.videoId });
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
  if (pendingQuestion.value) call('video-chat-cancel', { videoId: props.videoId }).catch(() => {});
});
function focusQuestion(topic) {
  if (topic && !question.value && !pendingQuestion.value) question.value = `请结合视频解释「${topic}」的核心观点和依据。`;
  questionInput.value?.focus();
}
defineExpose({ focusQuestion, canLeave: () => !pendingQuestion.value, stopVoice });
</script>

<style scoped>
.composer-note .connect { padding: 0; background: none; border: none; color: var(--accent); cursor: pointer; font: inherit; }
.connect:hover { text-decoration: underline; }
.chat-view {
  --chat-ink: var(--ink);
  --chat-muted: #525252;
  --chat-line: var(--line);
  --chat-accent: var(--accent);
  --chat-tint: var(--subtle);
  --chat-gutter: clamp(14px, 3vw, 32px);
  color: var(--chat-ink);
  background: var(--surface);
  overflow: hidden;
}
.chat-view :is(button, input, select, textarea) { min-width: 0; color: inherit; font: inherit; font-size: 13px; }
.chat-view button { cursor: pointer; }
.chat-view button:disabled { cursor: default; opacity: .55; }
.chat-view :is(button, input, select, textarea, summary):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.assistant-header, .reply-actions, .composer-toolbar, .context, .composer-note { display: flex; align-items: center; }
.voice-label { color: var(--chat-muted); font-size: 11px; font-weight: 400; }
.voice-draft { margin: 10px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.7; }
.voice-feedback { margin: 0 0 6px; color: var(--chat-muted); font-size: 12px; }
.chat-form.chat-form-live { border-color: #ccc; background: var(--canvas); }
.composer-toolbar, .composer-note { justify-content: space-between; }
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
  background: var(--line);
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
  background: var(--surface);
}
.suggestions button:hover:not(:disabled) { border-color: #ccc; background: var(--chat-tint); }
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
  background: var(--subtle);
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
  background: var(--surface);
  box-shadow: 0 3px 14px #00000018;
}

.composer-area { flex: 0 0 auto; padding: 4px var(--chat-gutter) 9px; }
.chat-form, .composer-note, .composer-area .chat-error { max-width: 620px; margin-inline: auto; }
.chat-form {
  padding: 7px 8px 7px 12px;
  border: 1px solid var(--field-border);
  border-radius: 10px;
  background: var(--surface);
  box-shadow: 0 3px 14px #0000000d;
}
.chat-form:focus-within { border-color: var(--accent); }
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
.context-chip {
  max-width: min(100%, 205px);
  overflow: hidden;
  padding: 3px 7px;
  border: 1px solid var(--chat-line);
  border-radius: 7px;
  color: var(--chat-muted);
  font-size: 11px;
  white-space: nowrap;
  text-overflow: ellipsis;
  background: var(--canvas);
}
.subtitle-toggle { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
.subtitle-toggle input { accent-color: var(--chat-accent); }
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
.send-button:hover:not(:disabled) { background: var(--accent-hover); }
.chat-view .send-button:disabled { background: var(--line); color: var(--muted); opacity: 1; }
.stop-symbol { width: 9px; height: 9px; border-radius: 2px; background: currentColor; }
.composer-note {
  flex-wrap: wrap;
  gap: 2px 8px;
  margin-top: 5px;
  padding-inline: 2px;
  font-size: 10px;
  color: var(--chat-muted);
}

.chat-error { margin-block: 0 5px; color: var(--danger); font-size: 12px; overflow-wrap: anywhere; }
@media (max-width: 800px), (max-height: 720px) {
  .shortcut { display: none; }
  .chat-empty { padding-block: 12px; }
  .chat-empty h3 { margin-block: 7px 12px; }
}
</style>
