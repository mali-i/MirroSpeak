<template>
  <div class="notes-overlay" @click.self="close">
    <section class="notes-dialog" aria-label="视频与正文" role="dialog" aria-modal="true">
      <button class="close-button" aria-label="关闭" title="关闭" @click="close">×</button>
      <div class="workspace" :class="{ 'workspace-conversation': showChat }">
        <div class="player-pane">
          <div class="player-stage">
          <header class="video-header">
            <div class="video-title" :title="record?.name || video.name">{{ record?.name || video.name || '视频正文' }}</div>
            <button v-if="hasMaterial && (!record.missing || recoverable)" class="analyze-link" :aria-expanded="activePanel === 'analysis'" @click="activePanel === 'analysis' ? returnToReading() : showAnalysisSetup()">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="m10 4 2.5 7L20 14l-7.5 2.5L10 23l-2.5-6.5L1 14l6.5-3zM19 1v8m-4-4h8"/></svg>
              {{ busy ? '生成中…' : recoverable ? '恢复正文' : '重新生成正文' }}
            </button>
          </header>
          <video v-if="source && !record?.missing" :key="source" ref="player" :src="source" controls autoplay playsinline @timeupdate="playbackUpdate" @seeking="annotationsPanel?.resetPlayback()" @seeked="playbackUpdate" @play="videoStarted" @loadedmetadata="loaded" @durationchange="loaded" @error="mediaError" />
          <div v-else-if="record?.missing" class="missing video-missing">
            <strong>原视频未找到</strong>
            <p>已有视频正文和批注仍可查看，选择原文件即可恢复播放。</p>
            <button class="relink-recovery" :disabled="busy" @click="relink">重新定位原视频</button>
          </div>
          </div>
          <div class="player-details">
          <VideoAnnotations ref="annotationsPanel" :record="record" :current-time="currentTime" :duration="duration" :missing="!!record?.missing" @pause="player?.pause()" @seek="seekAnnotation" @change="record.annotations = $event">
            <template #tools>
            <button v-if="record && !record.missing" class="relink-button" :disabled="busy" title="视频移动或改名后，可选择原文件恢复关联；已有正文和批注会保留。" @click="relink">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v2" /><path d="M3 7h14a2 2 0 0 1 2 2v1M3 7v12a2 2 0 0 0 2 2h6" /><circle cx="17" cy="16" r="4" /><path d="m20 19 2 2" /></svg>
              重新定位
            </button>
            </template>
          </VideoAnnotations>
          </div>
        </div>
        <div class="report-pane">
          <p v-if="loading" class="report-loading" role="status">正在加载视频信息…</p>
          <header v-if="record && readingPanel && hasMaterial" class="panel-header">
            <strong>视频正文</strong>
          </header>
          <header v-else-if="record && hasMaterial" class="panel-header">
            <button @click="returnToReading()">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>
              返回正文
            </button>
            <strong>{{ showChat ? '问 AI' : '正文整理' }}</strong>
          </header>
          <p v-if="error" role="alert" class="notice error">{{ error }}</p>
          <p v-else-if="status" role="status" class="notice">{{ status }}</p>
          <section v-show="activePanel === 'analysis'" ref="analysisSetup" class="report-content ai-compose" aria-label="AI 视频正文" tabindex="-1">
            <div v-if="!busy" class="analysis-intro">
              <h2><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="m10 4 2.5 7L20 14l-7.5 2.5L10 23l-2.5-6.5L1 14l6.5-3zM19 1v8m-4-4h8"/></svg>{{ hasMaterial ? '重新生成正文' : '生成视频正文' }}</h2>
              <p v-if="hasMaterial">新正文将替换当前正文，包括手动修改的内容。</p>
              <p v-else>按原叙述顺序整理视频中的口述，补全标点、自然分段，保留原意和细节。</p>
            </div>
            <div v-if="recoverable" class="consent"><strong>上次正文尚未保存</strong><p>重新解析已保存的结果，无需上传或再次调用模型。</p><button :disabled="busy || recovering || subtitleDraft !== null" @click="recover">{{ recovering ? '正在恢复…' : '恢复正文' }}</button></div>
            <p v-if="subtitleDraft !== null" class="input-issue">请先返回正文保存或取消编辑，再重新生成正文。</p>
            <AnalysisProgress v-if="task && task.status !== 'complete'" :task="task" />
            <div v-if="busy" class="analysis-actions">
              <button class="cancel-analysis" :disabled="cancelRequested" @click="cancel">{{ cancelRequested ? '正在取消…' : '取消生成' }}</button>
            </div>
            <div v-else-if="!loading && (!previewPlan || !savedAISettings?.hasKey)" class="consent">
              <strong>连接通义千问</strong>
              <p>{{ settingsError || '使用自己的百炼密钥开启正文整理。连接时不会上传视频，录制和回放无需配置。' }}</p>
              <button @click="setup.open()">{{ savedAISettings?.hasKey ? '管理连接' : '开始配置' }}</button>
            </div>
            <div v-if="previewPlan && savedAISettings?.hasKey" v-show="!busy">
              <template v-if="record && !record.missing">
                <div class="input-summary">
                  <span class="model-name">{{ profile.label }}</span>
                  <span>
                    {{ limitIssue ? '超出分析限制' : videoUrl.trim() ? '通过链接读取' : linkRequired ? '需要视频链接' : compress ? '自动压缩' : '原视频直传' }}
                    <span v-if="record.sizeBytes != null"> · {{ (record.sizeBytes / 1e6).toFixed(2) }} MB</span>
                    <span v-if="duration"> · {{ formattedDuration }}</span>
                  </span>
                  <SettingsHelp label="视频压缩、限制与计费说明">
                    <template v-if="compress && !limitIssue">本机只压缩副本，原片不变。要保留原画质，请使用原视频链接。</template>
                    直传须在 Base64 编码后小于 10 MB。公网链接支持最大 2 GB 的视频。
                    <template v-if="profile">当前模型最长支持 {{ profile.maxVideoHours }} 小时。</template>
                    画面和声音分别计费，正文保存在本机。
                  </SettingsHelp>
                </div>
                <details v-if="!limitIssue" class="ai-options" :open="linkRequired">
                  <summary>{{ linkRequired ? '请填写原视频链接' : videoUrl.trim() ? '编辑视频链接' : '使用原视频链接' }}<span class="option-state">{{ linkRequired ? '必填' : videoUrl.trim() ? '已填写' : '可选' }}</span></summary>
                  <div class="option-content">
                    <input id="analysis-video-url" v-model="videoUrl" type="url" aria-label="原视频链接" :required="linkRequired" :disabled="busy" placeholder="https://…" autocomplete="off" />
                    <p>模型将读取链接中的视频，请确保与本地原片一致且链接有效。应用不会自动上传到云存储。</p>
                    <button v-if="videoUrl && !linkRequired" class="use-local" :disabled="busy" @click="videoUrl = ''">改用本地视频</button>
                  </div>
                </details>
                <p v-if="inputIssue" class="input-issue" role="status">{{ inputIssue }}</p>
              </template>
              <AnalysisPreferences v-if="!limitIssue" :duration="duration" />
              <div v-if="!limitIssue" class="ai-compose-footer">
                <aside class="privacy-notice" aria-labelledby="privacy-title">
                  <strong id="privacy-title">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
                      <path d="M12 2 3.5 5.5V11c0 5 3.5 9 8.5 11 5-2 8.5-6 8.5-11V5.5Z"/>
                      <path d="m8 12 3 3 5-6"/>
                    </svg>
                    隐私提示
                  </strong>
                  <details class="endpoint" :open="customEndpoint">
                    <summary>{{ customEndpoint ? '请确认自定义服务地址' : '服务地址' }}</summary>
                    {{ endpoint }}
                  </details>
                  <p v-if="videoUrl.trim() || linkRequired">阿里云百炼将通过你提供的链接读取原视频。</p>
                  <p v-else>生成正文时会将{{ compress ? '压缩后的视频副本' : '原视频' }}发送至阿里云百炼。</p>
                  <BailianPrivacy />
                  <p>若视频包含个人隐私、商业机密或其他敏感信息，请谨慎决定是否整理正文。</p>
                </aside>
                <label class="analysis-consent"><input v-model="consent" type="checkbox" :disabled="busy || recovering || subtitleDraft !== null || !!inputIssue || record?.missing" /><span>我已知悉并同意将视频内容交由阿里云百炼整理正文，可能产生费用。</span></label>
                <div class="analysis-actions">
                  <button class="generate-text" :disabled="busy || recovering || subtitleDraft !== null || loading || !!inputIssue || !record || !previewPlan || !savedAISettings?.hasKey || !consent || !duration || record?.missing" @click="analyze">{{ hasMaterial ? '确认重新生成正文' : '生成正文' }}</button>
                </div>
              </div>
            </div>
          </section>
          <section v-if="originalSubtitle" v-show="activePanel === 'text'" class="report-content video-text" aria-label="视频正文">
            <div class="text-toolbar">
              <span>{{ subtitleLength.toLocaleString() }} 字{{ subtitleDirty ? ' · 未保存' : '' }}</span>
              <div class="report-actions video-text-actions">
                <button v-if="subtitleDraft === null" class="video-edit" ref="subtitleEditButton" :disabled="busy || recovering" type="button" @click="editSubtitle">编辑正文</button>
                <template v-else>
                  <button type="button" :disabled="savingSubtitle" @click="cancelSubtitleEdit">取消</button>
                  <button type="submit" form="subtitle-editor" class="subtitle-save"
                    :disabled="savingSubtitle || !subtitleDirty || !subtitleDraft.trim()">{{ savingSubtitle ? '正在保存…' : '保存正文' }}</button>
                </template>
              </div>
            </div>
            <p v-if="subtitleError" class="subtitle-message error" role="alert">{{ subtitleError }}</p>
            <p v-if="subtitleStatus" class="subtitle-message" role="status">{{ subtitleStatus }}</p>
            <p v-if="subtitleDraft !== null" class="subtitle-message">保存后，问 AI 可引用修改后的正文。</p>
            <form v-if="subtitleDraft !== null" id="subtitle-editor" class="subtitle-editor" @submit.prevent="saveSubtitle">
              <textarea ref="subtitleInput" v-model="subtitleDraft" aria-label="编辑视频正文" :readonly="savingSubtitle" />
            </form>
            <p v-else class="prose subtitle-text">{{ originalSubtitle }}</p>
          </section>
          <RecordingChat @setup="setup.open()" :draft-dirty="subtitleDirty" v-if="record && chatOpened" v-show="showChat" ref="chatPanel"
            :key="record.id" :active="showChat" :video-id="record.id"
            :has-subtitle="!!originalSubtitle"
            :has-key="savedAISettings?.hasKey" :get-voice-position="pauseForVoice"
          />
          <button v-if="readingPanel && hasMaterial" class="ask-dock" @click="openChat()">
            <span class="ask-mark"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="m10 4 2.5 7L20 14l-7.5 2.5L10 23l-2.5-6.5L1 14l6.5-3zM19 1v8m-4-4h8"/></svg></span>
            <strong>问 AI</strong>
            <span class="ask-hint">结合正文追问细节</span>
            <svg class="ask-arrow" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>
          </button>
          <div v-if="record?.missing && !hasMaterial && !recoverable" class="report-empty">
            <h2>请先重新定位原视频</h2><p>找到原文件后即可生成正文。</p>
          </div>
        </div>
      </div>
    </section>
    <AISetupDialog ref="setup" @saved="settingsError = ''; status = '已连接通义千问。'" />
  </div>
</template>
<script setup>
import AnalysisPreferences from './AnalysisPreferences.vue';
import BailianPrivacy from './BailianPrivacy.vue';
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import VideoAnnotations from './VideoAnnotations.vue';
import AISetupDialog from './AISetupDialog.vue';
import RecordingChat from './RecordingChat.vue';
const setup = ref(null);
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
const props = defineProps({ video: { type: Object, required: true } });
const emit = defineEmits(['close', 'updated']);
const chatPanel = ref(null);
const chatOpened = ref(false);
const analysisSetup = ref(null);
const activePanel = ref('text');
const showChat = computed(() => activePanel.value === 'chat');
const subtitleDraft = ref(null), subtitleInput = ref(null), subtitleEditButton = ref(null), savingSubtitle = ref(false);
const subtitleError = ref(''), subtitleStatus = ref('');
const record = ref(null), player = ref(null), duration = ref(0), busy = ref(false), loading = ref(true), consent = ref(false), status = ref(''), error = ref('');
const endpoint = computed(() => savedAISettings.value?.baseUrl || '未配置百炼 API 地址');
const customEndpoint = computed(() => {
  try {
    const url = new URL(endpoint.value);
    return url.protocol !== 'https:' || !/(^|\.)(maas|dashscope(?:-intl|-us)?)\.aliyuncs\.com$/.test(url.hostname);
  } catch { return true; }
});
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
watch([videoUrl, endpoint, compress, linkRequired, activePanel, () => record.value?.path], () => { consent.value = false; });
let mounted = true;
const originalSubtitle = computed(() => record.value?.originalSubtitle || '');
const hasMaterial = computed(() => !!originalSubtitle.value);
const readingPanel = computed(() => activePanel.value === 'text');
const subtitleLength = computed(() => (subtitleDraft.value ?? originalSubtitle.value).replace(/\s/g, '').length);
const subtitleDirty = computed(() => subtitleDraft.value !== null && subtitleDraft.value !== originalSubtitle.value);
function pauseForVoice() {
  player.value?.pause();
  return player.value?.currentTime;
}
function videoStarted(event) {
  chatPanel.value?.stopVoice('视频开始播放，语音对话已结束。');
  playbackUpdate(event);
}
const source = computed(() => { const filePath = record.value?.path || props.video.path; return filePath ? `media://local${filePath.split('/').map(encodeURIComponent).join('/')}` : ''; });
async function call(action, data) { const result = await window.electronAPI.ai(action, data); if (!result.success) { const error = new Error(result.error); error.recoverable = result.recoverable; throw error; } return result.data; }
function assign(value) { recoverable.value = !!value.pendingAnalysis && !!value.pendingAnalysis.response?.choices?.[0]?.message?.content?.trim(); record.value = value; }
const formattedDuration = computed(() => {
  const seconds = Math.floor(duration.value);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
});
function loaded(event) { duration.value = Number.isFinite(event.target.duration) ? event.target.duration : 0; }
function mediaError() { error.value = '视频无法播放。可重新定位原视频；已有正文仍可查看。'; }
function canLeave() {
  if (busy.value || recovering.value) { error.value = '请等待当前分析任务结束。'; return false; }
  return (!annotationsPanel.value || annotationsPanel.value.canLeave())
    && (!chatPanel.value || chatPanel.value.canLeave())
    && !savingSubtitle.value
    && (!subtitleDirty.value || window.confirm('视频正文有未保存的修改，确定离开？'));
}
function close() { if (canLeave()) emit('close'); }
function openPanel(panel) {
  if (panel === 'chat') chatOpened.value = true;
  activePanel.value = panel;
}
function returnToReading() {
  openPanel('text');
}
async function openChat() {
  openPanel('chat');
  await nextTick();
  chatPanel.value?.focusQuestion();
}
async function showAnalysisSetup() {
  openPanel('analysis');
  await nextTick();
  analysisSetup.value?.scrollTo(0, 0);
  analysisSetup.value?.focus({ preventScroll: true });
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
async function relink() { try { const value = await call('relink', { id: record.value.id }); if (value) { assign(value); if (!hasMaterial.value) openPanel('analysis'); duration.value = 0; error.value = ''; emit('updated'); } } catch (e) { error.value = e.message; } }
async function analyze() {
  analysisSetup.value?.scrollTo(0, 0);
  busy.value = true; cancelRequested.value = false; error.value = ''; status.value = '';
  task.value = applyProgress(null, { stage: 'validate', status: 'running', startedAt: Date.now(), message: '正在准备生成正文…' });
  try {
    await refreshAISettings(window.electronAPI);
    if (!previewPlan.value) throw new Error('请在设置中选择支持的模型并保存配置。');
    if (inputIssue.value) throw new Error(inputIssue.value);
    if (!consent.value) throw new Error('分析内容或服务地址已更新，请确认后重新勾选。');
    task.value = applyProgress(task.value, { plan: previewPlan.value });
    const value = await call('analyze', { filePath: record.value.path, duration: duration.value, videoUrl: videoUrl.value.trim() }); if (mounted) { assign(value); if (activePanel.value === 'analysis') openPanel('text'); if (task.value?.status !== 'complete') task.value = applyProgress(task.value, { stage: 'complete', status: 'complete', message: '视频正文已保存。', finishedAt: Date.now() }); emit('updated'); } }
  catch (e) { if (mounted) { recoverable.value = !!e.recoverable; if (task.value?.status !== 'cancelled') error.value = e.message; if (task.value?.status === 'running') task.value = applyProgress(task.value, { status: 'failed', message: '处理未完成，请查看下方错误。', finishedAt: Date.now() }); status.value = ''; } }
  finally { busy.value = false; consent.value = false; }
}
async function cancel() { cancelRequested.value = true; try { await call('cancel'); if (busy.value && task.value?.status === 'running') task.value = applyProgress(task.value, { message: '正在停止生成，请稍候…' }); } catch (e) { error.value = e.message; cancelRequested.value = false; } }
async function recover() { recovering.value = true; try { assign(await call('recover', { id: record.value.id })); error.value = ''; task.value = null; if (activePanel.value === 'analysis') openPanel('text'); status.value = '已从本地响应恢复正文，未调用模型。'; emit('updated'); } catch (e) { error.value = e.message; } finally { recovering.value = false; } }
const unsubscribe = window.electronAPI.onAIProgress(update => { if (!busy.value) return; if (typeof update === 'string') task.value = applyProgress(task.value, { message: update }); else task.value = applyProgress(task.value, update); });
onMounted(async () => { try { try { await refreshAISettings(window.electronAPI); settingsError.value = previewPlan.value ? '' : '请在设置中选择支持的模型并保存配置。'; } catch (e) { settingsError.value = e.message; } assign(await call('open', props.video.id ? { id: props.video.id } : { filePath: props.video.path }));
    if (originalSubtitle.value) openPanel('text');
    else if (!record.value.missing || recoverable.value) openPanel('analysis');
} catch (e) { error.value = e.message; } finally { loading.value = false; } });
onBeforeUnmount(() => { mounted = false; unsubscribe(); if (busy.value) window.electronAPI.ai('cancel'); });
</script>
<style scoped>

.notes-overlay { position: fixed; inset: 0; background: #00000080; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 24px; }
.notes-dialog {
  color: var(--ink); position: relative; background: var(--surface); border-radius: 14px; width: 1280px; max-width: 100%; height: 90vh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 24px 90px #0005; }
.video-title { margin-bottom: 10px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 400; line-height: 28px; color: var(--muted); } .notes-dialog > .close-button { position: absolute; top: 12px; right: 12px; z-index: 5; flex-shrink: 0; display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; background: transparent; color: var(--muted); font-size: 22px; line-height: 1; border-radius: 5px; } .notes-dialog > .close-button:hover { background: var(--subtle); color: var(--body-text); } .notes-dialog > .close-button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.workspace { display: grid; grid-template-columns: minmax(280px, 44%) minmax(0, 1fr); flex: 1; min-height: 0; }.player-pane { padding: 12px 24px 24px; }.player-pane { display: flex; flex-direction: column; min-height: 0; min-width: 0; overflow: hidden; background: var(--canvas); }.player-stage { flex: 0 0 auto; }.player-stage > video { display: block; width: 100%; max-height: 45vh; background: #111; border-radius: 8px; }.player-details { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }.player-pane p, small { color: var(--muted); line-height: 1.7; font-size: 13px; }.consent { padding: 18px; margin-top: 24px; background: var(--surface); border: 1px solid var(--field-border); border-radius: 10px; }.consent label { display: block; margin: 16px 0; font-size: 14px; }
button, select { padding: 8px 12px; border: 1px solid var(--field-border); border-radius: 6px; background: var(--subtle); color: var(--ink); cursor: pointer; }button:disabled { opacity: .45; cursor: default; }.toolbar { display: flex; flex-wrap: wrap; gap: 8px; }select { max-width: 100%; }.prose { white-space: pre-wrap; line-height: 1.85; }h2 { font-size: 24px; }h3 { margin-top: 30px; }h4 { margin: 10px 0; }article { border-bottom: 1px solid var(--line); padding: 14px 0; }.timestamp { background: transparent; color: var(--accent); border: 0; padding: 0; font-size: 13px; }.frame { display: block; padding: 0; border: 0; width: min(100%, 320px); }textarea { width: 100%; padding: 12px; line-height: 1.8; border: 1px solid #ccc; border-radius: 6px; font: inherit; }.error { color: var(--danger) !important; }.empty, .missing { padding: 32px 0; color: var(--muted); line-height: 1.8; }.missing button { display: block; margin-top: 12px; }
.report-pane { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; border-left: 1px solid var(--line); background: var(--surface); }
.panel-header { display: flex; align-items: center; flex-shrink: 0; gap: 24px; padding: 0 48px 0 26px; height: 54px; border-bottom: 1px solid var(--line); }
.panel-header button { display: flex; align-items: center; gap: 4px; height: 100%; border: 0; border-bottom: 2px solid transparent; border-radius: 0; padding: 0 2px; color: var(--muted); background: transparent; font-size: 14px; }
.panel-header button:hover { color: var(--accent); }
.panel-header strong { color: var(--ink); font-size: 15px; }
.panel-header button { font-size: 13px; padding-right: 14px; position: relative; }
.panel-header button::after { content: ''; position: absolute; right: -4px; height: 16px; width: 1px; background: var(--field-border); }
.video-header { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.video-header .video-title { flex: 1; margin: 0; color: var(--body-text); font-weight: 500; }
.analyze-link { display: inline-flex; align-items: center; gap: 5px; padding: 6px 10px; color: var(--accent); border: 1px solid var(--accent-border); background: var(--surface); font-size: 12px; border-radius: 8px; }
.analyze-link:hover, .analyze-link[aria-expanded=true] { background: var(--accent-soft); }
.ask-dock { display: flex; align-items: center; flex-shrink: 0; gap: 10px; margin: 12px 24px 18px; padding: 10px 14px; background: var(--surface); color: var(--accent); border: 1px solid var(--field-border); border-radius: 9px; font-size: 14px; }
.ask-dock:hover { background: var(--accent-soft); border-color: var(--accent-border); }
.ask-mark { display: grid; place-items: center; width: 28px; height: 28px; background: var(--accent); color: white; border-radius: 7px; }
.ask-hint { color: var(--muted); font-size: 12px; }
.ask-arrow { margin-left: auto; }
.report-content { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 0 24px 24px; }
.report-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-left: auto; }
.report-actions button { padding: 5px 7px; border: 0; background: transparent; font-size: 12px; color: var(--muted); }
.report-actions .video-edit { color: var(--accent); }
.report-actions button:hover:not(:disabled) { background: var(--accent-soft); color: var(--accent); }
.text-toolbar { position: sticky; top: 0; display: flex; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--line); background: white; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.subtitle-message, .notice { margin: 8px 0 0; color: #525252; font-size: 12px; }
.notice { margin: 8px 24px; max-height: 15vh; overflow: auto; overflow-wrap: anywhere; }
.subtitle-editor { margin-top: 10px; }
.subtitle-editor textarea { display: block; box-sizing: border-box; min-height: max(180px, 48vh); resize: vertical; color: var(--body-text); font-size: 14px; line-height: 1.85; }
.subtitle-editor textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.report-actions .subtitle-save { color: var(--surface); background: var(--accent); }
.report-actions .subtitle-save:hover:not(:disabled) { color: var(--surface); background: var(--accent-hover); }
.subtitle-text { margin: 18px auto; max-width: 38em; line-height: 2; color: var(--body-text); font-size: 15px; overflow-wrap: anywhere; }
.report-empty { min-height: 0; overflow-y: auto; padding: 48px 24px; max-width: 400px; }
.report-empty h2 { color: #525252; font-size: 20px; font-weight: 500; line-height: 1.6; margin: 14px 0; }
.report-empty p { font-size: 13px; color: var(--caption); line-height: 1.9; }
.report-loading { flex-shrink: 0; margin: 12px 24px; font-size: 13px; color: var(--caption); padding-right: 24px; }
.report-pane button:focus-visible, .report-pane select:focus-visible, .report-pane summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.ai-compose { padding-block: 20px; color: var(--muted); font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }
.analysis-intro h2 { display: flex; align-items: center; gap: 9px; color: var(--ink); font-size: 20px; line-height: 1.4; margin: 0 28px 5px 0; font-weight: 600; }
.analysis-intro svg { color: var(--accent); }
.analysis-intro p { margin: 0; }
.input-summary { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; font-size: 12px; margin-top: 14px; }
.model-name { color: var(--body-text); font-weight: 500; padding-right: 10px; border-right: 1px solid var(--field-border); line-height: 1.2; }
.ai-options { border: 0; }
.option-content .use-local { background: transparent; border: 0; color: var(--accent); padding: 6px 0; font-size: 12px; }
.ai-compose .input-issue { margin: 4px 0 8px; color: #92400e; font-size: 12px; }
.endpoint summary { cursor: pointer; color: var(--muted); }
.ai-options summary { padding: 6px 0; font-size: 12px; color: var(--muted); cursor: pointer; }
.optional, .option-state { margin-left: 8px; font-size: 11px; color: var(--caption); }
.option-state { color: var(--body-text); }
.option-content { padding: 4px 0 10px; }
.option-content input { box-sizing: border-box; width: 100%; min-width: 0; padding: 9px 10px; border: 1px solid var(--field-border); border-radius: 6px; background: var(--canvas); color: var(--body-text); font-size: 12px; }
.ai-compose .option-content p { margin: 8px 0 0; font-size: 12px; line-height: 1.7; }
.endpoint { overflow-wrap: anywhere; }
.ai-compose-footer { margin-top: 14px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px; }
.privacy-notice { flex: 1 1 100%; min-width: 0; padding: 12px 14px; border-radius: 10px; background: var(--canvas); font-size: 12px; line-height: 1.6; color: var(--muted); }
.privacy-notice strong { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--body-text); }
.privacy-notice .endpoint { float: right; max-width: 100%; text-align: right; }
.privacy-notice .endpoint[open] { float: none; text-align: left; }
.ai-compose .privacy-notice p { margin: 3px 0 0; }
.analysis-consent { flex: 1 1 190px; display: flex; align-items: flex-start; gap: 8px; color: var(--muted); font-size: 12px; line-height: 1.7; cursor: pointer; }
.analysis-consent input { margin: 4px 0 0; flex-shrink: 0; }
.analysis-actions { display: flex; flex: 0 0 auto; margin-left: auto; justify-content: flex-end; gap: 8px; }
.consent button, .video-missing .relink-recovery, .analysis-actions .generate-text { background: var(--accent); border-color: var(--accent); color: white; padding: 9px 20px; font-size: 13px; font-weight: 500; }
.consent button:hover:not(:disabled), .video-missing .relink-recovery:hover:not(:disabled), .analysis-actions .generate-text:hover:not(:disabled) { background: var(--accent-hover); }
.analysis-actions .cancel-analysis { background: var(--surface); color: var(--body-text); font-size: 13px; }
.ai-compose summary:focus-visible, .ai-compose input:focus-visible, .ai-compose button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
button.relink-button { display: inline-flex; align-items: center; gap: 5px; padding: 5px 7px; border: 0; background: transparent; color: var(--caption); font-size: 12px; line-height: 18px; }
button.relink-button:hover:not(:disabled) { color: var(--accent); background: var(--accent-soft); }
.relink-button:focus-visible, .relink-recovery:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.video-missing { padding: 24px; border: 1px dashed #ccc; border-radius: 8px; background: var(--surface); }
.video-missing strong { color: #525252; font-size: 14px; font-weight: 500; }
.video-missing p { margin: 8px 0 16px; }
.video-missing .relink-recovery { display: inline-flex; margin: 0; font-size: 13px; }
@media(max-width: 800px) {
  .video-header { padding-right: 34px; }
  .notes-overlay { padding: 8px; }
  .workspace { display: flex; flex-direction: column; overflow: hidden; }
  .player-pane { flex: 0 1 auto; max-height: 45%; padding: 12px 16px 16px; }
  .player-stage > video { max-height: 26vh; }
  .workspace-conversation .player-pane { max-height: 29%; }
  .workspace-conversation .player-stage > video { max-height: 15vh; }
  .report-pane { flex: 1; border-left: 0; border-top: 1px solid var(--line); }
  .panel-header { padding: 0 16px; height: 42px; }
  .ask-dock { margin: 6px 16px 12px; padding: 7px 10px; }
  .workspace-tabs button { padding: 5px 6px; }
  .ai-compose.report-content { padding-top: 16px; }
  .report-content { padding: 0 16px 16px; }
}
.analysis-actions .generate-text:disabled, .report-actions .subtitle-save:disabled, .consent button:disabled, .video-missing .relink-recovery:disabled { background: var(--line); border-color: transparent; color: var(--muted); opacity: 1; cursor: not-allowed; }
</style>
