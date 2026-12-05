<template>
  <section class="speaking-project" aria-label="口播" @pointerdown="dismissRecordings" @keydown.esc="closeRecordings(true)">
    <p v-if="error && !project" class="project-error setup-status" role="alert">{{ error }}</p>
    <p v-if="loading" class="setup-status" role="status">正在加载口播…</p>
    <div v-else-if="!project" class="project-setup">
      <h2>{{ stagedScript ? '选择口播以保存脚本' : '把这次录制加入一条口播' }}</h2>
      <p v-if="stagedScript" class="draft-preview">{{ stagedScript }}</p>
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

      <nav v-if="project.turns.length" class="project-tabs" aria-label="口播内容">
        <button type="button" :aria-pressed="view === 'chat'" @click="view = 'chat'">口播对话</button>
        <button type="button" :aria-pressed="view === 'script'" @click="view = 'script'">脚本</button>
      </nav>

      <RecordingChat v-if="project.turns.length" v-show="view === 'chat'"
        :active="active && view === 'chat'" :project="project" :video-id="videoId" :report="report"
        :has-subtitle="hasSubtitle" :has-key="hasKey" :selected-script="selectedScript"
        :disabled="!!operation" @busy="chatBusy = $event" @project-update="project = $event"
        @use-script="useAsScript" />

      <div v-show="view === 'script'" class="script-editor">
        <p v-if="error" class="project-error" role="alert">{{ error }}</p>
        <label v-if="project.scripts.length">
          脚本版本
          <select :value="versionId" :disabled="busy || dirty" @change="selectVersion($event.target.value)">
            <option v-for="(item, index) in project.scripts" :key="item.id" :value="item.id">v{{ index + 1 }} · {{ date(item.createdAt) }}</option>
          </select>
        </label>
        <textarea v-model="draft" rows="12" maxlength="16000" aria-label="口播脚本" :disabled="!!busy"
          placeholder="写一段脚本，或从 AI 回复里选「用作口播稿」。" />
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
import { computed, onMounted, ref } from 'vue';
import RecordingChat from './RecordingChat.vue';

const props = defineProps({
  videoId: { type: String, required: true },
  report: Object,
  hasSubtitle: Boolean,
  hasKey: Boolean,
  active: Boolean,
});
const emit = defineEmits(['updated', 'open-recording', 'record-script']);
const project = ref(null);
const choices = ref([]);
const loading = ref(true);
const operation = ref('');
const chatBusy = ref(false);
const busy = computed(() => !!operation.value || chatBusy.value);
const error = ref('');
const title = ref(props.report?.title?.slice(0, 120) || '');
const joinId = ref('');
const view = ref('script');
const versionId = ref('');
const draft = ref('');
const stagedScript = ref('');
const recordingsMenu = ref(null);
const selectedScript = computed(() => project.value?.scripts.find(item => item.id === versionId.value));
const dirty = computed(() => draft.value !== (selectedScript.value?.text || ''));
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
  applyStagedScript();
}
async function update(action, data, done) {
  operation.value = action;
  error.value = '';
  try { await done(await call(action, data)); }
  catch (e) { error.value = e.message; }
  finally { operation.value = ''; }
}
onMounted(async () => {
  try { await load(); }
  catch (e) { error.value = e.message; }
  finally { loading.value = false; }
});
function selectVersion(id) {
  versionId.value = id;
  draft.value = selectedScript.value?.text || '';
}
function assign(value) {
  project.value = value;
  selectVersion(value.scripts.at(-1)?.id || '');
  applyStagedScript();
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
    joinId.value = '';
    view.value = 'script';
    emit('updated');
    await load();
  });
}
function saveScript() {
  return update('project-script', { id: project.value.id, text: draft.value }, assign);
}
function dismissRecordings(event) {
  if (!recordingsMenu.value?.contains(event.target)) closeRecordings();
}
function closeRecordings(restoreFocus = false) {
  if (!recordingsMenu.value?.open) return;
  recordingsMenu.value.open = false;
  if (restoreFocus) recordingsMenu.value.querySelector('summary')?.focus();
}
function useAsScript(answer) {
  if (busy.value) return false;
  if ((dirty.value || stagedScript.value) && !window.confirm('用这条回复替换当前未保存的脚本草稿？')) return false;
  stagedScript.value = answer;
  applyStagedScript();
  return true;
}
function applyStagedScript() {
  if (!project.value || !stagedScript.value) return;
  draft.value = stagedScript.value;
  stagedScript.value = '';
  view.value = 'script';
}
function recordWithScript() {
  if (!selectedScript.value || dirty.value || busy.value) return;
  emit('record-script', { projectId: project.value.id, title: project.value.title, script: selectedScript.value });
}
function canLeave() {
  if (busy.value) return false;
  return (!dirty.value && !stagedScript.value) || window.confirm('当前脚本草稿尚未保存，确定离开？');
}
defineExpose({ canLeave, useAsScript });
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

.project-heading, .project-tabs, .project-row, .recordings li {
  display: flex;
  align-items: center;
}
.project-heading, .project-row, .recordings li { justify-content: space-between; }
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

.speaking-project .quiet {
  padding: 4px 7px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--chat-muted);
  font-size: 12px;
}
.quiet:hover:not(:disabled) { background: var(--chat-tint); color: var(--chat-accent); }
.remove-recording { margin: 5px 0; }
.draft-preview { max-height: 8em; overflow: auto; margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; }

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
}
</style>
