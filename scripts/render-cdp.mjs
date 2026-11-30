#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// afeng-video 确定性 Edge CDP 逐帧渲染器（强约束 window.__renderAt(t, rms)）+ 混剪分段拼接。
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const EDGE_CANDIDATES = [
  process.env.AFENG_EDGE_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function makeError(code, message) {
  return Object.assign(new Error(message), {code});
}

function findEdge() {
  for (const p of EDGE_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw makeError('EDGE_NOT_FOUND', `未找到 Microsoft Edge 可执行文件（已查：${EDGE_CANDIDATES.join(', ')}）`);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const {port} = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function startStaticServer(rootDir, defaultFile) {
  const realRoot = path.resolve(rootDir);
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? defaultFile : urlPath.replace(/^\/+/, '');
      const filePath = path.resolve(realRoot, rel);
      const relative = path.relative(realRoot, filePath);
      if (relative.startsWith('..') || path.isAbsolute(relative) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
      res.end(fs.readFileSync(filePath));
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({server, port: server.address().port}));
  });
}

async function waitForWsUrl(debugPort, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find(item => item.type === 'page' && item.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw makeError('CDP_TIMEOUT', `Edge CDP 未能在 ${timeoutMs}ms 内就绪`);
}

function createCdpClient(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const listeners = new Map();

    ws.addEventListener('open', () => {
      resolve({
        send(method, params = {}) {
          const id = nextId++;
          return new Promise((res, rej) => {
            pending.set(id, {res, rej});
            ws.send(JSON.stringify({id, method, params}));
          });
        },
        onceEvent(name, timeoutMs = 15000) {
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              listeners.delete(name);
              rej(makeError('CDP_EVENT_TIMEOUT', `等待 CDP 事件 ${name} 超时`));
            }, timeoutMs);
            listeners.set(name, params => {
              clearTimeout(timer);
              res(params);
            });
          });
        },
        close() {
          try { ws.close(); } catch {}
        },
      });
    });

    ws.addEventListener('error', err => reject(err.error || new Error('CDP WebSocket error')));
    ws.addEventListener('message', event => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && pending.has(msg.id)) {
        const {res, rej} = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
        else res(msg.result);
      } else if (msg.method && listeners.has(msg.method)) {
        const cb = listeners.get(msg.method);
        listeners.delete(msg.method);
        cb(msg.params);
      }
    });
  });
}

function checkPngDims(buf, expectedW, expectedH) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) {
    throw makeError('INVALID_PNG', 'CDP 截屏返回的不是有效 PNG');
  }
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (w !== expectedW || h !== expectedH) {
    throw makeError('PNG_SIZE_MISMATCH', `PNG 尺寸不符：期望 ${expectedW}×${expectedH}，实际 ${w}×${h}`);
  }
}

function resolveTmpBase() {
  const base = process.env.AFENG_TMP_DIR ? path.resolve(process.env.AFENG_TMP_DIR) : os.tmpdir();
  fs.mkdirSync(base, {recursive: true});
  return base;
}

function resolveStaticRoot(absHtml, explicitRoot) {
  if (explicitRoot) return path.resolve(explicitRoot);
  let cur = path.dirname(absHtml);
  for (let i = 0; i < 4; i++) {
    if (fs.existsSync(path.join(cur, 'timeline.json'))) return cur;
    const parent = path.dirname(cur);
    if (!parent || parent === cur) break;
    cur = parent;
  }
  return path.dirname(absHtml);
}

async function withEdgePage({htmlPath, rootDir, width, height}, fn) {
  const edgePath = findEdge();
  const absHtml = path.resolve(htmlPath);
  if (!fs.existsSync(absHtml)) throw makeError('HTML_NOT_FOUND', `找不到 HTML 场景文件：${absHtml}`);
  const root = resolveStaticRoot(absHtml, rootDir);
  const relHtml = path.relative(root, absHtml).split(path.sep).join('/');
  if (relHtml.startsWith('..') || path.isAbsolute(relHtml)) {
    throw makeError('ROOT_CONTAINMENT', `HTML (${absHtml}) 必须位于 --root (${root}) 目录内`);
  }

  const profDir = fs.mkdtempSync(path.join(resolveTmpBase(), 'afeng-edge-'));
  let httpSrv = null;
  let edgeProc = null;
  let cdp = null;

  try {
    const debugPort = await getFreePort();
    const {server, port: httpPort} = await startStaticServer(root, relHtml);
    httpSrv = server;

    edgeProc = spawn(edgePath, [
      '--headless=new',
      `--remote-debugging-port=${debugPort}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--disable-extensions',
      `--user-data-dir=${profDir}`,
      'about:blank',
    ], {stdio: 'ignore', windowsHide: true});

    const wsUrl = await waitForWsUrl(debugPort, 15000);
    cdp = await createCdpClient(wsUrl);

    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const loadPromise = cdp.onceEvent('Page.loadEventFired', 15000);
    await cdp.send('Page.navigate', {url: `http://127.0.0.1:${httpPort}/${relHtml}`});
    await loadPromise;

    const hookCheck = await cdp.send('Runtime.evaluate', {
      expression: `(async () => {
        await document.fonts.ready;
        await Promise.all(Array.from(document.images).map(i => i.complete ? i.decode().catch(() => {}) : new Promise(r => { i.onload = () => i.decode().catch(() => {}).then(r); i.onerror = r; })));
        return typeof window.__renderAt === 'function' || typeof window.renderAt === 'function';
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (!hookCheck?.result?.value) {
      throw makeError('RENDER_HOOK_MISSING', 'HTML 必须暴露同步确定性函数 window.__renderAt(t, rms)（禁止依赖 wall-clock rAF 或 CSS transition）。');
    }

    return await fn(cdp);
  } finally {
    try { cdp?.close(); } catch {}
    try { edgeProc?.kill(); } catch {}
    try { httpSrv?.close(); } catch {}
    await new Promise(r => setTimeout(r, 250));
    try { fs.rmSync(profDir, {recursive: true, force: true}); } catch {}
  }
}

async function renderFrameAt(cdp, t, rms, lipState, width, height) {
  const res = await cdp.send('Runtime.evaluate', {
    expression: `(async () => {
      const fn = typeof window.__renderAt === 'function' ? window.__renderAt : window.renderAt;
      await fn(${Number(t)}, ${Number(rms) || 0}, ${Number(lipState) || 0});
      await Promise.all(Array.from(document.images).map(i => i.complete ? i.decode().catch(() => {}) : new Promise(r => { i.onload = () => i.decode().catch(() => {}).then(r); i.onerror = r; })));
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const broken = [];
      for (const img of Array.from(document.images)) {
        const attrSrc = img.getAttribute('src');
        if (!attrSrc) continue;
        let vis = true;
        let p = img;
        while (p && p.nodeType === 1) {
          const cs = getComputedStyle(p);
          if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.01) { vis = false; break; }
          p = p.parentElement;
        }
        if (vis && (!img.complete || img.naturalWidth === 0)) {
          broken.push(attrSrc);
        }
      }
      return broken;
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res?.exceptionDetails) {
    throw makeError('PAGE_EVAL_ERROR', `渲染帧 t=${t} 抛错：${JSON.stringify(res.exceptionDetails)}`);
  }
  const brokenImgs = res?.result?.value;
  if (Array.isArray(brokenImgs) && brokenImgs.length > 0) {
    throw makeError('BROKEN_IMAGE_ASSET', `渲染帧 t=${t} 存在无法加载的可见图片资源：${brokenImgs.join(', ')}`);
  }
  const shot = await cdp.send('Page.captureScreenshot', {format: 'png'});
  const buf = Buffer.from(shot.data, 'base64');
  checkPngDims(buf, width, height);
  return buf;
}

function loadRmsFrames(rmsPath) {
  if (!rmsPath) return [];
  const abs = path.resolve(rmsPath);
  if (!fs.existsSync(abs)) throw makeError('RMS_NOT_FOUND', `找不到 RMS 包络文件：${abs}`);
  const data = JSON.parse(fs.readFileSync(abs, 'utf8'));
  return Array.isArray(data.frames) ? data.frames : [];
}

export async function renderStills({html, root, stills, outDir, rms, width = 1920, height = 1080, subtitleGuide = false}) {
  const times = String(stills).split(',').map(s => Number(s.trim())).filter(Number.isFinite);
  if (!times.length) throw makeError('ARGUMENT', '--stills 需要逗号分隔的时间点（秒）');
  const dest = path.resolve(outDir || '.');
  await fsp.mkdir(dest, {recursive: true});
  const rmsFrames = loadRmsFrames(rms);

  const outputs = await withEdgePage({htmlPath: html, rootDir: root, width, height}, async cdp => {
    if (subtitleGuide) {
      await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          if (!document.getElementById('__afeng_sub_guide')) {
            const g = document.createElement('div');
            g.id = '__afeng_sub_guide';
            g.textContent = '66px 动态字幕安全区预览 (y: 980-1070px)';
            g.style.cssText = 'position:fixed;left:38px;right:38px;bottom:10px;height:90px;background:rgba(255,219,88,0.28);border:3px dashed #EF4444;color:#991B1B;font:900 22px sans-serif;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:99999;';
            document.body.appendChild(g);
          }
        })()`,
      });
    }
    const written = [];
    for (let i = 0; i < times.length; i++) {
      const t = times[i];
      const rf = rmsFrames.find(f => Math.abs(f.t - t) < 0.05);
      const rmsVal = rf?.rms ?? 0;
      const lipState = rf?.lipState ?? (rmsVal >= 0.14 ? 1 : 0);
      const buf = await renderFrameAt(cdp, t, rmsVal, lipState, width, height);
      const file = path.join(dest, `still_${String(i + 1).padStart(2, '0')}_${t.toFixed(2)}s.png`);
      await fsp.writeFile(file, buf);
      written.push({t, file, bytes: buf.length});
    }
    return written;
  });
  return {ok: true, mode: 'stills', width, height, subtitleGuide, outputs};
}

export async function renderSegmentVideo({
  html,
  root,
  duration,
  fps = 30,
  out,
  audio,
  rms,
  framesDir,
  width = 1920,
  height = 1080,
  sfxDir,
  bgm,
  bgmGainDb = -19,
}) {
  const dur = Number(duration);
  if (!Number.isFinite(dur) || dur <= 0) throw makeError('ARGUMENT', '--duration 必须为正数（秒）');
  if (!out) throw makeError('ARGUMENT', '必须指定输出视频 --out <segment.mp4>');

  const absOut = path.resolve(out);
  await fsp.mkdir(path.dirname(absOut), {recursive: true});
  const rmsFrames = loadRmsFrames(rms);
  const keepFrames = Boolean(framesDir);
  const fDir = keepFrames ? path.resolve(framesDir) : fs.mkdtempSync(path.join(resolveTmpBase(), 'afeng-frames-'));
  await fsp.mkdir(fDir, {recursive: true});

  const totalFrames = Math.max(1, Math.round(dur * fps));
  let sfxCuesRaw = [];
  try {
    await withEdgePage({htmlPath: html, rootDir: root, width, height}, async cdp => {
      const cueEval = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          try { return typeof window.__getSfxCues === 'function' ? window.__getSfxCues(${dur}) : []; } catch { return []; }
        })()`,
        returnByValue: true,
      });
      if (Array.isArray(cueEval?.result?.value)) sfxCuesRaw = cueEval.result.value;

      for (let f = 0; f < totalFrames; f++) {
        const t = +(f / fps).toFixed(4);
        const rf = rmsFrames[f];
        const rmsVal = rf?.rms ?? 0;
        const lipState = rf?.lipState ?? (rmsVal >= 0.14 ? 1 : 0);
        const buf = await renderFrameAt(cdp, t, rmsVal, lipState, width, height);
        await fsp.writeFile(path.join(fDir, `frame_${String(f).padStart(5, '0')}.png`), buf);
      }
    });

    const resolvedSfxDir = path.resolve(sfxDir || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/sfx'));
    const validCues = sfxCuesRaw
      .filter(c => c && Number.isFinite(Number(c.t)) && Number(c.t) >= 0 && Number(c.t) < dur && typeof c.type === 'string')
      .map(c => ({t: Number(c.t), wav: path.join(resolvedSfxDir, `${path.basename(c.type, '.wav')}.wav`), gainDb: Number.isFinite(Number(c.gainDb)) ? Number(c.gainDb) : -8}))
      .filter(c => fs.existsSync(c.wav))
      .slice(0, 12);

    const hasBgm = Boolean(bgm && fs.existsSync(path.resolve(bgm)));
    const ffArgs = ['-y', '-hide_banner', '-v', 'error', '-framerate', String(fps), '-i', path.join(fDir, 'frame_%05d.png')];
    if (audio) {
      const absAudio = path.resolve(audio);
      if (!fs.existsSync(absAudio)) throw makeError('AUDIO_NOT_FOUND', `找不到音轨文件：${absAudio}`);
      ffArgs.push('-i', absAudio);
      if (validCues.length > 0 || hasBgm) {
        const filterParts = ['[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[voice]'];
        const mixLabels = ['[voice]'];
        let nextIdx = 2;

        for (let k = 0; k < validCues.length; k++) {
          const cue = validCues[k];
          ffArgs.push('-i', cue.wav);
          const ms = Math.max(0, Math.round(cue.t * 1000));
          const lbl = `sfx${k}`;
          filterParts.push(`[${nextIdx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${ms}|${ms},volume=${cue.gainDb}dB[${lbl}]`);
          mixLabels.push(`[${lbl}]`);
          nextIdx++;
        }

        if (hasBgm) {
          ffArgs.push('-stream_loop', '-1', '-i', path.resolve(bgm));
          const fadeOutStart = Math.max(0, dur - 0.15).toFixed(3);
          filterParts.push(`[${nextIdx}:a]atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,equalizer=f=2400:t=q:w=1.2:g=-6,volume=${Number(bgmGainDb) || -19}dB,afade=t=in:d=0.12,afade=t=out:st=${fadeOutStart}:d=0.15[bgm]`);
          mixLabels.push('[bgm]');
        }

        filterParts.push(`${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:normalize=0:dropout_transition=0,alimiter=limit=0.95[outa]`);
        ffArgs.push('-filter_complex', filterParts.join(';'), '-map', '0:v', '-map', '[outa]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', String(fps), '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-shortest', absOut);
      } else {
        ffArgs.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', String(fps), '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-shortest', absOut);
      }
    } else {
      ffArgs.push('-f', 'lavfi', '-t', String(dur), '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', String(fps), '-c:a', 'aac', '-b:a', '128k', '-shortest', absOut);
    }

    const r = spawnSync('ffmpeg', ffArgs, {encoding: 'utf8', timeout: 300000, windowsHide: true});
    if (r.error || r.status !== 0) {
      throw makeError('FFMPEG_ENCODE_FAILED', `视频编码失败：${String(r.stderr || r.error?.message || '').trim()}`);
    }
  } finally {
    if (!keepFrames) {
      try { fs.rmSync(fDir, {recursive: true, force: true}); } catch {}
    }
  }

  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(absOut)).digest('hex');
  return {ok: true, mode: 'video', out: absOut, width, height, fps, frameCount: totalFrames, durationSec: dur, sha256};
}

export async function concatSegments({inputs, out, width = 1920, height = 1080, fps = 30}) {
  let files;
  if (Array.isArray(inputs)) files = inputs;
  else if (typeof inputs === 'string' && inputs.endsWith('.json') && fs.existsSync(inputs)) {
    const parsed = JSON.parse(fs.readFileSync(inputs, 'utf8'));
    files = Array.isArray(parsed) ? parsed : (parsed.segments || []).map(s => s.renderPath).filter(Boolean);
  } else {
    files = String(inputs || '').split(',').map(s => s.trim()).filter(Boolean);
  }
  if (!files.length) throw makeError('ARGUMENT', '--concat 未收到任何有效 MP4 片段');
  if (!out) throw makeError('ARGUMENT', '--concat 必须指定 --out <final.mp4>');

  const absFiles = files.map(f => path.resolve(f));
  for (const f of absFiles) {
    if (!fs.existsSync(f)) throw makeError('SEGMENT_MISSING', `找不到待拼接片段：${f}`);
  }

  const absOut = path.resolve(out);
  await fsp.mkdir(path.dirname(absOut), {recursive: true});

  const ffArgs = ['-y', '-hide_banner', '-v', 'error'];
  const filters = [];
  const refs = [];
  for (let i = 0; i < absFiles.length; i++) {
    ffArgs.push('-i', absFiles[i]);
    // Probe whether segment has audio; if not, fail explicitly or synthesize silence
    const pr = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', absFiles[i]], {encoding: 'utf8', windowsHide: true});
    const hasA = Boolean(String(pr.stdout || '').trim());
    filters.push(`[${i}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=#FFFDF5,fps=${fps},format=yuv420p,setsar=1[v${i}]`);
    if (hasA) {
      filters.push(`[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`);
    } else {
      const durProbe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', absFiles[i]], {encoding: 'utf8', windowsHide: true});
      const segDur = Math.max(0.1, Number(durProbe.stdout) || 1);
      filters.push(`anullsrc=channel_layout=stereo:sample_rate=48000,atrim=0:${segDur.toFixed(3)}[a${i}]`);
    }
    refs.push(`[v${i}][a${i}]`);
  }
  filters.push(`${refs.join('')}concat=n=${absFiles.length}:v=1:a=1[outv][outa]`);
  ffArgs.push('-filter_complex', filters.join(';'), '-map', '[outv]', '-map', '[outa]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', absOut);

  const res = spawnSync('ffmpeg', ffArgs, {encoding: 'utf8', timeout: 600000, windowsHide: true});
  if (res.error || res.status !== 0) {
    throw makeError('CONCAT_FAILED', `混剪总装拼接失败：${String(res.stderr || res.error?.message || '').trim()}`);
  }
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(absOut)).digest('hex');
  return {ok: true, mode: 'concat', out: absOut, segmentCount: absFiles.length, width, height, fps, sha256};
}

function parseCli(argv) {
  const opts = {width: 1920, height: 1080, fps: 30};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--help' || tok === '-h') return {help: true};
    if (tok === '--subtitle-guide') { opts.subtitleGuide = true; continue; }
    const val = argv[i + 1];
    if (!tok.startsWith('--') || val === undefined) throw makeError('ARGUMENT', `无效或缺失参数值的选项：${tok}`);
    i++;
    switch (tok) {
      case '--html': opts.html = val; break;
      case '--root': opts.root = val; break;
      case '--stills': opts.stills = val; break;
      case '--out-dir': opts.outDir = val; break;
      case '--duration': opts.duration = Number(val); break;
      case '--fps': opts.fps = Math.max(1, Number(val) || 30); break;
      case '--width': opts.width = Math.max(16, Number(val) || 1920); break;
      case '--height': opts.height = Math.max(16, Number(val) || 1080); break;
      case '--out': opts.out = val; break;
      case '--audio': opts.audio = val; break;
      case '--rms': opts.rms = val; break;
      case '--frames-dir': opts.framesDir = val; break;
      case '--concat': opts.concat = val; break;
      case '--sfx-dir': opts.sfxDir = val; break;
      case '--bgm': opts.bgm = val; break;
      case '--bgm-gain-db': opts.bgmGainDb = Number(val); break;
      default: throw makeError('ARGUMENT', `不支持的选项：${tok}`);
    }
  }
  return opts;
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  if (opts.help || (!opts.html && !opts.concat)) {
    console.log([
      '用法:',
      '  node scripts/render-cdp.mjs --html scene.html --stills 0.5,2.0 --out-dir ./stills [--rms seg.rms.json]',
      '  node scripts/render-cdp.mjs --html scene.html --duration 4.5 --fps 30 --audio seg.wav --rms seg.rms.json --out seg.mp4',
      '  node scripts/render-cdp.mjs --concat p01.mp4,p02.mp4 --out final.mp4 [--width 1920 --height 1080 --fps 30]',
    ].join('\n'));
    return;
  }
  let res;
  if (opts.concat) res = await concatSegments({inputs: opts.concat, out: opts.out, width: opts.width, height: opts.height, fps: opts.fps});
  else if (opts.stills) res = await renderStills(opts);
  else res = await renderSegmentVideo(opts);
  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    process.stderr.write(JSON.stringify({ok: false, code: err.code || 'RENDER_ERROR', message: err.message}) + '\n');
    process.exitCode = 1;
  });
}
