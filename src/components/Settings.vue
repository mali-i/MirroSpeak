<template>
  <div class="settings-page">
    <section class="settings-section" aria-labelledby="recording-files">
      <h2 id="recording-files">录制文件</h2>
      <div class="setting-row">
        <span>保存位置</span>
        <div class="path-row">
          <span>{{ saveDirectory || '尚未选择文件夹' }}</span>
          <button type="button" class="text-action" @click="selectDirectory">更改文件夹</button>
        </div>
      </div>
      <div class="setting-row">
        <label for="filename-prefix">文件名前缀</label>
        <div>
          <input id="filename-prefix" v-model="defaultFilenamePrefix" @input="saveSettings"
            placeholder="video" aria-describedby="filename-example" />
          <p id="filename-example">示例：{{ defaultFilenamePrefix.trim() || 'video' }}_{{ exampleTime }}.mp4</p>
        </div>
      </div>
    </section>

    <AISettings />

    <section class="settings-section" aria-labelledby="devices-title">
      <header>
        <h2 id="devices-title">录制设备</h2>
        <button class="text-action btn-refresh" :disabled="isRefreshingDevices" @click="getDevices">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-14-4M4 13a8 8 0 0 0 14 4"/>
          </svg>
          {{ isRefreshingDevices ? '正在刷新…' : '刷新设备' }}
        </button>
      </header>
      <p v-if="statusMessage" role="status" :class="{ error: statusType === 'error' }">{{ statusMessage }}</p>
      <div class="setting-row">
        <label for="camera">摄像头</label>
        <select id="camera" v-model="selectedVideoDeviceId" @change="saveSettings">
          <option v-if="!videoDevices.length" disabled value="">未找到摄像头</option>
          <option v-for="(device, index) in videoDevices" :key="device.deviceId" :value="device.deviceId">
            {{ device.label || `摄像头 ${index + 1}` }}
          </option>
        </select>
      </div>
      <div class="setting-row">
        <label for="microphone">麦克风</label>
        <select id="microphone" v-model="selectedAudioDeviceId" @change="saveSettings">
          <option v-if="!audioDevices.length" disabled value="">未找到麦克风</option>
          <option v-for="(device, index) in audioDevices" :key="device.deviceId" :value="device.deviceId">
            {{ device.label || `麦克风 ${index + 1}` }}
          </option>
        </select>
      </div>
      <div class="setting-row">
        <span>画面预览</span>
        <video ref="videoPreview" aria-label="摄像头预览" autoplay muted playsinline></video>
      </div>
    </section>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch } from 'vue';
import dayjs from 'dayjs';
import AISettings from './AISettings.vue';

const props = defineProps({
  saveDirectory: String
});

const emit = defineEmits(['update:saveDirectoryAccess']);

const videoDevices = ref([]);
const audioDevices = ref([]);
const selectedVideoDeviceId = ref('');
const selectedAudioDeviceId = ref('');
const exampleTime = dayjs().format('YYYY-MM-DD_HH-mm-ss');
const defaultFilenamePrefix = ref('video');
const isRefreshingDevices = ref(false);
const videoPreview = ref(null);
const stream = ref(null);
const statusMessage = ref('');
const statusType = ref('');

const selectDirectory = async () => {
  const directoryAccess = await window.electronAPI.selectDirectory();
  if (directoryAccess?.path) {
    emit('update:saveDirectoryAccess', directoryAccess);
    await window.electronAPI.setConfig('saveDirectoryAccess', directoryAccess);
    await window.electronAPI.setConfig('saveDirectory', directoryAccess.path);
    }
};

const showStatus = (message, type = 'info', duration = 3000) => {
  statusMessage.value = message;
  statusType.value = type;
  if (duration > 0) {
    setTimeout(() => {
      statusMessage.value = '';
    }, duration);
  }
};

const getDevices = async () => {
  isRefreshingDevices.value = true;
  try {
    // Request permission first to get device labels
    let tempStream = null;
    if (!stream.value) {
      try {
        tempStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      } catch (e) {
        console.warn("Could not get temp stream for permissions:", e);
      }
    }
    
    const devices = await navigator.mediaDevices.enumerateDevices();
    
    if (tempStream) {
      tempStream.getTracks().forEach(track => track.stop());
    }
    
    // Filter out 'default' devices to avoid duplicates (e.g. "Default - Microphone" vs "Microphone")
    const allVideo = devices.filter(device => device.kind === 'videoinput');
    const allAudio = devices.filter(device => device.kind === 'audioinput');
    
    videoDevices.value = allVideo.filter(d => d.deviceId !== 'default');
    if (videoDevices.value.length === 0) videoDevices.value = allVideo;

    audioDevices.value = allAudio.filter(d => d.deviceId !== 'default');
    if (audioDevices.value.length === 0) audioDevices.value = allAudio;
    
    // Load saved settings or set defaults
    const savedVideo = localStorage.getItem('selectedVideoDeviceId');
    const savedAudio = localStorage.getItem('selectedAudioDeviceId');
    
    if (savedVideo && videoDevices.value.find(d => d.deviceId === savedVideo)) {
      selectedVideoDeviceId.value = savedVideo;
    } else if (!selectedVideoDeviceId.value && videoDevices.value.length > 0) {
      selectedVideoDeviceId.value = videoDevices.value[0].deviceId;
    }
    
    if (savedAudio && audioDevices.value.find(d => d.deviceId === savedAudio)) {
      selectedAudioDeviceId.value = savedAudio;
    } else if (!selectedAudioDeviceId.value && audioDevices.value.length > 0) {
      selectedAudioDeviceId.value = audioDevices.value[0].deviceId;
    }
    
    // Load filename prefix
    const savedPrefix = await window.electronAPI.getConfig('defaultFilenamePrefix');
    if (savedPrefix) {
      defaultFilenamePrefix.value = savedPrefix;
    }
    
    saveSettings();
    showStatus(`已找到 ${videoDevices.value.length} 个摄像头和 ${audioDevices.value.length} 个麦克风`, 'success');
  } catch (err) {
    console.error("Error getting devices:", err);
    showStatus('刷新设备失败：' + err.message, 'error');
  } finally {
    isRefreshingDevices.value = false;
  }
};

const startCamera = async () => {
  try {
    if (stream.value) {
      stream.value.getTracks().forEach(track => track.stop());
    }

    const constraints = {
      video: selectedVideoDeviceId.value ? { deviceId: { exact: selectedVideoDeviceId.value } } : true,
      audio: selectedAudioDeviceId.value ? { deviceId: { exact: selectedAudioDeviceId.value } } : true
    };

    stream.value = await navigator.mediaDevices.getUserMedia(constraints);
    if (videoPreview.value) {
      videoPreview.value.srcObject = stream.value;
    }
  } catch (err) {
    console.error("Error accessing camera:", err);
  }
};

const saveSettings = () => {
  if (selectedVideoDeviceId.value) {
    localStorage.setItem('selectedVideoDeviceId', selectedVideoDeviceId.value);
  }
  if (selectedAudioDeviceId.value) {
    localStorage.setItem('selectedAudioDeviceId', selectedAudioDeviceId.value);
  }
  if (defaultFilenamePrefix.value) {
    window.electronAPI.setConfig('defaultFilenamePrefix', defaultFilenamePrefix.value);
  }
};

watch(selectedVideoDeviceId, () => {
  startCamera();
  saveSettings();
});

onMounted(async () => {
  // Start camera first to get permissions and show preview
  // This avoids double permission requests in getDevices
  await startCamera();
  await getDevices();
  navigator.mediaDevices.addEventListener('devicechange', getDevices);
});

onUnmounted(() => {
  navigator.mediaDevices.removeEventListener('devicechange', getDevices);
  if (stream.value) {
    stream.value.getTracks().forEach(track => track.stop());
  }
});
</script>

<style scoped>
.settings-page {
  container-type: inline-size;
  max-width: 760px;
  margin: 0 auto;
  color: var(--ink);
  font-size: 14px;
  line-height: 1.5;
}

.settings-section { padding-bottom: 26px; }
.settings-section + .settings-section { padding-top: 26px; border-top: 1px solid var(--line); }

.settings-page :deep(header) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.settings-page :deep(h2) { margin: 0; font-size: 16px; font-weight: 600; }
.settings-page :deep(p) {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.settings-page :deep(.error), .settings-page :deep([role="alert"]) { color: var(--danger); }
.settings-page :deep(.setting-row) {
  display: grid;
  grid-template-columns: minmax(132px, 25%) minmax(0, 1fr);
  align-items: start;
  gap: 16px;
  margin-top: 16px;
}
.settings-page :deep(.setting-row > :first-child) {
  line-height: 34px;
  color: var(--body-text);
}
.settings-page :deep(input), .settings-page :deep(select) {
  width: 100%;
  min-width: 0;
  height: 34px;
  padding: 0 10px;
  background: var(--surface);
  border: 1px solid var(--field-border);
  border-radius: 6px;
  color: var(--ink);
  font: inherit;
  text-overflow: ellipsis;
}
.settings-page :deep(:is(input, select):focus) {
  outline: 2px solid var(--accent-border);
  outline-offset: 0;
  border-color: var(--accent);
}
.path-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  min-height: 34px;
  gap: 4px 16px;
  overflow-wrap: anywhere;
}
.path-row span { flex: 1 1 160px; }
.text-action {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 0;
  padding: 3px 0;
  background: transparent;
  color: var(--accent);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.text-action:hover { color: var(--accent-hover); text-decoration: underline; }
.text-action:disabled { color: var(--caption); cursor: default; }
video { display: block; width: min(100%, 360px); aspect-ratio: 16/9; background: #111; border-radius: 6px; object-fit: cover; }

@container (max-width: 520px) {
  .settings-page :deep(.setting-row) { grid-template-columns: minmax(0, 1fr); gap: 6px; }
  .settings-page :deep(.setting-row > :first-child) { line-height: 1.5; }
  .path-row { min-height: 0; }
}
</style>
