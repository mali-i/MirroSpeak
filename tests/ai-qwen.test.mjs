import { audioInstructions } from '../src/ai/analysis-prompt.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { analyze, checkConnection, request } from '../src/ai/qwen.mjs';
const baseUrl = 'https://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1';
const model = 'qwen-audio-3.1-understanding';
let options, dir;
test.before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'audio-test-'));
  const extractor = path.join(dir, 'extract');
  await fs.writeFile(extractor, '#!/bin/sh\n[ "$3" = 10 ] || exit 4\necho "$2" > "$1"\nprintf sound > "$2"\n', { mode: 0o700 });
  options = { extractor, filePath: path.join(dir, 'trace'), duration: 10, apiKey: 'key', baseUrl };
});
test.after(() => fs.rm(dir, { recursive: true, force: true }));
function reply(text, finish_reason = 'stop') {
  return Response.json({ output: { choices: [{ finish_reason, message: { content: [{ text }] } }] }, usage: { total_tokens: 100 } });
}
test('one native request carries only extracted audio and previewed instructions', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls++;
    await assert.rejects(fs.stat((await fs.readFile(options.filePath, 'utf8')).trim()), { code: 'ENOENT' });
    assert.equal(url, 'https://workspace.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation');
    assert.equal(init.headers['X-DashScope-SSE'], 'disable');
    assert.deepEqual(JSON.parse(init.body), {
      model, input: { messages: [{ role: 'user', content: [
        { type: 'text', text: audioInstructions(10) },
        { type: 'input_audio', input_audio: { data: 'data:audio/m4a;base64,c291bmQ=', format: 'm4a' } },
      ] }] }, parameters: { incremental_output: false },
    });
    return reply(JSON.stringify({ originalSubtitle: '今天我想到了一个问题。' }));
  });
  const result = await analyze({ ...options, videoUrl: 'https://ignored.example/video', focus: 'legacy' });
  assert.equal(calls, 1);
  assert.equal(result.usage.total_tokens, 100);
  assert.equal(result.originalSubtitle, '今天我想到了一个问题。');
});
test('invalid JSON is recoverable but incomplete output cannot replace a body', async t => {
  for (const finish of ['stop', 'length']) {
    let cached;
    const mock = t.mock.method(globalThis, 'fetch', async () => reply('{', finish));
    await assert.rejects(analyze({ ...options, onInvalidResponse: (_, metadata) => { cached = metadata; } }));
    assert.equal(cached.canReparse, finish === 'stop');
    mock.mock.restore();
  }
});
test('model directory is checked without generation', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => { assert.equal(url, baseUrl + '/models'); assert.equal(init.method, 'GET'); return Response.json({ data: [{ id: 'qwen3.8-omni-flash' }] }); };
  try {
    assert.match(await checkConnection('key', baseUrl, model), /尚未验证/);
    await assert.rejects(checkConnection('key', baseUrl, 'qwen3.5-omni-plus'), /没有所选模型/);
  } finally { globalThis.fetch = original; }
});
test('HTTP failures do not retry, expose response secrets or follow redirects', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('private-key secret-response', { status: 429 }); };
  try {
    await assert.rejects(analyze({ ...options, apiKey: 'private-key' }), error => error.message.includes('额度') && !error.message.includes('private-key') && !error.message.includes('secret-response'));
    assert.equal(calls, 1);
    globalThis.fetch = async () => new Response(null, { status: 301, headers: { Location: 'https://other.example/?secret=key' } });
    await assert.rejects(request('key', baseUrl), error => error.code === 'REDIRECT_BLOCKED' && !error.message.includes('secret=key'));
  } finally { globalThis.fetch = original; }
});
test('cancellation is propagated into the SDK transport', async () => {
  const original = globalThis.fetch;
  const controller = new AbortController(); controller.abort();
  globalThis.fetch = async (_url, init) => { init.signal.throwIfAborted(); assert.fail('must abort'); };
  try { await assert.rejects(analyze({ ...options, signal: controller.signal })); }
  finally { globalThis.fetch = original; }
});

test('unknown models are rejected before any network or media processing', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => assert.fail('unsupported models must not send requests');
  try {
    await assert.rejects(analyze({ apiKey: 'key', baseUrl, model: 'qwen4-max', filePath: '/missing.mp4', duration: 10 }), /不在支持列表/);
  } finally { globalThis.fetch = original; }
});
