// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts

import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  ai: (action, data) => {
    const allowed = ['settings', 'configure', 'forget-key', 'test', 'open', 'relink', 'cancel', 'analyze', 'save', 'export', 'frame', 'recover', 'annotation-save', 'annotation-delete', 'annotation-link', 'subtitle-save', 'tts', 'tts-cancel',
      'project-open', 'project-create', 'project-attach', 'project-remove', 'project-script', 'project-chat', 'project-chat-cancel',
      'video-chat-open', 'video-chat', 'video-chat-cancel', 'video-voice-start', 'video-voice-stop'];
    if (!allowed.includes(action)) return Promise.reject(new Error('Unknown AI action'));
    return ipcRenderer.invoke(`ai:${action}`, data);
  },
  onAIProgress: (callback) => {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('ai:progress', listener);
    return () => ipcRenderer.removeListener('ai:progress', listener);
  },
  sendVideoVoiceAudio: (sessionId, pcm) => ipcRenderer.send('ai:video-voice-audio', { sessionId, pcm }),
  onVideoVoiceEvent: (callback) => {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('ai:video-voice-event', listener);
    return () => ipcRenderer.removeListener('ai:video-voice-event', listener);
  },
  selectDirectory: () => ipcRenderer.invoke('dialog:openDirectory'),
  getConfig: (key) => ipcRenderer.invoke('config:get', key),
  setConfig: (key, value) => ipcRenderer.invoke('config:set', key, value),
  saveVideo: (data) => ipcRenderer.invoke('video:save', data),
  getVideos: (directory) => ipcRenderer.invoke('video:list', directory),
  renameVideo: (data) => ipcRenderer.invoke('video:rename', data),
  deleteVideo: (data) => ipcRenderer.invoke('video:delete', data),
});
