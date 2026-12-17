import { DEFAULT_MODEL } from './endpoint.mjs';

export const PROVIDERS = [
  {
    id: 'bailian', label: '阿里云百炼', format: 'aac', maxSeconds: 10800,
    fixedModel: DEFAULT_MODEL, modelLabel: 'Qwen3.8-Omni-Flash',
    requestOptions: {
      modalities: ['text'], stream_options: { include_usage: true },
      reasoning_effort: 'none', response_format: { type: 'json_object' },
    },
  },
  // 16 kHz mono PCM, 16-bit. Leave space for WAV headers under the encoded 10 MB cap.
  { id: 'compatible', label: 'OpenAI 兼容服务', format: 'wav', maxSeconds: 230, requestOptions: {} },
];

export function getProvider(id) {
  const provider = PROVIDERS.find(item => item.id === id);
  if (!provider) throw new Error('请选择 AI 服务提供商。');
  return provider;
}

export function getModelProfile(id, provider = 'bailian') {
  const service = getProvider(provider);
  if (typeof id !== 'string' || !id.trim() || id.length > 256 || /\s/.test(id)
    || (service.fixedModel && id !== service.fixedModel)) {
    throw new Error('此模型不在支持列表中，请在设置中重新选择模型并保存配置。');
  }
  return { ...service, id, label: service.modelLabel || id };
}

// /models often returns only IDs. Unknown deployments require explicit confirmation.
export function audioCatalog(data, provider) {
  getProvider(provider);
  const entries = new Map();
  for (const item of data) {
    try { getModelProfile(item?.id, provider); } catch { continue; }
    const { id } = item;
    const inputs = item.input_modalities ?? item.architecture?.input_modalities;
    const outputs = item.output_modalities ?? item.architecture?.output_modalities;
    if (Array.isArray(inputs) && !inputs.includes('audio')) continue;
    if (Array.isArray(outputs) && !outputs.includes('text')) continue;
    if (/(?:^|[-/])(embedding|realtime|tts|transcribe|whisper|moderation|rerank)(?:-|$)/i.test(id)) continue;
    const recognized = provider === 'bailian' || Array.isArray(inputs)
      || /^(?:openai\/)?gpt-(?:audio(?:-mini)?|4o(?:-mini)?-audio-preview)(?:-\d{4}-\d\d-\d\d)?$/.test(id);
    entries.set(id, { id, recognized });
  }
  return [...entries.values()].sort((a, b) => Number(b.recognized) - Number(a.recognized) || a.id.localeCompare(b.id));
}
