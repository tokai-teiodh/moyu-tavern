const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('moyu', {
  loadData: () => ipcRenderer.invoke('data:load'),
  saveData: (data) => ipcRenderer.invoke('data:save', data),
  getDataPath: () => ipcRenderer.invoke('data:path'),
  exportFile: (opts) => ipcRenderer.invoke('dialog:exportFile', opts),
  importFile: (opts) => ipcRenderer.invoke('dialog:importFile', opts),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  listPlugins: () => ipcRenderer.invoke('plugins:list'),
  searchDeepSeek: (opts) => ipcRenderer.invoke('tools:searchDeepSeek', opts),
  deepseekFetch: (opts) => ipcRenderer.invoke('tools:deepseekFetch', opts),
  generateCard: (opts) => ipcRenderer.invoke('creator:generate', opts),
  completeChat: (payload) => ipcRenderer.invoke('chat:complete', payload),
  onChatChunk: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('chat:chunk', listener);
    return () => ipcRenderer.removeListener('chat:chunk', listener);
  },
  onCreatorProgress: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('creator:progress', listener);
    return () => ipcRenderer.removeListener('creator:progress', listener);
  },
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    toggleMaximize: () => ipcRenderer.send('window:toggleMaximize'),
    close: () => ipcRenderer.send('window:close'),
  },
});
