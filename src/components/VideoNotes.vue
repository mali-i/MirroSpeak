<template>
  <div class="notes-overlay" @click.self="close">
    <section class="notes-dialog" aria-label="视频与个人笔记" role="dialog" aria-modal="true">
      <button class="close-button" aria-label="关闭" title="关闭" @click="close">×</button>
      <div class="workspace" :class="{ 'workspace-conversation': showProject || showChat }">
        <div class="player-pane">
          <div class="player-stage">
          <div class="video-title" :title="record?.name || video.name">{{ record?.name || video.name || '个人笔记' }}</div>
          <video v-if="source && !record?.missing" :key="source" ref="player" :src="source" controls autoplay playsinline @timeupdate="playbackUpdate" @seeking="annotationsPanel?.resetPlayback()" @seeked="playbackUpdate" @play="videoStarted" @loadedmetadata="loaded" @durationchange="loaded" @error="mediaError" />
          <div v-else-if="record?.missing" class="missing video-missing">
            <strong>原视频未找到</strong>
            <p>已有笔记、视频正文和批注仍可查看，选择原文件即可恢复播放。</p>
            <button class="relink-recovery" :disabled="busy" @click="relink">重新定位原视频</button>
          </div>
          </div>
          <div class="player-details">
          <VideoAnnotations ref="annotationsPanel" :record="record" :current-time="currentTime" :duration="duration" :missing="!!record?.missing" @pause="player?.pause()" @seek="seekAnnotation" @change="record.annotations = $event">
            <template #tools>
            <button v-if="record && !record.missing" class="relink-button" :disabled="busy" title="视频移动或改名后，可选择原文件恢复关联；已有笔记和批注会保留。" @click="relink">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v2" /><path d="M3 7h14a2 2 0 0 1 2 2v1M3 7v12a2 2 0 0 0 2 2h6" /><circle cx="17" cy="16" r="4" /><path d="m20 19 2 2" /></svg>
              重新定位
            </button>
            </template>
          </VideoAnnotations>
          </div>
        </div>
        <div class="report-pane">
          <p v-if="loading" class="report-loading" role="status">正在加载视频笔记…</p>
          <nav v-if="record" class="workspace-tabs" aria-label="视频工作面板">
            <button type="button" :aria-pressed="activePanel === 'notes'" @click="openPanel('notes')">笔记</button>
            <button type="button" :aria-pressed="activePanel === 'text'" @click="openPanel('text')">视频正文{{ subtitleDirty ? ' •' : '' }}</button>
            <button type="button" :aria-pressed="showChat" @click="openPanel('chat')">问 AI</button>
            <button type="button" :aria-pressed="showProject" @click="openPanel('project')">口播</button>
            <button type="button" class="analysis-tab" :aria-pressed="activePanel === 'analysis'" @click="openPanel('analysis')">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="m10 4 2.5 7L20 14l-7.5 2.5L10 23l-2.5-6.5L1 14l6.5-3zM19 1v8m-4-4h8"/></svg>
              {{ busy ? '分析中…' : 'AI 分析' }}
            </button>
          </nav>
          <p v-if="error" role="alert" class="notice error">{{ error }}</p>
          <p v-else-if="status" role="status" class="notice">{{ status }}</p>
          <section v-show="activePanel === 'analysis'" ref="analysisSetup" class="report-content ai-compose" aria-label="AI 视频笔记" tabindex="-1">
            <div class="ai-compose-heading">
              <div class="ai-title-group"><strong>分析视频</strong><span v-if="previewPlan" class="model-name">{{ previewPlan.model }}</span></div>

            </div>
            <p class="ai-description">提取视频正文，按主题整理笔记和可复用素材。</p>
            <p v-if="!previewPlan || !savedAISettings?.hasKey" class="setup-hint" role="status">{{ settingsError || '请先在设置中配置模型和 API Key。' }}</p>
            <template v-if="record && !record.missing">
              <p class="input-summary">
                {{ limitIssue ? '超出分析限制' : videoUrl.trim() ? '通过链接读取' : linkRequired ? '需要视频链接' : compress ? '自动压缩后提交' : '原视频直传' }}
                <span v-if="record.sizeBytes != null"> · {{ (record.sizeBytes / 1e6).toFixed(2) }} MB</span>
                <span v-if="duration"> · {{ time(duration * 1000) }}</span>
                <SettingsHelp label="视频限制与计费说明">
                  直传须在 Base64 编码后小于 10 MB。超限时 macOS 会尝试压缩临时副本。填写公网链接可跳过压缩，最大 2 GB。
                  <template v-if="profile">当前模型最长支持 {{ profile.maxVideoHours }} 小时。</template>
                  画面和声音分别计费，笔记保存在本机。
                </SettingsHelp>
              </p>
              <p v-if="compress && !limitIssue" class="setup-hint">在本机压缩副本，原片不变。画面和声音细节可能减少，填写链接可保留原始质量。</p>
              <details v-if="!limitIssue" class="ai-options" :open="linkRequired">
                <summary>原视频链接<span class="option-state">{{ linkRequired ? '必填' : '可选' }}</span></summary>
                <div class="option-content">
                  <input id="analysis-video-url" v-model="videoUrl" type="url" aria-label="原视频链接" :required="linkRequired" :disabled="busy" placeholder="https://…" autocomplete="off" />
                  <p>模型将读取链接中的视频，请确保与本地原片一致且链接有效。应用不会自动上传到云存储。</p>
                </div>
              </details>
              <p v-if="inputIssue" class="input-issue" role="status">{{ inputIssue }}</p>
              <p v-if="savedAISettings?.baseUrl" class="endpoint">服务地址：{{ endpoint }}</p>
            </template>
            <div v-if="!limitIssue" class="ai-compose-footer">
              <label class="analysis-consent"><input ref="analysisConsent" v-model="consent" type="checkbox" :disabled="busy || !!inputIssue || record?.missing" /><span>{{ videoUrl.trim() || linkRequired ? '同意提交链接，由百炼读取原视频' : compress ? '同意将压缩副本发送至百炼' : '同意将原视频发送至百炼' }}，可能产生费用</span></label>
              <div class="analysis-actions">
                <button v-if="busy" class="cancel-analysis" :disabled="cancelRequested" @click="cancel">{{ cancelRequested ? '正在取消…' : '取消' }}</button>
                <button class="generate-notes" :disabled="busy || loading || !!inputIssue || !record || !previewPlan || !savedAISettings?.hasKey || !consent || !duration || record?.missing" @click="analyze">{{ busy ? '分析中…' : report ? '重新生成' : '生成笔记' }}</button>
              </div>
              <small v-if="report" class="version-hint">重新生成会保留现有笔记，新增一个版本。</small>
            </div>
            <AnalysisProgress v-if="task" :task="task" />
            <div v-if="recoverable" class="consent"><strong>已有模型响应保存在本机</strong><p>可先重新解析，不上传视频、不发起新的模型调用。若响应本身缺失或截断，仍需重新分析。</p><button :disabled="busy || recovering" @click="recover">{{ recovering ? '正在重新解析…' : '重新解析已有响应' }}</button></div>
          </section>
          <section v-if="originalSubtitle" v-show="activePanel === 'text'" class="report-content video-text" aria-label="视频正文">
            <div class="text-toolbar">
              <span>{{ subtitleLength.toLocaleString() }} 字</span>
              <div class="report-actions video-text-actions">
                <button v-if="subtitleDraft === null" ref="subtitleEditButton" type="button" @click="editSubtitle">编辑正文</button>
                <template v-else>
                  <button type="button" :disabled="savingSubtitle" @click="cancelSubtitleEdit">取消</button>
                  <button type="submit" form="subtitle-editor" class="subtitle-save"
                    :disabled="savingSubtitle || !subtitleDirty || !subtitleDraft.trim()">{{ savingSubtitle ? '正在保存…' : '保存正文' }}</button>
                </template>
              </div>
            </div>
            <p v-if="subtitleError" class="subtitle-message error" role="alert">{{ subtitleError }}</p>
            <p v-if="subtitleStatus" class="subtitle-message" role="status">{{ subtitleStatus }}</p>
            <form v-if="subtitleDraft !== null" id="subtitle-editor" class="subtitle-editor" @submit.prevent="saveSubtitle">
              <textarea ref="subtitleInput" v-model="subtitleDraft" aria-label="编辑视频正文" :readonly="savingSubtitle" />
            </form>
            <p v-else class="prose subtitle-text">{{ originalSubtitle }}</p>
          </section>
          <RecordingChat v-if="record && chatOpened" v-show="showChat" ref="chatPanel"
            :key="record.id" :active="showChat" :video-id="record.id" :video-name="record.name"
            :report="report" :report-version="reportVersion" :has-subtitle="!!originalSubtitle"
            :has-key="savedAISettings?.hasKey" :can-prepare="!record.missing" :get-voice-position="pauseForVoice"
            @prepare="showAnalysisSetup" @use-script="useAsScript" />
          <SpeakingProject v-if="record && projectOpened" v-show="showProject" ref="projectPanel"
            :key="record.id" :active="showProject" :video-id="record.id" :report="report" :has-key="savedAISettings?.hasKey"
            :has-subtitle="!!originalSubtitle"
            @updated="emit('updated')" @open-recording="openRecording" @record-script="recordScript" />
          <div v-if="report" v-show="activePanel === 'notes'" class="report-tools">
            <label class="version-control"><span>版本</span><select aria-label="笔记版本" :value="version" :disabled="busy" @change="version = $event.target.value">
              <option v-for="(item, index) in record.reports.filter(item => item.schemaVersion === 2)" :key="item.id" :value="item.id">{{ index + 1 }} · {{ new Date(item.createdAt).toLocaleString() }}{{ item.editedAt ? ' · 已编辑' : '' }}</option>
            </select></label>
            <div class="report-actions">
              <div class="reading-controls" role="group" aria-label="笔记朗读">
                <button v-if="!readingActive" class="read-full" :disabled="!savedAISettings?.hasKey" title="朗读概览和主题笔记" @click="startReading()">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m11 5-6 4H2v6h3l6 4z"/><path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></svg>
                  朗读全文
                </button>
                <template v-else>
                  <span class="reading-status" role="status">{{ readingStatus }}</span>
                  <button v-if="reading.state !== 'paused'" @click="reader.pause()">暂停朗读</button>
                  <button v-else @click="reader.resume()">继续朗读</button>
                  <button @click="reader.stop()">停止</button>
                  <select aria-label="朗读语速" title="朗读语速" v-model.number="readingRate" @change="reader.setRate(readingRate)"><option :value="0.75">0.75×</option><option :value="1">1×</option><option :value="1.25">1.25×</option><option :value="1.5">1.5×</option><option :value="2">2×</option></select>
                </template>
              </div>
              <button @click="exportNotes">导出 Markdown</button>
            </div>
          </div>
          <div v-if="report" v-show="activePanel === 'notes'" class="report-content">
            <p v-if="reading.error" class="reading-error" role="alert">{{ reading.error }}</p>
            <div v-if="report" class="report-intro">
              <h2>{{ report.title }}</h2>
              <p class="report-summary prose">{{ report.summary }}</p>
              <div class="report-meta"><span>{{ report.model }}</span><span>{{ report.inputMode === 'inline' ? (report.compressed ? '压缩视频' : '本地原视频') : report.inputMode === 'url' ? '原视频链接' : '视频分析' }}</span></div>
              <p class="source-hint">时间引用可跳转回看，模型生成的时间点请核实。</p>
            </div>
            <nav v-if="report" class="report-navigation" aria-label="笔记内容导航">
              <button @click="openSection('report-topics')">主题笔记 <span>{{ report.notes.length }}</span></button>
              <button @click="openSection('report-materials')">可复用素材 <span>{{ report.materials.length }}</span></button>
              <button @click="openSection('report-uncertainties')">待厘清内容 <span>{{ report.uncertainties.length }}</span></button>
            </nav>
            <template v-if="report">
              <section id="report-topics" class="report-section">
                <h3>主题笔记</h3>
                <nav class="topic-index" aria-label="主题导航"><button v-for="(item, index) in report.notes" :key="index" @click="openTopic(index)"><span>{{ String(index + 1).padStart(2, '0') }}</span>{{ item.title }}</button></nav>
                <article v-for="(item, index) in report.notes" :key="index" :id="`topic-${index}`" :class="['topic-entry', { 'reading-current': readingActive && reading.topic === index }]">
                  <div class="entry-heading"><span class="entry-number">{{ String(index + 1).padStart(2, '0') }}</span><h4>{{ item.title }}</h4><button class="read-topic" :disabled="!savedAISettings?.hasKey" :aria-label="`朗读主题：${item.title}`" :title="`朗读主题：${item.title}`" @click="startReading(index)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m11 5-6 4H2v6h3l6 4z"/><path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></svg></button></div>
                  <p class="takeaway">{{ item.takeaway }}</p>
                  <div class="source-ranges"><span class="source-label">回看</span><button v-for="(range, n) in item.sources" :key="n" class="timestamp" :disabled="record.missing" @click="seek(range.startMs)">{{ time(range.startMs) }}–{{ time(range.endMs) }}</button></div>
                  <p class="prose">{{ item.text }}</p>
                  <details v-if="index < 6 && (!record.missing || report.frames?.[index])" class="source-frame">
                    <summary>查看原视频画面</summary>
                    <button class="frame" :disabled="record.missing" @click="seek(item.sources[0].startMs)"><VideoFrame :key="`${report.id}-${index}-${source}`" :src="source" :seconds="item.sources[0].startMs / 1000" :saved="report.frames?.[index]" @capture="saveFrame(index, $event)" /></button>
                  </details>
                </article>
              </section>
              <section id="report-materials" class="report-section">
                <h3>可复用素材 <span>{{ report.materials.length }}</span></h3>
                <p v-if="!report.materials.length" class="section-empty">暂无可独立复用的素材。</p>
                <article v-for="(item, index) in report.materials" :key="index">
                  <div class="entry-heading"><span class="material-type">{{ item.type }}</span><h4>{{ item.title }}</h4></div>
                  <p class="prose">{{ item.text }}</p>
                  <div class="source-ranges"><span class="source-label">回看</span><button v-for="(range, n) in item.sources" :key="n" class="timestamp" :disabled="record.missing" @click="seek(range.startMs)">{{ time(range.startMs) }}–{{ time(range.endMs) }}</button></div>
                </article>
              </section>
              <section id="report-uncertainties" class="report-section">
                <h3>待厘清内容 <span>{{ report.uncertainties.length }}</span></h3>
                <p v-if="!report.uncertainties.length" class="section-empty">暂无标出的疑问，仍可结合原视频回顾。</p>
                <article v-for="(item, index) in report.uncertainties" :key="index"><h4>{{ item.title }}</h4><p class="prose">{{ item.text }}</p><div class="source-ranges"><span class="source-label">回看</span><button v-for="(range, n) in item.sources" :key="n" class="timestamp" :disabled="record.missing" @click="seek(range.startMs)">{{ time(range.startMs) }}–{{ time(range.endMs) }}</button></div></article>
              </section>
            </template>
          </div>
          <div v-if="record && ((activePanel === 'notes' && !report) || (activePanel === 'text' && !originalSubtitle))" class="report-empty">
            <h2>{{ activePanel === 'text' ? '暂无视频正文' : '暂无主题笔记' }}</h2>
            <p v-if="record.missing">重新定位原视频后即可分析。</p>
            <button v-else @click="showAnalysisSetup">{{ busy ? '查看分析进度' : '前往 AI 分析' }}</button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { readingChunks } from '../tts/text.mjs';
import { subtitleText } from '../ai/subtitles.mjs';
import { createReadingPlayer } from '../tts/playback.mjs';
import VideoFrame from './VideoFrame.vue';
import VideoAnnotations from './VideoAnnotations.vue';
import SpeakingProject from './SpeakingProject.vue';
import RecordingChat from './RecordingChat.vue';
const currentTime = ref(0), annotationsPanel = ref(null);
function playbackUpdate(event) {
  const video = event.target;
  currentTime.value = video.currentTime;
  if (!video.paused && !video.seeking) annotationsPanel.value?.playback(video.currentTime);
}
function seekAnnotation(ms) { if (player.value) { player.value.pause(); player.value.currentTime = ms / 1000; } }
import SettingsHelp from './SettingsHelp.vue';
import { exceedsInlineLimit, requiresLink, videoInputIssue, videoLimitIssue } from '../ai/video-input.mjs';
import { getModelProfile } from '../ai/models.mjs';
import AnalysisProgress from './AnalysisProgress.vue';
import { savedAISettings, refreshAISettings } from '../ai/settings-state.mjs';
import { applyProgress, createAnalysisPlan } from '../ai/progress.mjs';
const task = ref(null), cancelRequested = ref(false), recoverable = ref(false), recovering = ref(false);
const props = defineProps({ video: { type: Object, required: true }, startInProject: Boolean });
const emit = defineEmits(['close', 'updated', 'open-recording', 'record-script']);
const projectPanel = ref(null), chatPanel = ref(null);
const chatOpened = ref(false);
const analysisSetup = ref(null), analysisConsent = ref(null);
const projectOpened = ref(props.startInProject);
const activePanel = ref(props.startInProject ? 'project' : 'notes');
const showProject = computed(() => activePanel.value === 'project');
const showChat = computed(() => activePanel.value === 'chat');
const subtitleDraft = ref(null), subtitleInput = ref(null), subtitleEditButton = ref(null), savingSubtitle = ref(false);
const subtitleError = ref(''), subtitleStatus = ref('');
const record = ref(null), player = ref(null), duration = ref(0), version = ref(''), busy = ref(false), loading = ref(true), consent = ref(false), status = ref(''), error = ref('');
const endpoint = computed(() => savedAISettings.value?.baseUrl || '未配置百炼 API 地址');
const settingsError = ref('');
const previewPlan = computed(() => {
  try { return savedAISettings.value ? createAnalysisPlan(savedAISettings.value.model, videoUrl.value, compress.value) : null; }
  catch { return null; }
});
const videoUrl = ref('');
const profile = computed(() => previewPlan.value && getModelProfile(previewPlan.value.model));
const media = computed(() => ({
  bytes: record.value?.sizeBytes, duration: duration.value, nativeCompression: savedAISettings.value?.nativeCompression,
}));
const linkRequired = computed(() => requiresLink(media.value));
const compress = computed(() => !videoUrl.value.trim() && exceedsInlineLimit(media.value.bytes) && !linkRequired.value);
const input = computed(() => profile.value && !record.value?.missing
  ? { model: profile.value.id, ...media.value, videoUrl: videoUrl.value }
  : null);
const limitIssue = computed(() => input.value && videoLimitIssue(input.value));
const inputIssue = computed(() => input.value && videoInputIssue(input.value));
watch([videoUrl, endpoint, compress], () => { consent.value = false; });
let mounted = true;
const report = computed(() => record.value?.reports.find(item => item.id === version.value));
const reportVersion = computed(() => {
  if (!report.value) return 0;
  return record.value.reports.filter(item => item.schemaVersion === 2).findIndex(item => item.id === report.value.id) + 1;
});
const originalSubtitle = computed(() => subtitleText(record.value));
const subtitleLength = computed(() => (subtitleDraft.value ?? originalSubtitle.value).replace(/\s/g, '').length);
const subtitleDirty = computed(() => subtitleDraft.value !== null && subtitleDraft.value !== originalSubtitle.value);
const readingRate = ref(1);
const reading = ref({ state: 'idle', topic: null, position: 0, total: 0, error: '' });
const readingActive = computed(() => ['loading', 'playing', 'paused'].includes(reading.value.state));
const readingStatus = computed(() => {
  const labels = { loading: '正在准备语音', playing: '正在朗读', paused: '已暂停' };
  return labels[reading.value.state] || '';
});
const reader = createReadingPlayer({
  request: data => call('tts', data), cancel: requestId => call('tts-cancel', { requestId }),
  createAudio: url => new Audio(url),
  createUrl: bytes => URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })),
  revokeUrl: url => URL.revokeObjectURL(url),
  update: value => { reading.value = { ...reading.value, error: '', ...value }; },
});
function startReading(topic = null) {
  if (!report.value) return;
  player.value?.pause();
  reader.start(readingChunks(report.value, topic), { id: record.value.id, reportId: version.value, topic });
}
function pauseForVoice() {
  reader.stop();
  player.value?.pause();
  return player.value?.currentTime;
}
function videoStarted(event) {
  chatPanel.value?.stopVoice('视频开始播放，语音对话已结束。');
  reader.stop();
  playbackUpdate(event);
}
watch(version, () => reader.stop());
const source = computed(() => { const filePath = record.value?.path || props.video.path; return filePath ? `media://local${filePath.split('/').map(encodeURIComponent).join('/')}` : ''; });
async function call(action, data) { const result = await window.electronAPI.ai(action, data); if (!result.success) { const error = new Error(result.error); error.recoverable = result.recoverable; throw error; } return result.data; }
function assign(value) { recoverable.value = !!value.pendingAnalysis && value.pendingAnalysis.canReparse !== false && !!value.pendingAnalysis.response?.choices?.[0]?.message?.content?.trim(); record.value = value; version.value = value.reports.filter(item => item.schemaVersion === 2).at(-1)?.id || ''; }
function time(ms) { return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`; }
function loaded(event) { duration.value = Number.isFinite(event.target.duration) ? event.target.duration : 0; }
function mediaError() { error.value = '视频无法播放。可重新定位原视频；已有笔记仍可查看。'; }
function seek(ms) { if (player.value) { player.value.currentTime = ms / 1000; player.value.play().catch(() => {}); } }
function canLeave() {
  if (busy.value || recovering.value) { error.value = '请等待当前分析任务结束。'; return false; }
  return (!annotationsPanel.value || annotationsPanel.value.canLeave())
    && (!chatPanel.value || chatPanel.value.canLeave())
    && (!projectPanel.value || projectPanel.value.canLeave())
    && !savingSubtitle.value
    && (!subtitleDirty.value || window.confirm('视频正文有未保存的修改，确定离开？'));
}
function close() { if (canLeave()) emit('close'); }
function openPanel(panel) {
  if (panel !== 'notes') reader.stop();
  if (panel === 'project') projectOpened.value = true;
  if (panel === 'chat') chatOpened.value = true;
  activePanel.value = panel;
}
async function showAnalysisSetup() {
  openPanel('analysis');
  await nextTick();
  analysisSetup.value?.scrollTo(0, 0);
  const focusTarget = !analysisConsent.value || analysisConsent.value.disabled ? analysisSetup.value : analysisConsent.value;
  focusTarget?.focus();
}
async function useAsScript(answer) {
  projectOpened.value = true;
  await nextTick();
  if (projectPanel.value?.useAsScript(answer)) openPanel('project');
}
async function editSubtitle() {
  subtitleStatus.value = '';
  subtitleDraft.value = originalSubtitle.value;
  await nextTick();
  subtitleInput.value?.focus();
}
async function cancelSubtitleEdit() {
  subtitleDraft.value = null;
  subtitleError.value = '';
  await nextTick();
  subtitleEditButton.value?.focus();
}
async function saveSubtitle() {
  if (savingSubtitle.value || !subtitleDirty.value || !subtitleDraft.value.trim()) return;
  savingSubtitle.value = true;
  subtitleError.value = '';
  try {
    record.value.originalSubtitle = await call('subtitle-save', { id: record.value.id, text: subtitleDraft.value });
    subtitleDraft.value = null;
    subtitleStatus.value = '视频正文已保存。';
    await nextTick();
    subtitleEditButton.value?.focus();
  } catch (e) {
    subtitleError.value = e.message;
  } finally {
    savingSubtitle.value = false;
  }
}
function openRecording(item) { if (canLeave()) emit('open-recording', item); }
function recordScript(target) { if (canLeave()) emit('record-script', target); }
async function relink() { try { const value = await call('relink', { id: record.value.id }); if (value) { assign(value); duration.value = 0; error.value = ''; emit('updated'); } } catch (e) { error.value = e.message; } }
async function analyze() {
  busy.value = true; cancelRequested.value = false; error.value = ''; status.value = '';
  task.value = applyProgress(null, { stage: 'validate', status: 'running', startedAt: Date.now(), message: '正在准备分析任务…' });
  try {
    await refreshAISettings(window.electronAPI);
    if (!previewPlan.value) throw new Error('请在设置中选择支持的模型并保存配置。');
    if (inputIssue.value) throw new Error(inputIssue.value);
    if (!consent.value) throw new Error('服务地址已更新，请确认后重新勾选。');
    task.value = applyProgress(task.value, { plan: previewPlan.value });
    const value = await call('analyze', { filePath: record.value.path, duration: duration.value, videoUrl: videoUrl.value.trim() }); if (mounted) { assign(value); if (activePanel.value === 'analysis') openPanel('notes'); if (task.value?.status !== 'complete') task.value = applyProgress(task.value, { stage: 'complete', status: 'complete', message: '个人笔记已保存。', finishedAt: Date.now() }); emit('updated'); } }
  catch (e) { if (mounted) { recoverable.value = !!e.recoverable; if (task.value?.status !== 'cancelled') error.value = e.message; if (task.value?.status === 'running') task.value = applyProgress(task.value, { status: 'failed', message: '处理未完成，请查看下方错误。', finishedAt: Date.now() }); status.value = ''; } }
  finally { busy.value = false; consent.value = false; }
}
async function cancel() { cancelRequested.value = true; try { await call('cancel'); if (busy.value && task.value?.status === 'running') task.value = applyProgress(task.value, { message: '正在停止分析，请稍候…' }); } catch (e) { error.value = e.message; cancelRequested.value = false; } }
async function recover() { recovering.value = true; try { assign(await call('recover', { id: record.value.id })); error.value = ''; task.value = null; if (activePanel.value === 'analysis') openPanel('notes'); status.value = '已从本地响应恢复笔记，未调用模型。'; emit('updated'); } catch (e) { error.value = e.message; } finally { recovering.value = false; } }
function openSection(id) { document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
function openTopic(index) { document.getElementById(`topic-${index}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
async function exportNotes() { try { if (await call('export', { id: record.value.id, reportId: version.value })) status.value = 'Markdown 已导出。'; } catch (e) { error.value = e.message; } }
async function saveFrame(index, image) { try { await call('frame', { id: record.value.id, reportId: version.value, index, image }); } catch (e) { error.value = `画面保存失败：${e.message}`; } }
const unsubscribe = window.electronAPI.onAIProgress(update => { if (!busy.value) return; if (typeof update === 'string') task.value = applyProgress(task.value, { message: update }); else task.value = applyProgress(task.value, update); });
onMounted(async () => { try { try { await refreshAISettings(window.electronAPI); settingsError.value = previewPlan.value ? '' : '请在设置中选择支持的模型并保存配置。'; } catch (e) { settingsError.value = e.message; } assign(await call('open', props.video.id ? { id: props.video.id } : { filePath: props.video.path }));
  if (!props.startInProject && !report.value) {
    if (originalSubtitle.value) openPanel('text');
    else if (!record.value.missing || recoverable.value) openPanel('analysis');
  }
} catch (e) { error.value = e.message; } finally { loading.value = false; } });
onBeforeUnmount(() => { mounted = false; reader.stop(); unsubscribe(); if (busy.value) window.electronAPI.ai('cancel'); });
</script>
<style scoped>
.reading-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; padding-right: 8px; margin-right: 4px; border-right: 1px solid #e2e8e4; }
.report-actions .read-full { display: inline-flex; align-items: center; gap: 6px; color: #24583f; }
.reading-status { margin-right: 6px; color: #53705c; font-size: 11px; line-height: 1.6; white-space: nowrap; }
.reading-error { color: #b91c1c; font-size: 12px; margin: 10px 0 0; line-height: 1.6; }
button.read-topic { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 28px; height: 28px; padding: 0; border: 0; background: transparent; color: #7b8796; border-radius: 5px; }
button.read-topic:hover:not(:disabled) { color: #24583f; background: #e8eeea; }
.reading-current { background: #f0f7f2; outline: 2px solid #b9d7c2; outline-offset: 5px; border-radius: 4px; }

.notes-overlay { position: fixed; inset: 0; background: #0f172acc; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 24px; }
.notes-dialog { position: relative; background: #fff; border-radius: 14px; width: 1280px; max-width: 100%; height: 90vh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 24px 90px #0005; }
.video-title { margin-bottom: 10px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 400; line-height: 28px; color: #64748b; } .notes-dialog > .close-button { position: absolute; top: 12px; right: 12px; z-index: 5; flex-shrink: 0; display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; background: transparent; color: #64748b; font-size: 22px; line-height: 1; border-radius: 5px; } .notes-dialog > .close-button:hover { background: #f1f5f9; color: #334155; } .notes-dialog > .close-button:focus-visible { outline: 2px solid #25815a; outline-offset: 2px; }
.workspace { display: grid; grid-template-columns: minmax(280px, 44%) minmax(0, 1fr); flex: 1; min-height: 0; }.player-pane { padding: 12px 24px 24px; }.player-pane { display: flex; flex-direction: column; min-height: 0; min-width: 0; overflow: hidden; background: #f5f7fa; }.player-stage { flex: 0 0 auto; }.player-stage > video { display: block; width: 100%; max-height: 45vh; background: #111; border-radius: 8px; }.player-details { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }.player-pane p, small { color: #64748b; line-height: 1.7; font-size: 13px; }.consent { padding: 18px; margin-top: 24px; background: #fff; border: 1px solid #dce7e1; border-radius: 10px; }.consent label { display: block; margin: 16px 0; font-size: 14px; }
button, select { padding: 8px 12px; border: 1px solid #d4dfda; border-radius: 6px; background: #edf5ef; color: #24583f; cursor: pointer; }button:disabled { opacity: .45; cursor: default; }.toolbar { display: flex; flex-wrap: wrap; gap: 8px; }select { max-width: 100%; }.prose { white-space: pre-wrap; line-height: 1.85; }h2 { font-size: 24px; }h3 { margin-top: 30px; }h4 { margin: 10px 0; }article { border-bottom: 1px solid #eef2f7; padding: 14px 0; }.timestamp { background: transparent; color: #25815a; border: 0; padding: 0; font-size: 13px; }.frame { display: block; padding: 0; border: 0; width: min(100%, 320px); }textarea { width: 100%; padding: 12px; line-height: 1.8; border: 1px solid #b9d2c4; border-radius: 6px; font: inherit; }.error { color: #b42318 !important; }.empty, .missing { padding: 32px 0; color: #64748b; line-height: 1.8; }.missing button { display: block; margin-top: 12px; }
.report-pane { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; border-left: 1px solid #edf0ee; background: #fff; }
.workspace-tabs { flex-shrink: 0; display: flex; gap: 8px; padding: 8px 46px 8px 24px; border-bottom: 1px solid #edf0ee; flex-wrap: wrap; }
.workspace-tabs button { padding: 5px 8px; background: transparent; border-color: transparent; font-size: 13px; }
.workspace-tabs button[aria-pressed=true] { background: #edf5ef; border-color: #d4dfda; }
.report-content { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 0 24px 24px; }
.report-tools { flex-shrink: 0; background: #fff; display: flex; min-height: 28px; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; padding: 8px 46px 8px 24px; border-bottom: 1px solid #edf0ee; }
.version-control { display: flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; font-size: 11px; color: #94a3b8; }
.report-tools select { min-width: 0; max-width: 230px; padding: 5px 6px; background: transparent; border-color: transparent; color: #64748b; font-size: 11px; }
.report-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-left: auto; }
.report-actions button { padding: 5px 7px; border: 0; background: transparent; font-size: 12px; color: #64748b; }
.report-actions button:hover:not(:disabled) { background: #f1f5f3; color: #24583f; }
.text-toolbar { position: sticky; top: 0; display: flex; align-items: center; padding: 10px 0; border-bottom: 1px solid #edf0ee; background: white; font-size: 12px; color: #64748b; font-variant-numeric: tabular-nums; }
.subtitle-message, .notice { margin: 8px 0 0; color: #456454; font-size: 12px; }
.notice { margin: 8px 24px; max-height: 15vh; overflow: auto; overflow-wrap: anywhere; }
.subtitle-editor { margin-top: 10px; }
.subtitle-editor textarea { display: block; box-sizing: border-box; min-height: max(180px, 48vh); resize: vertical; color: #334155; font-size: 14px; line-height: 1.85; }
.subtitle-editor textarea:focus-visible { outline: 2px solid #25815a; outline-offset: 2px; }
.report-actions .subtitle-save { color: #fff; background: #24583f; }
.report-actions .subtitle-save:hover:not(:disabled) { color: #fff; background: #1c4933; }
.subtitle-text { margin: 18px auto; max-width: 38em; line-height: 2; color: #334155; font-size: 15px; overflow-wrap: anywhere; }
.report-intro { padding: 14px 0 16px; }
.report-intro h2 { margin: 0 0 14px; font-size: 23px; font-weight: 600; line-height: 1.45; letter-spacing: -.4px; color: #243b30; overflow-wrap: anywhere; }
.report-summary { margin: 0 0 16px; font-size: 14px; color: #475569; }
.report-meta { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 11px; color: #94a3b8; }
.source-hint { font-size: 11px; color: #94a3b8; margin: 6px 0 0; line-height: 1.7; }
.report-navigation { display: flex; flex-wrap: wrap; gap: 6px 20px; border-top: 1px solid #edf0ee; border-bottom: 1px solid #edf0ee; padding: 10px 0; }
.report-navigation button { padding: 4px 0; border: 0; background: transparent; font-size: 12px; color: #475569; }
.report-navigation span, .report-section h3 span { color: #94a3b8; font-weight: 400; font-size: 11px; margin-left: 5px; }
.report-section { scroll-margin-top: 16px; margin-top: 30px; }
.report-section h3 { margin: 0 0 14px; font-size: 13px; font-weight: 600; color: #64748b; }
.topic-index { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 0 0 18px; border-bottom: 1px solid #edf0ee; }
.topic-index button { display: inline-flex; align-items: baseline; gap: 10px; border: 0; background: transparent; padding: 0; text-align: left; color: #475569; font-size: 12px; line-height: 1.7; }
.topic-index span, .entry-number { color: #94a3b8; font-size: 11px; font-variant-numeric: tabular-nums; }
.topic-index button:hover, .report-navigation button:hover { color: #25815a; }
.report-section article { padding: 22px 0; scroll-margin-top: 16px; }
.report-section article:last-child { border-bottom: 0; }
.entry-heading { display: flex; align-items: baseline; gap: 10px; }
.report-section h4 { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.6; color: #334155; overflow-wrap: anywhere; }
.takeaway { margin: 12px 0; padding-left: 12px; border-left: 2px solid #afc9ba; color: #456454; font-size: 13px; line-height: 1.85; }
.report-section .prose { font-size: 14px; color: #475569; margin: 14px 0; overflow-wrap: anywhere; }
.source-ranges { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px 12px; }
.source-label { font-size: 11px; color: #94a3b8; }
.source-ranges .timestamp { font-size: 11px; font-variant-numeric: tabular-nums; }
.material-type { flex-shrink: 0; font-size: 11px; color: #25815a; }
.source-frame { margin-top: 12px; }
.source-frame summary { cursor: pointer; color: #94a3b8; font-size: 11px; }
.source-frame .frame { margin-top: 10px; }
.section-empty { color: #94a3b8; font-size: 12px; line-height: 1.8; }
.report-empty { min-height: 0; overflow-y: auto; padding: 48px 24px; max-width: 400px; }
.empty-caption { color: #94a3b8; font-size: 12px; }
.report-empty h2 { color: #475569; font-size: 20px; font-weight: 500; line-height: 1.6; margin: 14px 0; }
.report-empty p { font-size: 13px; color: #94a3b8; line-height: 1.9; }
.report-loading { flex-shrink: 0; margin: 12px 24px; font-size: 13px; color: #94a3b8; padding-right: 24px; }
.report-pane button:focus-visible, .report-pane select:focus-visible, .report-pane summary:focus-visible { outline: 2px solid #25815a; outline-offset: 3px; }
.workspace-tabs .analysis-tab { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; background: #edf5ef; }
.workspace-tabs .analysis-tab[aria-pressed=true] { background: #24583f; color: white; border-color: #24583f; }
.workspace-tabs button:hover:not([aria-pressed=true]) { background: #f1f5f3; }
.ai-compose { padding-top: 24px; color: #64748b; font-size: 13px; line-height: 1.7; overflow-wrap: anywhere; }
.ai-title-group { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; }
.ai-title-group strong { font-size: 20px; font-weight: 600; color: #243b30; }
.model-name { padding: 2px 8px; border-radius: 6px; font-size: 11px; background: #edf5ef; color: #24583f; }
.ai-compose .ai-description { margin: 4px 0 20px; }
.ai-compose .setup-hint { font-size: 12px; margin: 8px 0; }
.ai-options { border: 0; }
.ai-compose .input-summary { background: #f5f8f6; padding: 12px 14px; border-radius: 8px; color: #24583f; margin: 12px 0 0; }
.ai-compose .input-issue { margin: 4px 0 8px; color: #92400e; font-size: 12px; }
.ai-compose .endpoint { margin: 0; font-size: 11px; }
.ai-options summary { padding: 10px 0; font-size: 12px; color: #64748b; cursor: pointer; }
.optional, .option-state { margin-left: 8px; font-size: 11px; color: #94a3b8; }
.option-state { color: #25815a; }
.option-content { padding: 4px 0 10px; }
.option-content input { box-sizing: border-box; width: 100%; min-width: 0; padding: 9px 10px; border: 1px solid #d4dfda; border-radius: 6px; background: #fbfcfb; color: #334155; font-size: 12px; }
.ai-compose .option-content p { margin: 8px 0 0; font-size: 12px; line-height: 1.7; }
.endpoint { overflow-wrap: anywhere; }
.ai-compose-footer { border-top: 1px solid #e6ece8; margin-top: 18px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; padding-top: 10px; }
.analysis-consent { flex: 1 1 190px; display: flex; align-items: flex-start; gap: 8px; color: #64748b; font-size: 12px; line-height: 1.7; cursor: pointer; }
.analysis-consent input { margin: 4px 0 0; flex-shrink: 0; accent-color: #24583f; }
.analysis-actions { display: flex; flex: 0 0 auto; margin-left: auto; justify-content: flex-end; gap: 8px; }
.analysis-actions .generate-notes { background: #24583f; border-color: #24583f; color: white; padding: 9px 20px; font-size: 13px; font-weight: 500; }
.analysis-actions .generate-notes:hover:not(:disabled) { background: #1c4933; }
.analysis-actions .cancel-analysis { background: transparent; color: #64748b; font-size: 13px; }
.ai-compose .version-hint { flex-basis: 100%; display: block; margin-top: 0; text-align: right; font-size: 11px; color: #94a3b8; }
.ai-compose summary:focus-visible, .ai-compose input:focus-visible, .ai-compose button:focus-visible { outline: 2px solid #25815a; outline-offset: 2px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
button.relink-button { display: inline-flex; align-items: center; gap: 5px; padding: 5px 7px; border: 0; background: transparent; color: #7b8796; font-size: 12px; line-height: 18px; }
button.relink-button:hover:not(:disabled) { color: #24583f; background: #e8eeea; }
.relink-button:focus-visible, .relink-recovery:focus-visible { outline: 2px solid #25815a; outline-offset: 2px; }
.video-missing { padding: 24px; border: 1px dashed #cbd5e1; border-radius: 8px; background: #fff; }
.video-missing strong { color: #475569; font-size: 14px; font-weight: 500; }
.video-missing p { margin: 8px 0 16px; }
.video-missing .relink-recovery { display: inline-flex; margin: 0; font-size: 13px; }
@media(max-width: 800px) {
  .video-title { padding-right: 28px; }
  .notes-overlay { padding: 8px; }
  .workspace { display: flex; flex-direction: column; overflow: hidden; }
  .player-pane { flex: 0 1 auto; max-height: 45%; padding: 12px 16px 16px; }
  .player-stage > video { max-height: 26vh; }
  .workspace-conversation .player-pane { max-height: 29%; }
  .workspace-conversation .player-stage > video { max-height: 15vh; }
  .report-pane { flex: 1; border-left: 0; border-top: 1px solid #edf0ee; }
  .workspace-tabs { padding: 8px; gap: 2px; }
  .workspace-tabs button { padding: 5px 6px; }
  .ai-compose.report-content { padding-top: 16px; }
  .report-tools { padding-left: 16px; padding-right: 44px; }
  .report-content { padding: 0 16px 16px; }
}
</style>
