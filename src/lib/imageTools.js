// 图片选择、缩放与文件读取工具（全部在渲染进程本地完成）
export function pickFiles({ accept = '', multiple = false } = {}) {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') return resolve([]);
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    document.body.appendChild(input);
    let settled = false;
    const finish = (files) => {
      if (settled) return;
      settled = true;
      try { input.remove(); } catch { /* ignore */ }
      resolve(files);
    };
    input.onchange = () => finish(Array.from(input.files || []));
    input.addEventListener('cancel', () => finish([]));
    input.click();
  });
}

export function readFileAsArrayBuffer(file) {
  return file.arrayBuffer();
}

export function readFileAsText(file) {
  return file.text();
}

export function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取文件失败。'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片解码失败，请换一张图片。'));
    img.src = src;
  });
}

export async function dataUrlToImageSize(dataUrl) {
  const img = await loadImage(dataUrl);
  return { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height };
}

export async function imageFileToDataUrl(file, options = {}) {
  const { maxWidth = 1600, maxHeight = 1600, mime = 'image/jpeg', quality = 0.86 } = options;
  if (!file || !/^image\//.test(file.type || '')) throw new Error('请选择图片文件。');
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    if (!sw || !sh) throw new Error('图片尺寸无效。');
    const scale = Math.min(1, maxWidth / sw, maxHeight / sh);
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('当前环境不支持 Canvas。');
    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#fffdf9';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL(mime, quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}

export function dataUrlByteLength(dataUrl) {
  const comma = String(dataUrl || '').indexOf(',');
  if (comma < 0) return 0;
  const body = String(dataUrl).slice(comma + 1);
  const pad = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0;
  return Math.floor(body.length * 3 / 4) - pad;
}
