<template>
  <div class="app-layout" :class="{ 'mac-window': isMac }">
    <aside class="sidebar">
      <nav class="nav-menu">
        <button 
          :class="['nav-item', { active: currentView === 'record' }]" 
          @click="currentView = 'record'"
        >
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="14" height="14" rx="3"/><path d="m16 10 6-4v12l-6-4"/></svg>
          Record
        </button>
        <button 
          :class="['nav-item', { active: currentView === 'gallery' }]" 
          @click="currentView = 'gallery'"
        >
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m4 18 5-5 3 3 4-5 5 6"/></svg>
          Gallery
        </button>
        <button 
          :class="['nav-item', { active: currentView === 'settings' }]" 
          @click="currentView = 'settings'"
        >
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h3m4 0h11M3 17h11m4 0h3"/><circle cx="8" cy="7" r="2.5"/><circle cx="16" cy="17" r="2.5"/></svg>
          Settings
        </button>
      </nav>
    </aside>

    <div class="main-wrapper">
      <main class="content-area" :class="{ 'settings-view': currentView === 'settings' }">
        <KeepAlive>
          <Recorder 
            v-if="currentView === 'record'" 
            class="view-container record-view"
            :saveDirectory="saveDirectory" 
            @video-saved="onVideoSaved" 
          />
        </KeepAlive>
        <div v-if="currentView === 'gallery'" class="view-container">
          <VideoGallery ref="galleryRef" :directory="saveDirectory" />
        </div>
        <div v-if="currentView === 'settings'" class="view-container">
          <Settings 
            :saveDirectory="saveDirectory" 
            @update:saveDirectoryAccess="updateSaveDirectoryAccess"
          />
        </div>
      </main>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, computed } from 'vue';
import Recorder from './components/Recorder.vue';
import VideoGallery from './components/VideoGallery.vue';
import Settings from './components/Settings.vue';

const isMac = window.electronAPI.isMac;
const saveDirectoryAccess = ref(null);
const galleryRef = ref(null);
const currentView = ref('record');
const saveDirectory = computed(() => saveDirectoryAccess.value?.path || '');

const onVideoSaved = () => {
    // Optional: Switch to gallery view after saving, or just notify
    // currentView.value = 'gallery';
    // If we are in gallery view (unlikely if we just recorded), refresh it
    if (galleryRef.value) {
        galleryRef.value.refresh();
    }
};

const refreshGallery = () => {
    if (galleryRef.value) {
        galleryRef.value.refresh();
    }
};

const updateSaveDirectoryAccess = (value) => {
  saveDirectoryAccess.value = value;
};

onMounted(async () => {
  const savedAccess = await window.electronAPI.getConfig('saveDirectoryAccess');
  if (savedAccess?.path) {
    saveDirectoryAccess.value = savedAccess;
    return;
  }

  const savedPath = await window.electronAPI.getConfig('saveDirectory');
  if (savedPath) {
    saveDirectoryAccess.value = { path: savedPath, bookmark: '' };
  }
});
</script>

<style>
* {
  box-sizing: border-box;
}

body {
    margin: 0;
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
    background-color: var(--canvas);
    color: var(--ink);
    height: 100vh;
    overflow: hidden;
}

.app-layout {
  display: flex;
  height: 100vh;
  width: 100%;
}

.sidebar {
  width: 250px;
  background: var(--surface);
  color: var(--ink);
  display: flex;
  flex-direction: column;
  padding: 20px;
  flex-shrink: 0;
  border-right: 1px solid var(--line);
}

.mac-window {
  --window-controls-height: 46px;
}

.mac-window .sidebar {
  padding-top: var(--window-controls-height);
  -webkit-app-region: drag;
  user-select: none;
}

.mac-window:has(.notes-overlay, .trash-confirm-overlay) .sidebar,
.mac-window .nav-item {
  -webkit-app-region: no-drag;
}

/* Keep the native controls clear when a dialog covers the sidebar. */
.mac-window .notes-overlay {
  padding-top: var(--window-controls-height);
}

.mac-window .notes-dialog {
  max-height: 100%;
}

.mac-window .notes-overlay::before,
.mac-window .trash-confirm-overlay::before {
  content: '';
  position: absolute;
  inset: 0 0 auto;
  height: var(--window-controls-height);
  -webkit-app-region: drag;
}

.nav-menu {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 15px;
  background: transparent;
  border: none;
  color: var(--muted);
  text-align: left;
  font-size: 1rem;
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s;
}

.nav-item:hover {
  background: var(--subtle);
  color: var(--ink);
}

.nav-item.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.nav-item .icon {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.main-wrapper {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.top-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: white;
  padding: 15px 30px;
  border-bottom: 1px solid var(--line);
  height: 70px;
  box-sizing: border-box;
}

.view-title h2 {
  margin: 0;
  font-size: 1.25rem;
  color: var(--ink);
}

.settings {
  display: flex;
  gap: 15px;
  align-items: center;
}

.path-display {
    display: flex;
    flex-direction: column;
    font-size: 0.85rem;
    text-align: left;
}

.path-display .label {
    color: var(--caption);
    font-size: 0.75rem;
}

.path-display .value {
    font-weight: 500;
    max-width: 300px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.btn-secondary {
    background-color: var(--line);
    color: var(--muted);
    padding: 8px 16px;
    border: none;
    border-radius: 6px;
    cursor: pointer;
    font-weight: 500;
    transition: all 0.2s;
}

.btn-secondary:hover {
    background-color: var(--line);
    color: var(--body-text);
}

.content-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 30px;
  overflow-y: auto;
  background-color: var(--canvas);
}

.main-wrapper:has(> .settings-view) {
  background: var(--surface);
}

.content-area.settings-view {
  background: inherit;
  scrollbar-width: none;
}

.view-container {
  max-width: 1200px;
  width: 100%;
  margin: 0 auto;
}

.record-view {
  flex: 1;
  display: flex;
}

@media (max-width: 768px) {
  /* At this width navigation moves to the bottom. */
  .mac-window .sidebar {
    padding-top: 10px;
    -webkit-app-region: no-drag;
  }

  .mac-window .main-wrapper::before {
    content: '';
    flex: 0 0 var(--window-controls-height);
    -webkit-app-region: drag;
  }

  .mac-window .content-area {
    padding-top: 0;
  }

  .app-layout {
    flex-direction: column;
  }

  .sidebar {
    width: 100%;
    height: auto;
    flex-direction: row;
    padding: 10px;
    order: 2;
    justify-content: space-around;
  }

  .nav-menu {
    flex-direction: row;
    width: 100%;
    justify-content: space-around;
    gap: 0;
  }

  .nav-item {
    flex-direction: column;
    padding: 8px;
    font-size: 0.8rem;
    gap: 4px;
    border-radius: 8px;
  }

  .nav-item .icon {
    font-size: 1.5rem;
    margin-bottom: 2px;
  }

  .main-wrapper {
    order: 1;
    height: calc(100vh - 80px); /* Approximate height of bottom bar */
  }

  .top-bar {
    padding: 10px 15px;
    height: auto;
    flex-direction: column;
    gap: 10px;
    align-items: flex-start;
  }

  .settings {
    width: 100%;
    justify-content: space-between;
  }
  
  .path-display {
      text-align: left;
  }
  
  .path-display .value {
      max-width: 200px;
  }

  .content-area {
    padding: 15px;
  }
}
</style>
