import { normalizeVideoUrl } from './endpoint.mjs';
import { getModelProfile } from './models.mjs';

// Base64 encodes each group of up to three bytes as four characters.
export const exceedsInlineLimit = bytes => 4 * Math.ceil(bytes / 3) >= 10_000_000;

export function requiresLink({ bytes, nativeCompression, duration }) {
  // Even a silent track at the minimum 48 kbps exceeds the first pass budget after 1100s.
  return exceedsInlineLimit(bytes) && (!nativeCompression || duration > 1100);
}

export function videoLimitIssue({ model, duration, bytes }) {
  if (bytes > 2 * 1024 ** 3) return '本地视频超过 2 GB，请先分段。';
  const { maxVideoHours } = getModelProfile(model);
  if (duration > maxVideoHours * 3600) {
    const suggestion = duration <= 7200 ? '可在设置中切换到 Qwen3.8-Omni-Flash。' : '请先分段。';
    return `当前模型最长支持 ${maxVideoHours} 小时视频。${suggestion}`;
  }
  return '';
}

export function videoInputIssue(input) {
  const limit = videoLimitIssue(input);
  if (limit) return limit;
  const { videoUrl = '' } = input;
  if (videoUrl.trim()) {
    try { normalizeVideoUrl(videoUrl); } catch (error) { return error.message; }
  } else if (requiresLink(input)) {
    return '视频超过本机直传或压缩限制。请填写同一视频的 HTTPS 公网链接。';
  }
  return '';
}
