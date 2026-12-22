export const THINKING_EFFORTS = [
  { id: 'low', label: '低' },
  { id: 'medium', label: '中' },
  { id: 'high', label: '高' },
];

export function normalizeThinkingEffort(value) {
  return ['low', 'medium', 'high'].includes(value) ? value : 'medium';
}

export function isDeepSeekSettings(settings) {
  const model = String((settings && settings.model) || '').toLowerCase();
  const base = String((settings && settings.baseUrl) || '').toLowerCase();
  return model.includes('deepseek') || base.includes('deepseek');
}

export function thinkingAvailable(settings) {
  return Boolean(settings && settings.mode === 'api' && settings.apiKey && settings.model && isDeepSeekSettings(settings));
}

export function thinkingActive(settings) {
  return Boolean(thinkingAvailable(settings) && settings.outputReasoning);
}
