<template>
  <section class="voice-panel" aria-label="视频实时语音">
    <div class="voice-toolbar">
      <div class="voice-description">
        <h2>实时语音</h2>
        <p v-if="hasContext">参考当前视频的{{ contextLabel }}。开始后将麦克风音频和上述素材发送至百炼，可能产生费用。</p>
        <p v-else>先生成当前视频的笔记或原字幕，千问才能围绕视频内容与你对话。</p>
        <p v-if="!hasKey">请先在设置中保存百炼的 API Key。</p>
      </div>
      <button v-if="state === 'idle'" type="button" :disabled="!hasContext || !hasKey"
        @click="start">开始对话</button>
      <button v-else type="button" @click="stop()">结束对话</button>
      <button v-if="!hasContext && canPrepare" class="prepare" type="button" @click="emit('prepare')">去生成笔记</button>
    </div>
    <p v-if="error" class="voice-status voice-error" role="alert">{{ error }}</p>
    <p v-else-if="status" class="voice-status" role="status">{{ status }}</p>
    <div v-if="messages.length" ref="transcript" class="voice-transcript" aria-label="语音对话转写" tabindex="0">
      <p v-for="message in messages" :key="message.id" :class="['voice-message', message.role]">
        <strong>{{ message.role === 'user' ? '你' : '千问' }}</strong>
        <span>{{ message.text }}</span>
      </p>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { invokeAI } from '../ai/client.mjs';
import captureUrl from '../ai/realtime-capture.js?worker&url';

const props = defineProps({
  videoId: { type: String, required: true },
  reportId: String,
  hasSubtitle: Boolean,
  hasKey: Boolean,
  canPrepare: Boolean,
  getPosition: { type: Function, required: true },
});
const emit = defineEmits(['prepare']);
const bridge = window.electronAPI;
const hasContext = computed(() => props.hasSubtitle || !!props.reportId);
const contextLabel = computed(() => props.hasSubtitle
  ? (props.reportId ? '原字幕和所选版本的视频笔记' : '原字幕')
  : '所选版本的视频笔记');
const state = ref('idle');
const status = ref('');
const error = ref('');
const messages = ref([]);
const transcript = ref(null);
let session = null;

function upsertMessage(id, role, text, append = false) {
  if (!id || typeof text !== 'string' || !text) return;
  const list = transcript.value;
  const follow = !list || list.scrollHeight - list.scrollTop - list.clientHeight < 48;
  const existing = messages.value.find(message => message.id === id && message.role === role);
  if (existing) existing.text = append ? existing.text + text : text;
  else messages.value.push({ id, role, text });
  if (follow) nextTick(() => { if (transcript.value) transcript.value.scrollTop = transcript.value.scrollHeight; });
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

function stop(message = '对话已结束。') {
  const task = session;
  if (!task) return;
  session = null;
  state.value = 'idle';
  status.value = message;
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
  stop('');
  error.value = message;
}

async function start() {
  if (session || !hasContext.value || !props.hasKey) return;
  const task = { id: crypto.randomUUID(), playing: new Set(), nextAudioTime: 0 };
  session = task;
  messages.value = [];
  error.value = '';
  state.value = 'starting';
  status.value = '正在准备麦克风…';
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
      if (session === task && state.value === 'live') bridge.sendVideoVoiceAudio(task.id, data);
    };
    task.input.connect(task.processor);
    task.processor.connect(task.audio.destination);
    status.value = '正在连接百炼…';
    task.connecting = true;
    await invokeAI(bridge, 'video-voice-start', {
      sessionId: task.id, videoId: props.videoId, reportId: props.reportId, position,
    });
  } catch (cause) {
    if (session === task) fail(cause.name === 'NotAllowedError' ? '无法访问麦克风，请检查系统的麦克风权限。' : cause.message);
  }
}

const unsubscribe = bridge?.onVideoVoiceEvent?.(({ sessionId, event, error: serviceError }) => {
  const task = session;
  if (task?.id !== sessionId) return;
  if (serviceError) { fail(serviceError); return; }
  switch (event.type) {
    case 'session.updated':
      state.value = 'live';
      status.value = '已连接，直接说话即可。';
      break;
    case 'input_audio_buffer.speech_started':
      task.interrupted = true;
      stopPlayback(task);
      break;
    case 'response.created':
      task.interrupted = false;
      break;
    case 'conversation.item.input_audio_transcription.completed':
      upsertMessage(event.item_id, 'user', event.transcript);
      break;
    case 'response.audio_transcript.delta':
      if (!task.interrupted) upsertMessage(event.item_id, 'assistant', event.delta, true);
      break;
    case 'response.audio_transcript.done':
      if (!task.interrupted) upsertMessage(event.item_id, 'assistant', event.transcript);
      break;
    case 'response.done':
      if (event.response?.status === 'failed') fail('百炼未能完成语音回复，请重新开始对话。');
      break;
    case 'response.audio.delta':
      if (!task.interrupted && event.delta) playAudio(task, event.delta);
      break;
  }
});

defineExpose({ stop });
onBeforeUnmount(() => { unsubscribe?.(); stop(); });
</script>

<style scoped>
.voice-panel { display: flex; flex: 1; flex-direction: column; min-height: 0; color: #334155; }
.voice-toolbar { display: flex; align-items: flex-start; flex-wrap: wrap; gap: 12px 16px; padding: 18px 24px; border-bottom: 1px solid #edf0ee; }
.voice-description { flex: 1 1 220px; }
h2 { margin: 0 0 6px; font-size: 18px; color: #243b30; font-weight: 600; }
.voice-description p { margin: 4px 0; font-size: 13px; line-height: 1.65; color: #64748b; }
button { padding: 7px 12px; border: 1px solid #d4dfda; border-radius: 6px; background: #edf5ef; color: #24583f; cursor: pointer; font-size: 13px; }
button:disabled { opacity: .45; cursor: default; }
.prepare { background: #fff; }
.voice-status { margin: 10px 24px 4px; font-size: 13px; color: #456454; }
.voice-error { color: #b42318; }
.voice-transcript { min-height: 0; overflow-y: auto; padding: 12px 24px 24px; }
.voice-message { display: grid; gap: 3px; margin: 0; padding: 10px 0; border-bottom: 1px solid #edf0ee; font-size: 14px; line-height: 1.65; overflow-wrap: anywhere; }
.voice-message strong { color: #24583f; font-size: 12px; }
.voice-message.user strong { color: #475569; }
.voice-message span { white-space: pre-wrap; }
</style>
