import { videoInputIssue, exceedsInlineLimit } from './video-input.mjs';
import { readingChunks } from '../tts/text.mjs';
import { synthesize } from '../tts/service.mjs';
import { isSecureStorageAvailable } from './storage-security.mjs';
import { app, ipcMain, dialog, safeStorage, shell } from 'electron';
import Store from 'electron-store';
import { validateAnnotation, externalUrl } from './annotations.mjs';
import { getModelProfile } from './models.mjs';
import { createAnalysisPlan } from './progress.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fingerprint, identify, markdown } from './core.mjs';
import { parseReportResponse } from './report-response.mjs';
import { subtitleText } from './subtitles.mjs';
import { analyze, askAboutRecording, checkConnection, setRequestTransport } from './qwen.mjs';
import { videoChats } from './recording-chat.mjs';
import { openVideoRealtime, realtimeUrl, trackVoiceTurns, videoSessionConfig } from './video-realtime.mjs';
import { speakingProjects } from './speaking-projects.mjs';
import { DEFAULT_BASE_URL, DEFAULT_MODEL, normalizeBaseUrl } from './endpoint.mjs';

// Separate from generic renderer-accessible configuration.
const database = new Store({ name: 'video-notes' });
function records() {
  const videos = database.get('videos', []);
  if (!videos.some(record => Object.hasOwn(record, 'originalSubtitles'))) return videos;

  const normalized = videos.map(record => {
    if (!Object.hasOwn(record, 'originalSubtitles')) return record;
    const text = subtitleText(record);
    if (text) record.originalSubtitle = text;
    delete record.originalSubtitles;
    return record;
  });
  database.set('videos', normalized);
  return normalized;
}
const analysisPromptVersion = 5;
const projects = speakingProjects(database, records);
const conversations = videoChats(database, records, projects);
export const galleryProjectIndex = projects.galleryIndex;
const writeRecord = record => database.set('videos', [...records().filter(item => item.id !== record.id), record]);
function saveAnalysis(record, { originalSubtitle, ...report }) {
  record.reports.push(report);
  if (originalSubtitle?.trim()) record.originalSubtitle = originalSubtitle;
  delete record.pendingAnalysis;
  writeRecord(record);
  return record;
}
function migrateSubtitles() {
  records();
  const savedProjects = database.get('speakingProjects', []);
  let changed = false;
  for (const project of savedProjects) {
    for (const turn of project.turns || []) {
      for (const source of turn.sources?.subtitles || []) {
        if (!Object.hasOwn(source, 'reportId')) continue;
        delete source.reportId;
        changed = true;
      }
    }
  }
  if (changed) database.set('speakingProjects', savedProjects);
}
export function linkedAccess(targetPath) {
  return database.get('access', []).find(item => path.resolve(item.path) === path.resolve(targetPath)) || null;
}
const key = () => {
  const value = database.get('encryptedKey');
  if (database.get('provider') !== 'qwen-omni' || !value || !isSecureStorageAvailable(safeStorage)) throw new Error('请先在设置中保存 API Key。');
  try {
    return safeStorage.decryptString(Buffer.from(value, 'base64'));
  } catch {
    throw new Error('无法解密已保存的百炼 API Key。请在设置中重新输入 Key 并保存配置。');
  }
};
const configuredBaseUrl = () => database.get('provider') === 'qwen-omni' ? database.get('baseUrl', DEFAULT_BASE_URL) : DEFAULT_BASE_URL;
const publicSettings = () => ({ nativeCompression: process.platform === 'darwin', provider: 'qwen-omni', baseUrl: configuredBaseUrl(), model: database.get('provider') === 'qwen-omni' ? database.get('model', DEFAULT_MODEL) : DEFAULT_MODEL, hasKey: database.get('provider') === 'qwen-omni' && !!database.get('encryptedKey'), secureStorage: isSecureStorageAvailable(safeStorage) });
export function movedVideo(sourcePath, targetPath) {
  for (const record of records()) {
    if (record.path === sourcePath) writeRecord({ ...record, path: targetPath, name: path.basename(targetPath) });
  }
}
let active = null;
const speechTasks = new Map();
const chatTasks = new Map();

export function registerAI({ withDirectoryAccess, getDirectoryAccessForPath, fetch: fetchImpl }) {
  migrateSubtitles();
  if (fetchImpl) setRequestTransport(fetchImpl);
  const handle = (name, fn) => ipcMain.handle(`ai:${name}`, async (event, data) => {
    try { return { success: true, data: await fn(data, event) }; }
    catch (error) { return { success: false, recoverable: error.code === 'REPORT_RESPONSE_INVALID' && error.recoverable !== false, error: error.name === 'AbortError' ? '任务已取消。' : error.name === 'TimeoutError' ? '任务超时，请手动重试。' : error.message }; }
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
  handle('project-open', ({ videoId }) => ({ project: projects.describe(projects.forVideo(videoId)), choices: projects.list() }));
  handle('project-create', ({ videoId, title }) => projects.create(videoId, title));
  handle('project-attach', ({ id, videoId }) => projects.attach(projects.get(id), videoId));
  handle('project-remove', ({ id, videoId }) => projects.remove(id, videoId));
  handle('project-script', ({ id, text }) => projects.saveScript(id, text));
  handle('video-chat-open', ({ videoId }) => conversations.open(videoId));
  function cancelChat(taskId, event) {
    const task = chatTasks.get(taskId);
    if (task?.sender === event.sender) task.controller.abort();
  }
  async function runChat(taskId, event, getContext, saveTurn) {
    if (chatTasks.has(taskId)) throw new Error('此会话正在生成回复。');
    const data = getContext();
    const apiKey = key();
    const controller = new AbortController();
    const destroyed = () => controller.abort();
    const timer = setTimeout(() => controller.abort(new DOMException('对话超时', 'TimeoutError')), 120000);
    chatTasks.set(taskId, { controller, sender: event.sender });
    event.sender.once?.('destroyed', destroyed);
    try {
      const answer = await askAboutRecording({
        ...data, apiKey, baseUrl: configuredBaseUrl(), model: publicSettings().model, signal: controller.signal,
      });
      controller.signal.throwIfAborted();
      return saveTurn(data, answer);
    } finally {
      clearTimeout(timer);
      event.sender.removeListener?.('destroyed', destroyed);
      chatTasks.delete(taskId);
    }
  }
  handle('project-chat-cancel', ({ id }, event) => cancelChat(`project:${id}`, event));
  handle('project-chat', (input, event) => runChat(`project:${input.id}`, event,
    () => projects.chatContext(input), (data, answer) => projects.saveTurn(input.id, data, answer)));
  handle('video-chat-cancel', ({ videoId }, event) => cancelChat(`video:${videoId}`, event));
  const voiceSessions = new Map();
  handle('video-chat', (input, event) => runChat(`video:${input.videoId}`, event,
    () => {
      if ([...voiceSessions.values()].some(task => task.videoId === input.videoId)) throw new Error('请先结束实时语音。');
      return conversations.context(input);
    }, (data, answer) => conversations.saveTurn(input.videoId, data, answer)));
  handle('video-voice-start', ({ sessionId, videoId, reportId, position, includeSubtitle }, event) => {
    const { sender, senderFrame } = event;
    if (senderFrame !== sender.mainFrame || typeof sessionId !== 'string' || !sessionId || sessionId.length > 80) {
      throw new Error('实时语音会话无效。');
    }
    if (chatTasks.has(`video:${videoId}`) || [...voiceSessions].some(([owner, task]) => owner !== sender && task.videoId === videoId)) {
      throw new Error('这段视频已有进行中的问答，请结束后重试。');
    }
    const apiKey = key();
    const url = realtimeUrl(configuredBaseUrl());
    const { config, sources } = videoSessionConfig(records().find(item => item.id === videoId), {
      reportId, position, includeSubtitle: includeSubtitle !== false, history: conversations.recentHistory(videoId),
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
  handle('tts-cancel', ({ requestId }, event) => {
    const task = speechTasks.get(event.sender);
    if (task?.requestId === requestId) task.controller.abort();
  });
  handle('tts', async ({ id, reportId, topic = null, index, requestId }, event) => {
    if (typeof requestId !== 'string' || requestId.length > 100 || !requestId) throw new Error('朗读任务无效。');
    if (speechTasks.has(event.sender)) throw new Error('请等待上一段朗读任务停止后重试。');
    const report = records().find(item => item.id === id)?.reports.find(item => item.id === reportId);
    if (!report || report.schemaVersion !== 2) throw new Error('笔记版本不存在。');
    const chunks = readingChunks(report, topic);
    if (!Number.isInteger(index) || !chunks[index]) throw new Error('朗读段落不存在。');
    const apiKey = key(), baseUrl = configuredBaseUrl();
    const controller = new AbortController();
    speechTasks.set(event.sender, { requestId, controller });
    const destroyed = () => controller.abort();
    event.sender.once?.('destroyed', destroyed);
    const timer = setTimeout(() => controller.abort(new DOMException('朗读超时', 'TimeoutError')), 90000);
    try {
      return await synthesize({ text: chunks[index].text, apiKey, baseUrl,
        cacheDir: path.join(app.getPath('userData'), 'tts-cache'), signal: controller.signal,
        fetchAudio: fetchImpl || ((...args) => globalThis.fetch(...args)) });
    } finally {
      clearTimeout(timer);
      event.sender.removeListener?.('destroyed', destroyed);
      speechTasks.delete(event.sender);
    }
  });
  handle('settings', () => publicSettings());
  function validateSettings({ apiKey = '', model, baseUrl }) {
    getModelProfile(model);
    baseUrl = normalizeBaseUrl(baseUrl);
    if (typeof apiKey !== 'string') throw new Error('API Key 格式无效。');
    apiKey = apiKey.trim();
    if (apiKey.length > 500 || /[^!-~]/.test(apiKey)) throw new Error('API Key 格式无效，请检查空格或换行。');
    if (!apiKey && baseUrl !== configuredBaseUrl()) throw new Error('请填写此地址对应的 API Key。');
    if (!apiKey && !publicSettings().hasKey) throw new Error('请填写 API Key。');
    return { apiKey, model, baseUrl };
  }
  handle('configure', draft => {
    if (active || speechTasks.size || chatTasks.size || voiceSessions.size) throw new Error('请等待当前任务结束后再修改配置。');
    const { apiKey, model, baseUrl } = validateSettings(draft);
    if (!isSecureStorageAvailable(safeStorage)) throw new Error('系统安全存储不可用，无法保存 Key。');
    const encryptedKey = apiKey ? safeStorage.encryptString(apiKey).toString('base64') : database.get('encryptedKey');
    database.set({ provider: 'qwen-omni', baseUrl, model, encryptedKey });
    database.delete('inputMode');
    return publicSettings();
  });
  handle('forget-key', () => {
    if (active || speechTasks.size || chatTasks.size || voiceSessions.size) throw new Error('请等待当前任务结束。');
    database.delete('encryptedKey');
    return publicSettings();
  });
  handle('test', async draft => {
    const { apiKey, model, baseUrl } = validateSettings(draft ?? publicSettings());
    const message = await checkConnection(apiKey || key(), baseUrl, model);
    return { message: `基础连接测试通过。${message}` };
  });
  handle('open', async ({ filePath, id }) => {
    if (filePath) return resolve(filePath);
    const record = records().find(item => item.id === id);
    if (!record) throw new Error('未找到报告。');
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
    if (!record) throw new Error('报告不存在。');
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
  handle('analyze', async ({ filePath, duration, videoUrl }, event) => {
    if (active) throw new Error('已有视频正在分析，请等待或取消。');
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('视频时长无效，请等待播放器加载时长。');
    const apiKey = key();
    const baseUrl = configuredBaseUrl();
    const model = database.get('model', DEFAULT_MODEL);
    const plan = createAnalysisPlan(model, videoUrl);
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
        const stats = await fs.promises.stat(record.path);
        const issue = videoInputIssue({ model, duration, bytes: stats.size, videoUrl, nativeCompression: process.platform === 'darwin' });
        if (issue) throw new Error(issue);
        const compress = !videoUrl?.trim() && exceedsInlineLimit(stats.size);
        const compressor = compress ? path.join(app.isPackaged ? path.dirname(process.execPath)
          : path.join(app.getAppPath(), 'native', '.build'), 'MirroVideoCompressor') : undefined;
        if (compress) Object.assign(plan, createAnalysisPlan(model, videoUrl, true));
        const report = await analyze({ apiKey, baseUrl, videoUrl, model, compressor, filePath: record.path, duration, signal: controller.signal, progress, onInvalidResponse: (response, inputMetadata) => {
          const current = records().find(item => item.id === record.id) || record;
          writeRecord({ ...current, pendingAnalysis: { response, ...inputMetadata, duration, model, baseUrl, promptVersion: analysisPromptVersion, sourceHash: record.hash, createdAt: new Date().toISOString() } });
        } });
        controller.signal.throwIfAborted();
        progress({ stage: 'save', message: '正在复核原视频并保存笔记…' });
        if (await fingerprint(record.path, controller.signal) !== record.hash) throw new Error('分析期间视频发生变化，报告未保存。');
        const version = { ...report, id: crypto.randomUUID(), createdAt: new Date().toISOString(), model, baseUrl, sourceHash: record.hash, duration, promptVersion: analysisPromptVersion };
        const current = records().find(item => item.id === record.id) || record;
        return saveAnalysis(current, version);
      });
    } catch (error) {
      failure = error; failedStage = currentStage; throw error;
    } finally {
      clearTimeout(timeout);
      active = null;
      progress({ stage: failure ? failedStage : 'complete', status: failure ? (failure.name === 'AbortError' ? 'cancelled' : 'failed') : 'complete', message: failure ? (failure.name === 'AbortError' ? '任务已取消。' : '处理未完成，请查看下方错误。') : '个人笔记已保存。', finishedAt: Date.now() });
    }
  });
  handle('recover', ({ id }) => {
    if (active) throw new Error('请等待当前分析任务结束。');
    const record = records().find(item => item.id === id);
    const pending = record?.pendingAnalysis;
    if (!pending || pending.sourceHash !== record.hash) throw new Error('没有可以重新解析的本地响应。');
    const report = parseReportResponse(pending.response, pending.duration, { requireSubtitle: pending.promptVersion >= analysisPromptVersion });
    const { response, ...metadata } = pending;
    return saveAnalysis(record, { ...report, promptVersion: 4, ...metadata, id: crypto.randomUUID(), usage: response.usage || null });
  });
  handle('save', ({ id, reportId, notes }) => {
    const record = records().find(item => item.id === id);
    const report = record?.reports.find(item => item.id === reportId);
    if (!report || !Array.isArray(notes) || notes.length !== report.notes.length) throw new Error('笔记版本不存在。');
    if (notes.some(text => typeof text !== 'string' || text.length > 100000)) throw new Error('笔记内容过长。');
    report.originalNotes ||= structuredClone(report.notes);
    report.notes = report.notes.map((item, index) => ({ ...item, text: notes[index] }));
    report.editedAt = new Date().toISOString();
    writeRecord(record);
    return record;
  });
  handle('subtitle-save', ({ id, text }) => {
    if (typeof text !== 'string' || !text.trim()) throw new Error('原字幕不能为空。');
    if (text.length > 2 * 1024 * 1024) throw new Error('原字幕内容过长。');
    const record = records().find(item => item.id === id);
    if (!record?.originalSubtitle) throw new Error('该视频暂无原字幕。');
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
  handle('frame', ({ id, reportId, index, image }) => {
    const record = records().find(item => item.id === id);
    const report = record?.reports.find(item => item.id === reportId);
    if (!report || !Number.isInteger(index) || index < 0 || index >= Math.min(6, report.notes.length) || typeof image !== 'string' || image.length > 150000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image)) throw new Error('无效的关键帧。');
    report.frames ||= {};
    report.frames[index] = image;
    writeRecord(record);
  });
  handle('export', async ({ id, reportId }) => {
    const record = records().find(item => item.id === id);
    const report = record?.reports.find(item => item.id === reportId);
    if (!report) throw new Error('报告不存在。');
    const result = await dialog.showSaveDialog({ defaultPath: '个人笔记.md', filters: [{ name: 'Markdown', extensions: ['md'] }] });
    if (!result.canceled) await fs.promises.writeFile(result.filePath, markdown(report), 'utf8');
    return !result.canceled;
  });
  return {
    validateRecordingTarget({ projectId, scriptVersionId }) {
      projects.script(projects.get(projectId), scriptVersionId);
    },
    async attachRecording(filePath, { projectId, scriptVersionId }) {
      const record = await resolve(filePath);
      return projects.attach(projects.get(projectId), record.id, scriptVersionId);
    },
  };
}
