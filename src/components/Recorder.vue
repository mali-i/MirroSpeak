<template>
  <div class="recorder">
    <div class="recorder-info">
      <div class="recorder-heading">
        <span class="recorder-title">New Recording</span>
        <span class="recorder-path">{{ saveDirectory }}</span>
      </div>
      <label class="ratio-picker">
        <span class="ratio-icon" aria-hidden="true" :style="{ width: Math.min(16, 16 * frame.aspect) + 'px', aspectRatio: frame.aspect }"></span>
        <select v-model="ratio" aria-label="录制比例" :disabled="isRecording" @change="changeRatio">
          <option v-for="value in ratios" :key="value" :value="value">{{ value === 'original' ? '原始比例' : value }}</option>
        </select>
      </label>
      <button
        type="button"
        class="btn-outline-toggle"
        :title="isOutlineOpen ? '关闭脚本大纲' : '打开脚本大纲'"
        :aria-label="isOutlineOpen ? '关闭脚本大纲' : '打开脚本大纲'"
        :aria-expanded="isOutlineOpen"
        @click="isOutlineOpen = !isOutlineOpen"
      >
        <span class="outline-icon" aria-hidden="true">
          <i></i>
          <i></i>
          <i></i>
        </span>
      </button>
    </div>
    <div class="recorder-stage">
      <div class="main-layout">
        <div class="video-container" :style="{ '--aspect': frame.aspect }">
          <video ref="videoPreview" autoplay muted playsinline
            :style="{ objectPosition: position * 100 + '% ' + position * 100 + '%' }"
            :class="{ movable: canPan, dragging: drag }"
            @resize="updateSize" @loadeddata="updateSize"
            @pointerdown="startPan" @pointermove="pan" @lostpointercapture="drag = null" />
          <div v-if="canPan && !statusMessage" class="framing">
            <span v-if="position === 0.5">拖动画面调整取景</span>
            <button v-else type="button" @click="position = 0.5">恢复居中</button>
          </div>
          <div v-if="isRecording" class="recording-indicator">● Recording</div>
          <div v-if="statusMessage" class="status-message" :class="statusType">{{ statusMessage }}</div>
        </div>
        <OutlinePanel
          v-if="isOutlineOpen"
          class="outline-overlay"
          :disabled="isRecording"
        />
      </div>

      <div class="controls">
        <button 
          v-if="!isRecording" 
          @click="startRecording" 
          :disabled="!stream || !sourceWidth || !sourceHeight"
          class="btn-start"
        >
          <span class="btn-icon">●</span>
          Start Recording
        </button>
        <button 
          v-else 
          @click="stopRecording"
          :disabled="isSaving"
          class="btn-stop"
        >
          <span class="btn-icon">■</span>
          Stop Recording
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onUnmounted, onActivated, onDeactivated, computed } from 'vue';
import { ratios, recordingFrame, captureFrame } from '../recording-frame.mjs';
import dayjs from 'dayjs';
import OutlinePanel from './OutlinePanel.vue';

const props = defineProps({
  saveDirectory: String,
});

const emit = defineEmits(['video-saved']);

const videoPreview = ref(null);
const stream = ref(null);
const mediaRecorder = ref(null);
const isRecording = ref(false);
const savedRatio = localStorage.getItem('recordingRatio');
const ratio = ref(ratios.includes(savedRatio) ? savedRatio : '16:9');
const position = ref(0.5);
const sourceWidth = ref(0), sourceHeight = ref(0);
const frame = computed(() => recordingFrame(sourceWidth.value, sourceHeight.value, ratio.value, position.value));
const canPan = computed(() => !!frame.value.cropWidth && !isRecording.value);
const drag = ref(null);

function updateSize() {
  const video = videoPreview.value;
  if (!video?.srcObject || video.readyState < 2) return;
  sourceWidth.value = video.videoWidth;
  sourceHeight.value = video.videoHeight;
}
function changeRatio() {
  if (statusType.value === 'success') statusMessage.value = '';
  position.value = 0.5;
  localStorage.setItem('recordingRatio', ratio.value);
}
function startPan(event) {
  if (!canPan.value || !event.isPrimary || event.button !== 0) return;
  const { width, height } = event.currentTarget.getBoundingClientRect();
  const scale = Math.max(width / sourceWidth.value, height / sourceHeight.value);
  const horizontal = frame.value.cropWidth < sourceWidth.value;
  const overflow = horizontal ? sourceWidth.value * scale - width : sourceHeight.value * scale - height;
  if (overflow < 1) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  drag.value = { id: event.pointerId, horizontal, overflow, position: position.value,
    origin: horizontal ? event.clientX : event.clientY };
}
function pan(event) {
  const start = drag.value;
  if (!canPan.value || start?.id !== event.pointerId) return;
  const delta = (start.horizontal ? event.clientX : event.clientY) - start.origin;
  position.value = Math.min(1, Math.max(0, start.position - delta / start.overflow));
}
const isSaving = ref(false);
const statusMessage = ref('');
const statusType = ref('info');
const isOutlineOpen = ref(false);
let statusTimer;
let cameraRequest = 0;

// Devices
const selectedVideoDeviceId = ref('');
const selectedAudioDeviceId = ref('');

const showStatus = (message, type = 'info', duration = 3000) => {
  clearTimeout(statusTimer);
  statusMessage.value = message;
  statusType.value = type;
  if (duration > 0) {
    statusTimer = setTimeout(() => {
      statusMessage.value = '';
    }, duration);
  }
};

const startCamera = async () => {
  const request = ++cameraRequest;
  try {
    // Load settings from localStorage
    selectedVideoDeviceId.value = localStorage.getItem('selectedVideoDeviceId') || '';
    selectedAudioDeviceId.value = localStorage.getItem('selectedAudioDeviceId') || '';

    const constraints = {
      video: {
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        ...(selectedVideoDeviceId.value && { deviceId: { exact: selectedVideoDeviceId.value } }),
      },
      audio: selectedAudioDeviceId.value ? { deviceId: { exact: selectedAudioDeviceId.value } } : true
    };

    const nextStream = await navigator.mediaDevices.getUserMedia(constraints);
    if (request !== cameraRequest) {
      nextStream.getTracks().forEach(track => track.stop());
      return;
    }
    stream.value = nextStream;
    nextStream.getVideoTracks()[0].addEventListener('ended', () => {
      if (request !== cameraRequest) return;
      stopCamera();
      showStatus('摄像头已断开', 'error');
    }, { once: true });
    if (videoPreview.value) {
      videoPreview.value.srcObject = stream.value;
    }
  } catch (err) {
    if (request !== cameraRequest) return;
    console.error("Error accessing camera:", err);
    showStatus('Failed to access camera/microphone', 'error');
  }
};

const startRecording = () => {
  if (!stream.value?.active) return;
  if (!props.saveDirectory) {
      alert("Please select a storage directory first.");
      return;
  }

  const chunks = [];
  const directory = props.saveDirectory;
  
  // Try to use MP4 format, fallback to WebM if not supported
  let mimeType = 'video/webm;codecs=vp9';
  let fileExtension = 'webm';
  
  if (MediaRecorder.isTypeSupported('video/mp4')) {
    mimeType = 'video/mp4';
    fileExtension = 'mp4';
  } else if (MediaRecorder.isTypeSupported('video/mp4;codecs=avc1')) {
    mimeType = 'video/mp4;codecs=avc1';
    fileExtension = 'mp4';
  } else if (MediaRecorder.isTypeSupported('video/webm;codecs=h264')) {
    // Some systems support H.264 in WebM container
    mimeType = 'video/webm;codecs=h264';
    fileExtension = 'webm';
  }
  
  let capture;
  try {
    capture = captureFrame(videoPreview.value, frame.value);
    mediaRecorder.value = new MediaRecorder(capture.stream, { mimeType });
  } catch (error) {
    capture?.release();
    showStatus(error.message, 'error');
    return;
  }

  mediaRecorder.value.ondataavailable = event => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  mediaRecorder.value.onstop = async () => {
    capture.release();
    isSaving.value = true;
    try {
      if (!chunks.length) throw new Error('No data recorded');
      const blob = new Blob(chunks, { type: mimeType });
      const buffer = await blob.arrayBuffer();
      const filename = `${dayjs().format('YYYY-MM-DD_HH-mm-ss')}.${fileExtension}`;
      
      const result = await window.electronAPI.saveVideo({
        buffer,
        filename,
        directory,
      });
      
      if (result.success) {
        showStatus('Video saved successfully!', 'success', 3000);
        emit('video-saved');
      } else {
        showStatus(`Failed to save video: ${result.error}`, 'error', 5000);
      }
    } catch (error) {
      showStatus(`Failed to save video: ${error.message}`, 'error', 5000);
    } finally {
      mediaRecorder.value = null;
      isRecording.value = false;
      isSaving.value = false;
    }
  };

  try {
    mediaRecorder.value.start();
  } catch (error) {
    capture.release();
    mediaRecorder.value = null;
    showStatus(error.message, 'error');
    return;
  }
  drag.value = null;
  isRecording.value = true;
  showStatus('Recording started! 🎬', 'success', 2000);
};

const stopRecording = () => {
  if (mediaRecorder.value?.state === 'recording') {
    isSaving.value = true;
    showStatus('Processing video...', 'info', 0);
    mediaRecorder.value.stop();
  }
};

const stopCamera = () => {
  cameraRequest++;
  stopRecording();
  drag.value = null;
  sourceWidth.value = sourceHeight.value = 0;
  position.value = 0.5;
  stream.value?.getTracks().forEach(track => track.stop());
  stream.value = null;
  if (videoPreview.value) videoPreview.value.srcObject = null;
};

onActivated(startCamera);

onDeactivated(() => {
  // Stop camera when switching away to save resources
  stopCamera();
});

onUnmounted(() => {
  clearTimeout(statusTimer);
  stopCamera();
});
</script>

<style scoped>
.recorder {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1.5rem;
  width: 100%;
  min-height: 100%;
  max-width: 1180px;
  margin: 0 auto;
}

.recorder-stage {
  flex: 1;
  width: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 1.5rem;
}

.recorder-info {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  justify-content: space-between;
}

.recorder-heading {
  display: flex;
  align-items: baseline;
  gap: 12px;
  min-width: 0;
}

.recorder-title {
  flex-shrink: 0;
  font-size: 1.25rem;
  font-weight: 700;
  color: var(--ink);
}

.recorder-path {
  font-size: 0.85rem;
  color: var(--muted);
  font-family: monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.btn-outline-toggle {
  width: 28px;
  height: 28px;
  padding: 0;
  flex: 0 0 28px;
  border: none;
  border-radius: 5px;
  background: transparent;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.2s ease, border-color 0.2s ease;
}

.outline-icon {
  width: 15px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.outline-icon i {
  position: relative;
  display: block;
  height: 2px;
  margin-left: 5px;
  border-radius: 999px;
  background: var(--muted);
}

.outline-icon i::before {
  content: '';
  position: absolute;
  top: 0;
  left: -5px;
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: var(--muted);
}

.btn-outline-toggle[aria-expanded="true"] .outline-icon i,
.btn-outline-toggle[aria-expanded="true"] .outline-icon i::before { background: var(--accent); }

.btn-outline-toggle:hover,
.btn-outline-toggle[aria-expanded="true"] {
  background: var(--accent-soft);
}

.main-layout {
  position: relative;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 20px;
  width: 100%;
  justify-content: center;
  flex-wrap: nowrap;
}

.ratio-picker {
  margin-left: auto;
  position: relative;
  display: grid;
  align-items: center;
  flex-shrink: 0;
}
.ratio-picker select {
  appearance: none;
  background: var(--surface);
  border: 1px solid var(--field-border);
  border-radius: 7px;
  color: var(--body-text);
  padding: 6px 24px 6px 32px;
  font-size: 13px;
  cursor: pointer;
}
.ratio-picker select:hover:not(:disabled) { border-color: var(--accent); }
.ratio-picker select:disabled { cursor: default; opacity: .6; }
.ratio-picker::after {
  content: '';
  position: absolute;
  right: 11px;
  height: 5px;
  width: 5px;
  border: solid var(--muted);
  border-width: 0 1px 1px 0;
  transform: translateY(-2px) rotate(45deg);
  pointer-events: none;
}
.ratio-icon {
  position: absolute;
  left: 16px;
  transform: translateX(-50%);
  max-height: 16px;
  border: 1.5px solid var(--accent);
  border-radius: 2px;
  pointer-events: none;
}
.video-container {
  position: relative;
  width: min(100%, 760px, calc(max(200px, 100vh - 210px) * var(--aspect)));
  aspect-ratio: var(--aspect);
  background: #000;
  border-radius: 8px;
  overflow: hidden;
}
.movable { cursor: grab; touch-action: none; }
.dragging { cursor: grabbing; }
.framing {
  position: absolute;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  white-space: nowrap;
  color: white;
  background: #0009;
  border-radius: 6px;
  font-size: 12px;
  pointer-events: none;
}
.framing span, .framing button { display: block; padding: 6px 10px; }
.framing button { color: inherit; background: transparent; border: 0; font: inherit; cursor: pointer; pointer-events: auto; }

.outline-overlay {
  position: fixed;
  top: 82px;
  right: 0;
  z-index: 20;
  width: min(340px, calc(100vw - 16px));
  height: min(640px, calc(100vh - 112px));
  max-height: calc(100vh - 112px);
  flex-basis: auto;
  border-right: none;
  border-radius: 8px 0 0 8px;
  box-shadow: -8px 0 24px rgba(0, 0, 0, 0.12);
  animation: outlineSlideIn 0.2s ease-out;
}

@keyframes outlineSlideIn {
  from {
    opacity: 0;
    transform: translateX(18px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}

video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.recording-indicator {
  position: absolute;
  top: 10px;
  right: 10px;
  color: white;
  background: var(--danger);
  padding: 5px 10px;
  border-radius: 4px;
  font-weight: bold;
  animation: blink 1s infinite;
}

@keyframes blink {
  50% { opacity: 0.5; }
}

.status-message {
  position: absolute;
  pointer-events: none;
  bottom: 10px;
  left: 50%;
  transform: translateX(-50%);
  padding: 10px 20px;
  border-radius: 6px;
  font-weight: 600;
  font-size: 14px;
  animation: slideUp 0.3s ease;
  max-width: 90%;
  text-align: center;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.2);
}

.status-message.info {
  background: var(--accent);
  color: white;
}

.status-message.success {
  background: var(--accent-hover);
  color: white;
}

.status-message.error {
  background: var(--danger);
  color: white;
}

@keyframes slideUp {
  from {
    opacity: 0;
    transform: translateX(-50%) translateY(10px);
  }
  to {
    opacity: 1;
    transform: translateX(-50%) translateY(0);
  }
}
.controls {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 15px;
}

.controls button {
  padding: 12px 24px;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  color: white;
  border: none;
  border-radius: 8px;
  transition: all 0.3s ease;
  display: flex;
  align-items: center;
  gap: 8px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.btn-start { background: var(--accent); }
.btn-start:hover:not(:disabled) { background: var(--accent-hover); }
.btn-stop { background: var(--danger); }
.btn-stop:hover { background: var(--danger-hover); }

.controls button:disabled {
  background: var(--line);
  color: var(--muted);
  box-shadow: none;
  cursor: not-allowed;
}

.btn-icon {
  font-size: 18px;
}

@media (max-width: 768px) {
    .video-container { width: min(100%, calc(max(200px, 100vh - 330px) * var(--aspect))); }
}

@media (max-width: 600px) {
    .outline-overlay {
        top: 70px;
        bottom: 80px;
        height: auto;
        max-height: none;
    }

    .main-layout {
        flex-direction: column;
    }


    .recorder-path { display: none; }
    .recorder-title { font-size: 15px; }
    .recorder-info { gap: 6px; flex-wrap: wrap; }

    .controls {
        display: flex;
        flex-direction: column;
        width: 100%;
        gap: 10px;
    }
    
    .controls button {
        width: 100%;
    }
}
</style>
