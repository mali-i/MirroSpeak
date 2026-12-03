<template>
  <section class="speaking-project" aria-label="口播工作台">
    <p v-if="error" class="project-error" role="alert">{{ error }}</p>
    <p v-if="loading" role="status">正在加载口播…</p>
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
        <h2>{{ project.title }}</h2>
        <button type="button" class="quiet" :disabled="!!busy" @click="remove">移除此录制</button>
      </header>

      <details class="project-block" open>
        <summary>录制 · {{ project.recordings.length }}</summary>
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
      </details>

      <nav class="project-tabs" aria-label="口播内容">
        <button type="button" :aria-pressed="view === 'chat'" @click="view = 'chat'">问 AI</button>
        <button type="button" :aria-pressed="view === 'script'" @click="view = 'script'">脚本</button>
      </nav>

      <div v-show="view === 'chat'" class="project-block">
        <ol v-if="project.turns.length" class="conversation">
          <li v-for="turn in project.turns" :key="turn.id">
            <p class="question">{{ turn.question }}</p>
            <p class="answer">{{ turn.answer }}</p>
            <div class="turn-footer">
              <small v-for="source in turn.sources.reports" :key="source.reportId">{{ source.name }} · {{ source.title }}</small>
              <small v-if="turn.sources.scriptVersionId">脚本 {{ versionName(turn.sources.scriptVersionId) }}</small>
              <button type="button" class="quiet" :disabled="!!busy" @click="draftFrom(turn.answer)">用作脚本</button>
            </div>
          </li>
        </ol>
        <div v-if="busy === 'project-chat'" class="pending">
          <span role="status">千问正在生成回复…</span>
          <button type="button" class="quiet" @click="cancelChat">取消</button>
        </div>
        <form ref="composer" class="chat-form" @submit.prevent="ask">
          <div class="context">
            <span v-if="report">本轮引用 · {{ report.title }}</span>
            <span v-if="selectedScript">脚本 {{ versionName(selectedScript.id) }}</span>
            <label v-if="comparisonChoices.length">另选分析
              <select v-model="comparisonId" :disabled="!!busy">
                <option value="">无</option>
                <option v-for="item in comparisonChoices" :key="item.videoId" :value="item.videoId">{{ item.name }} · {{ item.reportTitle }}</option>
              </select>
            </label>
          </div>
          <textarea v-model="question" rows="3" maxlength="4000" aria-label="提问" :disabled="!!busy"
            placeholder="例如：把刚才的试讲整理成一份 60 秒口播稿。" required />
          <div class="project-row footer">
            <small v-if="!hasKey">请先在设置中配置百炼。</small>
            <small v-else-if="!hasContext">先生成视频笔记，或选一份脚本作为上下文。</small>
            <small v-else>发送引用的笔记、脚本和相关对话至百炼，可能产生费用。</small>
            <button :disabled="busy || !hasKey || !hasContext || !question.trim()">发送</button>
          </div>
        </form>
      </div>

      <div v-show="view === 'script'" class="project-block script-editor">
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
import { computed, nextTick, onMounted, ref } from 'vue';

const props = defineProps({
  videoId: { type: String, required: true },
  report: Object,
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
const versionId = ref('');
const draft = ref('');
const composer = ref(null);
const selectedScript = computed(() => project.value?.scripts.find(item => item.id === versionId.value));
const dirty = computed(() => draft.value !== (selectedScript.value?.text || ''));
const comparisonChoices = computed(() => project.value?.recordings.filter(item => item.videoId !== props.videoId && item.reportId) || []);
const comparison = computed(() => comparisonChoices.value.find(item => item.videoId === comparisonId.value));
const hasContext = computed(() => !!(props.report || comparison.value || selectedScript.value));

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
    joinId.value = '';
    question.value = '';
    emit('updated');
    await load();
  });
}
function saveScript() {
  return update('project-script', { id: project.value.id, text: draft.value }, assign);
}
function ask() {
  return update('project-chat', {
    id: project.value.id, videoId: props.videoId, reportId: props.report?.id,
    comparisonVideoId: comparison.value?.videoId, comparisonReportId: comparison.value?.reportId,
    scriptVersionId: selectedScript.value?.id, question: question.value,
  }, async value => {
    project.value = value;
    question.value = '';
    await nextTick();
    composer.value?.scrollIntoView({ block: 'nearest' });
  });
}
async function cancelChat() {
  try { await call('project-chat-cancel', { id: project.value.id }); }
  catch (e) { error.value = e.message; }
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
.speaking-project { flex: 1; min-height: 0; overflow: auto; padding: 16px 24px 24px; color: #334155; }
.speaking-project h2 { margin: 0; color: #243b30; font-size: 21px; overflow-wrap: anywhere; }
.project-heading, .project-row, .recordings li, .turn-footer, .context { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; }
.project-heading, .recordings li { justify-content: space-between; }
.project-setup, .chat-form, .script-editor, .recordings li > div { display: grid; gap: 8px; min-width: 0; }
.project-block { margin-top: 14px; }
.project-block summary { cursor: pointer; font-size: 14px; color: #456454; }
.speaking-project input, .speaking-project textarea, .speaking-project select, .speaking-project button {
  font: inherit; font-size: 13px; color: inherit; border: 1px solid #d4dfda; border-radius: 6px; background: white; padding: 7px 9px;
}
.speaking-project input, .speaking-project select { min-width: 0; max-width: 100%; }
.project-row input, .project-row select { flex: 1 1 150px; }
.speaking-project textarea { width: 100%; line-height: 1.6; resize: vertical; }
.speaking-project button { cursor: pointer; color: #24583f; background: #edf5ef; }
.speaking-project button:disabled { opacity: .5; cursor: default; }
.speaking-project button.quiet { background: transparent; border-color: transparent; }
.speaking-project button.primary, .chat-form button { background: #24583f; color: white; }
.project-tabs { display: flex; gap: 6px; border-bottom: 1px solid #d4dfda; margin-top: 16px; padding-bottom: 6px; }
.project-tabs button { background: white; border-color: transparent; }
.project-tabs button[aria-pressed=true] { background: #edf5ef; border-color: #d4dfda; }
.recordings, .conversation { padding: 0; margin: 8px 0; list-style: none; }
.recordings li, .conversation li { border-bottom: 1px solid #edf0ee; padding: 10px 0; }
.recordings strong { font-size: 13px; overflow-wrap: anywhere; }
small, .current, .context, .pending { color: #64748b; font-size: 12px; }
.context label { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; }
.context select { min-width: 0; }
.question, .answer { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.7; font-size: 14px; margin: 4px 0 12px; }
.question { background: #edf5ef; border-radius: 8px; padding: 8px 12px; font-weight: 600; }
.turn-footer button, .footer button:last-child { margin-left: auto; }
.project-error { color: #b42318; font-size: 13px; }
</style>
