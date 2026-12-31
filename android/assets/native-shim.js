/* 墨语 Moyu Android 原生壳注入的 window.moyu 兼容层（Electron preload 形状）。
 * 由 MainActivity 注入到 https://appassets.moyu.local/ 页面；页面自身若已定义 window.moyu 则不覆盖。
 * 协议：
 *   同步方法 -> MoyuNative.<name>(...) 直接返回 JSON 字符串。
 *   异步方法 -> MoyuNative.<name>(requestId, argsJson) 立即返回；结果经
 *               window.__moyuEmit({type:'__moyuResult', id, result}) 回传。
 *   流式事件 -> window.__moyuEmit({streamId, delta|reasoning|search})。
 *   建卡进度 -> window.__moyuEmit({type:'creator-progress', requestId, stage, label})。
 */
(function () {
  'use strict';
  if (window.moyu && window.moyu.platform === 'android') return;
  var N = window.MoyuNative || window.moyuNative;
  if (!N) return;
  window.moyuNative = N;

  var pending = {};
  var chunkListeners = [];
  var creatorListeners = [];
  var seq = 0;

  function nextId() {
    seq += 1;
    return 'moyu_' + Date.now().toString(36) + '_' + seq + '_' + Math.random().toString(36).slice(2, 8);
  }

  function parse(text, fallback) {
    if (text === undefined || text === null || text === '') return fallback;
    try { return JSON.parse(text); } catch (e) { return fallback; }
  }

  function callSync(method, fallback) {
    var out;
    try { out = N[method](); } catch (e) { return fallback === undefined ? undefined : fallback; }
    var value = parse(out, fallback);
    return value === undefined ? fallback : value;
  }

  function invoke(method, payload) {
    return new Promise(function (resolve) {
      var id = nextId();
      pending[id] = resolve;
      try {
        N[method](id, JSON.stringify(payload === undefined ? null : payload));
      } catch (e) {
        delete pending[id];
        resolve({ ok: false, error: String(e && e.message ? e.message : e) });
      }
    });
  }

  // bridge.js 在安卓模式下也会改写 window.__moyuEmit（把流事件转给页面监听器）。
  // 这里用访问器把页面自己的处理器存到 externalEmit，先由本 shim 完成 __moyuResult
  // 的 Promise 兑现，再把流事件转发给页面处理器，避免异步调用永远挂起。
  var externalEmit = null;
  function dispatchEmit(evt) {
    if (typeof evt === 'string') evt = parse(evt, null);
    if (!evt || typeof evt !== 'object') return;
    if (evt.type === '__moyuResult') {
      var resolve = pending[evt.id];
      if (resolve) {
        delete pending[evt.id];
        resolve(evt.result === undefined ? null : evt.result);
      }
      return;
    }
    if (evt.type === 'creator-progress') {
      var payload = { requestId: evt.requestId, stage: evt.stage, label: evt.label };
      for (var c = 0; c < creatorListeners.length; c++) {
        try { creatorListeners[c](payload); } catch (e) { /* 忽略单个监听器异常 */ }
      }
      return;
    }
    for (var i = 0; i < chunkListeners.length; i++) {
      try { chunkListeners[i](evt); } catch (e) { /* 忽略单个监听器异常 */ }
    }
    if (externalEmit) {
      try { externalEmit(evt); } catch (e) { /* 忽略页面处理器异常 */ }
    }
  }
  try {
    Object.defineProperty(window, '__moyuEmit', {
      configurable: true,
      enumerable: true,
      get: function () { return dispatchEmit; },
      set: function (fn) { externalEmit = typeof fn === 'function' ? fn : null; }
    });
  } catch (e) {
    window.__moyuEmit = dispatchEmit;
  }

  window.moyu = {
    platform: 'android',
    isAndroid: true,
    loadData: function () { return Promise.resolve(callSync('loadData', null)); },
    saveData: function (state) {
      var out;
      try { out = N.saveData(JSON.stringify(state)); } catch (e) { return Promise.resolve({ ok: false, error: String(e && e.message ? e.message : e) }); }
      return Promise.resolve(parse(out, { ok: false, error: '原生保存返回了无法解析的内容' }));
    },
    getDataPath: function () {
      try { return Promise.resolve(String(N.getDataPath())); } catch (e) { return Promise.resolve(''); }
    },
    exportFile: function (opts) { return invoke('exportFile', opts || {}); },
    importFile: function (opts) { return invoke('importFile', opts || {}); },
    openExternal: function (url) {
      try { return Promise.resolve(parse(N.openExternal(String(url || '')), { ok: false, error: '无法打开链接' })); }
      catch (e) { return Promise.resolve({ ok: false, error: String(e && e.message ? e.message : e) }); }
    },
    listPlugins: function () { return Promise.resolve(callSync('listPlugins', { ok: true, plugins: [] })); },
    searchDeepSeek: function (opts) { return invoke('searchDeepSeek', opts || {}); },
    deepseekFetch: function (opts) { return invoke('deepseekFetch', opts || {}); },
    generateCard: function (opts) { return invoke('generateCard', opts || {}); },
    completeChat: function (payload) { return invoke('completeChat', payload || {}); },
    onChatChunk: function (callback) {
      if (typeof callback !== 'function') return function () {};
      chunkListeners.push(callback);
      return function () {
        var idx = chunkListeners.indexOf(callback);
        if (idx >= 0) chunkListeners.splice(idx, 1);
      };
    },
    onCreatorProgress: function (callback) {
      if (typeof callback !== 'function') return function () {};
      creatorListeners.push(callback);
      return function () {
        var idx = creatorListeners.indexOf(callback);
        if (idx >= 0) creatorListeners.splice(idx, 1);
      };
    },
    window: {
      minimize: function () { try { N.windowAction('minimize'); } catch (e) {} },
      toggleMaximize: function () { try { N.windowAction('toggleMaximize'); } catch (e) {} },
      close: function () { try { N.windowAction('close'); } catch (e) {} }
    }
  };
})();
