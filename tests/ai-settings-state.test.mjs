import test from 'node:test';
import assert from 'node:assert/strict';
import { savedAISettings, publishAISettings, refreshAISettings } from '../src/ai/settings-state.mjs';
import { createAnalysisPlan } from '../src/ai/progress.mjs';

test('saved model changes update analysis plans and refresh uses persisted settings without retaining keys', async () => {
  publishAISettings({ model: 'qwen3.8-omni-flash', baseUrl: 'https://example.com', hasKey: true, apiKey: 'secret' });
  assert.equal(createAnalysisPlan(savedAISettings.value.model).model, 'qwen3.8-omni-flash');
  const bridge = { ai: async action => {
    assert.equal(action, 'settings');
    return { success: true, data: { model: 'qwen3.8-omni-flash', baseUrl: 'https://saved.example.com', hasKey: true } };
  } };
  await refreshAISettings(bridge);
  assert.equal(createAnalysisPlan(savedAISettings.value.model).steps.some(step => step.id === 'transcribe'), false);
  assert.equal(savedAISettings.value.baseUrl, 'https://saved.example.com');
  assert.equal(savedAISettings.value.apiKey, undefined);
  const previous = savedAISettings.value;
  await assert.rejects(refreshAISettings({ ai: async () => ({ success: false, error: '读取失败' }) }), /读取失败/);
  assert.equal(savedAISettings.value, previous);
});

test('refresh preserves the watched settings reference until a public field changes', async () => {
  const settings = { provider: 'openai', model: 'a', baseUrl: 'https://example.com', hasKey: true, nativeAudio: true };
  const bridge = { ai: async () => ({ success: true, data: { ...settings } }) };
  publishAISettings(settings);
  const initial = savedAISettings.value;
  await refreshAISettings(bridge);
  assert.strictEqual(savedAISettings.value, initial);

  for (const [key, value] of Object.entries({
    model: 'b', baseUrl: 'https://other.example.com', provider: 'other', hasKey: false, nativeAudio: false,
  })) {
    const previous = savedAISettings.value;
    settings[key] = value;
    await refreshAISettings(bridge);
    assert.notStrictEqual(savedAISettings.value, previous);
    assert.equal(savedAISettings.value[key], value);
  }
});
