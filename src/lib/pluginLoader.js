import { listPlugins } from './bridge.js';
export { activePluginsForCard, pluginDefaultMap, isStatePluginActive } from './pluginCore.js';

export async function loadPlugins() {
  try {
    const result = await listPlugins();
    return Array.isArray(result) ? result : (result && Array.isArray(result.plugins) ? result.plugins : []);
  } catch {
    return [];
  }
}
