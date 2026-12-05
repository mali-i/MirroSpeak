<template>
  <section class="speaking-project" aria-label="口播工作台" @pointerdown="dismissRecordings" @keydown.esc="closeRecordings(true)">
    <p v-if="error && !project" class="project-error setup-status" role="alert">{{ error }}</p>
    <p v-if="loading" class="setup-status" role="status">正在加载口播…</p>
    <div v-else-if="!project" class="project-setup">
      <h2>把这次录制加入一条口播</h2>
      <form class="project-row" @submit.prevent="create">
        <input v-model="title" aria-label="口播名称" placeholder="给这条口播起个名字" maxlength="120" required />
        <button :disabled="busy || !title.trim()">新建口播</button>
      </form>
      <form v-if="choices.length" class="project-row" @submit.prevent="attach">
        <select v-model="joinId" aria-label="已有口播" required>
          <option disabled value="">选择已有口播</option>
          <option v-for="item in choices" :key="item.id" :value="item.id">{{ item.title }}</option>
        </select>
        <button :disabled="busy || !joinId">加入</button>
      </form>
    </div>

    <template v-else>
      <header class="project-heading">
        <h2 :title="project.title">{{ project.title }}</h2>
        <details ref="recordingsMenu" class="recordings-menu">
          <summary>关联录制 <span>{{ project.recordings.length }}</span></summary>
          <div class="recordings-popup">
            <ul class="recordings">
              <li v-for="item in project.recordings" :key="item.videoId">
                <div>
                  <strong>{{ item.name }}</strong>
                  <small>{{ date(item.recordedAt) }}<template v-if="item.scriptVersionId"> · 脚本 {{ versionName(item.scriptVersionId) }}</template></small>
                </div>
                <span v-if="item.videoId === videoId" class="current">当前视频</span>
                <button v-else type="button" class="quiet" :disabled="!!busy" @click="$emit('open-recording', item)">打开</button>
              </li>
            </ul>
            <button type="button" class="quiet remove-recording" :disabled="!!busy" @click="remove">移除此录制</button>
          </div>
        </details>
      </header>

      <nav class="project-tabs" aria-label="口播内容">
        <button type="button" :aria-pressed="view === 'chat'" @click="view = 'chat'">问 AI</button>
        <button type="button" :aria-pressed="view === 'script'" @click="view = 'script'">脚本</button>
      </nav>

      <div v-show="view === 'chat'" class="chat-view">
        <div class="transcript-frame">
          <div ref="transcript" class="transcript" @scroll.passive="updateScrollPosition">
            <div v-if="!project.turns.length && !pendingQuestion" class="chat-empty">
              <span class="assistant-mark" aria-hidden="true">✦</span>
              <h3>今天想怎么打磨这条口播？</h3>
              <div class="suggestions">
                <button v-for="suggestion in suggestions" :key="suggestion.label" type="button"
                  :disabled="!!question.trim() || !!busy" @click="useSuggestion(suggestion.prompt)">
                  <span>{{ suggestion.label }}</span><span aria-hidden="true">↗</span>
                </button>
              </div>
            </div>
            <ol v-else class="conversation" aria-label="对话记录">
              <li v-for="turn in project.turns" :key="turn.id" class="turn">
                <p class="question"><span class="sr-only">你：</span>{{ turn.question }}</p>
                <article class="assistant-message" aria-label="千问回复">
                  <header class="assistant-header"><span class="assistant-mark" aria-hidden="true">✦</span><strong>千问</strong></header>
                  <ChatReply :text="turn.answer" />
                  <div class="reply-actions">
                    <button type="button" class="quiet" @click="copyReply(turn)">{{ copiedTurn === turn.id ? '已复制' : '复制回复' }}</button>
                    <button type="button" class="quiet" :disabled="!!busy" @click="draftFrom(turn.answer)">用作脚本</button>
                    <details v-if="turn.sources.reports.length || turn.sources.subtitles?.length || turn.sources.scriptVersionId" class="reply-sources">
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
          <form class="chat-form" @submit.prevent="ask">
            <textarea ref="questionInput" v-model="question" rows="2" maxlength="4000" aria-label="提问"
              :readonly="!!busy" :placeholder="pendingQuestion ? '正在等待回复' : '继续问这条口播…'"
              @keydown.enter="onEnter" />
            <div class="composer-toolbar">
              <div class="context" aria-label="本轮上下文">
                <span v-if="report" class="context-chip" :title="report.title"><span aria-hidden="true">▤</span> {{ report.title }}</span>
                <span v-if="selectedScript" class="context-chip">脚本 {{ versionName(selectedScript.id) }}</span>
                <div v-if="comparisonChoices.length" class="comparison-picker">
                  <select v-model="comparisonId" aria-label="对比其他录制的分析" :disabled="!!busy" :title="comparison?.reportTitle">
                    <option value="">{{ comparison ? '清除对比分析' : '+ 对比分析' }}</option>
                    <option v-for="item in comparisonChoices" :key="item.videoId" :value="item.videoId">{{ item.name }} · {{ item.reportTitle }}</option>
                  </select>
                </div>
              </div>
              <button v-if="pendingQuestion" type="button" class="send-button" aria-label="停止生成" title="停止生成"
                :disabled="cancelling" @click="cancelChat"><span class="stop-symbol" aria-hidden="true"></span></button>
              <button v-else class="send-button" :disabled="!canSend" aria-label="发送" title="发送 (Enter)">
                <span aria-hidden="true">↑</span>
              </button>
            </div>
            <details ref="subtitlePicker" class="subtitle-picker">
              <summary>附加原字幕<span v-if="selectedSubtitles.length"> · 已选 {{ selectedSubtitles.length }} 段</span></summary>
              <fieldset v-if="subtitleChoices.length" class="subtitle-choices" :disabled="!!busy">
                <legend class="sr-only">选择本轮要附加原字幕的视频</legend>
                <label v-for="item in subtitleChoices" :key="item.videoId" :title="item.name">
                  <input v-model="selectedSubtitleIds" type="checkbox" :value="item.subtitleReportId" />
                  <span>{{ item.name }}</span>
                  <small>{{ item.videoId === videoId ? '当前视频' : date(item.recordedAt) }}</small>
                </label>
              </fieldset>
              <p v-else>暂无可附加的原字幕，可重新分析视频以获取。</p>
            </details>
          </form>
          <div class="composer-note">
            <span v-if="!hasKey">请先在设置中配置百炼。</span>
            <span v-else-if="!hasContext">先生成视频笔记，或选择原字幕或脚本。</span>
            <template v-else><span>发送文本到百炼，可能产生费用</span><span class="shortcut">Enter 发送 · Shift + Enter 换行</span></template>
          </div>
        </div>
      </div>

      <div v-show="view === 'script'" class="script-editor">
        <p v-if="error" class="project-error" role="alert">{{ error }}</p>
        <label v-if="project.scripts.length">
          脚本版本
          <select :value="versionId" :disabled="busy || dirty" @change="selectVersion($event.target.value)">
            <option v-for="(item, index) in project.scripts" :key="item.id" :value="item.id">v{{ index + 1 }} · {{ date(item.createdAt) }}</option>
          </select>
        </label>
        <textarea v-model="draft" rows="12" maxlength="16000" aria-label="口播脚本" :disabled="!!busy"
          placeholder="写一段脚本，或从 AI 回复里选「用作脚本」。" />
        <div class="project-row footer">
          <button v-if="dirty" type="button" class="quiet" :disabled="!!busy" @click="selectVersion(versionId)">撤销草稿更改</button>
          <button type="button" :disabled="busy || !dirty || !draft.trim()" @click="saveScript">保存为新版本</button>
          <button type="button" class="primary" :disabled="busy || dirty || !selectedScript" @click="recordWithScript">用这版稿录制</button>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import ChatReply from './ChatReply.vue';

const props = defineProps({
  videoId: { type: String, required: true },
  report: Object,
  subtitleReportId: String,
  hasKey: Boolean,
});
const emit = defineEmits(['updated', 'open-recording', 'record-script']);
const project = ref(null);
const choices = ref([]);
const loading = ref(true);
const busy = ref('');
const error = ref('');
const title = ref(props.report?.title?.slice(0, 120) || '');
const joinId = ref('');
const view = ref('chat');
const question = ref('');
const comparisonId = ref('');
const subtitlePicker = ref(null);
const selectedSubtitleIds = ref([]);
const versionId = ref('');
const draft = ref('');
const recordingsMenu = ref(null);
const transcript = ref(null);
const questionInput = ref(null);
const pendingQuestion = ref('');
const cancelling = ref(false);
const showLatest = ref(false);
const copiedTurn = ref('');
const suggestions = [
  { label: '整理一份 60 秒口播稿', prompt: '请把这次试讲整理成一份 60 秒口播稿，保留我的核心观点和例子。' },
  { label: '提炼开场和核心观点', prompt: '请提炼这次口播的核心观点，给我两个可以直接念的开场。' },
];
const selectedScript = computed(() => project.value?.scripts.find(item => item.id === versionId.value));
const dirty = computed(() => draft.value !== (selectedScript.value?.text || ''));
const comparisonChoices = computed(() => project.value?.recordings.filter(item => item.videoId !== props.videoId && item.reportId) || []);
const comparison = computed(() => comparisonChoices.value.find(item => item.videoId === comparisonId.value));
const subtitleChoices = computed(() => (project.value?.recordings || [])
  .map(item => item.videoId === props.videoId ? { ...item, subtitleReportId: props.subtitleReportId } : item)
  .filter(item => item.subtitleReportId));
const selectedSubtitles = computed(() => subtitleChoices.value
  .filter(item => selectedSubtitleIds.value.includes(item.subtitleReportId)));
const hasContext = computed(() => !!(props.report || comparison.value || selectedScript.value || selectedSubtitles.value.length));
const canSend = computed(() => !busy.value && props.hasKey && hasContext.value && !!question.value.trim());
watch(transcript, (element, _, onCleanup) => {
  if (!element) return;
  const observer = new ResizeObserver(updateScrollPosition);
  observer.observe(element);
  onCleanup(() => observer.disconnect());
});

const date = value => new Date(value).toLocaleString();
function versionName(id) {
  const index = project.value.scripts.findIndex(item => item.id === id);
  return index < 0 ? '已不可用' : `v${index + 1}`;
}
async function call(action, data) {
  const result = await window.electronAPI.ai(action, data);
  if (!result.success) throw new Error(result.error);
  return result.data;
}
async function load() {
  const result = await call('project-open', { videoId: props.videoId });
  project.value = result.project;
  choices.value = result.choices;
  selectVersion(project.value?.scripts.at(-1)?.id || '');
}
async function update(action, data, done) {
  busy.value = action;
  error.value = '';
  try { await done(await call(action, data)); }
  catch (e) { error.value = e.message; }
  finally { busy.value = ''; }
}
onMounted(async () => {
  try { await load(); }
  catch (e) { error.value = e.message; }
  finally { loading.value = false; }
  await scrollToLatest();
});
function selectVersion(id) {
  versionId.value = id;
  draft.value = selectedScript.value?.text || '';
}
function assign(value) {
  project.value = value;
  selectVersion(value.scripts.at(-1)?.id || '');
  emit('updated');
}
function create() {
  return update('project-create', { videoId: props.videoId, title: title.value }, assign);
}
function attach() {
  return update('project-attach', { videoId: props.videoId, id: joinId.value }, assign);
}
function remove() {
  if (!canLeave() || !window.confirm('从这条口播移除此录制？视频与笔记会保留。')) return;
  return update('project-remove', { id: project.value.id, videoId: props.videoId }, async () => {
    project.value = null;
    comparisonId.value = '';
    selectedSubtitleIds.value = [];
    joinId.value = '';
    question.value = '';
    showLatest.value = false;
    copiedTurn.value = '';
    emit('updated');
    await load();
  });
}
function saveScript() {
  return update('project-script', { id: project.value.id, text: draft.value }, assign);
}
function updateScrollPosition() {
  const el = transcript.value;
  if (el) showLatest.value = el.scrollHeight - el.scrollTop - el.clientHeight > 72;
}
async function scrollToLatest() {
  await nextTick();
  const el = transcript.value;
  if (el?.clientHeight) {
    el.scrollTop = el.scrollHeight;
    updateScrollPosition();
  }
}
function dismissRecordings(event) {
  if (!recordingsMenu.value?.contains(event.target)) closeRecordings();
}
function closeRecordings(restoreFocus = false) {
  if (!recordingsMenu.value?.open) return;
  recordingsMenu.value.open = false;
  if (restoreFocus) recordingsMenu.value.querySelector('summary')?.focus();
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
  const submittedQuestion = question.value;
  pendingQuestion.value = submittedQuestion.trim();
  question.value = '';
  scrollToLatest();
  let completed = false;
  await update('project-chat', {
    id: project.value.id, videoId: props.videoId, reportId: props.report?.id,
    comparisonVideoId: comparison.value?.videoId, comparisonReportId: comparison.value?.reportId,
    subtitleRefs: selectedSubtitles.value.map(item => ({ videoId: item.videoId, reportId: item.subtitleReportId })),
    scriptVersionId: selectedScript.value?.id, question: pendingQuestion.value,
  }, value => {
    project.value = value;
    selectedSubtitleIds.value = [];
    if (subtitlePicker.value) subtitlePicker.value.open = false;
    completed = true;
  });
  pendingQuestion.value = '';
  cancelling.value = false;
  if (!completed) question.value = submittedQuestion;
  await nextTick();
  updateScrollPosition();
}
async function cancelChat() {
  if (cancelling.value || !pendingQuestion.value) return;
  cancelling.value = true;
  try { await call('project-chat-cancel', { id: project.value.id }); }
  catch (e) {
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
function draftFrom(answer) {
  if (!dirty.value || window.confirm('用这条回复替换当前未保存的脚本草稿？')) {
    draft.value = answer;
    view.value = 'script';
  }
}
function recordWithScript() {
  if (!selectedScript.value || dirty.value || busy.value) return;
  emit('record-script', { projectId: project.value.id, title: project.value.title, script: selectedScript.value });
}
function canLeave() {
  if (busy.value) return false;
  return !dirty.value || window.confirm('当前脚本草稿尚未保存，确定离开？');
}
defineExpose({ canLeave });
</script>

<style scoped>
.speaking-project {
  --chat-ink: #20332c;
  --chat-muted: #576960;
  --chat-line: #e4ebe6;
  --chat-accent: #235842;
  --chat-tint: #edf4ef;
  --chat-gutter: clamp(14px, 3vw, 32px);
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  color: var(--chat-ink);
  background: #fff;
}

.speaking-project button, .speaking-project input, .speaking-project select, .speaking-project textarea {
  min-width: 0;
  color: inherit;
  font: inherit;
  font-size: 13px;
}

.speaking-project button, .recordings-menu summary { cursor: pointer; }
.speaking-project button:disabled { cursor: default; opacity: .55; }
.speaking-project :is(button, input, select, textarea, summary):focus-visible {
  outline: 2px solid #367553;
  outline-offset: 3px;
}

.project-heading, .project-tabs, .project-row, .recordings li, .assistant-header, .reply-actions, .composer-toolbar, .context, .composer-note {
  display: flex;
  align-items: center;
}
.project-heading, .project-row, .recordings li, .composer-toolbar, .composer-note { justify-content: space-between; }
.project-heading, .project-tabs {
  flex: 0 0 auto;
  padding-inline: var(--chat-gutter);
}
.project-heading { min-height: 52px; gap: 14px; }
.speaking-project h2 { margin: 0; font-size: 16px; font-weight: 650; }
.project-heading h2, .recordings strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.project-tabs { gap: 20px; border-bottom: 1px solid var(--chat-line); }
.project-tabs button {
  padding: 8px 2px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--chat-muted);
  font-weight: 500;
}
.project-tabs button[aria-pressed="true"] {
  border-color: var(--chat-accent);
  color: var(--chat-accent);
  font-weight: 650;
}

.recordings-menu { position: relative; flex-shrink: 0; font-size: 12px; }
.recordings-menu summary {
  display: flex;
  align-items: center;
  gap: 6px;
  list-style: none;
  padding: 5px 8px;
  border: 1px solid var(--chat-line);
  border-radius: 7px;
  color: var(--chat-muted);
}
.recordings-menu summary::-webkit-details-marker { display: none; }
.recordings-menu summary:hover, .recordings-menu[open] summary { background: var(--chat-tint); }
.recordings-menu summary span { font-variant-numeric: tabular-nums; color: var(--chat-accent); }
.recordings-popup {
  position: absolute;
  z-index: 2;
  inset: calc(100% + 6px) 0 auto auto;
  width: min(320px, calc(100vw - 64px));
  padding: 4px 10px;
  border: 1px solid var(--chat-line);
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 10px 32px #263e3025;
}
.recordings {
  max-height: 32vh;
  overflow-y: auto;
  margin: 0;
  padding: 0;
  list-style: none;
}
.recordings li { gap: 8px; padding: 8px 3px; border-bottom: 1px solid var(--chat-line); }
.recordings li > div { min-width: 0; display: grid; gap: 3px; }
.recordings strong { font-size: 13px; }
.current { white-space: nowrap; }
.recordings small, .current { color: var(--chat-muted); font-size: 11px; }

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
.speaking-project .quiet, .reply-sources summary {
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
.remove-recording { margin: 5px 0; }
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
.speaking-project .chat-form textarea {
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
.speaking-project .send-button {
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
.speaking-project .send-button:disabled { background: #dbe5de; color: #52675b; opacity: 1; }
.stop-symbol { width: 9px; height: 9px; border-radius: 2px; background: currentColor; }
.composer-note {
  flex-wrap: wrap;
  gap: 2px 8px;
  margin-top: 5px;
  padding-inline: 2px;
  font-size: 10px;
  color: var(--chat-muted);
}

.project-setup, .script-editor { display: grid; gap: 10px; padding: 18px var(--chat-gutter); align-content: start; overflow-y: auto; }
.project-setup h2 { white-space: normal; }
.project-row { flex-wrap: wrap; gap: 8px; }
.project-row input, .project-row select { flex: 1 1 150px; }
.project-row input, .project-row select, .script-editor select, .script-editor textarea, .project-row button {
  padding: 7px 9px;
  border: 1px solid #d4dfda;
  border-radius: 6px;
  background: #fff;
}
.script-editor textarea { width: 100%; line-height: 1.6; resize: vertical; }
.project-row button { background: var(--chat-tint); color: var(--chat-accent); }
.project-row button.primary { background: var(--chat-accent); color: #fff; }
.project-row button:last-child { margin-inline-start: auto; }
.project-error { margin-block: 0 5px; color: #a82b22; font-size: 12px; overflow-wrap: anywhere; }
.setup-status { padding-inline: var(--chat-gutter); }

@media (max-width: 800px), (max-height: 720px) {
  .project-heading { min-height: 42px; }
  .shortcut { display: none; }
  .chat-empty { padding-block: 12px; }
  .chat-empty h3 { margin-block: 7px 12px; }
}
</style>
