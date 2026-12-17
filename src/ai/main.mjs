import { videoInputIssue } from './video-input.mjs';
import { isSecureStorageAvailable } from './storage-security.mjs';
import { app, ipcMain, dialog, safeStorage, shell } from 'electron';
import Store from 'electron-store';
import { validateAnnotation, externalUrl } from './annotations.mjs';
import { getModelProfile, getProvider } from './models.mjs';
import { createAnalysisPlan } from './progress.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fingerprint, identify } from './core.mjs';
import { parseSubtitleResponse } from './subtitle-response.mjs';
import { analyze, askAboutRecording, checkConnection, listAudioModels, setRequestTransport } from './qwen.mjs';
import { videoChats } from './recording-chat.mjs';
import { openVideoRealtime, realtimeUrl, trackVoiceTurns, videoSessionConfig } from './video-realtime.mjs';
import { DEFAULT_BASE_URL, DEFAULT_MODEL, normalizeBaseUrl } from './endpoint.mjs';

// Separate from generic renderer-accessible configuration.
const database = new Store({ name: 'video-notes' });
// Legacy Omni configurations use the same workspace credentials.
const hasBailianConfig = () => ['bailian', 'qwen-omni'].includes(database.get('provider'));
function configuredProvider() {
  if (!database.get('encryptedKey')) return '';
  if (hasBailianConfig()) return 'bailian';
  return database.get('provider') === 'compatible' ? 'compatible' : '';
}
function chatModel() {
  const id = database.get('chatModel', database.get('model'));
  return ['qwen3.5-omni-plus', 'qwen3.5-omni-flash'].includes(id) ? id : 'qwen3.8-omni-flash';
}
// Merely opening a file should not create a persistent video entry.
const opened = new Map();
const records = () => [...database.get('videos', []), ...opened.values()];
const conversations = videoChats(database, records);

function writeRecord(record) {
  const saved = database.get('videos', []);
  const keep = record.originalSubtitle || record.annotations?.length || record.pendingAnalysis
    || database.get('videoChats', []).some(session => session.videoId === record.id && session.turns.length);
  if (!keep) {
    opened.set(record.id, record);
    if (saved.some(item => item.id === record.id)) database.set('videos', saved.filter(item => item.id !== record.id));
    return;
  }
  database.set('videos', [...saved.filter(item => item.id !== record.id), record]);
  opened.delete(record.id);
}

function saveAnalysis(record, { originalSubtitle }) {
  record.originalSubtitle = originalSubtitle;
  delete record.pendingAnalysis;
  writeRecord(record);
  return record;
}
export function linkedAccess(targetPath) {
  return database.get('access', []).find(item => path.resolve(item.path) === path.resolve(targetPath)) || null;
}
const key = () => {
  const value = database.get('encryptedKey');
  if (!configuredProvider() || !value || !isSecureStorageAvailable(safeStorage)) throw new Error('请先在设置中保存 API Key。');
  try {
    return safeStorage.decryptString(Buffer.from(value, 'base64'));
  } catch {
    throw new Error('无法解密已保存的 API Key。请在设置中重新输入 Key 并保存配置。');
  }
};
const configuredBaseUrl = () => configuredProvider() ? database.get('baseUrl', DEFAULT_BASE_URL) : DEFAULT_BASE_URL;
// Settings are read passively. Probing safeStorage can trigger a Keychain prompt.
const publicSettings = () => {
  const provider = configuredProvider();
  return {
    nativeAudio: process.platform === 'darwin',
    provider,
    baseUrl: configuredBaseUrl(),
    model: provider === 'bailian' ? DEFAULT_MODEL : provider ? database.get('model') : '',
    hasKey: !!provider,
  };
};
export function movedVideo(sourcePath, targetPath) {
  for (const record of records()) {
    if (record.path === sourcePath) writeRecord({ ...record, path: targetPath, name: path.basename(targetPath) });
  }
}
let active = null;
const chatTasks = new Map();

export function registerAI({ withDirectoryAccess, getDirectoryAccessForPath, fetch: fetchImpl }) {
  if (fetchImpl) setRequestTransport(fetchImpl);
  const handle = (name, fn) => ipcMain.handle(`ai:${name}`, async (event, data) => {
    try { return { success: true, data: await fn(data, event) }; }
    catch (error) { return { success: false, recoverable: error.code === 'SUBTITLE_RESPONSE_INVALID' && error.recoverable !== false, error: error.name === 'AbortError' ? '任务已取消。' : error.name === 'TimeoutError' ? '任务超时，请手动重试。' : error.message }; }
  });
  const checkedPath = async target => {
    if (typeof target !== 'string' || !/\.(mp4|webm)$/i.test(target)) throw new Error('请选择 MP4 或 WebM 视频。');
    const resolved = await fs.promises.realpath(target);
    if (!getDirectoryAccessForPath(resolved) && !linkedAccess(resolved)) throw new Error('请在视频库中选择视频或使用“重新定位”授权文件。');
    return resolved;
  };
  const resolve = async (target, signal, onProgress) => {
    return withDirectoryAccess(target, async () => {
      const filePath = await checkedPath(target);
      const hash = await fingerprint(filePath, signal, onProgress);
      const { birthtime, size } = await fs.promises.stat(filePath);
      const record = identify(records(), hash, filePath);
      record.sizeBytes = size;
      record.name = path.basename(filePath);
      record.recordedAt ||= birthtime.toISOString();
      writeRecord(record);
      return record;
    });
  };
  handle('video-chat-open', ({ videoId }) => conversations.open(videoId));
  function cancelChat(taskId, event) {
    const task = chatTasks.get(taskId);
    if (task?.sender === event.sender) task.controller.abort();
  }
  async function runChat(taskId, event, getContext, saveTurn) {
    if (chatTasks.has(taskId)) throw new Error('此会话正在生成回复。');
    const data = getContext();
    if (!hasBailianConfig()) throw new Error('当前连接未启用问答。');
    const apiKey = key();
    const controller = new AbortController();
    const destroyed = () => controller.abort();
    const timer = setTimeout(() => controller.abort(new DOMException('对话超时', 'TimeoutError')), 120000);
    chatTasks.set(taskId, { controller, sender: event.sender });
    event.sender.once?.('destroyed', destroyed);
    try {
      const answer = await askAboutRecording({
        ...data, apiKey, baseUrl: configuredBaseUrl(), model: chatModel(), signal: controller.signal,
      });
      controller.signal.throwIfAborted();
      return saveTurn(data, answer);
    } finally {
      clearTimeout(timer);
      event.sender.removeListener?.('destroyed', destroyed);
      chatTasks.delete(taskId);
    }
  }
  handle('video-chat-cancel', ({ videoId }, event) => cancelChat(`video:${videoId}`, event));
  const voiceSessions = new Map();
  handle('video-chat', (input, event) => runChat(`video:${input.videoId}`, event,
    () => {
      if ([...voiceSessions.values()].some(task => task.videoId === input.videoId)) throw new Error('请先结束实时语音。');
      return conversations.context(input);
    }, (data, answer) => conversations.saveTurn(input.videoId, data, answer)));
  handle('video-voice-start', ({ sessionId, videoId, position, includeSubtitle }, event) => {
    const { sender, senderFrame } = event;
    if (senderFrame !== sender.mainFrame || typeof sessionId !== 'string' || !sessionId || sessionId.length > 80) {
      throw new Error('实时语音会话无效。');
    }
    if (chatTasks.has(`video:${videoId}`) || [...voiceSessions].some(([owner, task]) => owner !== sender && task.videoId === videoId)) {
      throw new Error('这段视频已有进行中的问答，请结束后重试。');
    }
    if (!hasBailianConfig()) throw new Error('当前连接未启用问答。');
    const apiKey = key();
    const url = realtimeUrl(configuredBaseUrl());
    const { config, sources } = videoSessionConfig(records().find(item => item.id === videoId), {
      position, includeSubtitle: includeSubtitle !== false, history: conversations.recentHistory(videoId),
    });
    voiceSessions.get(sender)?.connection.stop();

    const notify = message => {
      if (!sender.isDestroyed()) sender.send('ai:video-voice-event', { sessionId, ...message });
    };
    const task = { sessionId, videoId, connection: null };
    const trackTurn = trackVoiceTurns({
      onDraft: draft => notify({ draft }),
      onComplete: ({ id, question, answer }) => {
        const turns = conversations.saveTurn(videoId, { id, question, sources, mode: 'voice' }, answer);
        notify({ turn: turns.at(-1) });
      },
    });
    const onDestroyed = () => task.connection.stop();
    const onNavigate = (_event, _url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) task.connection.stop();
    };
    task.connection = openVideoRealtime({
      url, apiKey, config,
      onEvent: providerEvent => {
        try { trackTurn.accept(providerEvent); }
        catch {
          task.connection.stop();
          notify({ error: '语音转写保存失败，请重新开始对话。' });
          return;
        }
        notify({ event: providerEvent });
      },
      onClose: error => {
        voiceSessions.delete(sender);
        sender.removeListener('destroyed', onDestroyed);
        sender.removeListener('did-start-navigation', onNavigate);
        try { trackTurn.flush(); }
        catch { error = '语音转写保存失败，请重新开始对话。'; }
        if (error) notify({ error });
      },
    });
    voiceSessions.set(sender, task);
    sender.once('destroyed', onDestroyed);
    sender.on('did-start-navigation', onNavigate);
  });
  handle('video-voice-stop', ({ sessionId }, { sender, senderFrame }) => {
    const task = voiceSessions.get(sender);
    if (senderFrame === sender.mainFrame && task?.sessionId === sessionId) task.connection.stop();
  });
  ipcMain.on('ai:video-voice-audio', ({ sender, senderFrame }, data) => {
    const task = voiceSessions.get(sender);
    if (task && senderFrame === sender.mainFrame && task.sessionId === data?.sessionId) task.connection.append(data.pcm);
  });
  handle('settings', () => publicSettings());
  function validateConnection({ apiKey = '', provider = 'bailian', baseUrl }) {
    getProvider(provider);
    baseUrl = normalizeBaseUrl(baseUrl);
    if (typeof apiKey !== 'string') throw new Error('API Key 格式无效。');
    apiKey = apiKey.trim();
    if (apiKey.length > 500 || /[^!-~]/.test(apiKey)) throw new Error('API Key 格式无效，请检查空格或换行。');
    if (!apiKey && (provider !== configuredProvider() || baseUrl !== configuredBaseUrl())) throw new Error('请填写此地址对应的 API Key。');
    if (!apiKey && !publicSettings().hasKey) throw new Error('请填写 API Key。');
    return { apiKey, provider, baseUrl };
  }
  handle('list-models', async draft => {
    const { apiKey, provider, baseUrl } = validateConnection(draft);
    return listAudioModels(apiKey || key(), baseUrl, provider);
  });
  function validateSettings(draft) {
    const connection = validateConnection(draft);
    getModelProfile(draft.model, connection.provider);
    return { ...connection, model: draft.model };
  }
  handle('open-key-console', () => shell.openExternal('https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key'));
  handle('open-bailian-terms', document => {
    if (document === 'privacy') return shell.openExternal('https://terms.aliyun.com/legal-agreement/terms/suit_bu1_ali_cloud/suit_bu1_ali_cloud202107091605_49213.html');
    if (document === 'agreement') return shell.openExternal('https://terms.alicdn.com/legal-agreement/terms/common_platform_service/20230728213935489/20230728213935489.html');
    throw new Error('未知的服务条款。');
  });
  let verifying = false;
  function ensureIdle() {
    if (verifying || active || chatTasks.size || voiceSessions.size) throw new Error('请等待当前任务结束后再修改配置。');
  }
  handle('configure', async draft => {
    ensureIdle();
    const { apiKey, provider, model, baseUrl } = validateSettings(draft);
    if (!isSecureStorageAvailable(safeStorage)) throw new Error('系统安全存储不可用，无法保存 Key。');
    verifying = true;
    try {
      await checkConnection(apiKey || key(), baseUrl, model, provider, draft.audioConfirmed === true);
    } finally {
      verifying = false;
    }
    ensureIdle();
    const encryptedKey = apiKey ? safeStorage.encryptString(apiKey).toString('base64') : database.get('encryptedKey');
    database.set({ provider, baseUrl, model, encryptedKey });
    database.delete('inputMode');
    return publicSettings();
  });
  handle('forget-key', () => {
    ensureIdle();
    database.delete('encryptedKey');
    return publicSettings();
  });
  handle('test', async draft => {
    const { apiKey, provider, model, baseUrl } = validateSettings(draft ?? publicSettings());
    const message = await checkConnection(apiKey || key(), baseUrl, model, provider, true);
    return { message: `基础连接测试通过。${message}` };
  });
  handle('open', async ({ filePath, id }) => {
    if (filePath) return resolve(filePath);
    const record = records().find(item => item.id === id);
    if (!record) throw new Error('未找到视频记录。');
    // Never play a replacement file against old timestamps.
    let sizeBytes;
    try {
      sizeBytes = await withDirectoryAccess(record.path, async () => {
        const file = await checkedPath(record.path);
        if (await fingerprint(file) === record.hash) return (await fs.promises.stat(file)).size;
      });
    } catch { /* missing or no longer authorized */ }
    return { ...record, sizeBytes, missing: sizeBytes == null };
  });
  handle('relink', async ({ id }) => {
    const record = records().find(item => item.id === id);
    if (!record) throw new Error('视频记录不存在。');
    const result = await dialog.showOpenDialog({ title: '选择原视频以恢复关联', properties: ['openFile'], filters: [{ name: 'Video', extensions: ['mp4', 'webm'] }], securityScopedBookmarks: process.mas });
    if (result.canceled) return null;
    const filePath = result.filePaths[0];
    const access = { path: filePath, bookmark: result.bookmarks?.[0] || '' };
    const stop = process.mas && access.bookmark ? app.startAccessingSecurityScopedResource(access.bookmark) : () => {};
    try {
      if (await fingerprint(filePath) !== record.hash) throw new Error('文件内容与原视频不一致。剪辑或转码后的视频不能复用旧时间点。');
      database.set('access', [...database.get('access', []).filter(item => item.path !== filePath), access]);
      const updated = { ...record, path: filePath, name: path.basename(filePath), sizeBytes: (await fs.promises.stat(filePath)).size };
      writeRecord(updated);
      return updated;
    } finally { stop(); }
  });
  handle('cancel', () => { active?.abort(); });
  handle('analyze', async ({ filePath, duration, connection }, event) => {
    if (active) throw new Error('已有视频正在分析，请等待或取消。');
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('视频时长无效，请等待播放器加载时长。');
    const { provider, model, baseUrl } = publicSettings();
    if (connection && (provider !== connection.provider || model !== connection.model || baseUrl !== connection.baseUrl)) {
      throw new Error('连接已更改，请重新打开视频并确认服务地址。');
    }
    const apiKey = key();
    const plan = createAnalysisPlan(model, provider);
    const controller = new AbortController();
    active = controller;
    const timeout = setTimeout(() => controller.abort(new DOMException('任务超时', 'TimeoutError')), 20 * 60000);
    const taskId = crypto.randomUUID(), startedAt = Date.now();
    let currentStage = 'validate', failedStage, failure;
    const progress = update => {
      const value = typeof update === 'string' ? { message: update } : update;
      currentStage = value.stage || currentStage;
      if (!event.sender.isDestroyed()) event.sender.send('ai:progress', { taskId, startedAt, plan, status: 'running', ...value, stage: value.stage || currentStage });
    };
    try {
      progress({ stage: 'validate', message: '正在读取视频并校验内容身份…' });
      const record = await resolve(filePath, controller.signal, info => progress({ stage: 'validate', message: '正在校验视频身份…', ...info, unit: 'bytes' }));
      return await withDirectoryAccess(record.path, async () => {
        const issue = videoInputIssue({ model, provider, duration, nativeAudio: process.platform === 'darwin' });
        if (issue) throw new Error(issue);
        const extractor = path.join(app.isPackaged ? path.dirname(process.execPath)
          : path.join(app.getAppPath(), 'native', '.build'), 'MirroAudioExtractor');
        const result = await analyze({ apiKey, baseUrl, model, provider, extractor, filePath: record.path, duration, signal: controller.signal, progress, onInvalidResponse: (response, inputMetadata) => {
          const current = records().find(item => item.id === record.id) || record;
          if (inputMetadata.canReparse) {
            writeRecord({ ...current, pendingAnalysis: { response, sourceHash: record.hash } });
          }
        } });
        controller.signal.throwIfAborted();
        progress({ stage: 'save', message: '正在复核原视频并保存正文…' });
        if (await fingerprint(record.path, controller.signal) !== record.hash) throw new Error('分析期间视频发生变化，正文未保存。');
        const current = records().find(item => item.id === record.id) || record;
        return saveAnalysis(current, result);
      });
    } catch (error) {
      failure = error; failedStage = currentStage; throw error;
    } finally {
      clearTimeout(timeout);
      active = null;
      progress({ stage: failure ? failedStage : 'complete', status: failure ? (failure.name === 'AbortError' ? 'cancelled' : 'failed') : 'complete', message: failure ? (failure.name === 'AbortError' ? '任务已取消。' : '处理未完成，请查看下方错误。') : '视频正文已保存。', finishedAt: Date.now() });
    }
  });
  handle('recover', ({ id }) => {
    if (active) throw new Error('请等待当前分析任务结束。');
    const record = records().find(item => item.id === id);
    const pending = record?.pendingAnalysis;
    if (!pending || pending.sourceHash !== record.hash) throw new Error('没有可以重新解析的本地响应。');
    return saveAnalysis(record, parseSubtitleResponse(pending.response));
  });
  handle('subtitle-save', ({ id, text }) => {
    if (typeof text !== 'string' || !text.trim()) throw new Error('视频正文不能为空。');
    if (text.length > 2 * 1024 * 1024) throw new Error('视频正文内容过长。');
    const record = records().find(item => item.id === id);
    if (!record?.originalSubtitle) throw new Error('该视频暂无视频正文。');
    record.originalSubtitle = text;
    writeRecord(record);
    return text;
  });
  handle('annotation-save', ({ id, annotation }) => {
    const record = records().find(item => item.id === id);
    if (!record) throw new Error('视频记录不存在。');
    const clean = validateAnnotation(annotation);
    const annotations = record.annotations || [];
    const existing = annotation.id && annotations.find(item => item.id === annotation.id);
    const now = new Date().toISOString();
    const saved = { ...clean, id: existing?.id || crypto.randomUUID(), createdAt: existing?.createdAt || now, updatedAt: now };
    record.annotations = [...annotations.filter(item => item.id !== saved.id), saved];
    writeRecord(record);
    return record.annotations;
  });
  handle('annotation-delete', ({ id, annotationId }) => {
    const record = records().find(item => item.id === id);
    if (!record) throw new Error('视频记录不存在。');
    record.annotations = (record.annotations || []).filter(item => item.id !== annotationId);
    writeRecord(record);
    return record.annotations;
  });
  handle('annotation-link', async ({ url }) => { await shell.openExternal(externalUrl(url)); });
}
