const sse = value => new Response(`data: ${JSON.stringify(value)}\n\n`, { headers: { 'Content-Type': 'text/event-stream' } });
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { EventEmitter } from 'node:events';

// Exercise real IPC orchestration with isolated in-memory Electron/Store boundaries.
test('IPC lifecycle: private key, video text, edits, relocation, and provider configuration', async () => {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'videolog-ipc-')));
  const oldFetch = globalThis.fetch;
  const nativeWebSocket = globalThis.WebSocket;
  globalThis.__aiTest = { storageCalls: [], handlers: new Map(), listeners: new Map(), values: {}, chosen: null, cacheDir: dir };
  const electron = `
    const state = globalThis.__aiTest;
    export const ipcMain = { handle: (name, fn) => state.handlers.set(name, fn), on: (name, fn) => state.listeners.set(name, fn) };
    export const app = { getAppPath: () => state.cacheDir, getPath: () => state.cacheDir };
    export const shell = { openExternal: async url => { state.openedUrl = url; } };
    export const dialog = { showOpenDialog: async () => ({ canceled: false, filePaths: [state.chosen] }) };
    export const safeStorage = new Proxy({
      isEncryptionAvailable: () => state.storageAvailable !== false,
      getSelectedStorageBackend: () => 'gnome_libsecret',
      encryptString: text => Buffer.from('encrypted:' + text),
      decryptString: bytes => {
        if (bytes.toString('base64') === state.unreadableCiphertext) throw new Error('Decryption failed');
        return bytes.toString().slice(10);
      },
    }, {
      get(target, name) {
        state.storageCalls.push(name);
        return target[name];
      },
    });
  `;
  const store = `export default class Store {
    get(key, fallback) { return structuredClone(globalThis.__aiTest.values[key] ?? fallback); }
    set(key, value) { if (typeof key === 'object') return Object.assign(globalThis.__aiTest.values, structuredClone(key)); globalThis.__aiTest.values[key] = structuredClone(value); }
    delete(key) { delete globalThis.__aiTest.values[key]; }
  }`;
  try {
    await fs.mkdir(path.join(dir, 'native/.build'), { recursive: true });
    await fs.writeFile(path.join(dir, 'native/.build/MirroAudioExtractor'), '#!/bin/sh\nprintf audio > "$2"\n', { mode: 0o700 });
    await build({ entryPoints: ['src/ai/main.mjs'], outfile: path.join(dir, 'main.mjs'), bundle: true, platform: 'node', format: 'esm', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" }, plugins: [{ name: 'electron-test-boundary', setup(b) {
      b.onResolve({ filter: /^(electron|electron-store)$/ }, args => ({ path: args.path, namespace: 'mock' }));
      b.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({ contents: args.path === 'electron' ? electron : store }));
    } }] });
    const { registerAI, movedVideo } = await import(path.join(dir, 'main.mjs'));
    registerAI({ withDirectoryAccess: async (_path, fn) => fn(), getDirectoryAccessForPath: target => target.startsWith(dir) ? { path: dir } : null });
    const events = [];
    const sender = Object.assign(new EventEmitter(), { mainFrame: {}, isDestroyed: () => false, send(_channel, event) { events.push(event); } });
    const senderEvent = { sender, senderFrame: sender.mainFrame };
    const invoke = async (action, data) => globalThis.__aiTest.handlers.get(`ai:${action}`)(senderEvent, data);
    globalThis.__aiTest.values.encryptedKey = Buffer.from('encrypted:old-provider-key').toString('base64');
    globalThis.__aiTest.values.baseUrl = 'https://old-provider.example';
    assert.equal((await invoke('settings')).data.hasKey, false);
    assert.equal((await invoke('settings')).data.baseUrl, '');
    assert.equal((await invoke('settings')).data.provider, '');
    assert.equal((await invoke('settings')).data.model, '');
    assert.deepEqual(globalThis.__aiTest.storageCalls, []);
    assert.equal((await invoke('test')).success, false);
    assert.equal((await invoke('open-key-console', { url: 'https://example.com' })).success, true);
    assert.equal(globalThis.__aiTest.openedUrl, 'https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key');
    for (const [document, host] of [['privacy', 'terms.aliyun.com'], ['agreement', 'terms.alicdn.com']]) {
      assert.equal((await invoke('open-bailian-terms', document)).success, true);
      assert.equal(new URL(globalThis.__aiTest.openedUrl).origin, 'https://' + host);
    }
    assert.equal((await invoke('open-bailian-terms', 'https://example.org')).success, false);
    globalThis.fetch = async () => Response.json({ data: [{ id: 'qwen3.8-omni-flash' }] });
    assert.equal((await invoke('configure', { apiKey: 'private-key', model: 'qwen3.8-omni-flash', baseUrl: 'https://workspace.example/compatible-mode/v1' })).success, true);
    assert.equal(JSON.stringify((await invoke('settings')).data).includes('private-key'), false);
    assert.equal(globalThis.__aiTest.values.encryptedKey.includes('private-key'), false);
    assert.equal((await invoke('configure', { model: 'unknown-omni', baseUrl: 'https://workspace.example/compatible-mode/v1' })).success, false);
    assert.equal((await invoke('settings')).data.model, 'qwen3.8-omni-flash');
    Object.assign(globalThis.__aiTest.values, { provider: 'qwen-omni', model: 'qwen3.5-omni-plus' });
    assert.equal((await invoke('settings')).data.model, 'qwen3.8-omni-flash');
    const encryptedKeyBeforeFailure = globalThis.__aiTest.values.encryptedKey;
    globalThis.__aiTest.storageAvailable = false;
    assert.ok(globalThis.__aiTest.storageCalls.includes('encryptString'));
    globalThis.__aiTest.storageCalls.length = 0;
    const settings = (await invoke('settings')).data;
    assert.equal(settings.hasKey, true);
    assert.equal('secureStorage' in settings, false);
    assert.deepEqual(globalThis.__aiTest.storageCalls, []);
    assert.equal((await invoke('configure', { apiKey: 'replacement-key', model: 'qwen3.8-omni-flash', baseUrl: 'https://workspace.example/compatible-mode/v1' })).success, false);
    assert.equal(globalThis.__aiTest.values.encryptedKey, encryptedKeyBeforeFailure);
    assert.equal((await invoke('test')).success, false);
    globalThis.__aiTest.storageAvailable = true;
    const filePath = path.join(dir, 'original.mp4');
    await fs.writeFile(filePath, 'video');
    const original = (await invoke('open', { filePath })).data;
    assert.equal(original.sizeBytes, 5);
    assert.deepEqual(globalThis.__aiTest.values.videos ?? [], []);
    assert.equal((await invoke('open', { filePath })).data.id, original.id);
    assert.equal((await invoke('open', { id: original.id })).data.sizeBytes, 5);
    const created = await invoke('annotation-save', { id: original.id, annotation: { timeMs: 2000, text: '出处来自微博', links: [{ url: 'https://weibo.com/example', title: '原微博' }] } });
    assert.equal(created.success, true, created.error);
    assert.equal(globalThis.__aiTest.values.videos.length, 1);
    assert.deepEqual(await invoke('annotation-delete', { id: original.id, annotationId: created.data[0].id }), { success: true, data: [] });
    assert.deepEqual(globalThis.__aiTest.values.videos, []);
    const annotation = (await invoke('annotation-save', { id: original.id, annotation: { timeMs: 2000, text: '出处来自微博', links: created.data[0].links } })).data[0];
    assert.equal((await invoke('annotation-link', { url: 'javascript:alert(1)' })).success, false);
    assert.equal((await invoke('annotation-link', { url: annotation.links[0].url })).success, true);
    assert.equal(globalThis.__aiTest.openedUrl, annotation.links[0].url);
    assert.equal('reports' in original, false);
    assert.deepEqual((await invoke('open', { filePath })).data.annotations, [annotation]);
    const editedAnnotation = await invoke('annotation-save', { id: original.id, annotation: { ...annotation, text: '已核对：出处来自微博' } });
    assert.equal(editedAnnotation.data[0].id, annotation.id);
    assert.equal(editedAnnotation.data[0].createdAt, annotation.createdAt);
    Object.assign(annotation, editedAnnotation.data[0]);
    globalThis.__aiTest.urls = [];
    let modelSubtitle = '呃，我现在还不能确定。\n要再等等。';
    globalThis.fetch = async (url, options) => {
      globalThis.__aiTest.urls.push(url);
      if (options.method !== 'POST') return Response.json({ data: [{ id: 'qwen3.8-omni-flash' }] });
      return sse({ choices: [{ index: 0, finish_reason: 'stop', delta: { content: JSON.stringify({ originalSubtitle: modelSubtitle }) } }] });
    };
    const analyzed = await invoke('analyze', { filePath, duration: 10 });
    assert.equal(analyzed.success, true, analyzed.error);
    assert.equal(events.at(-1).status, 'complete');
    assert(events.some(event => event.stage === 'save'));
    assert(events.every(event => event.plan.model === 'qwen3.8-omni-flash'));
    assert(events.every(event => !event.plan.steps.some(step => step.id === 'transcribe')));
    assert(events.at(-1).finishedAt >= events[0].startedAt);
    assert.equal('reports' in analyzed.data, false);
    assert.equal(globalThis.__aiTest.values.videos.length, 1);
    assert.equal(analyzed.data.originalSubtitle, '呃，我现在还不能确定。\n要再等等。');
    assert.equal(analyzed.data.originalSubtitles, undefined);
    const moved = path.join(dir, 'renamed.mp4'); await fs.rename(filePath, moved); movedVideo(filePath, moved);
    modelSubtitle = '再次分析得到的字幕。';
    const second = await invoke('analyze', { filePath: moved, duration: 10 });
    assert.equal(second.success, true, second.error);
    assert.equal(events.at(-1).status, 'complete');
    assert.equal(second.data.id, original.id);
    assert.equal('reports' in second.data, false);
    assert.equal(second.data.originalSubtitle, modelSubtitle);
    assert.equal(second.data.originalSubtitles, undefined);
    assert.deepEqual(second.data.annotations, [annotation]);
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
    const workingFetch = globalThis.fetch;
    for (const response of [new Response(null, { status: 401 }), Response.json({ data: [] })]) {
      globalThis.fetch = async () => response;
      assert.equal((await invoke('configure', { ...draft, apiKey: 'invalid' })).success, false);
      assert.deepEqual((await invoke('settings')).data, previousSettings);
      assert.equal(globalThis.__aiTest.values.encryptedKey, previousKey);
    }
    globalThis.fetch = workingFetch;
    const configured = await invoke('configure', { model: 'qwen3.8-omni-flash', baseUrl: 'https://new.example/compatible-mode/v1/', apiKey: 'new-key' });
    assert.equal(configured.data.baseUrl, 'https://new.example/compatible-mode/v1');
    globalThis.__aiTest.urls = [];
    assert.equal((await invoke('test')).success, true);
    const proxied = await invoke('analyze', { filePath: relocated, duration: 10 });
    assert.equal(proxied.success, true, proxied.error);
    assert.deepEqual(globalThis.__aiTest.urls, [draft.baseUrl + '/models', 'https://new.example/compatible-mode/v1/chat/completions']);
    modelSubtitle = '';
    const emptySubtitle = await invoke('analyze', { filePath: relocated, duration: 10 });
    assert.match(emptySubtitle.error, /未识别到口述/);
    assert.equal((await invoke('open', { id: original.id })).data.originalSubtitle, proxied.data.originalSubtitle);
    modelSubtitle = '补录的字幕。';
    const stored = globalThis.__aiTest.values.videos.find(item => item.id === original.id);
    const json = JSON.stringify({ originalSubtitle: '我、我可能还得再等等。\n  目前还没决定。' });
    stored.pendingAnalysis = { response: { choices: [{ finish_reason: 'stop', message: { content: '```json\n' + json + '\n```' } }] }, sourceHash: stored.hash };
    const callsBeforeRecovery = globalThis.__aiTest.urls.length;
    const recovered = await invoke('recover', { id: original.id });
    assert.equal(recovered.success, true, recovered.error);
    assert.equal('reports' in recovered.data, false);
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
    assert.equal('reports' in reopened.data, false);
    assert.equal(reopened.data.originalSubtitle, savedSubtitle.data);
    assert.equal(reopened.data.originalSubtitles, undefined);
    const otherVideo = (await invoke('open', { filePath: other })).data;
    await testVideoChat(invoke, reopened.data, otherVideo.id);
    assert.equal((await invoke('annotation-delete', { id: original.id, annotationId: annotation.id })).data.length, 0);
    await fs.writeFile(relocated, 'changed');
    assert.equal((await invoke('open', { id: original.id })).data.missing, true);
    const longerVideo = await invoke('analyze', { filePath: relocated, duration: 10801 });
    assert.match(longerVideo.error, /3 小时/);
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
    const voiceRequest = { sessionId: 'voice-1', videoId: original.id, position: 7.4 };
    const oldCiphertext = globalThis.__aiTest.values.encryptedKey;
    globalThis.__aiTest.unreadableCiphertext = oldCiphertext;
    const failedVoice = await invoke('video-voice-start', voiceRequest);
    assert.equal(failedVoice.success, false);
    assert.match(failedVoice.error, /请在设置中重新输入 Key 并保存配置/);
    assert.equal(globalThis.__aiTest.values.encryptedKey, oldCiphertext);
    assert.equal(socket, undefined);
    assert.equal((await invoke('configure', { apiKey: 'voice-test-key', model: 'qwen3.8-omni-flash',
      baseUrl: 'https://ws-test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1' })).success, true);
    assert.equal((await invoke('video-voice-start', { ...voiceRequest, includeSubtitle: false })).success, false);
    const started = await invoke('video-voice-start', voiceRequest);
    assert.equal(started.success, true, started.error);
    assert.equal(socket.url, 'wss://ws-test.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime?model=qwen-audio-3.1-realtime-flash');
    assert.equal(socket.options.headers.Authorization, 'Bearer voice-test-key');
    socket.open();
    assert.equal(socket.sent[0].type, 'session.update');
    const context = JSON.parse(socket.sent[0].session.instructions.split('\n').at(-1));
    assert.equal(context.开始对话时的播放进度秒数, 7);
    assert.equal(context.视频正文, (await invoke('open', { id: original.id })).data.originalSubtitle);
    assert.equal('视频笔记' in context, false);
    const videoTarget = { videoId: original.id, subtitleVideoIds: [original.id] };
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
    assert.deepEqual(savedVoice.sources, { subtitles: [{ videoId: original.id, name: reopened.data.name }] });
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

    const oldConnection = (await invoke('settings')).data;
    const compatible = { provider: 'compatible', baseUrl: 'https://proxy.example/v1', model: 'custom-audio' };
    let payload;
    globalThis.fetch = async (url, options) => {
      if (options.method !== 'POST') return Response.json({ data: [
        { id: 'text-only', input_modalities: ['text'] },
        { id: 'custom-audio' },
        { id: 'audio-model', input_modalities: ['audio', 'text'], output_modalities: ['text'] },
      ] });
      assert.equal(url, compatible.baseUrl + '/chat/completions');
      payload = JSON.parse(options.body);
      return sse({ choices: [{ index: 0, finish_reason: 'stop', delta: { content: JSON.stringify({ originalSubtitle: '兼容服务正文' }) } }] });
    };
    assert.equal((await invoke('list-models', { ...compatible, baseUrl: oldConnection.baseUrl })).success, false);
    const withKey = { ...compatible, apiKey: 'compatible-key' };
    assert.deepEqual((await invoke('list-models', withKey)).data, [
      { id: 'audio-model', recognized: true }, { id: 'custom-audio', recognized: false },
    ]);
    assert.equal((await invoke('configure', withKey)).success, false);
    assert.equal((await invoke('configure', { ...withKey, model: 'text-only', audioConfirmed: true })).success, false);
    assert.deepEqual((await invoke('settings')).data, oldConnection);
    const saved = await invoke('configure', { ...withKey, audioConfirmed: true });
    assert.equal(saved.data.provider, 'compatible');
    assert.equal(saved.data.model, compatible.model);
    assert.equal((await invoke('test')).success, true);
    const job = { filePath: relocated, duration: 10 };
    assert.equal((await invoke('analyze', { ...job, connection: oldConnection })).success, false);
    assert.equal((await invoke('analyze', { ...job, duration: 231 })).success, false);
    assert.equal(payload, undefined);
    const result = await invoke('analyze', { ...job, connection: saved.data });
    assert.equal(result.success, true, result.error);
    assert.equal(result.data.originalSubtitle, '兼容服务正文');
    assert.equal(payload.model, compatible.model);
    assert.deepEqual(payload.messages[1].content[0].input_audio, { format: 'wav', data: Buffer.from('audio').toString('base64') });
    assert.equal('reasoning_effort' in payload, false);
    assert.equal((await invoke('forget-key')).data.provider, '');
    assert.equal((await invoke('settings')).data.hasKey, false);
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
    assert.deepEqual((await invoke('video-chat-open', request)).data, { turns: [] });
    assert.equal((await invoke('video-chat', { ...other, question: '视频讲了什么？' })).success, false);
    assert.equal((await invoke('video-chat', { ...other, question: '引用原话', subtitleVideoIds: [video.id] })).success, false);
    assert.equal(requests.length, 0);

    const first = await invoke('video-chat', { ...request, subtitleVideoIds: [video.id], question: '视频讲了什么？' });
    assert.equal(first.success, true, first.error);
    assert.deepEqual(first.data[0].sources, { subtitles: [{ videoId: video.id, name: video.name }] });
    assert.deepEqual(JSON.parse(requests[0].messages.at(-1).content).context.currentVideo, { videoId: video.id, name: video.name });
    assert.doesNotMatch(JSON.stringify(requests[0]), /data:;base64|video_url/);

    const followUp = await invoke('video-chat', { ...request, subtitleVideoIds: [video.id], question: '引用原话' });
    assert.equal(followUp.success, true, followUp.error);
    assert.equal(requests[1].messages[2].content, first.data[0].answer);
    assert.equal(JSON.parse(requests[1].messages.at(-1).content).context.subtitles[0].text, video.originalSubtitle);

    assert.deepEqual((await invoke('video-chat-open', request)).data.turns, followUp.data);
    assert.deepEqual((await invoke('video-chat-open', other)).data.turns, []);
  } finally {
    globalThis.fetch = analysisFetch;
  }
}
