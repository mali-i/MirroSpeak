<template>
  <div class="voice-controls" :class="{ 'voice-controls-active': active }">
    <button v-if="!active" type="button" class="voice-start" aria-label="开始实时语音"
      :title="disabled ? '请先结束当前操作' : !hasKey ? '请先配置百炼' : !hasContext ? '请先生成笔记或选用字幕' : '开始实时语音'"
      :disabled="disabled || !hasContext || !hasKey" @click="start">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4m4-7v10m4-13v16m4-13v10m4-7v4" /></svg>
    </button>
    <template v-else>
      <div class="voice-indicator" :class="{ listening: state === 'live' && !muted }" aria-hidden="true">
        <span></span><span></span><span></span><span></span><span></span>
      </div>
      <span class="voice-status" role="status">{{ muted ? '麦克风已静音' : status }}</span>
      <button type="button" class="voice-mute" aria-label="麦克风静音" :aria-pressed="muted"
        :title="muted ? '取消静音' : '静音'" :disabled="state !== 'live'" @click="toggleMute">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path v-if="muted" d="m3 3 18 18M9 9v3a3 3 0 0 0 5 2m1-5V5a3 3 0 0 0-5-2m-5 9a7 7 0 0 0 12 5m2-5v1m-7 6v3m-3 0h6" />
          <path v-else d="M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zm-4 7a7 7 0 1 0 14 0m-7 7v3m-3 0h6" />
        </svg>
      </button>
      <button ref="endButton" type="button" class="voice-end" aria-label="结束实时语音" title="结束实时语音"
        @click="stop()">结束</button>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { invokeAI } from '../ai/client.mjs';
import captureUrl from '../ai/realtime-capture.js?worker&url';

const props = defineProps({
  videoId: { type: String, required: true },
  reportId: String,
  hasSubtitle: Boolean,
  hasKey: Boolean,
  disabled: Boolean,
  getPosition: { type: Function, required: true },
});
const emit = defineEmits(['active-change', 'feedback', 'draft', 'turn']);
const bridge = window.electronAPI;
const hasContext = computed(() => props.hasSubtitle || !!props.reportId);
const state = ref('idle');
const active = computed(() => state.value !== 'idle');
const status = ref('');
const muted = ref(false);
const endButton = ref(null);
let session = null;
let lastSessionId = null;
watch(active, value => emit('active-change', value), { flush: 'sync' });

function toggleMute() {
  muted.value = !muted.value;
  session?.stream?.getAudioTracks().forEach(track => { track.enabled = !muted.value; });
}

function stopPlayback(task) {
  for (const source of task.playing) source.stop();
  task.playing.clear();
  task.nextAudioTime = 0;
}

function playAudio(task, encoded) {
  const audio = task.audio;
  const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
  if (!bytes.length || bytes.length % 2) return;
  const pcm = new DataView(bytes.buffer);
  const buffer = audio.createBuffer(1, bytes.length / 2, 24000);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index++) samples[index] = pcm.getInt16(index * 2, true) / 32768;
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.connect(audio.destination);
  source.onended = () => { task.playing.delete(source); source.disconnect(); };
  const startTime = task.nextAudioTime > audio.currentTime ? task.nextAudioTime : audio.currentTime + 0.04;
  source.start(startTime);
  task.playing.add(source);
  task.nextAudioTime = startTime + buffer.duration;
}

function stop(message = '') {
  const task = session;
  if (!task) return;
  session = null;
  state.value = 'idle';
  muted.value = false;
  if (message) emit('feedback', { message });
  task.stream?.getTracks().forEach(track => track.stop());
  if (task.processor) {
    task.processor.port.onmessage = null;
    task.processor.port.close();
    task.processor.disconnect();
  }
  task.input?.disconnect();
  stopPlayback(task);
  task.audio?.close().catch(() => {});
  if (task.connecting) invokeAI(bridge, 'video-voice-stop', { sessionId: task.id }).catch(() => {});
}

function fail(message) {
  stop();
  emit('feedback', { message, error: true });
}

async function start() {
  if (session || !hasContext.value || !props.hasKey || props.disabled) return;
  const task = { id: crypto.randomUUID(), playing: new Set(), nextAudioTime: 0 };
  session = task;
  lastSessionId = task.id;
  emit('feedback', null);
  state.value = 'starting';
  status.value = '正在准备麦克风…';
  nextTick(() => endButton.value?.focus());
  try {
    if (!bridge?.onVideoVoiceEvent || !bridge.sendVideoVoiceAudio) {
      throw new Error('请完全退出应用并重新打开，以加载实时语音接口。');
    }
    const position = props.getPosition();
    task.audio = new AudioContext();
    await task.audio.resume();
    if (session !== task) return;
    const microphone = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    if (session !== task) { microphone.getTracks().forEach(track => track.stop()); return; }
    task.stream = microphone;
    for (const track of microphone.getAudioTracks()) {
      track.onended = () => { if (session === task) fail('麦克风已断开，请检查设备后重试。'); };
    }
    await task.audio.audioWorklet.addModule(captureUrl);
    if (session !== task) return;
    task.input = task.audio.createMediaStreamSource(microphone);
    task.processor = new AudioWorkletNode(task.audio, 'realtime-capture', { channelCount: 1 });
    task.processor.onprocessorerror = () => { if (session === task) fail('麦克风音频处理失败，请重试。'); };
    task.processor.port.onmessage = ({ data }) => {
      if (session === task && state.value === 'live' && !muted.value) bridge.sendVideoVoiceAudio(task.id, data);
    };
    task.input.connect(task.processor);
    task.processor.connect(task.audio.destination);
    status.value = '正在连接百炼…';
    task.connecting = true;
    await invokeAI(bridge, 'video-voice-start', {
      sessionId: task.id, videoId: props.videoId, reportId: props.reportId, position, includeSubtitle: props.hasSubtitle,
    });
  } catch (cause) {
    if (session === task) fail(cause.name === 'NotAllowedError' ? '无法访问麦克风，请检查系统的麦克风权限。' : cause.message);
  }
}

const unsubscribe = bridge?.onVideoVoiceEvent?.(({ sessionId, event, draft, turn, error: serviceError }) => {
  if (turn && sessionId === lastSessionId) {
    emit('turn', turn);
    return;
  }
  const task = session;
  if (task?.id !== sessionId) return;
  if (serviceError) { fail(serviceError); return; }
  if (draft) { emit('draft', draft); return; }
  switch (event.type) {
    case 'session.updated':
      state.value = 'live';
      status.value = '正在聆听';
      break;
    case 'input_audio_buffer.speech_started':
      task.interrupted = true;
      stopPlayback(task);
      break;
    case 'response.created':
      task.interrupted = false;
      task.responseId = event.response?.id;
      status.value = '千问正在回应';
      break;
    case 'response.done':
      if (event.response?.status === 'failed') fail('百炼未能完成语音回复，请重新开始对话。');
      else status.value = '正在聆听';
      break;
    case 'response.audio.delta':
      if (!task.interrupted && event.delta && (!event.response_id || event.response_id === task.responseId)) {
        playAudio(task, event.delta);
      }
      break;
  }
});

defineExpose({ stop });
onBeforeUnmount(() => { unsubscribe?.(); stop(); });
</script>

<style scoped>
.voice-controls { display: flex; align-items: center; gap: 8px; }
.voice-controls-active { flex: 1; min-width: 0; flex-wrap: wrap; padding: 3px; }
.voice-controls button { display: grid; place-items: center; flex-shrink: 0; height: 34px; padding: 0; border: 0; border-radius: 999px; }
.voice-controls .voice-start { color: var(--accent); background: var(--accent-soft); }
.voice-start, .voice-mute { width: 34px; background: var(--chat-tint); }
.voice-controls .voice-start:hover:not(:disabled) { background: var(--accent-border); }
 .voice-mute:hover:not(:disabled) { background: var(--field-border); }
.voice-mute[aria-pressed=true] { background: var(--field-border); }
.voice-controls .voice-end { padding-inline: 13px; background: var(--danger-soft); color: var(--danger-hover); }
.voice-controls .voice-end:hover { background: var(--danger-border); }
.voice-controls svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.voice-status { flex: 1 1 85px; font-size: 12px; color: var(--chat-muted); }
.voice-indicator { display: flex; align-items: center; gap: 3px; height: 26px; padding-inline: 6px; color: var(--caption); }
.voice-indicator.listening { color: var(--chat-accent); }
.voice-indicator span { width: 2px; height: 8px; border-radius: 2px; background: currentColor; }
.voice-indicator span:nth-child(even) { height: 14px; }
.voice-indicator span:nth-child(3) { height: 20px; }
@media (prefers-reduced-motion: no-preference) {
  .voice-indicator.listening span { animation: voice-listening .9s ease-in-out infinite alternate; }
  .voice-indicator.listening span:nth-child(even) { animation-delay: -.6s; }
  .voice-indicator.listening span:nth-child(3) { animation-delay: -.3s; }
  @keyframes voice-listening { from { transform: scaleY(.65); } to { transform: scaleY(1); } }
}
</style>
