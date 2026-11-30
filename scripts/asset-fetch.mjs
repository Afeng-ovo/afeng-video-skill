#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// afeng-video 素材抓取与阿风透明抠图质检（防矩形白框检测 + 二进制头校验 + 来源存档）。
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const LIMITS = Object.freeze({bytes: 20 * 1024 * 1024, pixels: 40_000_000, dimension: 32768, timeoutMs: 15000, redirects: 5});
const EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif'];
const DEFAULT_DIRECTORY = '02_素材与图标';

const need = (condition, code, message) => { if (!condition) throw Object.assign(new Error(message), {code}); };
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const within = (root, target) => { const rel = path.relative(root, target); return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)); };
const exists = async p => { try { return await fs.lstat(p); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

export function safeSourceUrl(input) {
  let u; try { u = new URL(input); } catch { throw Object.assign(new Error('来源页必须是 HTTP(S) URL。'), {code: 'SOURCE_URL'}); }
  need(['http:', 'https:'].includes(u.protocol), 'SOURCE_URL', '来源页必须是 HTTP(S) URL。');
  u.username = ''; u.password = ''; u.search = ''; u.hash = '';
  return u.toString();
}
function requestUrl(input) {
  let u; try { u = new URL(input); } catch { throw Object.assign(new Error('图像 URL 无效。'), {code: 'INPUT_URL'}); }
  need(['http:', 'https:'].includes(u.protocol), 'INPUT_URL', '只支持 HTTP(S) 图像 URL。');
  need(!u.username && !u.password, 'URL_CREDENTIALS', '不接受含用户名或密码的下载 URL。');
  u.hash = '';
  return u;
}
function dimensions(width, height) {
  need(Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0, 'IMAGE_DIMENSIONS', '图像尺寸无效。');
  need(width <= LIMITS.dimension && height <= LIMITS.dimension && width * height <= LIMITS.pixels, 'IMAGE_TOO_LARGE', '图像尺寸超过安全上限。');
}
const crcTable = Uint32Array.from({length: 256}, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(b) { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function png(b) {
  let offset = 8, width, height, colorType, hasAlpha = false, imageData = false, ended = false, chunks = 0;
  while (offset < b.length) {
    need(offset + 12 <= b.length, 'IMAGE_TRUNCATED', 'PNG 块头或结尾被截断。');
    const length = b.readUInt32BE(offset), end = offset + 12 + length;
    need(end <= b.length, 'IMAGE_TRUNCATED', 'PNG 块数据被截断。');
    const type = b.toString('ascii', offset + 4, offset + 8);
    need(/^[A-Za-z]{4}$/.test(type), 'IMAGE_STRUCTURE', 'PNG 块类型无效。');
    need(b.readUInt32BE(end - 4) === crc32(b.subarray(offset + 4, end - 4)), 'IMAGE_STRUCTURE', 'PNG 块校验不一致。');
    if (chunks++ === 0) {
      need(type === 'IHDR' && length === 13, 'IMAGE_STRUCTURE', 'PNG 缺少完整 IHDR。');
      width = b.readUInt32BE(offset + 8); height = b.readUInt32BE(offset + 12); dimensions(width, height);
      const depth = b[offset + 16]; colorType = b[offset + 17];
      const permitted = {0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16]};
      need(permitted[colorType]?.includes(depth) && b[offset + 18] === 0 && b[offset + 19] === 0 && b[offset + 20] <= 1, 'IMAGE_STRUCTURE', 'PNG IHDR 参数无效。');
      if (colorType === 4 || colorType === 6) hasAlpha = true;
    } else need(type !== 'IHDR', 'IMAGE_STRUCTURE', 'PNG 出现重复 IHDR。');
    if (type === 'tRNS') hasAlpha = true;
    if (type === 'IDAT' && length > 0) imageData = true;
    if (type === 'IEND') { need(length === 0 && end === b.length, 'IMAGE_STRUCTURE', 'PNG 结尾无效或包含额外数据。'); ended = true; break; }
    offset = end;
  }
  need(ended && imageData, 'IMAGE_TRUNCATED', 'PNG 缺少图像数据或 IEND。');
  return {format: 'png', extension: 'png', width, height, hasAlpha};
}
function jpeg(b) {
  let offset = 2, width, height, scan = false, ended = false;
  const sof = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  while (offset < b.length) {
    need(b[offset] === 0xff, 'IMAGE_STRUCTURE', 'JPEG 标记结构无效。');
    while (offset < b.length && b[offset] === 0xff) offset++;
    need(offset < b.length, 'IMAGE_TRUNCATED', 'JPEG 标记被截断。');
    const marker = b[offset++];
    if (marker === 0xd9) { ended = true; need(offset === b.length, 'IMAGE_STRUCTURE', 'JPEG EOI 后有额外数据。'); break; }
    need(marker !== 0 && marker !== 0xd8 && !(marker >= 0xd0 && marker <= 0xd7), 'IMAGE_STRUCTURE', 'JPEG 标记位置无效。');
    if (marker === 1) continue;
    need(offset + 2 <= b.length, 'IMAGE_TRUNCATED', 'JPEG 段长被截断。');
    const length = b.readUInt16BE(offset), end = offset + length;
    need(length >= 2 && end <= b.length, 'IMAGE_TRUNCATED', 'JPEG 段数据被截断。');
    if (sof.has(marker)) {
      need(length >= 8 && length === 8 + 3 * b[offset + 7], 'IMAGE_STRUCTURE', 'JPEG SOF 结构无效。');
      const h = b.readUInt16BE(offset + 3), w = b.readUInt16BE(offset + 5); dimensions(w, h);
      need(!width || (width === w && height === h), 'IMAGE_STRUCTURE', 'JPEG 帧尺寸不一致。'); width = w; height = h;
    }
    if (marker === 0xda) {
      need(width && length >= 6 && length === 6 + 2 * b[offset + 2], 'IMAGE_STRUCTURE', 'JPEG SOS 结构无效。'); scan = true;
      offset = end;
      while (offset < b.length) {
        if (b[offset] !== 0xff) { offset++; continue; }
        let next = offset + 1; while (next < b.length && b[next] === 0xff) next++;
        need(next < b.length, 'IMAGE_TRUNCATED', 'JPEG 扫描数据被截断。');
        if (b[next] === 0 || (b[next] >= 0xd0 && b[next] <= 0xd7)) { offset = next + 1; continue; }
        break;
      }
    } else offset = end;
  }
  need(ended && scan && width, 'IMAGE_TRUNCATED', 'JPEG 缺少图像帧、扫描数据或 EOI。');
  return {format: 'jpeg', extension: 'jpg', width, height, hasAlpha: false};
}
function webp(b) {
  need(b.length >= 20 && b.readUInt32LE(4) + 8 === b.length, 'IMAGE_TRUNCATED', 'WebP RIFF 长度不一致。');
  let offset = 12, width, height, frame = false, hasAlpha = false;
  while (offset < b.length) {
    need(offset + 8 <= b.length, 'IMAGE_TRUNCATED', 'WebP 块头被截断。');
    const type = b.toString('ascii', offset, offset + 4), length = b.readUInt32LE(offset + 4), start = offset + 8, end = start + length, padded = end + (length % 2);
    need(padded <= b.length, 'IMAGE_TRUNCATED', 'WebP 块数据被截断。');
    if (type === 'VP8X') {
      need(length === 10, 'IMAGE_STRUCTURE', 'WebP VP8X 结构无效。');
      width = b.readUIntLE(start + 4, 3) + 1; height = b.readUIntLE(start + 7, 3) + 1; dimensions(width, height);
      if (b[start] & 0x10) hasAlpha = true;
    }
    if (type === 'ALPH') hasAlpha = true;
    if (type === 'VP8 ') {
      need(length > 10 && (b[start] & 1) === 0 && b.subarray(start + 3, start + 6).equals(Buffer.from([0x9d, 0x01, 0x2a])), 'IMAGE_STRUCTURE', 'WebP VP8 帧头无效。');
      const w = b.readUInt16LE(start + 6) & 0x3fff, h = b.readUInt16LE(start + 8) & 0x3fff; dimensions(w, h); if (!width) { width = w; height = h; } frame = true;
    }
    if (type === 'VP8L') {
      need(length > 5 && b[start] === 0x2f && (b[start + 4] & 0xe0) === 0, 'IMAGE_STRUCTURE', 'WebP VP8L 帧头无效。');
      const bits = b.readUInt32LE(start + 1), w = (bits & 0x3fff) + 1, h = ((bits >>> 14) & 0x3fff) + 1; dimensions(w, h); if (!width) { width = w; height = h; } frame = true; hasAlpha = true;
    }
    if (type === 'ANMF') {
      need(width && length >= 24, 'IMAGE_STRUCTURE', 'WebP 动画帧头无效。');
      const x = b.readUIntLE(start, 3) * 2, y = b.readUIntLE(start + 3, 3) * 2, w = b.readUIntLE(start + 6, 3) + 1, h = b.readUIntLE(start + 9, 3) + 1;
      need(x + w <= width && y + h <= height, 'IMAGE_STRUCTURE', 'WebP 动画帧越出画布。');
      frame = true;
    }
    offset = padded;
  }
  need(frame && width, 'IMAGE_STRUCTURE', 'WebP 没有可识别图像帧。');
  return {format: 'webp', extension: 'webp', width, height, hasAlpha};
}
function gif(b) {
  need(b.length >= 14, 'IMAGE_TRUNCATED', 'GIF 文件头被截断。');
  const width = b.readUInt16LE(6), height = b.readUInt16LE(8); dimensions(width, height);
  return {format: 'gif', extension: 'gif', width, height, hasAlpha: true};
}

export function inspectImageHeader(bytes) {
  need(Buffer.isBuffer(bytes), 'IMAGE_INPUT', '图像输入必须是字节。');
  need(bytes.length > 0 && bytes.length <= LIMITS.bytes, 'IMAGE_TOO_LARGE', '图像为空或超过 20 MiB 上限。');
  let result;
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) result = png(bytes);
  else if (bytes[0] === 0xff && bytes[1] === 0xd8) result = jpeg(bytes);
  else if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') result = webp(bytes);
  else if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) result = gif(bytes);
  else throw Object.assign(new Error('仅支持 PNG、JPEG、WebP、GIF 图像。'), {code: 'IMAGE_FORMAT'});
  return {...result, bytes: bytes.length, sha256: hash(bytes), validation: 'header-valid'};
}

/** 校验阿风角色抠图是否透明去底、无白色矩形外框、非全透明空图 */
export async function checkCutout(imagePath) {
  const abs = path.resolve(imagePath);
  need(fsSync.existsSync(abs), 'INPUT_NOT_FOUND', `找不到待检图像：${abs}`);
  const bytes = await fs.readFile(abs);
  const info = inspectImageHeader(bytes);
  need(info.format === 'png' || info.format === 'webp', 'CUTOUT_FORMAT', `抠图必须为支持透明通道的 PNG/WebP（当前：${info.format}）`);
  need(info.hasAlpha, 'CUTOUT_NO_ALPHA', '图像缺少 Alpha 透明通道，无法融入暖米白背景。');

  const res = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-v', 'error', '-i', abs, '-vf', 'format=rgba', '-f', 'rawvideo', 'pipe:1'],
    {maxBuffer: 128 * 1024 * 1024, windowsHide: true},
  );
  if (res.error || res.status !== 0) {
    throw Object.assign(new Error(`FFmpeg 解码 RGBA 失败：${String(res.stderr || res.error?.message || '').trim()}`), {code: 'DECODE_FAILED'});
  }
  const expected = info.width * info.height * 4;
  need(res.stdout.length >= expected, 'DECODE_TRUNCATED', `解码 RGBA 字节不足（期望 ${expected}，实际 ${res.stdout.length}）`);

  const rgba = res.stdout;
  const w = info.width, h = info.height;
  let borderTotal = 0, borderTransparent = 0, borderOpaqueWhite = 0;
  let opaqueTotal = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const r = rgba[idx], g = rgba[idx + 1], b = rgba[idx + 2], a = rgba[idx + 3];
      if (a > 20) opaqueTotal++;
      if (x < 2 || x >= w - 2 || y < 2 || y >= h - 2) {
        borderTotal++;
        if (a <= 20) borderTransparent++;
        else if (r >= 240 && g >= 240 && b >= 240 && a >= 240) borderOpaqueWhite++;
      }
    }
  }

  const whiteRatio = borderOpaqueWhite / Math.max(1, borderTotal);
  const transparentBorderRatio = borderTransparent / Math.max(1, borderTotal);
  const opaqueRatio = opaqueTotal / Math.max(1, w * h);

  need(opaqueRatio > 0.01, 'CUTOUT_EMPTY', '图像几乎全透明，未检测到主体像素。');
  need(whiteRatio <= 0.8, 'WHITE_BOX_DETECTED', `检测到外框约 ${(whiteRatio * 100).toFixed(1)}% 为不透明纯白像素，违反阿风“严禁套白色矩形框”规范，请做边缘洪水填充去白底抠图。`);
  need(transparentBorderRatio >= 0.35, 'CUTOUT_BORDER_NOT_TRANSPARENT', `四周边界透明比例仅 ${(transparentBorderRatio * 100).toFixed(1)}%，请确认已完整抠图去底。`);

  return {
    ok: true,
    path: abs,
    width: w,
    height: h,
    hasAlpha: true,
    transparentBorderRatio: Math.round(transparentBorderRatio * 1000) / 1000,
    whiteBorderRatio: Math.round(whiteRatio * 1000) / 1000,
    opaqueAreaRatio: Math.round(opaqueRatio * 1000) / 1000,
  };
}

async function download(input, timeoutMs = LIMITS.timeoutMs) {
  let u = requestUrl(input); const requested = safeSourceUrl(u), controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs); let redirects = 0;
  try {
    while (true) {
      const response = await fetch(u, {redirect: 'manual', credentials: 'omit', headers: {Accept: 'image/png,image/jpeg,image/webp,image/gif,application/octet-stream;q=0.5'}, signal: controller.signal});
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location'); await response.body?.cancel();
        need(location && redirects < LIMITS.redirects, 'HTTP_REDIRECT', '重定向缺少目标或次数超过上限。');
        u = requestUrl(new URL(location, u)); redirects++; continue;
      }
      if (!response.ok) { await response.body?.cancel(); throw Object.assign(new Error(`HTTP ${response.status}`), {code: 'HTTP_STATUS'}); }
      const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (['text/html', 'application/xhtml+xml'].includes(mime)) { await response.body?.cancel(); throw Object.assign(new Error('地址返回网页而不是图像。'), {code: 'HTTP_HTML'}); }
      const chunks = []; let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > LIMITS.bytes) { controller.abort(); throw Object.assign(new Error('超过 20 MiB 上限。'), {code: 'IMAGE_TOO_LARGE'}); }
        chunks.push(Buffer.from(chunk));
      }
      return {bytes: Buffer.concat(chunks), source: {type: 'http', requestedUrl: requested, finalUrl: safeSourceUrl(u), redirects, reportedContentType: mime || null}};
    }
  } finally { clearTimeout(timer); }
}

async function outputDirectory(project, relative) {
  const absolute = path.resolve(project), stat = await fs.stat(absolute);
  need(stat.isDirectory(), 'PROJECT_DIRECTORY', '项目路径必须是已有目录。');
  const root = await fs.realpath(absolute);
  need(typeof relative === 'string' && relative.length > 0 && !path.isAbsolute(relative) && !path.win32.isAbsolute(relative), 'OUTPUT_PATH', '输出目录必须是项目内相对路径。');
  const parts = relative.split(/[\\/]/).filter(x => x && x !== '.');
  need(!parts.includes('..'), 'OUTPUT_PATH', '输出目录不能包含 ..');
  let current = root;
  for (const part of parts) {
    current = path.join(current, part);
    if (!(await exists(current))) await fs.mkdir(current, {recursive: true});
    const real = await fs.realpath(current);
    need(within(root, real), 'PATH_ESCAPE', '输出目录越出项目边界。');
    current = real;
  }
  return {root, directory: current};
}

export async function saveReferenceImage({project, input, name, sourcePage, directory = DEFAULT_DIRECTORY, timeoutMs = LIMITS.timeoutMs}) {
  need(typeof name === 'string' && /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,79}$/u.test(name), 'NAME', '名称只允许字母、汉字、数字、短横线或下划线。');
  need(typeof input === 'string' && input.length > 0, 'INPUT', '必须提供图像 URL 或本地路径。');
  const page = sourcePage ? safeSourceUrl(sourcePage) : null;
  const output = await outputDirectory(project, directory);
  let loaded;
  if (/^https?:/i.test(input)) loaded = await download(input, timeoutMs);
  else {
    const local = path.resolve(input), stat = await fs.stat(local);
    need(stat.isFile() && stat.size > 0 && stat.size <= LIMITS.bytes, 'LOCAL_FILE', '本地图像无效或超限。');
    loaded = {bytes: await fs.readFile(local), source: {type: 'local', path: local}};
  }
  const details = inspectImageHeader(loaded.bytes);
  const imagePath = path.join(output.directory, `${name}.${details.extension}`);
  const sourcePath = path.join(output.directory, `${name}.source.json`);
  for (const ext of EXTENSIONS) {
    const other = path.join(output.directory, `${name}.${ext}`);
    if ((await exists(other)) && other !== imagePath) throw Object.assign(new Error('同名候选已有其他格式文件。'), {code: 'OUTPUT_CONFLICT'});
  }
  const old = await exists(imagePath);
  if (old) need(hash(await fs.readFile(imagePath)) === details.sha256, 'OUTPUT_CONFLICT', '同名图像内容不同，请换名。');
  if (!old) {
    await fs.writeFile(imagePath, loaded.bytes, {flag: 'wx'});
    const provenance = {schemaVersion: 1, savedAt: new Date().toISOString(), source: {...loaded.source, ...(page ? {pageUrl: page} : {})}, image: {file: path.basename(imagePath), ...details}};
    await fs.writeFile(sourcePath, JSON.stringify(provenance, null, 2) + '\n', {encoding: 'utf8', flag: 'wx'});
  }
  return {ok: true, status: old ? 'existing' : 'saved', path: imagePath, sourceRecord: sourcePath, ...details};
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h') || !args.length) {
    console.log([
      '用法:',
      '  node scripts/asset-fetch.mjs --project ROOT --input URL_OR_PATH --name icon-deepseek [--source-page URL] [--directory 02_素材与图标]',
      '  node scripts/asset-fetch.mjs --check-cutout <png_or_webp_path>',
    ].join('\n'));
    return;
  }
  const checkIdx = args.indexOf('--check-cutout');
  if (checkIdx >= 0) {
    const target = args[checkIdx + 1];
    need(target, 'ARGUMENT', '--check-cutout 缺少文件路径');
    const result = await checkCutout(target);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    return;
  }
  const opts = {};
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i].slice(2);
    need(args[i].startsWith('--') && args[i + 1] !== undefined, 'ARGUMENT', '参数无效，请用 --help 查看用法。');
    opts[k] = args[i + 1];
  }
  const result = await saveReferenceImage({...opts, sourcePage: opts['source-page']});
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    process.stderr.write(JSON.stringify({ok: false, code: err.code || 'ASSET_ERROR', message: err.message}) + '\n');
    process.exitCode = 1;
  });
}
