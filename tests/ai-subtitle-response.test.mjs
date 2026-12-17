import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSubtitleResponse, parseSubtitleText } from '../src/ai/subtitle-response.mjs';
const part = { title: '回顾', text: '我还没决定，例子里包含 {大括号} 和 "引号"。', takeaway: '核心意思', type: '观点', sources: [{ startSeconds: 0, endSeconds: 5 }] };
const report = { originalSubtitle: part.text };
const envelope = (text, finishReason = 'stop') => ({ choices: [{ finish_reason: finishReason, message: { content: text } }] });

test('parses plain JSON, fenced JSON, and a single complete JSON object with surrounding prose', () => {
  const json = JSON.stringify(report);
  for (const text of [json, `\uFEFF${json}`, '```json\n' + json + '\n```', '整理结果如下：\n' + json + '\n以上为笔记。']) {
    assert.equal(parseSubtitleResponse(envelope(text)).originalSubtitle, part.text);
  }
});
test('rejects incomplete, ambiguous and invalid output without repairing it', () => {
  assert.throws(() => parseSubtitleText('{"notes": ['), /未闭合/);
  assert.throws(() => parseSubtitleText('{}\n{}'), /多份 JSON/);
  assert.throws(() => parseSubtitleText('```json\n{"a":1,}\n```'), /语法/);
  assert.throws(() => parseSubtitleResponse(envelope('我无法读取视频')), /没有可解析/);
  assert.throws(() => parseSubtitleResponse(envelope(JSON.stringify(report), 'length')), /输出上限/);
});
test('rejects missing candidates, empty text, and abnormal completion', () => {
  assert.throws(() => parseSubtitleResponse({ choices: [] }), /候选/);
  assert.throws(() => parseSubtitleResponse({ error: {} }), /错误对象/);
  assert.throws(() => parseSubtitleResponse(envelope('')), /未返回正文/);
  assert.throws(() => parseSubtitleResponse(envelope(JSON.stringify(report), null)), /未正常完成/);
});

test('only saves a nonempty body and ignores legacy note fields', () => {
  const parse = value => parseSubtitleResponse(envelope(JSON.stringify(value)));
  const originalSubtitle = '我、我还要再想想。\n  可能明天再答复。';
  assert.deepEqual(parse({ originalSubtitle, notes: [part] }), { originalSubtitle });
  for (const value of [{}, { originalSubtitle: [] }, { originalSubtitle: '  ' }]) {
    assert.throws(() => parse(value), error => error.code === 'SUBTITLE_RESPONSE_INVALID' && !error.recoverable);
  }
});
