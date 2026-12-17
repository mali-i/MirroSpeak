import test from 'node:test';
import assert from 'node:assert/strict';
import { collectGeneration } from '../src/ai/qwen-stream.mjs';
import { parseSubtitleResponse } from '../src/ai/subtitle-response.mjs';
const report = { originalSubtitle: '我还没决定。' };
const text = JSON.stringify(report);
test('collects content separately from reasoning and retains trailing usage', async () => {
  async function* chunks() {
    yield { choices: [{ index: 0, delta: { reasoning_content: 'thinking', content: text.slice(0, 15) } }] };
    yield { choices: [{ index: 0, delta: { content: text.slice(15) }, finish_reason: 'stop' }] };
    yield { choices: [], usage: { total_tokens: 100 } };
  }
  const result = await collectGeneration(chunks(), { progress() {} });
  assert.equal(parseSubtitleResponse(result).originalSubtitle, report.originalSubtitle);
  assert.equal(result.usage.total_tokens, 100);
});
test('EOF without completion and reasoning-only output cannot save a report', async () => {
  for (const content of [text, '']) {
    async function* chunks() { yield { choices: [{ delta: { content, reasoning_content: 'thinking' } }] }; }
    const result = await collectGeneration(chunks(), { progress() {} });
    assert.throws(() => parseSubtitleResponse(result));
  }
});
test('disconnect after valid-looking output rejects instead of saving', async () => {
  async function* chunks() {
    yield { choices: [{ delta: { content: text }, finish_reason: 'stop' }] };
    throw new Error('connection closed');
  }
  await assert.rejects(collectGeneration(chunks(), { progress() {} }), /connection closed/);
});
