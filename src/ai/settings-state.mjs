import { shallowRef } from 'vue';
import { invokeAI } from './client.mjs';

// Only public settings belong in renderer state; never retain API keys here.
export const savedAISettings = shallowRef(null);
export function publishAISettings(settings) {
  const { provider, baseUrl, model, hasKey, nativeAudio } = settings;
  const next = { provider, baseUrl, model, hasKey, nativeAudio };
  const current = savedAISettings.value;
  // An unchanged refresh must preserve the user's analysis consent.
  if (current && Object.keys(next).every(key => current[key] === next[key])) return;
  savedAISettings.value = next;
}
export async function refreshAISettings(bridge) {
  const settings = await invokeAI(bridge, 'settings');
  publishAISettings(settings);
  return settings;
}
