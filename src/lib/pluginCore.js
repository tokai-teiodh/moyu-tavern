export function pluginDefaultMap(plugins = []) {
  const map = {};
  for (const p of plugins) map[p.id] = p.defaultEnabled !== false;
  return map;
}

function sortedPlugins(list) {
  return list.sort((a, b) => (Number(a.order) || 100) - (Number(b.order) || 100));
}

// 群聊时把成员卡 id 一起传入：带 cardIds 限制的插件只要命中任一成员就启用。
export function activePluginsForCards(plugins = [], enabledMap = {}, cardIds = []) {
  const ids = new Set((Array.isArray(cardIds) ? cardIds : [cardIds]).filter(Boolean));
  return sortedPlugins(plugins
    .filter((p) => (enabledMap[p.id] !== undefined ? Boolean(enabledMap[p.id]) : p.defaultEnabled !== false))
    .filter((p) => !Array.isArray(p.cardIds) || !p.cardIds.length || p.cardIds.some((id) => ids.has(id))));
}

export function activePluginsForCard(plugins = [], enabledMap = {}, cardId = '') {
  return activePluginsForCards(plugins, enabledMap, cardId ? [cardId] : []);
}

export function isStatePluginActive(plugins = [], enabledMap = {}, cardId = '') {
  return activePluginsForCard(plugins, enabledMap, cardId).some((p) => p.hook === 'state-ledger');
}
