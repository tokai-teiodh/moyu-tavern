export function pluginDefaultMap(plugins = []) {
  const map = {};
  for (const p of plugins) map[p.id] = p.defaultEnabled !== false;
  return map;
}

export function activePluginsForCard(plugins = [], enabledMap = {}, cardId = '') {
  return plugins
    .filter((p) => (enabledMap[p.id] !== undefined ? Boolean(enabledMap[p.id]) : p.defaultEnabled !== false))
    .filter((p) => !Array.isArray(p.cardIds) || !p.cardIds.length || p.cardIds.includes(cardId))
    .sort((a, b) => (Number(a.order) || 100) - (Number(b.order) || 100));
}

export function isStatePluginActive(plugins = [], enabledMap = {}, cardId = '') {
  return activePluginsForCard(plugins, enabledMap, cardId).some((p) => p.hook === 'state-ledger');
}
