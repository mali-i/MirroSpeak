const sse = value => new Response(`data: ${JSON.stringify(value)}\n\n`, { headers: { 'Content-Type': 'text/event-stream' } });
import test from 'node:test';
import { wavFixture } from './helpers/wav.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { EventEmitter } from 'node:events';

// Exercise real IPC orchestration with isolated in-memory Electron/Store boundaries.
test('IPC lifecycle: private key, report versions, edits, relocation, and provider configuration', async () => {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'videolog-ipc-')));
  const oldFetch = globalThis.fetch;
  const nativeWebSocket = globalThis.WebSocket;
  globalThis.__aiTest = { handlers: new Map(), listeners: new Map(), values: {}, chosen: null, cacheDir: dir };
  const electron = `
    const state = globalThis.__aiTest;
    export const ipcMain = { handle: (name, fn) => state.handlers.set(name, fn), on: (name, fn) => state.listeners.set(name, fn) };
    export const app = { getPath: () => state.cacheDir };
    export const shell = { openExternal: async url => { state.openedUrl = url; } };
    export const dialog = { showOpenDialog: async () => ({ canceled: false, filePaths: [state.chosen] }) };
    export const safeStorage = {
      isEncryptionAvailable: () => state.storageAvailable !== false,
      getSelectedStorageBackend: () => 'gnome_libsecret',
      encryptString: text => Buffer.from('encrypted:' + text),
      decryptString: bytes => {
        if (bytes.toString('base64') === state.unreadableCiphertext) throw new Error('Decryption failed');
        return bytes.toString().slice(10);
      },
    };
  `;
  const store = `export default class Store {
    get(key, fallback) { return structuredClone(globalThis.__aiTest.values[key] ?? fallback); }
    set(key, value) { if (typeof key === 'object') return Object.assign(globalThis.__aiTest.values, structuredClone(key)); globalThis.__aiTest.values[key] = structuredClone(value); }
    delete(key) { delete globalThis.__aiTest.values[key]; }
  }`;
  try {
    await build({ entryPoints: ['src/ai/main.mjs'], outfile: path.join(dir, 'main.mjs'), bundle: true, platform: 'node', format: 'esm', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" }, plugins: [{ name: 'electron-test-boundary', setup(b) {
      b.onResolve({ filter: /^(electron|electron-store)$/ }, args => ({ path: args.path, namespace: 'mock' }));
      b.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({ contents: args.path === 'electron' ? electron : store }));
    } }] });
    const { registerAI, galleryProjectIndex, movedVideo } = await import(path.join(dir, 'main.mjs'));
    globalThis.__aiTest.values.videos = [{
      id: 'legacy-video', reports: [],
      originalSubtitles: [{ reportId: 'old', text: '旧字幕' }, { reportId: 'latest', text: '当前字幕' }, { text: ' ' }],
    }];
    globalThis.__aiTest.values.speakingProjects = [{
      id: 'legacy-project', title: '旧口播', recordings: [], scripts: [],
      turns: [{ sources: { subtitles: [{ videoId: 'legacy-video', reportId: 'latest', name: '旧录制' }] } }],
    }];
    const ai = registerAI({ withDirectoryAccess: async (_path, fn) => fn(), getDirectoryAccessForPath: target => target.startsWith(dir) ? { path: dir } : null });
    assert.deepEqual(globalThis.__aiTest.values.videos[0], { id: 'legacy-video', reports: [], originalSubtitle: '当前字幕' });
    assert.deepEqual(globalThis.__aiTest.values.speakingProjects[0].turns[0].sources.subtitles, [{ videoId: 'legacy-video', name: '旧录制' }]);
    const events = [];
    const sender = Object.assign(new EventEmitter(), { mainFrame: {}, isDestroyed: () => false, send(_channel, event) { events.push(event); } });
    const senderEvent = { sender, senderFrame: sender.mainFrame };
    const invoke = async (action, data) => globalThis.__aiTest.handlers.get(`ai:${action}`)(senderEvent, data);
    globalThis.__aiTest.values.encryptedKey = Buffer.from('encrypted:old-provider-key').toString('base64');
    globalThis.__aiTest.values.baseUrl = 'https://old-provider.example';
    assert.equal((await invoke('settings')).data.hasKey, false);
    assert.equal((await invoke('settings')).data.baseUrl, '');
    assert.equal((await invoke('test')).success, false);
    assert.equal((await invoke('configure', { apiKey: 'private-key', model: 'qwen3.8-omni-flash', baseUrl: 'https://workspace.example/compatible-mode/v1' })).success, true);
    assert.equal(JSON.stringify((await invoke('settings')).data).includes('private-key'), false);
    assert.equal(globalThis.__aiTest.values.encryptedKey.includes('private-key'), false);
    assert.equal((await invoke('configure', { model: 'unknown-omni', baseUrl: 'https://workspace.example/compatible-mode/v1' })).success, false);
    assert.equal((await invoke('settings')).data.model, 'qwen3.8-omni-flash');
    const encryptedKeyBeforeFailure = globalThis.__aiTest.values.encryptedKey;
    globalThis.__aiTest.storageAvailable = false;
    assert.equal((await invoke('settings')).data.secureStorage, false);
    assert.equal((await invoke('configure', { apiKey: 'replacement-key', model: 'qwen3.8-omni-flash', baseUrl: 'https://workspace.example/compatible-mode/v1' })).success, false);
    assert.equal(globalThis.__aiTest.values.encryptedKey, encryptedKeyBeforeFailure);
    assert.equal((await invoke('test')).success, false);
    globalThis.__aiTest.storageAvailable = true;
    const filePath = path.join(dir, 'original.mp4');
    await fs.writeFile(filePath, 'video');
    const original = (await invoke('open', { filePath })).data;
    assert.equal(original.sizeBytes, 5);
    assert.equal((await invoke('open', { id: original.id })).data.sizeBytes, 5);
    const created = await invoke('annotation-save', { id: original.id, annotation: { timeMs: 2000, text: '出处来自微博', links: [{ url: 'https://weibo.com/example', title: '原微博' }] } });
    assert.equal(created.success, true, created.error);
    const annotation = created.data[0];
    assert.equal((await invoke('annotation-link', { url: 'javascript:alert(1)' })).success, false);
    assert.equal((await invoke('annotation-link', { url: annotation.links[0].url })).success, true);
    assert.equal(globalThis.__aiTest.openedUrl, annotation.links[0].url);
    assert.equal(original.reports.length, 0);
    assert.deepEqual((await invoke('open', { filePath })).data.annotations, [annotation]);
    const editedAnnotation = await invoke('annotation-save', { id: original.id, annotation: { ...annotation, text: '已核对：出处来自微博' } });
    assert.equal(editedAnnotation.data[0].id, annotation.id);
    assert.equal(editedAnnotation.data[0].createdAt, annotation.createdAt);
    Object.assign(annotation, editedAnnotation.data[0]);
    const part = { title: '原意', text: '我的计划还没确定。', takeaway: '核心意思', type: '观点', sources: [{ startSeconds: 0, endSeconds: 5 }] };
    globalThis.__aiTest.urls = [];
    let modelSubtitle = '呃，我现在还不能确定。\n要再等等。';
    globalThis.fetch = async (url, options) => {
      globalThis.__aiTest.urls.push(url);
      if (options.method !== 'POST') return Response.json({ data: [{ id: 'qwen3.8-omni-flash' }] });
      return sse({ choices: [{ index: 0, finish_reason: 'stop', delta: { content: JSON.stringify({ title: '笔记', summary: '摘要', schemaVersion: 2, originalSubtitle: modelSubtitle, uncertainties: [], materials: [part], notes: [part] }) } }] });
    };
    const analyzed = await invoke('analyze', { filePath, duration: 10 });
    assert.equal(analyzed.success, true, analyzed.error);
    assert.equal(events.at(-1).status, 'complete');
    assert(events.some(event => event.stage === 'save'));
    assert(events.every(event => event.plan.model === 'qwen3.8-omni-flash'));
    assert(events.every(event => !event.plan.steps.some(step => step.id === 'transcribe')));
    assert(events.at(-1).finishedAt >= events[0].startedAt);
    const first = analyzed.data.reports[0];
    const storedVideo = globalThis.__aiTest.values.videos.find(item => item.id === original.id);
    storedVideo.originalSubtitles = [{ reportId: first.id, text: storedVideo.originalSubtitle }];
    delete storedVideo.originalSubtitle;
    const migratedAfterStartup = await invoke('open', { id: original.id });
    assert.equal(migratedAfterStartup.data.originalSubtitle, analyzed.data.originalSubtitle);
    assert.equal(migratedAfterStartup.data.originalSubtitles, undefined);
    assert.equal(globalThis.__aiTest.values.videos.find(item => item.id === original.id).originalSubtitles, undefined);
    assert.equal(first.originalSubtitle, undefined);
    assert.equal(analyzed.data.originalSubtitle, '呃，我现在还不能确定。\n要再等等。');
    assert.equal(analyzed.data.originalSubtitles, undefined);
    const analysisFetch = globalThis.fetch;
    let speechCalls = 0;
    const wav = wavFixture();
    const speechInput = { id: original.id, reportId: first.id, topic: 0, index: 0, requestId: 'read-one' };
    globalThis.fetch = async (_url, options) => {
      if (options.method === 'POST') { speechCalls++; return Response.json({ output: { audio: { url: 'https://audio.example/file.wav' } } }); }
      assert.equal(options.headers, undefined);
      return new Response(wav);
    };
    assert.equal((await invoke('tts', { ...speechInput, reportId: 'missing' })).success, false);
    assert.equal(speechCalls, 0);
    const spoken = await invoke('tts', speechInput);
    assert.equal(spoken.success, true, spoken.error);
    assert.equal(spoken.data.cached, false);
    assert.equal((await invoke('tts', speechInput)).data.cached, true);
    assert.equal(speechCalls, 1);
    globalThis.fetch = async (_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    });
    const pendingSpeech = invoke('tts', { ...speechInput, topic: null, requestId: 'cancel-me' });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal((await invoke('forget-key')).success, false);
    await invoke('tts-cancel', { requestId: 'cancel-me' });
    assert.equal((await pendingSpeech).success, false);
    globalThis.fetch = analysisFetch;

    await invoke('save', { id: original.id, reportId: first.id, notes: ['用户修改过的内容'] });
    const moved = path.join(dir, 'renamed.mp4'); await fs.rename(filePath, moved); movedVideo(filePath, moved);
    modelSubtitle = '再次分析得到的字幕。';
    const second = await invoke('analyze', { filePath: moved, duration: 10 });
    assert.equal(second.success, true, second.error);
    assert.equal(events.at(-1).status, 'complete');
    assert.equal(second.data.id, original.id);
    assert.equal(second.data.reports.length, 2);
    assert.equal(second.data.originalSubtitle, modelSubtitle);
    assert.equal(second.data.originalSubtitles, undefined);
    assert.deepEqual(second.data.annotations, [annotation]);
    assert.equal(second.data.reports[0].notes[0].text, '用户修改过的内容');
    assert.equal(second.data.reports[0].originalNotes[0].text, part.text);
    await invoke('test');
    const relocated = path.join(dir, 'relocated.mp4'); await fs.rename(moved, relocated);
    assert.equal((await invoke('open', { id: original.id })).data.missing, true);
    const other = path.join(dir, 'different.mp4'); await fs.writeFile(other, 'other');
    globalThis.__aiTest.chosen = other;
    assert.equal((await invoke('relink', { id: original.id })).success, false);
    globalThis.__aiTest.chosen = relocated;
    assert.equal((await invoke('relink', { id: original.id })).data.id, original.id);
    assert.equal((await invoke('open', { id: original.id })).data.missing, false);
    assert.equal((await invoke('configure', { model: 'qwen3.8-omni-flash', baseUrl: 'https://new.example/compatible-mode/v1' })).success, false);
    const draft = { model: 'qwen3.8-omni-flash', baseUrl: 'https://new.example/compatible-mode/v1' };
    const previousSettings = (await invoke('settings')).data;
    const previousKey = globalThis.__aiTest.values.encryptedKey;
    globalThis.__aiTest.urls = [];
    assert.equal((await invoke('test', draft)).success, false);
    assert.equal((await invoke('test', { ...draft, apiKey: 'bad key' })).success, false);
    assert.deepEqual(globalThis.__aiTest.urls, []);
    assert.equal((await invoke('test', { ...draft, apiKey: 'draft-key' })).success, true);
    assert.deepEqual(globalThis.__aiTest.urls, [draft.baseUrl + '/models']);
    assert.deepEqual((await invoke('settings')).data, previousSettings);
    assert.equal(globalThis.__aiTest.values.encryptedKey, previousKey);
    const configured = await invoke('configure', { model: 'qwen3.8-omni-flash', baseUrl: 'https://new.example/compatible-mode/v1/', apiKey: 'new-key' });
    assert.equal(configured.data.baseUrl, 'https://new.example/compatible-mode/v1');
    globalThis.__aiTest.urls = [];
    assert.equal((await invoke('test')).success, true);
    const proxied = await invoke('analyze', { filePath: relocated, duration: 10 });
    assert.equal(proxied.success, true, proxied.error);
    assert(globalThis.__aiTest.urls.every(url => url.startsWith('https://new.example/compatible-mode/v1/')));
    modelSubtitle = '';
    const emptySubtitle = await invoke('analyze', { filePath: relocated, duration: 10 });
    assert.equal(emptySubtitle.success, true, emptySubtitle.error);
    assert.equal(emptySubtitle.data.originalSubtitle, proxied.data.originalSubtitle);
    modelSubtitle = '补录的字幕。';
    const stored = globalThis.__aiTest.values.videos.find(item => item.id === original.id);
    const json = JSON.stringify({ title: '恢复笔记', summary: '摘要', schemaVersion: 2, originalSubtitle: '我、我可能还得再等等。\n  目前还没决定。', uncertainties: [], materials: [], notes: [part] });
    stored.pendingAnalysis = { response: { choices: [{ finish_reason: 'stop', message: { content: '```json\n' + json + '\n```' } }] }, duration: 10, model: 'qwen3.8-omni-flash', promptVersion: 5, sourceHash: stored.hash, createdAt: new Date().toISOString() };
    const callsBeforeRecovery = globalThis.__aiTest.urls.length;
    const recovered = await invoke('recover', { id: original.id });
    assert.equal(recovered.success, true, recovered.error);
    assert.equal(recovered.data.reports.at(-1).title, '恢复笔记');
    assert.equal(recovered.data.pendingAnalysis, undefined);
    assert.equal(recovered.data.originalSubtitle, JSON.parse(json).originalSubtitle);
    assert.equal(recovered.data.originalSubtitles, undefined);
    assert.equal(globalThis.__aiTest.urls.length, callsBeforeRecovery);
    const subtitleEdit = { id: original.id, text: '我说的是可能。\n  要看情况。' };
    assert.equal((await invoke('subtitle-save', { ...subtitleEdit, text: ' ' })).success, false);
    assert.equal((await invoke('subtitle-save', { ...subtitleEdit, id: 'unknown' })).success, false);
    const savedSubtitle = await invoke('subtitle-save', subtitleEdit);
    assert.equal(savedSubtitle.data, subtitleEdit.text);
    const reopened = await invoke('open', { id: original.id });
    assert.deepEqual(reopened.data.reports, recovered.data.reports);
    assert.equal(reopened.data.originalSubtitle, savedSubtitle.data);
    assert.equal(reopened.data.originalSubtitles, undefined);
    const otherVideo = (await invoke('open', { filePath: other })).data;
    await testVideoChat(invoke, reopened.data, otherVideo.id);
    await testSpeakingProject({ invoke, ai, original, recovered: reopened, relocated, other, galleryProjectIndex });
    assert.equal((await invoke('annotation-delete', { id: original.id, annotationId: annotation.id })).data.length, 0);
    await fs.writeFile(relocated, 'changed');
    assert.equal((await invoke('open', { id: original.id })).data.missing, true);
    const longerVideo = await invoke('analyze', { filePath: relocated, duration: 901 });
    assert.equal(longerVideo.success, true, longerVideo.error);
    assert.equal((await invoke('analyze', { filePath: relocated, duration: 0 })).success, false);

    let socket;
    globalThis.WebSocket = class extends EventTarget {
      constructor(url, options) {
        super();
        this.url = url;
        this.options = options;
        this.sent = [];
        this.readyState = 0;
        socket = this;
      }
      send(data) { this.sent.push(JSON.parse(data)); }
      open() { this.readyState = 1; this.dispatchEvent(new Event('open')); }
      receive(data) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) })); }
      close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
    };
    const voiceRequest = { sessionId: 'voice-1', videoId: original.id, reportId: first.id, position: 7.4 };
    const oldCiphertext = globalThis.__aiTest.values.encryptedKey;
    globalThis.__aiTest.unreadableCiphertext = oldCiphertext;
    const failedVoice = await invoke('video-voice-start', voiceRequest);
    assert.equal(failedVoice.success, false);
    assert.match(failedVoice.error, /请在设置中重新输入 Key 并保存配置/);
    assert.equal(globalThis.__aiTest.values.encryptedKey, oldCiphertext);
    assert.equal(socket, undefined);
    assert.equal((await invoke('configure', { apiKey: 'voice-test-key', model: 'qwen3.8-omni-flash',
      baseUrl: 'https://ws-test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1' })).success, true);
    assert.equal((await invoke('video-voice-start', { ...voiceRequest, reportId: 'other-video-report' })).success, false);
    const started = await invoke('video-voice-start', voiceRequest);
    assert.equal(started.success, true, started.error);
    assert.equal(socket.url, 'wss://ws-test.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime?model=qwen-audio-3.1-realtime-flash');
    assert.equal(socket.options.headers.Authorization, 'Bearer voice-test-key');
    socket.open();
    assert.equal(socket.sent[0].type, 'session.update');
    const context = JSON.parse(socket.sent[0].session.instructions.split('\n').at(-1));
    assert.equal(context.开始对话时的播放进度秒数, 7);
    assert.equal(context.原字幕, (await invoke('open', { id: original.id })).data.originalSubtitle);
    assert.match(context.视频笔记, /笔记/);
    const videoTarget = { videoId: original.id, reportId: first.id };
    const existingTurns = (await invoke('video-chat-open', videoTarget)).data.turns;
    assert.deepEqual(context.最近的问答.at(-1), { 问: existingTurns.at(-1).question, 答: existingTurns.at(-1).answer });
    assert.match((await invoke('video-chat', { ...videoTarget, question: '文字追问' })).error, /结束实时语音/);
    const append = (event, sessionId) => globalThis.__aiTest.listeners.get('ai:video-voice-audio')(event, {
      sessionId, pcm: new Uint8Array([0, 255]),
    });
    append(senderEvent, voiceRequest.sessionId);
    assert.equal(socket.sent.length, 1);
    socket.receive({ type: 'session.updated' });
    append({ ...senderEvent, senderFrame: {} }, voiceRequest.sessionId);
    append(senderEvent, 'stale');
    assert.equal(socket.sent.length, 1);
    append(senderEvent, voiceRequest.sessionId);
    assert.deepEqual(socket.sent[1], { type: 'input_audio_buffer.append', audio: 'AP8=' });
    socket.receive({ type: 'response.audio.delta', delta: 'AP8=' });
    assert.deepEqual(events.at(-1), { sessionId: voiceRequest.sessionId, event: { type: 'response.audio.delta', delta: 'AP8=' } });

    socket.receive({ type: 'input_audio_buffer.speech_started', item_id: 'question-1' });
    socket.receive({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'question-1', text: '换个', stash: '开场' });
    assert.equal(events.at(-2).draft.question, '换个开场');
    socket.receive({ type: 'input_audio_buffer.committed', item_id: 'question-1' });
    socket.receive({ type: 'response.created', response: { id: 'reply-1' } });
    socket.receive({ type: 'response.audio_transcript.delta', response_id: 'reply-1', delta: '从一个故事' });
    assert.equal(events.at(-2).draft.answer, '从一个故事');
    socket.receive({ type: 'response.done', response: {
      id: 'reply-1', status: 'completed', output: [{ content: [{ type: 'audio', transcript: '从一个故事讲起。' }] }],
    } });
    assert.equal((await invoke('video-chat-open', videoTarget)).data.turns.length, existingTurns.length);
    const finalRecognition = { type: 'conversation.item.input_audio_transcription.completed', item_id: 'question-1', transcript: '换个开场。' };
    socket.receive(finalRecognition);
    const savedVoice = events.at(-2).turn;
    assert.equal(savedVoice.mode, 'voice');
    assert.equal(savedVoice.question, '换个开场。');
    assert.equal(savedVoice.answer, '从一个故事讲起。');
    assert.equal(savedVoice.sources.reports[0].reportId, first.id);
    socket.receive(finalRecognition);

    socket.receive({ type: 'input_audio_buffer.committed', item_id: 'question-2' });
    socket.receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'question-2', transcript: '第二个问题' });
    socket.receive({ type: 'response.created', response: { id: 'reply-2' } });
    socket.receive({ type: 'response.audio_transcript.delta', response_id: 'reply-2', delta: '被打断的回复' });
    socket.receive({ type: 'response.done', response: { id: 'reply-2', status: 'cancelled' } });
    assert.equal(events.at(-2).draft.discard, true);
    await invoke('video-voice-stop', { sessionId: 'stale' });
    assert.equal(socket.readyState, 1);
    await invoke('video-voice-stop', { sessionId: voiceRequest.sessionId });
    assert.equal(socket.readyState, 3);
    assert.equal(sender.listenerCount('did-start-navigation'), 0);
    assert.deepEqual((await invoke('video-chat-open', videoTarget)).data.turns, [...existingTurns, savedVoice]);
    let followUpMessages;
    globalThis.fetch = async (_url, options) => {
      followUpMessages = JSON.parse(options.body).messages;
      return sse({ choices: [{ index: 0, finish_reason: 'stop', delta: { content: '可以这样改。' } }] });
    };
    assert.equal((await invoke('video-chat', { ...videoTarget, question: '再说短一些' })).success, true);
    assert.equal(followUpMessages.at(-2).content, savedVoice.answer);
  } finally { globalThis.fetch = oldFetch; globalThis.WebSocket = nativeWebSocket; delete globalThis.__aiTest; await fs.rm(dir, { recursive: true, force: true }); }
});

async function testVideoChat(invoke, video, otherId) {
  const request = { videoId: video.id };
  const other = { videoId: otherId };
  const analysisFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (_url, { body }) => {
    requests.push(JSON.parse(body));
    return sse({ choices: [{ index: 0, finish_reason: 'stop', delta: { content: '视频要点。' } }] });
  };
  try {
    assert.deepEqual((await invoke('video-chat-open', request)).data, { turns: [], recordings: [] });
    assert.equal((await invoke('video-chat', { ...other, question: '视频讲了什么？' })).success, false);
    assert.equal((await invoke('video-chat', { ...other, question: '引用原话', subtitleVideoIds: [video.id] })).success, false);
    assert.equal(requests.length, 0);

    const reportId = video.reports.at(-1).id;
    const first = await invoke('video-chat', { ...request, reportId, question: '视频讲了什么？' });
    assert.equal(first.success, true, first.error);
    assert.deepEqual(first.data[0].sources.reports.map(item => item.reportId), [reportId]);
    assert.deepEqual(JSON.parse(requests[0].messages.at(-1).content).context.currentVideo, { videoId: video.id, name: video.name });
    assert.doesNotMatch(JSON.stringify(requests[0]), /data:;base64|video_url/);

    const followUp = await invoke('video-chat', { ...request, subtitleVideoIds: [video.id], question: '引用原话' });
    assert.equal(followUp.success, true, followUp.error);
    assert.equal(requests[1].messages[2].content, first.data[0].answer);
    assert.equal(JSON.parse(requests[1].messages.at(-1).content).context.subtitles[0].text, video.originalSubtitle);

    assert.deepEqual((await invoke('video-chat-open', request)).data.turns, followUp.data);
    assert.deepEqual((await invoke('video-chat-open', other)).data.turns, []);
    assert.equal((await invoke('project-open', request)).data.project, null);
  } finally {
    globalThis.fetch = analysisFetch;
  }
}

async function testSpeakingProject({ invoke, ai, original, recovered, relocated, other, galleryProjectIndex }) {
  const creation = await invoke('project-create', { videoId: original.id, title: '试讲练习' });
  assert.equal(creation.success, true, creation.error);
  const { id } = creation.data;
  assert.equal(galleryProjectIndex()[relocated], '试讲练习');
  assert.equal((await invoke('project-create', { videoId: original.id, title: '重复归属' })).success, false);
  assert.deepEqual((await invoke('project-open', { videoId: original.id })).data.project.recordings.map(item => item.videoId), [original.id]);

  const reportId = recovered.data.reports.at(-1).id;
  const request = { id, videoId: original.id, reportId };
  const analysisFetch = globalThis.fetch;
  const requests = [];
  try {
    globalThis.fetch = async (_url, { body }) => {
      requests.push(JSON.parse(body));
      return sse({ choices: [{ index: 0, finish_reason: 'stop', delta: { content: '这是一份口播稿。' } }] });
    };
    const result = await invoke('project-chat', { ...request, question: '整理一份脚本' });
    assert.equal(result.success, true, result.error);
    assert.equal(result.data.turns[0].sources.reports[0].reportId, reportId);
    assert.match(requests[0].messages.at(-1).content, /恢复笔记/);
    assert.equal(JSON.parse(requests[0].messages.at(-1).content).context.subtitles, undefined);
    assert.doesNotMatch(JSON.stringify(requests[0]), /data:;base64|video_url/);
    const script = await invoke('project-script', { id, text: result.data.turns[0].answer });
    assert.equal(script.success, true, script.error);
    const scriptVersionId = script.data.scripts[0].id;
    assert.throws(() => ai.validateRecordingTarget({ projectId: id, scriptVersionId: 'missing' }));
    ai.validateRecordingTarget({ projectId: id, scriptVersionId });
    const linked = await ai.attachRecording(other, { projectId: id, scriptVersionId });
    const retake = linked.recordings.find(item => item.videoId !== original.id);
    assert.equal(retake.scriptVersionId, scriptVersionId);
    assert.equal(galleryProjectIndex()[other], '试讲练习');
    assert.equal(retake.hasSubtitle, false);
    assert.equal(linked.recordings.find(item => item.videoId === original.id).hasSubtitle, true);
    const subtitleVideoIds = [original.id];
    assert.equal((await invoke('project-chat', { ...request, subtitleVideoIds: ['outside'], question: '原话是什么？' })).success, false);
    assert.equal((await invoke('project-chat', { ...request, subtitleVideoIds: [retake.videoId], question: '原话是什么？' })).success, false);
    assert.equal(requests.length, 1);

    const continuation = await invoke('project-chat', {
      id, videoId: retake.videoId,
      subtitleVideoIds, scriptVersionId, question: '把它改得更口语化',
    });
    assert.equal(continuation.success, true, continuation.error);
    assert.equal(continuation.data.turns.length, 2);
    assert.equal(requests[1].messages[2].content, '这是一份口播稿。');
    const { context } = JSON.parse(requests[1].messages.at(-1).content);
    assert.deepEqual(context.reports, []);
    assert.deepEqual(context.subtitles, [{
      videoId: original.id, name: path.basename(relocated), text: recovered.data.originalSubtitle,
    }]);
    assert.deepEqual(continuation.data.turns[1].sources.subtitles, [{ videoId: original.id, name: path.basename(relocated) }]);

    globalThis.fetch = analysisFetch;
    const retakeAnalysis = await invoke('analyze', { filePath: other, duration: 10 });
    assert.equal(retakeAnalysis.success, true, retakeAnalysis.error);
    const retakeSubtitle = retakeAnalysis.data.originalSubtitle;
    globalThis.fetch = async (_url, { body }) => {
      requests.push(JSON.parse(body));
      return sse({ choices: [{ index: 0, finish_reason: 'stop', delta: { content: '两次录制的原话。' } }] });
    };
    const multiple = await invoke('project-chat', {
      id, videoId: retake.videoId, question: '比较两段原字幕',
      subtitleVideoIds: [...subtitleVideoIds, retake.videoId],
    });
    assert.equal(multiple.success, true, multiple.error);
    const multipleContext = JSON.parse(requests[2].messages.at(-1).content).context;
    assert.deepEqual(multipleContext.reports, []);
    assert.deepEqual(multipleContext.subtitles.map(({ videoId, text }) => [videoId, text]), [
      [original.id, recovered.data.originalSubtitle],
      [retake.videoId, retakeSubtitle],
    ]);
    const previousUser = requests[2].messages.filter(message => message.role === 'user').at(-2);
    assert.deepEqual(JSON.parse(previousUser.content).sources.subtitles, continuation.data.turns[1].sources.subtitles);

    globalThis.fetch = async () => sse({ choices: [{ index: 0, finish_reason: 'length', delta: { content: '未完成' } }] });
    assert.equal((await invoke('project-chat', { ...request, question: '再改一次' })).success, false);
    assert.equal((await invoke('project-open', { videoId: retake.videoId })).data.project.turns.length, 3);
    assert.equal((await invoke('video-chat-open', { videoId: original.id })).data.turns.length, 2);
    assert.equal((await invoke('video-chat-open', { videoId: retake.videoId })).data.turns.length, 0);
    assert.equal((await invoke('project-remove', { id, videoId: retake.videoId })).success, true);
    assert.equal((await invoke('project-open', { videoId: retake.videoId })).data.project, null);
    assert.equal(await fs.readFile(other, 'utf8'), 'other');
  } finally {
    globalThis.fetch = analysisFetch;
  }
}
