// 墨语 Moyu — 角色卡图片编解码自检脚本
// 运行：node tools/check-card-image-codec.mjs
import { deflateSync, inflateSync } from 'node:zlib';
import assert from 'node:assert/strict';
import {
  CARD_IMAGE_KEYWORD,
  embedCardPayloadInPng,
  extractCardPayloadFromPng,
  renderCardPng,
  isPngBytes,
} from '../src/lib/cardImageCodec.js';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// 独立于被测模块的逐位 CRC32 参考实现
function refCrc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function u32be(value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(value >>> 0, 0);
  return buf;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  return Buffer.concat([u32be(data.length), body, u32be(refCrc32(body))]);
}

function ihdrData() {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(1, 0);
  b.writeUInt32BE(1, 4);
  b[8] = 8; // bit depth
  b[9] = 6; // RGBA
  b[10] = 0;
  b[11] = 0;
  b[12] = 0;
  return b;
}

function idatData() {
  // 1x1 像素：filter=0 + RGBA(255, 0, 0, 255) -> zlib 流
  return deflateSync(Buffer.from([0, 255, 0, 0, 255]));
}

function minimalPng() {
  return new Uint8Array(Buffer.concat([
    PNG_SIG,
    chunk('IHDR', ihdrData()),
    chunk('IDAT', idatData()),
    chunk('IEND', Buffer.alloc(0)),
  ]));
}

function buildPng(extraChunks) {
  return new Uint8Array(Buffer.concat([
    PNG_SIG,
    chunk('IHDR', ihdrData()),
    chunk('IDAT', idatData()),
    ...(extraChunks || []),
    chunk('IEND', Buffer.alloc(0)),
  ]));
}

function textChunk(keyword, valueBytes) {
  return chunk('tEXt', Buffer.concat([Buffer.from(keyword, 'latin1'), Buffer.from([0]), Buffer.from(valueBytes)]));
}

function tEXtKeyword(data) {
  const nul = data.indexOf(0);
  return nul < 0 ? null : data.subarray(0, nul).toString('ascii');
}

function parsePng(bytes) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = [];
  let off = 8;
  while (off < buf.length) {
    assert.ok(off + 12 <= buf.length, 'chunk 头部被截断');
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const dataStart = off + 8;
    const dataEnd = dataStart + len;
    assert.ok(dataEnd + 4 <= buf.length, 'chunk 内容被截断');
    const storedCrc = buf.readUInt32BE(dataEnd);
    const calcCrc = refCrc32(buf.subarray(off + 4, dataEnd));
    chunks.push({
      type,
      data: buf.subarray(dataStart, dataEnd),
      crcOk: storedCrc === calcCrc,
      start: off,
      dataStart,
      dataEnd,
      end: dataEnd + 4,
    });
    off = dataEnd + 4;
    if (type === 'IEND') break;
  }
  return { chunks, trailing: buf.length - off };
}

const state = { passed: 0, failed: 0 };

async function test(name, fn) {
  try {
    await fn();
    state.passed += 1;
    console.log('PASS  ' + name);
  } catch (error) {
    state.failed += 1;
    console.log('FAIL  ' + name + ' -> ' + (error && error.message ? error.message : String(error)));
    if (error && error.stack) {
      for (const line of error.stack.split('\n').slice(1, 4)) console.log('      ' + line.trim());
    }
  }
}

function expectExtractError(bytes, label, snippet) {
  let result;
  try {
    result = extractCardPayloadFromPng(bytes);
  } catch (error) {
    assert.fail(label + '：extract 不应抛出异常，但抛出了 ' + error.message);
  }
  assert.ok(result && result.ok === false, label + '：应返回 { ok: false }');
  assert.equal(typeof result.error, 'string', label + '：error 应为字符串');
  assert.match(result.error, /[\u4e00-\u9fff]/, label + '：错误信息应包含中文，实际为 ' + result.error);
  if (snippet) {
    assert.ok(result.error.includes(snippet), label + '：错误信息 "' + result.error + '" 应包含 "' + snippet + '"');
  }
}

function installImageMock(impl) {
  const hadOwn = Object.prototype.hasOwnProperty.call(globalThis, 'Image');
  const previous = globalThis.Image;
  if (impl === undefined) {
    try {
      delete globalThis.Image;
    } catch (error) {
      globalThis.Image = undefined;
    }
  } else {
    globalThis.Image = impl;
  }
  return () => {
    if (hadOwn) globalThis.Image = previous;
    else {
      try {
        delete globalThis.Image;
      } catch (error) {
        globalThis.Image = undefined;
      }
    }
  };
}

function createFakeCanvas(pngBytes) {
  const log = [];
  const blobTypes = [];
  const makeGradient = () => ({
    stops: [],
    addColorStop(offset, color) { this.stops.push([offset, color]); },
  });
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    shadowColor: 'rgba(0, 0, 0, 0)',
    shadowBlur: 0,
    shadowOffsetY: 0,
    save() { log.push('save'); },
    restore() { log.push('restore'); },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arcTo() {},
    arc() {},
    clip() {},
    fill() { log.push('fill'); },
    stroke() { log.push('stroke'); },
    fillRect() { log.push('fillRect'); },
    clearRect() {},
    fillText(text) { log.push('text:' + text); },
    drawImage() { log.push('drawImage'); },
    measureText(text) {
      const match = /([0-9.]+)px/.exec(this.font);
      const size = match ? Number(match[1]) : 16;
      let units = 0;
      for (const ch of String(text)) units += ch.codePointAt(0) > 0x2e80 ? 1 : 0.58;
      return { width: units * size };
    },
    createLinearGradient() { return makeGradient(); },
    createRadialGradient() { return makeGradient(); },
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext(kind) { return kind === '2d' ? ctx : null; },
    toBlob(callback, type) {
      blobTypes.push(type);
      callback(new Blob([pngBytes], { type: type || 'image/png' }));
    },
  };
  return { canvas, ctx, log, blobTypes };
}

const unicodeCard = {
  spec: 'chara_card_v2',
  spec_version: '2.0',
  name: '墨语·测试角色🌸',
  description: '顶层描述',
  data: {
    name: '墨语·测试角色🌸',
    description: '包含 emoji 😀、中文、日本語、한국어、组合表情 👩‍💻 与换行\n第二行 "引号" \\反斜杠\\',
    personality: '温柔而坚定',
    tags: ['中文', '🌸', 'English', 'emoji😀'],
    creator: '墨语测试',
    character_version: '2.0',
    extensions: {
      moyu: {
        theme: { accent: '#b5424c', from: '#3a1b23', to: '#7c2c36', ink: '#fff6ee' },
        glyph: '墨',
        subtitle: '副标题 ✨',
        source: '本地测试',
      },
    },
  },
};

await test('常量与 isPngBytes 签名判断', () => {
  assert.equal(CARD_IMAGE_KEYWORD, 'moyu-card');
  const png = minimalPng();
  assert.equal(isPngBytes(png), true);
  assert.equal(isPngBytes(png.buffer), true);
  assert.equal(isPngBytes(Buffer.from(png)), true);
  assert.equal(isPngBytes(new Uint8Array(0)), false);
  assert.equal(isPngBytes(png.subarray(0, 7)), false);
  assert.equal(isPngBytes(new TextEncoder().encode('not a png at all')), false);
  assert.equal(isPngBytes(null), false);
  assert.equal(isPngBytes(undefined), false);
  assert.equal(isPngBytes('89504e47'), false);
});

await test('自造最小 PNG 结构正确（IHDR/IDAT/IEND + zlib）', () => {
  const png = minimalPng();
  const info = parsePng(png);
  assert.deepEqual(info.chunks.map((c) => c.type), ['IHDR', 'IDAT', 'IEND']);
  assert.ok(info.chunks.every((c) => c.crcOk));
  assert.equal(info.trailing, 0);
  assert.equal(info.chunks[0].data.readUInt32BE(0), 1);
  assert.equal(info.chunks[0].data.readUInt32BE(4), 1);
  assert.equal(info.chunks[0].data[8], 8);
  assert.equal(info.chunks[0].data[9], 6);
  assert.deepEqual(Array.from(inflateSync(info.chunks[1].data)), [0, 255, 0, 0, 255]);
});

await test('简单角色卡往返（Unicode 名称、嵌套数据、tEXt 结构与 CRC32）', () => {
  const original = minimalPng();
  const originalInfo = parsePng(original);
  const before = Uint8Array.from(original);
  const out = embedCardPayloadInPng(original, unicodeCard);

  assert.ok(out instanceof Uint8Array);
  assert.deepEqual(Array.from(original), Array.from(before), '输入 PNG 不应被原地修改');

  const info = parsePng(out);
  assert.deepEqual(info.chunks.map((c) => c.type), ['IHDR', 'IDAT', 'tEXt', 'IEND']);
  assert.ok(info.chunks.every((c) => c.crcOk), '所有块的 CRC32 都应正确');
  assert.equal(info.trailing, 0);
  assert.deepEqual(info.chunks[1].data, originalInfo.chunks[1].data, 'IDAT 数据应保持不变');
  assert.deepEqual(info.chunks[3].data, Buffer.alloc(0), 'IEND 应为空块');
  assert.equal(parsePng(out).chunks[info.chunks.length - 1].type, 'IEND', 'IEND 必须是最后一个块');

  const text = info.chunks[2].data;
  const nul = text.indexOf(0);
  assert.ok(nul > 0, 'tEXt 应包含 keyword\\0value');
  assert.equal(text.subarray(0, nul).toString('ascii'), 'moyu-card');
  const value = text.subarray(nul + 1);
  assert.ok(value.length > 0);
  assert.ok(Array.from(value).every((b) => b >= 0x2b && b <= 0x7a), '值为 ASCII base64');
  const valueText = value.toString('ascii');
  assert.match(valueText, /^[A-Za-z0-9+/]+={0,2}$/);
  assert.equal(Buffer.from(valueText, 'base64').toString('base64'), valueText, 'base64 应为规范编码');
  assert.deepEqual(JSON.parse(Buffer.from(valueText, 'base64').toString('utf8')), unicodeCard);

  const result = extractCardPayloadFromPng(out);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.card, unicodeCard);

  // ArrayBuffer 输入 / 字节视图输入
  const ab = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
  const round2 = extractCardPayloadFromPng(ab);
  assert.equal(round2.ok, true, round2.error);
  assert.deepEqual(round2.card, unicodeCard);
  const embeddedFromAb = embedCardPayloadInPng(original.buffer.slice(original.byteOffset, original.byteOffset + original.byteLength), unicodeCard);
  assert.deepEqual(Array.from(embeddedFromAb), Array.from(out));
});

await test('大对象往返（多字节块长度、长文本与随卡世界书）', () => {
  const bigDescription = '墨语大对象-ÅΩ-0123456789-🌸-\n'.repeat(16000);
  const bigCard = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: '大对象角色·长篇设定',
      description: bigDescription,
      tags: ['大对象', '长文本', '测试'],
      character_book: {
        name: '随卡世界书',
        entries: Array.from({ length: 400 }, (_, i) => ({
          id: i,
          keys: ['关键词' + i, 'key_' + i],
          content: '条目 ' + i + '：' + '设定内容'.repeat(40),
          enabled: true,
          insertion_order: i,
        })),
      },
      extensions: { moyu: { glyph: '大', subtitle: '大对象往返测试', source: '压力测试' } },
    },
  };
  const out = embedCardPayloadInPng(minimalPng(), bigCard);
  const info = parsePng(out);
  const textChunkInfo = info.chunks.find((c) => c.type === 'tEXt');
  assert.ok(textChunkInfo.data.length > 65535, 'tEXt 数据应超过 16 位长度上限，实际 ' + textChunkInfo.data.length);
  assert.ok(info.chunks.every((c) => c.crcOk));
  assert.deepEqual(info.chunks.map((c) => c.type), ['IHDR', 'IDAT', 'tEXt', 'IEND']);

  const result = extractCardPayloadFromPng(out);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.card, bigCard);
  assert.equal(result.card.data.description.length, bigDescription.length);
  console.log('      （大对象 tEXt 数据长度：' + textChunkInfo.data.length + ' 字节，整图 ' + out.length + ' 字节）');
});

await test('旧 moyu-card 块替换、其它 tEXt 保留、重复嵌入幂等', () => {
  const cardA = { spec: 'chara_card_v2', spec_version: '2.0', name: '旧卡 A', data: { name: '旧卡 A', description: 'AAAA', tags: ['A'] } };
  const cardB = { spec: 'chara_card_v2', spec_version: '2.0', name: '新卡 B', data: { name: '新卡 B', description: 'BBBB 替换后', tags: ['B', '新'] } };
  const oldPayloadA = Buffer.from(JSON.stringify(cardA), 'utf8').toString('base64');
  const base = buildPng([
    textChunk('Comment', Buffer.from('keep me', 'ascii')),
    textChunk('moyu-card', Buffer.from(oldPayloadA, 'ascii')),
    textChunk('moyu-card', Buffer.from('b2xk', 'ascii')),
    textChunk('moyu-card-extra', Buffer.from('untouched', 'ascii')),
  ]);

  const before = extractCardPayloadFromPng(base);
  assert.equal(before.ok, false);
  assert.match(before.error, /JSON/);

  const baseCopy = Uint8Array.from(base);
  const withA = embedCardPayloadInPng(base, cardA);
  assert.deepEqual(Array.from(base), Array.from(baseCopy), '输入 PNG 不应被原地修改');

  const infoA = parsePng(withA);
  assert.deepEqual(infoA.chunks.map((c) => c.type), ['IHDR', 'IDAT', 'tEXt', 'tEXt', 'tEXt', 'IEND']);
  assert.ok(infoA.chunks.every((c) => c.crcOk));
  const textsA = infoA.chunks.filter((c) => c.type === 'tEXt').map((c) => ({
    key: tEXtKeyword(c.data),
    value: c.data.subarray(c.data.indexOf(0) + 1).toString('ascii'),
  }));
  assert.deepEqual(textsA.map((t) => t.key), ['Comment', 'moyu-card-extra', 'moyu-card']);
  assert.equal(textsA[0].value, 'keep me');
  assert.equal(textsA[1].value, 'untouched');
  const resA = extractCardPayloadFromPng(withA);
  assert.equal(resA.ok, true, resA.error);
  assert.deepEqual(resA.card, cardA);

  const withB = embedCardPayloadInPng(withA, cardB);
  const infoB = parsePng(withB);
  assert.deepEqual(infoB.chunks.map((c) => c.type), ['IHDR', 'IDAT', 'tEXt', 'tEXt', 'tEXt', 'IEND']);
  assert.ok(infoB.chunks.every((c) => c.crcOk));
  const moyuChunksB = infoB.chunks.filter((c) => c.type === 'tEXt' && tEXtKeyword(c.data) === 'moyu-card');
  assert.equal(moyuChunksB.length, 1, '嵌入后只能保留一个 moyu-card 块');
  const resB = extractCardPayloadFromPng(withB);
  assert.equal(resB.ok, true, resB.error);
  assert.deepEqual(resB.card, cardB);
  assert.equal(Buffer.from(withB).includes(Buffer.from(oldPayloadA, 'ascii')), false, '旧卡 A 的 base64 数据不应残留');
  const textB = moyuChunksB[0].data.subarray(moyuChunksB[0].data.indexOf(0) + 1).toString('ascii');
  assert.deepEqual(JSON.parse(Buffer.from(textB, 'base64').toString('utf8')), cardB);

  const again = embedCardPayloadInPng(withB, cardB);
  assert.deepEqual(Array.from(again), Array.from(withB), '重复嵌入同一张卡应得到相同字节');
});

await test('extract 容错：非 PNG、截断、缺失 IEND、无块与畸形 tEXt', () => {
  expectExtractError(null, 'null', 'PNG');
  expectExtractError(undefined, 'undefined', 'PNG');
  expectExtractError('not bytes', 'string', 'PNG');
  expectExtractError(new Uint8Array(0), '空字节', 'PNG');
  expectExtractError(new TextEncoder().encode('这不是一个 PNG 文件，只是一段普通文本。'), '普通文本', 'PNG');

  const png = minimalPng();
  const info = parsePng(png);
  expectExtractError(png.subarray(0, 7), '签名不足 8 字节', 'PNG');
  expectExtractError(png.subarray(0, 8), '只有签名', 'IEND');
  expectExtractError(png.subarray(0, info.chunks[1].start + 10), 'IDAT 中途截断', '不完整');
  expectExtractError(png.subarray(0, png.length - 1), 'IEND 尾部截断', '不完整');

  const noIend = new Uint8Array(Buffer.concat([
    PNG_SIG,
    chunk('IHDR', info.chunks[0].data),
    chunk('IDAT', info.chunks[1].data),
  ]));
  expectExtractError(noIend, '缺少 IEND', 'IEND');

  const badLen = Buffer.alloc(8 + 12 + 4);
  PNG_SIG.copy(badLen, 0);
  badLen.writeUInt32BE(0xfffffff0, 8);
  badLen.write('tEXt', 12, 'ascii');
  expectExtractError(new Uint8Array(badLen), '块长度越界', '不完整');

  expectExtractError(minimalPng(), '无 moyu-card 块', '未找到');
  expectExtractError(buildPng([textChunk('Comment', Buffer.from('hello', 'ascii'))]), '仅无关 tEXt', '未找到');
  expectExtractError(buildPng([textChunk('moyu-card-extra', Buffer.from('e30=', 'ascii'))]), '相似关键字', '未找到');
  expectExtractError(buildPng([chunk('tEXt', Buffer.from('moyu-card', 'ascii'))]), '畸形 tEXt 无 NUL', '未找到');

  const ztxtData = Buffer.concat([
    Buffer.from('moyu-card', 'ascii'),
    Buffer.from([0, 0]),
    deflateSync(Buffer.from('{"x":1}', 'utf8')),
  ]);
  expectExtractError(buildPng([chunk('zTXt', ztxtData)]), 'zTXt 非 tEXt', '未找到');

  const itxtData = Buffer.concat([
    Buffer.from('moyu-card', 'ascii'),
    Buffer.from([0, 0, 0, 0, 0]),
    Buffer.from('{"x":1}', 'ascii'),
  ]);
  expectExtractError(buildPng([chunk('iTXt', itxtData)]), 'iTXt 非 tEXt', '未找到');
});

await test('extract 容错：坏 base64 / UTF-8 / JSON 与 CRC 损坏', () => {
  const payloadPng = (buf) => buildPng([textChunk('moyu-card', buf)]);
  const b64 = (buf) => Buffer.from(buf.toString('base64'), 'ascii');

  expectExtractError(payloadPng(Buffer.alloc(0)), '空 payload', '为空');
  expectExtractError(payloadPng(Buffer.from('!!!!not-base64!!!!', 'ascii')), '非法字符', 'base64');
  expectExtractError(payloadPng(Buffer.from('abc', 'ascii')), '长度非 4 倍数', 'base64');
  expectExtractError(payloadPng(Buffer.from('A===', 'ascii')), '坏 padding', 'base64');
  expectExtractError(payloadPng(Buffer.from('AAAA===', 'ascii')), 'pad 位置错误', 'base64');
  expectExtractError(payloadPng(Buffer.from('AA=A', 'ascii')), '中间出现 =', 'base64');
  expectExtractError(payloadPng(Buffer.from('AB==', 'ascii')), '非规范尾比特', 'base64');
  expectExtractError(payloadPng(Buffer.from('{"name":"墨"}', 'utf8')), '非 ASCII payload', 'base64');

  expectExtractError(payloadPng(b64(Buffer.from([0xff, 0xfe, 0x7b, 0x7d]))), '坏 UTF-8', 'UTF-8');
  expectExtractError(payloadPng(b64(Buffer.from('{"spec": "chara_card_v2",', 'utf8'))), '坏 JSON', 'JSON');
  expectExtractError(payloadPng(b64(Buffer.from('[1,2,3]', 'utf8'))), 'JSON 数组', 'JSON 对象');
  expectExtractError(payloadPng(b64(Buffer.from('"just a string"', 'utf8'))), 'JSON 字符串', 'JSON 对象');
  expectExtractError(payloadPng(b64(Buffer.from('null', 'utf8'))), 'JSON null', 'JSON 对象');
  expectExtractError(payloadPng(b64(Buffer.from('123', 'utf8'))), 'JSON 数字', 'JSON 对象');

  const card = { name: 'CRC 测试', data: { name: 'CRC 测试' } };
  const good = embedCardPayloadInPng(minimalPng(), card);
  const goodInfo = parsePng(good);
  const textInfo = goodInfo.chunks.find((c) => c.type === 'tEXt');
  const corrupted = Uint8Array.from(good);
  const flipAt = textInfo.dataEnd - 1;
  corrupted[flipAt] = corrupted[flipAt] === 65 ? 66 : 65;
  expectExtractError(corrupted, 'CRC 被破坏', 'CRC32');

  const corruptedType = Uint8Array.from(good);
  corruptedType[textInfo.start + 4] = 0x54; // tEXt -> TEXt
  expectExtractError(corruptedType, '块类型被篡改', '未找到');
});

await test('embed 参数校验与异常输入', () => {
  const png = minimalPng();
  assert.throws(() => embedCardPayloadInPng('not png', { name: 'x' }), /pngBytes/);
  assert.throws(() => embedCardPayloadInPng(null, { name: 'x' }), /pngBytes/);
  assert.throws(() => embedCardPayloadInPng(new TextEncoder().encode('not a png'), { name: 'x' }), /PNG/);
  assert.throws(() => embedCardPayloadInPng(png.subarray(0, 20), { name: 'x' }), /PNG|不完整|IEND/);
  assert.throws(() => embedCardPayloadInPng(png, null), /cardV2/);
  assert.throws(() => embedCardPayloadInPng(png, []), /cardV2/);
  assert.throws(() => embedCardPayloadInPng(png, 'card'), /cardV2/);
  const circular = { name: '循环' };
  circular.self = circular;
  assert.throws(() => embedCardPayloadInPng(png, circular), /序列化/);

  const info = parsePng(png);
  const noIend = new Uint8Array(Buffer.concat([
    PNG_SIG,
    chunk('IHDR', info.chunks[0].data),
    chunk('IDAT', info.chunks[1].data),
  ]));
  assert.throws(() => embedCardPayloadInPng(noIend, { name: 'x' }), /IEND/);
});

await test('renderCardPng：参数与环境错误提示', async () => {
  await assert.rejects(() => renderCardPng(null), /cardV2/);
  await assert.rejects(() => renderCardPng([]), /cardV2/);
  await assert.rejects(
    () => renderCardPng({ name: 'x' }, { createCanvas: () => ({ getContext: () => null }) }),
    /Canvas 2D/,
  );
});

await test('renderCardPng：封面加载失败回退渐变并嵌入角色卡（模拟 Canvas）', async () => {
  const card = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    name: '视觉测试角色',
    data: {
      name: '视觉测试角色·长名字测试',
      tags: ['视觉', '封面回退', '测试标签'],
      creator_notes: '副标题在封面上也应清晰可读',
      extensions: {
        moyu: {
          glyph: '视',
          subtitle: '副标题',
          source: '模拟 Canvas',
          theme: { accent: '#4f917f', from: '#122f2b', to: '#2f6e62', ink: '#f4fffb' },
        },
      },
    },
  };
  const restore = installImageMock(undefined);
  try {
    const fake = createFakeCanvas(minimalPng());
    const out = await renderCardPng(card, {
      coverDataUrl: 'data:image/png;base64,AAAA',
      createCanvas(width, height) {
        fake.canvas.width = width;
        fake.canvas.height = height;
        return fake.canvas;
      },
    });
    assert.equal(fake.canvas.width, 900);
    assert.equal(fake.canvas.height, 1200);
    assert.deepEqual(fake.blobTypes, ['image/png']);
    assert.equal(fake.log.includes('drawImage'), false, '封面加载失败时不应调用 drawImage');
    assert.ok(fake.log.some((entry) => entry.includes('视觉测试角色')), '应绘制角色名');
    assert.ok(fake.log.includes('text:副标题'), '应绘制副标题');
    assert.ok(fake.log.includes('text:来源 · 模拟 Canvas'), '应绘制来源');
    assert.ok(fake.log.includes('text:视觉'), '应绘制标签');
    assert.ok(fake.log.includes('text:视'), '应绘制字形');
    const result = extractCardPayloadFromPng(out);
    assert.equal(result.ok, true, result.error);
    assert.deepEqual(result.card, card);
    const info = parsePng(out);
    assert.deepEqual(info.chunks.map((c) => c.type), ['IHDR', 'IDAT', 'tEXt', 'IEND']);
    assert.ok(info.chunks.every((c) => c.crcOk));
  } finally {
    restore();
  }
});

await test('renderCardPng：封面加载成功走 object-fit cover，失败回退（模拟 Image）', async () => {
  const card = {
    name: '封面角色',
    data: {
      name: '封面角色',
      tags: ['封面'],
      extensions: { moyu: { glyph: '封', subtitle: '封面副标题', source: '封面来源' } },
    },
  };

  class LoadingImage {
    constructor() {
      this.naturalWidth = 600;
      this.naturalHeight = 800;
    }
    set src(value) {
      this._src = value;
      Promise.resolve().then(() => {
        if (typeof this.onload === 'function') this.onload();
      });
    }
    get src() { return this._src; }
  }

  let restore = installImageMock(LoadingImage);
  try {
    const fake = createFakeCanvas(minimalPng());
    const out = await renderCardPng(card, {
      coverDataUrl: 'data:image/png;base64,AAAA',
      createCanvas(width, height) {
        fake.canvas.width = width;
        fake.canvas.height = height;
        return fake.canvas;
      },
    });
    assert.equal(fake.log.filter((entry) => entry === 'drawImage').length, 1, '封面加载成功应绘制一次封面');
    const result = extractCardPayloadFromPng(out);
    assert.equal(result.ok, true, result.error);
    assert.deepEqual(result.card, card);
  } finally {
    restore();
  }

  class FailingImage {
    constructor() {
      this.naturalWidth = 10;
      this.naturalHeight = 10;
    }
    set src(value) {
      this._src = value;
      Promise.resolve().then(() => {
        if (typeof this.onerror === 'function') this.onerror(new Error('mock decode error'));
      });
    }
    get src() { return this._src; }
  }

  restore = installImageMock(FailingImage);
  try {
    const fake = createFakeCanvas(minimalPng());
    const out = await renderCardPng(card, {
      coverDataUrl: 'data:image/png;base64,broken',
      createCanvas(width, height) {
        fake.canvas.width = width;
        fake.canvas.height = height;
        return fake.canvas;
      },
    });
    assert.equal(fake.log.includes('drawImage'), false, '封面加载失败应回退到渐变背景');
    assert.ok(fake.log.some((entry) => entry.includes('封面角色')), '回退后仍应绘制角色名');
    const result = extractCardPayloadFromPng(out);
    assert.equal(result.ok, true, result.error);
    assert.deepEqual(result.card, card);
  } finally {
    restore();
  }
});

console.log('');
console.log('汇总：通过 ' + state.passed + ' 项，失败 ' + state.failed + ' 项');
if (state.failed > 0) {
  console.log('FAIL  存在未通过的检查');
  process.exit(1);
}
console.log('PASS  全部检查通过');
