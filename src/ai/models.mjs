import { DEFAULT_MODEL } from './endpoint.mjs';

export const MODEL_OPTIONS = Object.freeze([
  Object.freeze({ id: DEFAULT_MODEL, label: '千问 Audio 3.1 语音理解', maxSeconds: 600 }),
]);

export function getModelProfile(id) {
  const profile = MODEL_OPTIONS.find(item => item.id === id);
  if (!profile) throw new Error('此模型不在支持列表中，请在设置中重新选择模型并保存配置。');
  return profile;
}
