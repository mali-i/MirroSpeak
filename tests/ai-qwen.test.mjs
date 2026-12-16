import { analysisPrompt, MAX_ANALYSIS_FOCUS } from '../src/ai/analysis-prompt.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { analyze, checkConnection, request } from '../src/ai/qwen.mjs';
const baseUrl = 'https://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1';
const segment = { title: '内容', text: '我还不确定。', takeaway: '核心意思', type: '观点', sources: [{ startSeconds: 0, endSeconds: 5 }] };
const report = { title: '笔记', summary: '摘要', schemaVersion: 2, originalSubtitle: '我暂时还没定。\n再看看。', uncertainties: [], materials: [], notes: [segment] };
function reply(text = JSON.stringify(report), finish = 'stop') {
  return new Response(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text }, finish_reason: finish }] })}\n\ndata: ${JSON.stringify({ choices: [], usage: { total_tokens: 100 } })}\n\ndata: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } });
}
test('Qwen SDK submits complete local video with text output and retains usage', async () => {
  const original = globalThis.fetch;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'qwen-test-'));
  const filePath = path.join(dir, 'video.mp4');
  await fs.writeFile(filePath, 'video-and-audio');
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    calls++;
    assert.equal(url, baseUrl + '/chat/completions');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer test-key');
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'qwen3.8-omni-flash');
    assert.deepEqual(body.modalities, ['text']);
    assert.equal(body.stream_options.include_usage, true);
    assert.equal(body.response_format.type, 'json_object');
    const content = body.messages.find(message => message.role === 'user').content;
    assert.deepEqual(content.map(part => part.type), ['video_url', 'text']);
    assert.equal(content[0].video_url.url, 'data:video/mp4;base64,' + Buffer.from('video-and-audio').toString('base64'));
    const prompt = content[1].text;
    assert.match(prompt, /综合画面和声音/);
    assert.match(prompt, /将用户在视频日志中的口述整理成一篇连贯、易读的正文，写入 originalSubtitle 字段/);
    assert.match(prompt, /以视频音轨中的用户口述为依据/);
    assert.match(prompt, /如果视频中没有用户口述，返回空字符串/);
    assert.doesNotMatch(prompt, /字幕/);
    return reply();
  };
  try {
    const result = await analyze({ apiKey: 'test-key', baseUrl, filePath, duration: 10 });
    assert.equal(result.title, '笔记'); assert.equal(result.usage.total_tokens, 100);
    assert.equal(result.originalSubtitle, report.originalSubtitle);
    assert.equal(result.speechSource, 'video-audio');
    assert.equal(result.inputMode, 'inline'); assert.equal(result.compressed, false);
    assert.equal(calls, 1);
  } finally { globalThis.fetch = original; await fs.rm(dir, { recursive: true, force: true }); }
});
test('signed original-video URL bypasses local encoding and is not stored in result', async () => {
  const original = globalThis.fetch;
  const videoUrl = 'https://bucket.example/video.mp4?signature=secret';
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.messages.find(message => message.role === 'user').content[0].video_url.url, videoUrl);
    return reply();
  };
  try {
    const result = await analyze({ apiKey: 'key', baseUrl, videoUrl, filePath: '/does-not-exist.mp4', duration: 10 });
    assert.equal(result.inputMode, 'url');
    assert(!JSON.stringify(result).includes('signature'));
  } finally { globalThis.fetch = original; }
});
test('invalid JSON caches response, truncated output is not considered recoverable', async () => {
  const original = globalThis.fetch;
  try {
    for (const [text, finish, canReparse] of [['{"notes": [', 'stop', true], [JSON.stringify(report), 'length', false]]) {
      globalThis.fetch = async () => reply(text, finish);
      let cached;
      await assert.rejects(analyze({ apiKey: 'key', baseUrl, videoUrl: 'https://bucket.example/video.mp4', duration: 10, onInvalidResponse: (response, metadata) => { cached = metadata; } }));
      assert.equal(cached.canReparse, canReparse);
    }
  } finally { globalThis.fetch = original; }
});
test('model directory is checked without generation', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => { assert.equal(url, baseUrl + '/models'); assert.equal(init.method, 'GET'); return Response.json({ data: [{ id: 'qwen3.8-omni-flash' }] }); };
  try {
    assert.match(await checkConnection('key', baseUrl, 'qwen3.8-omni-flash'), /尚未验证/);
    await assert.rejects(checkConnection('key', baseUrl, 'qwen3.5-omni-plus'), /没有所选模型/);
  } finally { globalThis.fetch = original; }
});
test('HTTP failures do not retry, expose response secrets or follow redirects', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('private-key secret-response', { status: 429 }); };
  try {
    await assert.rejects(analyze({ apiKey: 'private-key', baseUrl, videoUrl: 'https://bucket.example/video.mp4', duration: 10 }), error => error.message.includes('额度') && !error.message.includes('private-key') && !error.message.includes('secret-response'));
    assert.equal(calls, 1);
    globalThis.fetch = async () => new Response(null, { status: 301, headers: { Location: 'https://other.example/?secret=key' } });
    await assert.rejects(request('key', baseUrl), error => error.code === 'REDIRECT_BLOCKED' && !error.message.includes('secret=key'));
  } finally { globalThis.fetch = original; }
});
test('cancellation is propagated into the SDK transport', async () => {
  const original = globalThis.fetch;
  const controller = new AbortController(); controller.abort();
  globalThis.fetch = async (_url, init) => { init.signal.throwIfAborted(); assert.fail('must abort'); };
  try { await assert.rejects(analyze({ apiKey: 'key', baseUrl, videoUrl: 'https://bucket.example/video.mp4', duration: 10, signal: controller.signal })); }
  finally { globalThis.fetch = original; }
});

test('unknown models are rejected before any network or media processing', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => assert.fail('unsupported models must not send requests');
  try {
    await assert.rejects(analyze({ apiKey: 'key', baseUrl, model: 'qwen4-max', filePath: '/missing.mp4', duration: 10 }), /不在支持列表/);
  } finally { globalThis.fetch = original; }
});

test('native compression retries locally, cleans up before a single model call and skips links', { skip: process.platform === 'win32' }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mirro-test-'));
  const original = globalThis.fetch;
  t.after(async () => {
    globalThis.fetch = original;
    await fs.rm(dir, { recursive: true, force: true });
  });
  const filePath = path.join(dir, 'source.mp4');
  const compressor = path.join(dir, 'mock-compressor');
  await fs.writeFile(filePath, 'original');
  await fs.writeFile(compressor, `#!/bin/sh
[ "$4" = "423.878967" ] || exit 3
echo "$2" >> "$1.log"
if [ "$3" = 6600000 ]; then
  dd if=/dev/zero of="$2" bs=1000000 count=8 2>/dev/null
else
  printf 'compressed' > "$2"
fi
echo 75
`, { mode: 0o755 });
  let calls = 0;
  const link = 'https://example.com/signed.mp4';
  globalThis.fetch = async (_endpoint, { body }) => {
    const outputs = (await fs.readFile(filePath + '.log', 'utf8')).trim().split('\n');
    assert.equal(outputs.length, 2);
    await assert.rejects(fs.stat(path.dirname(outputs[0])), { code: 'ENOENT' });
    const [{ video_url }] = JSON.parse(body).messages.at(-1).content;
    assert.equal(video_url.url, calls++ ? link : 'data:video/mp4;base64,' + Buffer.from('compressed').toString('base64'));
    return reply();
  };
  const options = { apiKey: 'test-key', baseUrl, filePath, compressor, duration: 423.878967 };
  await assert.rejects(analyze({ ...options, duration: 400 }), /时长或音视频轨道/);
  assert.equal(calls, 0);
  assert.equal((await analyze(options)).compressed, true);
  assert.equal((await analyze({ ...options, videoUrl: link })).compressed, false);
  assert.equal(calls, 2);
  assert.equal(await fs.readFile(filePath, 'utf8'), 'original');
});

test('analysis focus is optional, bounded and leaves the default instructions unchanged', () => {
  const baseline = analysisPrompt(10);
  assert.deepEqual(analysisPrompt(10, '  '), baseline);
  assert.match(baseline.prompt, /不评价演讲能力/);
  assert.throws(() => analysisPrompt(10, {}), /分析要求/);
  assert.throws(() => analysisPrompt(10, 'a'.repeat(MAX_ANALYSIS_FOCUS + 1)), /分析要求/);
});

test('custom analysis sends exactly the previewed instructions with the fixed output schema', async () => {
  const original = globalThis.fetch;
  const focus = '分析我的口头禅。\n请举例说明“那个”的使用。';
  const preview = analysisPrompt(18.5, focus);
  assert.match(preview.prompt, /首个主题/);
  assert.ok(preview.prompt.includes(JSON.stringify(focus)));
  assert.doesNotMatch(preview.prompt, /不评价演讲能力/);
  assert.match(preview.system, /不得更改输出结构/);
  let body;
  globalThis.fetch = async (_url, init) => {
    body = JSON.parse(init.body);
    return reply();
  };
  try {
    await analyze({ apiKey: 'test-key', baseUrl, videoUrl: 'https://example.com/a.mp4', duration: 18.5, focus });
    assert.equal(body.messages[0].content, preview.system);
    assert.equal(body.messages[1].content[1].text, preview.prompt);
    assert.equal(body.response_format.type, 'json_object');
  } finally { globalThis.fetch = original; }
});
