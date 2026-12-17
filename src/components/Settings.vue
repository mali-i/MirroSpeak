<template>
  <div class="settings-page">
    <section class="settings-section" aria-labelledby="devices-title">
      <header>
        <h2 class="section-label" id="devices-title">录制设备</h2>
        <button class="refresh" :disabled="isRefreshingDevices" @click="getDevices">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-14-4M4 13a8 8 0 0 0 14 4"/>
          </svg>
          {{ isRefreshingDevices ? '正在刷新…' : '刷新设备' }}
        </button>
      </header>
      <div class="device-grid">
        <div class="inputs">
          <div class="setting-row">
            <label for="camera">摄像头</label>
            <select id="camera" :disabled="!videoDevices.length" v-model="selectedVideoDeviceId" @change="saveSettings">
              <option v-if="!videoDevices.length" disabled value="">未找到摄像头</option>
              <option v-for="(device, index) in videoDevices" :key="device.deviceId" :value="device.deviceId">
                {{ device.label || `摄像头 ${index + 1}` }}
              </option>
            </select>
          </div>
          <div class="setting-row">
            <label for="microphone">麦克风</label>
            <select id="microphone" :disabled="!audioDevices.length" v-model="selectedAudioDeviceId" @change="saveSettings">
              <option v-if="!audioDevices.length" disabled value="">未找到麦克风</option>
              <option v-for="(device, index) in audioDevices" :key="device.deviceId" :value="device.deviceId">
                {{ device.label || `麦克风 ${index + 1}` }}
              </option>
            </select>
          </div>
        </div>
        <div class="preview">
          <video ref="videoPreview" aria-label="摄像头预览" autoplay muted playsinline></video>
          <span v-if="!stream" role="status">{{ isRefreshingDevices ? '正在查找设备…' : previewMessage }}</span>
        </div>
      </div>
      <p v-if="deviceError" class="error" role="alert">{{ deviceError }}</p>
    </section>

    <section class="settings-section" aria-labelledby="recording-files">
      <h2 class="section-label" id="recording-files">录制文件</h2>
      <div class="file-row">
        <span>保存位置</span>
        <p class="path">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
          </svg>
          <span>{{ saveDirectory || '尚未选择文件夹' }}</span>
        </p>
        <button type="button" class="settings-action" @click="selectDirectory">{{ saveDirectory ? '更改文件夹' : '选择文件夹' }}</button>
      </div>
    </section>

    <AISettings />
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch } from 'vue';
import AISettings from './AISettings.vue';

const props = defineProps({
  saveDirectory: String
});

const emit = defineEmits(['update:saveDirectoryAccess']);

const videoDevices = ref([]);
const audioDevices = ref([]);
const selectedVideoDeviceId = ref('');
const selectedAudioDeviceId = ref('');
const isRefreshingDevices = ref(false);
const videoPreview = ref(null);
const stream = ref(null);
const deviceError = ref('');
const previewMessage = ref('正在打开摄像头…');
let disposed = false;
let previewRequest = 0;

const selectDirectory = async () => {
  const directoryAccess = await window.electronAPI.selectDirectory();
  if (directoryAccess?.path) {
    emit('update:saveDirectoryAccess', directoryAccess);
    await window.electronAPI.setConfig('saveDirectoryAccess', directoryAccess);
    await window.electronAPI.setConfig('saveDirectory', directoryAccess.path);
  }
};

const getDevices = async () => {
  isRefreshingDevices.value = true;
  deviceError.value = '';
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    if (disposed) return;
    const inputs = kind => {
      const all = devices.filter(device => device.kind === kind);
      const named = all.filter(device => device.deviceId !== 'default');
      return named.length ? named : all;
    };
    videoDevices.value = inputs('videoinput');
    audioDevices.value = inputs('audioinput');
    const selected = (list, key) => {
      const saved = localStorage.getItem(key);
      return list.find(device => device.deviceId === saved)?.deviceId ?? list[0]?.deviceId ?? '';
    };
    const camera = selected(videoDevices.value, 'selectedVideoDeviceId');
    const changed = camera !== selectedVideoDeviceId.value;
    selectedVideoDeviceId.value = camera;
    selectedAudioDeviceId.value = selected(audioDevices.value, 'selectedAudioDeviceId');
    saveSettings();
    if (!videoDevices.value.length) {
      ++previewRequest;
      stopPreview();
      previewMessage.value = '未找到摄像头';
    } else if (!changed && stream.value?.getVideoTracks()[0]?.readyState !== 'live') {
      await startCamera();
    }
  } catch (err) {
    deviceError.value = '刷新设备失败：' + err.message;
  } finally {
    isRefreshingDevices.value = false;
  }
};

function stopPreview() {
  stream.value?.getTracks().forEach(track => track.stop());
  stream.value = null;
  if (videoPreview.value) videoPreview.value.srcObject = null;
}

async function startCamera() {
  const request = ++previewRequest;
  stopPreview();
  if (!videoDevices.value.length) {
    previewMessage.value = '未找到摄像头';
    return;
  }
  previewMessage.value = '正在打开摄像头…';
  try {
    const id = selectedVideoDeviceId.value;
    const media = await navigator.mediaDevices.getUserMedia({ video: id ? { deviceId: { exact: id } } : true });
    if (disposed || request !== previewRequest) {
      media.getTracks().forEach(track => track.stop());
      return;
    }
    stream.value = media;
    videoPreview.value.srcObject = media;
  } catch {
    if (request === previewRequest) previewMessage.value = '无法预览，请检查摄像头权限或刷新设备';
  }
}

const saveSettings = () => {
  if (selectedVideoDeviceId.value) {
    localStorage.setItem('selectedVideoDeviceId', selectedVideoDeviceId.value);
  }
  if (selectedAudioDeviceId.value) {
    localStorage.setItem('selectedAudioDeviceId', selectedAudioDeviceId.value);
  }
};

watch(selectedVideoDeviceId, startCamera);

onMounted(async () => {
  // Device labels may be hidden until permission has been requested.
  isRefreshingDevices.value = true;
  try {
    const permission = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    permission.getTracks().forEach(track => track.stop());
  } catch { /* Still list any available devices. */ }
  if (disposed) return;
  await getDevices();
  if (!disposed) navigator.mediaDevices.addEventListener('devicechange', getDevices);
});

onUnmounted(() => {
  disposed = true;
  navigator.mediaDevices.removeEventListener('devicechange', getDevices);
  stopPreview();
});
</script>

<style scoped>
.settings-page {
  container-type: inline-size;
  --setting-column: 76px;
  --setting-gap: 16px;
  --section-gap: 20px;
  max-width: 820px;
  padding-block: 6px 24px;
  margin: 0 auto;
  color: var(--ink);
  font-size: 14px;
  line-height: 1.5;
}
.settings-section + .settings-section {
  margin-top: 30px;
  padding-top: 30px;
  border-top: 1px solid var(--line);
}
header { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.settings-page :deep(.section-label) {
  width: fit-content;
  margin: 0;
  padding: 4px 10px;
  border-radius: 6px;
  background: var(--accent-soft);
  color: #185b91;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: .035em;
  line-height: 20px;
}
.refresh { background: transparent; border: 0; padding: 3px 0; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; color: var(--accent); font-size: 13px; }
.refresh:hover { color: var(--accent-hover); }
.refresh:disabled { cursor: default; color: var(--caption); }
.device-grid { display: grid; grid-template-columns: minmax(0,1fr) 35%; gap: clamp(24px, 5cqi, 44px); margin-top: var(--section-gap); align-items: center; }
.inputs { display: grid; gap: 24px; min-width: 0; }
.file-row, .setting-row { display: grid; grid-template-columns: var(--setting-column) minmax(0, 1fr); align-items: center; gap: var(--setting-gap); min-width: 0; font-size: 14px; color: var(--body-text); }
select {
  width: 100%; min-width: 0; height: 38px; padding: 0 34px 0 12px;
  appearance: none; cursor: pointer; font: inherit; font-size: 13px;
  background: var(--surface) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4 6l4 4 4-4' fill='none' stroke='%23636b74' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") no-repeat right 10px center / 16px;
  border: 1px solid var(--field-border); border-radius: 7px; color: var(--ink); text-overflow: ellipsis;
}
select:hover:enabled { border-color: var(--accent-border); }
select:disabled { cursor: default; color: var(--muted); background-color: var(--canvas); }
.preview { position: relative; background: #f4f6f8; border-radius: 10px; overflow: hidden; aspect-ratio: 16/9; }
.preview video { width: 100%; height: 100%; object-fit: cover; }
.preview span { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; padding: 16px; color: var(--muted); font-size: 13px; text-wrap: balance; }
.error { margin-top: 10px; color: var(--danger); font-size: 13px; }
.file-row { grid-template-columns: var(--setting-column) minmax(0, 1fr) auto; margin-top: var(--section-gap); }
.path { margin: 0; display: flex; align-items: flex-start; gap: 7px; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
.path svg { color: var(--accent); flex: none; margin-top: 1px; }
.settings-page :deep(.settings-action) {
  flex: none; cursor: pointer; min-width: 100px; min-height: 36px; padding: 7px 14px; border: 1px solid var(--field-border); border-radius: 7px;
  background: var(--surface); color: var(--body-text); font-size: 13px; font-weight: 500;
}
.settings-page :deep(.settings-action:hover:enabled) { background: var(--accent-soft); color: var(--accent); border-color: var(--accent-border); }
@container (max-width: 580px) {
  .settings-section + .settings-section { margin-top: 24px; padding-top: 24px; }
  .inputs { gap: 14px; }
  .device-grid { grid-template-columns: minmax(0,1fr); gap: 18px; }
  .preview { width: min(100%, 360px); justify-self: center; }
  .file-row { grid-template-columns: 1fr auto; }
  .path { grid-row: 2; grid-column: 1 / -1; }
}
@container (max-width: 360px) {
  .setting-row { grid-template-columns: minmax(0, 1fr); gap: 6px; }
}
</style>
