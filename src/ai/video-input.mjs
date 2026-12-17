import { getModelProfile } from './models.mjs';

export function videoInputIssue({ model, duration, nativeAudio }) {
  const { maxSeconds } = getModelProfile(model);
  if (nativeAudio === false) return '生成正文需要 macOS 的本地音频提取功能。';
  if (duration > maxSeconds) return 'Omni 单次最多支持 3 小时，请先将视频分段。';
  return '';
}
