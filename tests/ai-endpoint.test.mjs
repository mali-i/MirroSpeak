import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBaseUrl, audioEndpoint } from '../src/ai/endpoint.mjs';
test('preserves workspace path and validates credentials and schemes', () => {
  assert.equal(normalizeBaseUrl(' https://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/ '), 'https://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1');
  for (const value of ['', 'https://user:pass@example.com/v1', 'https://example.com/v1?key=secret', 'http://example.com/v1']) assert.throws(() => normalizeBaseUrl(value));
  assert.equal(normalizeBaseUrl('http://127.0.0.1:4321/v1'), 'http://127.0.0.1:4321/v1');
});
test('native audio path stays in the configured workspace', () => {
  assert.equal(audioEndpoint('https://example.com/proxy/compatible-mode/v1/'),
    'https://example.com/proxy/api/v1/services/aigc/multimodal-generation/generation');
  assert.throws(() => audioEndpoint('https://user:password@example.com/compatible-mode/v1'));
});
