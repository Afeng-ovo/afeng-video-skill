#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// afeng-video 确定性动态口播字幕压制与 SRT/ASS 导出器：
// 使用定稿口播正文强制对齐 Faster-Whisper 词级时间戳，防止 ASR 同音错别字，并通过 Neobrutalism 黑黄通栏遮盖原底栏。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {parseEditableScript, hashText} from './timeline.mjs';

export const DEFAULT_KEYWORDS = Object.freeze([
  '零基础',
  '新手小白',
  '保姆级',
  '避坑',
  '防风控',
  '风控',
  '直接封号',
  '封号',
  '红线',
  '汉化',
  '免费',
  '付费',
  '官方',
  '一键',
  '核心',
  '零门槛',
]);

const ASCII_STOPWORDS = new Set(['com', 'org', 'net', 'www', 'http', 'https', 'the', 'and', 'for', 'app', 'url']);

export function extractDynamicKeywords(segments, extraKeywords = []) {
  const set = new Set([...DEFAULT_KEYWORDS, ...(Array.isArray(extraKeywords) ? extraKeywords : [])].map(s => String(s || '').trim()).filter(Boolean));
  for (const seg of Array.isArray(segments) ? segments : []) {
    const text = String(seg?.text ?? seg ?? '');
    for (const m of text.matchAll(/「([^」]{2,12})」/g)) {
      if (m[1]) set.add(m[1].trim());
    }
    for (const m of text.matchAll(/(?:^|[\s，。！？；：、])(\/[a-z][a-z0-9-]{1,20})/gi)) {
      if (m[1]) set.add(m[1].trim());
    }
    for (const m of text.matchAll(/[A-Za-z][A-Za-z0-9.+-]{1,24}(?:\s+(?:[0-9]+(?:\.[0-9]+)?|[A-Z][A-Za-z0-9.+-]*))?/g)) {
      const tok = m[0].trim();
      if (tok.length >= 3 && !ASCII_STOPWORDS.has(tok.toLowerCase())) {
        set.add(tok);
      }
    }
  }
  return Array.from(set);
}

function makeError(code, message) {
  return Object.assign(new Error(message), {code});
}

export function measureUnits(text) {
  let units = 0;
  for (const ch of String(text || '')) {
    if (/\s/.test(ch)) units += 0.3;
    else if (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch)) units += 1.0;
    else units += 0.55;
  }
  return units;
}

function stripEdgePunct(str) {
  return String(str || '')
    .trim()
    .replace(/^[，。、；：,.;:—…\s]+/, '')
    .replace(/[，。、；：,.;:—…\s]+$/, '');
}

function isProtectedJoin(str, idx) {
  if (idx <= 0 || idx >= str.length) return false;
  const prev = str[idx - 1];
  const curr = str[idx];
  return /[A-Za-z0-9_./-]/.test(prev) && /[A-Za-z0-9_./-]/.test(curr);
}

const ZH_WORD_SEGMENTER = typeof Intl !== 'undefined' && Intl.Segmenter
  ? new Intl.Segmenter('zh-CN', {granularity: 'word'})
  : null;

const ENCLITIC_PARTICLES = new Set(['的', '得', '地', '了', '着', '过', '吗', '呢', '吧', '啊', '呀', '嘛', '们', '么']);
const PROCLITIC_MODIFIERS = new Set([
  '的', '得', '地',
  '把', '被', '在', '从', '对', '给', '向', '往', '和', '与', '跟', '连', '但', '而',
  '反而', '而且', '或者', '如果', '因为', '所以', '虽然', '只要', '不是', '只是',
  '一个', '这种', '那种', '这些', '那些', '怎么', '什么', '为什么', '很', '最', '更', '太',
]);
const DISCOURSE_PIVOTS = new Set([
  '但是', '不过', '而且', '反而', '结果', '所以', '然后', '因为', '如果', '只要',
  '其实', '最后', '直接', '根本', '甚至', '尤其', '至少', '不然', '否则', '就能', '可以', '也会', '就会', '才会',
]);
const OPEN_QUOTES_RE = /^[“「『《（(\[]+$/;
const CLOSE_QUOTES_RE = /^[”」』》）)\]\s？！?!]+$/;

const QUOTE_ATOMIC_RE = /(“[^”]{1,12}”|「[^」]{1,12}」|《[^》]{1,12}》|提示词|大模型|智能体|工作流|代码库|上下文|判断力|执行力|程序员|山顶洞人)/g;

function tokenizeForSubtitle(text) {
  const parts = String(text || '').split(QUOTE_ATOMIC_RE).filter(Boolean);
  const rawSegs = [];
  for (const p of parts) {
    if (/^(?:“[^”]{1,12}”|「[^」]{1,12}」|《[^》]{1,12}》|提示词|大模型|智能体|工作流|代码库|上下文|判断力|执行力|程序员|山顶洞人)$/.test(p)) {
      rawSegs.push(p);
    } else if (ZH_WORD_SEGMENTER) {
      for (const s of ZH_WORD_SEGMENTER.segment(p)) rawSegs.push(s.segment);
    } else {
      for (const ch of p) rawSegs.push(ch);
    }
  }

  // Merge opening/closing punctuation & contiguous ASCII/number identifiers cleanly
  const merged = [];
  let attachNext = '';
  for (const seg of rawSegs) {
    if (!seg) continue;
    if (OPEN_QUOTES_RE.test(seg)) {
      attachNext += seg;
      continue;
    }
    const cur = attachNext + seg;
    attachNext = '';
    if (merged.length > 0 && CLOSE_QUOTES_RE.test(cur)) {
      merged[merged.length - 1] += cur;
      continue;
    }
    if (merged.length > 0 && /^[A-Za-z0-9_./+-]+$/.test(cur) && /[A-Za-z0-9_./+-]$/.test(merged[merged.length - 1])) {
      merged[merged.length - 1] += cur;
      continue;
    }
    merged.push(cur);
  }
  if (attachNext) {
    if (merged.length > 0) merged[merged.length - 1] += attachNext;
    else merged.push(attachNext);
  }
  return merged;
}

function splitLongClause(clause, maxUnits) {
  const clean = stripEdgePunct(clause);
  if (!clean || measureUnits(clean) <= maxUnits) return clean ? [clean] : [];

  const tokens = tokenizeForSubtitle(clean);
  if (tokens.length >= 2) {
    const tokenUnits = tokens.map(t => measureUnits(t));
    const totalUnits = tokenUnits.reduce((a, b) => a + b, 0);
    const targetUnits = totalUnits * 0.5;

    let bestTokIdx = -1;
    let bestScore = Infinity;
    let leftUnits = 0;

    for (let k = 1; k < tokens.length; k++) {
      leftUnits += tokenUnits[k - 1];
      const rightUnits = totalUnits - leftUnits;
      const lastTok = tokens[k - 1].trim();
      const firstTok = tokens[k].trim();
      if (!lastTok || !firstTok) continue;

      let penalty = Math.abs(leftUnits - targetUnits) * 2.5;
      if (leftUnits > maxUnits) penalty += (leftUnits - maxUnits) * 8;
      if (rightUnits > maxUnits) penalty += (rightUnits - maxUnits) * 8;
      if (leftUnits < 3 || rightUnits < 3) penalty += 18;

      const firstChar = firstTok[0];
      const lastClean = lastTok.replace(/[”」』》）)\]]+$/, '');
      const firstClean = firstTok.replace(/^[“「『《（(\[]+/, '');

      if (ENCLITIC_PARTICLES.has(firstClean) || ENCLITIC_PARTICLES.has(firstChar)) {
        penalty += 60;
      }
      if (PROCLITIC_MODIFIERS.has(lastClean)) {
        penalty += 45;
      }
      if (DISCOURSE_PIVOTS.has(firstClean) && !PROCLITIC_MODIFIERS.has(lastClean)) {
        penalty -= 28;
      }
      if (/[”」』》）]$/.test(lastTok) && !ENCLITIC_PARTICLES.has(firstClean) && !ENCLITIC_PARTICLES.has(firstChar)) {
        penalty -= 16;
      }
      if (tokens[k - 1].endsWith(' ') || tokens[k].startsWith(' ')) {
        penalty -= 10;
      }

      if (penalty < bestScore) {
        bestScore = penalty;
        bestTokIdx = k;
      }
    }

    if (bestTokIdx > 0) {
      const left = stripEdgePunct(tokens.slice(0, bestTokIdx).join(''));
      const right = stripEdgePunct(tokens.slice(bestTokIdx).join(''));
      if (left && right && left !== clean && right !== clean) {
        return [...splitLongClause(left, maxUnits), ...splitLongClause(right, maxUnits)];
      }
    }
  }

  // Fallback for single giant token > maxUnits (avoid slicing inside ASCII runs)
  const totalUnits = measureUnits(clean);
  const targetUnits = totalUnits * 0.5;
  let bestIdx = -1;
  let bestScore = Infinity;
  let acc = 0;
  for (let i = 1; i < clean.length - 1; i++) {
    acc += measureUnits(clean[i - 1]);
    if (isProtectedJoin(clean, i)) continue;
    const dist = Math.abs(acc - targetUnits);
    if (dist < bestScore) {
      bestScore = dist;
      bestIdx = i;
    }
  }
  if (bestIdx <= 0) return [clean];
  return [
    ...splitLongClause(stripEdgePunct(clean.slice(0, bestIdx)), maxUnits),
    ...splitLongClause(stripEdgePunct(clean.slice(bestIdx)), maxUnits),
  ];
}

export function splitIntoSubtitleChunks(text, {maxUnits = 19} = {}) {
  const normalized = String(text || '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const rawParts = normalized.split(/(——+|……+|[，。！？；：、…]+[”」』》）]*)/).filter(Boolean);
  const clauses = [];
  for (let i = 0; i < rawParts.length; i++) {
    const part = rawParts[i];
    if (/^(?:——+|……+|[，。！？；：、…]+[”」』》）]*)$/.test(part)) {
      if (clauses.length > 0) {
        const keepMarks = part.match(/[？！?!]|[”」』》）]+/g);
        if (keepMarks) clauses[clauses.length - 1] += keepMarks.join('');
      }
      continue;
    }
    const cleaned = stripEdgePunct(part);
    if (cleaned) clauses.push(cleaned);
  }

  // Merge short orphan clauses (<= 4.5 units) with neighbor when safe
  const merged = [];
  for (let i = 0; i < clauses.length; i++) {
    const cur = clauses[i];
    const curU = measureUnits(cur);
    if (curU <= 4.5 && merged.length > 0) {
      const prev = merged[merged.length - 1];
      if (!/[？！]$/.test(prev) && measureUnits(prev + ' ' + cur) <= maxUnits) {
        merged[merged.length - 1] = `${prev} ${cur}`.replace(/ ([？！])$/, '$1');
        continue;
      }
    }
    if (curU <= 4.5 && !/[？！]$/.test(cur) && i + 1 < clauses.length && measureUnits(cur + ' ' + clauses[i + 1]) <= maxUnits) {
      clauses[i + 1] = `${cur} ${clauses[i + 1]}`;
      continue;
    }
    merged.push(cur);
  }

  const out = [];
  for (const c of merged) {
    for (const sub of splitLongClause(c, maxUnits)) {
      if (sub) out.push(sub);
    }
  }
  return out;
}

function measurePhoneticWeight(str) {
  let w = 0;
  const s = String(str || '');
  const asciiTokens = s.match(/[A-Za-z0-9]+/g) || [];
  for (const tok of asciiTokens) {
    w += Math.max(1, Math.round(tok.length * 0.45));
  }
  const cjk = s.match(/[\u4e00-\u9fff]/g) || [];
  w += cjk.length;
  return Math.max(1, w);
}

export function alignChunksToWords(chunks, words, segDur) {
  const dur = Math.max(0.2, Number(segDur) || 1);
  if (!Array.isArray(chunks) || chunks.length === 0) return [];

  const chunkWeights = chunks.map(c => measurePhoneticWeight(c));
  const totalChunkW = chunkWeights.reduce((a, b) => a + b, 0) || 1;

  const validWords = Array.isArray(words)
    ? words.filter(w => w && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)) && Number(w.end) >= Number(w.start))
    : [];

  let timed = [];
  if (validWords.length === 0) {
    const usableEnd = Math.max(0.2, dur - 0.05);
    let acc = 0;
    timed = chunks.map((text, idx) => {
      const start = (acc / totalChunkW) * usableEnd;
      acc += chunkWeights[idx];
      const end = (acc / totalChunkW) * usableEnd;
      return {text, start, end};
    });
  } else {
    // Build cumulative piecewise-linear timeline across ASR words
    const wWeights = validWords.map(w => measurePhoneticWeight(w.word));
    const totalWordW = wWeights.reduce((a, b) => a + b, 0) || 1;
    const points = [{u: 0, t: Math.max(0, Number(validWords[0].start))}];
    let wAcc = 0;
    for (let i = 0; i < validWords.length; i++) {
      wAcc += wWeights[i];
      points.push({u: wAcc / totalWordW, t: Math.min(dur - 0.02, Number(validWords[i].end))});
    }

    const interp = u => {
      if (u <= 0) return points[0].t;
      if (u >= 1) return points[points.length - 1].t;
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];
        if (u >= a.u && u <= b.u) {
          const span = b.u - a.u;
          const r = span > 0 ? (u - a.u) / span : 0;
          return a.t + (b.t - a.t) * r;
        }
      }
      return points[points.length - 1].t;
    };

    let cAcc = 0;
    timed = chunks.map((text, idx) => {
      const u0 = cAcc / totalChunkW;
      cAcc += chunkWeights[idx];
      const u1 = cAcc / totalChunkW;
      return {text, start: interp(u0), end: interp(u1)};
    });

    timed[0].start = Math.max(0, timed[0].start - 0.04);
    const lastWordEnd = Number(validWords[validWords.length - 1].end);
    const tailTarget = Math.min(dur - 0.04, lastWordEnd + 0.14);
    timed[timed.length - 1].end = Math.max(timed[timed.length - 1].end, tailTarget);
  }

  // Enforce monotonic ordering, minimum cue duration (0.18s), and close micro-gaps < 0.35s
  for (let i = 0; i < timed.length; i++) {
    timed[i].start = Math.max(0, Math.min(dur - 0.2, timed[i].start));
    if (i > 0) {
      const gap = timed[i].start - timed[i - 1].end;
      if (gap < 0) {
        timed[i].start = timed[i - 1].end;
      } else if (gap < 0.35) {
        timed[i - 1].end = timed[i].start;
      }
    }
    timed[i].end = Math.max(timed[i].start + 0.18, Math.min(dur - 0.01, timed[i].end));
  }

  return timed.map(c => ({
    text: c.text,
    start: +c.start.toFixed(3),
    end: +c.end.toFixed(3),
  }));
}

function escapeAssRaw(str) {
  return String(str || '').replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}');
}

export function highlightAssText(text, keywords = DEFAULT_KEYWORDS) {
  const raw = String(text || '');
  const list = Array.from(new Set((keywords || []).map(k => String(k || '').trim()).filter(Boolean)))
    .sort((a, b) => b.length - a.length);
  if (list.length === 0) return escapeAssRaw(raw);

  const alts = list.map(k => {
    const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return /^[A-Za-z0-9_.\-/ ]+$/.test(k) ? `(?<![A-Za-z0-9])${esc}(?![A-Za-z0-9])` : esc;
  });
  const rx = new RegExp(alts.join('|'), 'g');

  let out = '';
  let lastIdx = 0;
  for (const m of raw.matchAll(rx)) {
    const idx = m.index ?? 0;
    if (idx > lastIdx) out += escapeAssRaw(raw.slice(lastIdx, idx));
    out += `{\\c&H58DBFF&}${escapeAssRaw(m[0])}{\\c&HFFFFFF&}`;
    lastIdx = idx + m[0].length;
  }
  if (lastIdx < raw.length) out += escapeAssRaw(raw.slice(lastIdx));
  return out;
}

function formatSrtTime(sec) {
  const msTotal = Math.max(0, Math.round(sec * 1000));
  const ms = msTotal % 1000;
  const sTotal = Math.floor(msTotal / 1000);
  const s = sTotal % 60;
  const mTotal = Math.floor(sTotal / 60);
  const m = mTotal % 60;
  const h = Math.floor(mTotal / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function formatAssTime(sec) {
  const csTotal = Math.max(0, Math.round(sec * 100));
  const cs = csTotal % 100;
  const sTotal = Math.floor(csTotal / 100);
  const s = sTotal % 60;
  const mTotal = Math.floor(sTotal / 60);
  const m = mTotal % 60;
  const h = Math.floor(mTotal / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function probeVideoInfo(mp4Path) {
  if (!mp4Path || !fs.existsSync(mp4Path)) return {duration: null, width: 1920, height: 1080};
  const res = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', mp4Path], {
    encoding: 'utf8',
    windowsHide: true,
  });
  try {
    const info = JSON.parse(String(res.stdout || '{}'));
    const dur = Number(info?.format?.duration);
    const vStream = (info?.streams || []).find(s => s.codec_type === 'video' && Number(s.width) > 0);
    return {
      duration: Number.isFinite(dur) && dur > 0 ? dur : null,
      width: Number(vStream?.width) || 1920,
      height: Number(vStream?.height) || 1080,
    };
  } catch {
    return {duration: null, width: 1920, height: 1080};
  }
}

export async function buildSubtitlesFromTimeline({project, renderDir, keywords, fontSize = 58}) {
  const absProject = path.resolve(project);
  const tlPath = path.join(absProject, 'timeline.json');
  if (!fs.existsSync(tlPath)) throw makeError('TIMELINE_NOT_FOUND', `找不到 timeline.json：${tlPath}`);
  const tl = JSON.parse(await fsp.readFile(tlPath, 'utf8'));
  const segments = Array.isArray(tl.segments) ? tl.segments : [];
  if (segments.length === 0) throw makeError('EMPTY_TIMELINE', 'timeline.json 中没有任何分段');

  const scriptPath = path.join(absProject, '00_参考拆解', '02_可修改口播初稿.md');
  const staleSegments = [];
  if (fs.existsSync(scriptPath)) {
    const parsedScript = parseEditableScript(await fsp.readFile(scriptPath, 'utf8'));
    const mdById = new Map(parsedScript.map(s => [String(s.id).toUpperCase(), s.text]));
    for (const seg of segments) {
      const idUp = String(seg.id || '').toUpperCase();
      const mdText = mdById.get(idUp);
      if (mdText !== undefined && hashText(mdText) !== hashText(seg.text || '')) {
        staleSegments.push(idUp);
      }
    }
  }
  const staleScriptWarning = staleSegments.length > 0
    ? `检测到 ${staleSegments.join(', ')} 在 02_可修改口播初稿.md 与 timeline.json 间正文不一致，可能烧入过期字幕；请同步 timeline.json。`
    : null;

  const resolvedKeywords = keywords && keywords.length > 0
    ? keywords
    : extractDynamicKeywords(segments, Array.isArray(tl.keywords) ? tl.keywords : []);

  const cues = [];
  let offsetSec = 0;

  for (const seg of segments) {
    const idLower = String(seg.id || '').toLowerCase();
    const candidateMp4 = renderDir ? path.join(path.resolve(renderDir), `${idLower}.mp4`) : null;
    const renderMp4 = candidateMp4 && fs.existsSync(candidateMp4)
      ? candidateMp4
      : (seg.renderPath && fs.existsSync(path.resolve(absProject, seg.renderPath)) ? path.resolve(absProject, seg.renderPath) : null);

    const actualDur = probeVideoInfo(renderMp4).duration ?? Number(seg.durationSec);
    if (!Number.isFinite(actualDur) || actualDur <= 0) {
      throw makeError('SEGMENT_DURATION_MISSING', `${seg.id} 缺少有效时长`);
    }

    let words = Array.isArray(seg.words) ? seg.words : [];
    if (seg.rmsPath) {
      const absRms = path.resolve(absProject, seg.rmsPath);
      if (fs.existsSync(absRms)) {
        const rmsJson = JSON.parse(await fsp.readFile(absRms, 'utf8'));
        if (Array.isArray(rmsJson.words) && rmsJson.words.length > 0) {
          words = rmsJson.words;
        }
      }
    }

    const chunks = splitIntoSubtitleChunks(seg.text || '');
    const aligned = alignChunksToWords(chunks, words, actualDur);
    for (const item of aligned) {
      cues.push({
        index: cues.length + 1,
        segId: seg.id,
        start: +(offsetSec + item.start).toFixed(3),
        end: +(offsetSec + item.end).toFixed(3),
        text: item.text,
        assText: highlightAssText(item.text, resolvedKeywords),
      });
    }
    offsetSec += actualDur;
  }

  const srt = cues.map(c => `${c.index}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${c.text}\n`).join('\n');

  const assHeader = [
    '[Script Info]',
    'Title: 一只阿风动态口播字幕',
    'ScriptType: v4.00+',
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    'PlayResX: 1920',
    'PlayResY: 1080',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: AfengSub,Microsoft YaHei,${fontSize},&H00FFFFFF,&H0058DBFF,&H00000000,&H00000000,-1,0,0,0,100,100,1.5,0,1,2,0,5,60,60,20,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const assLines = cues.map(c => `Dialogue: 0,${formatAssTime(c.start)},${formatAssTime(c.end)},AfengSub,,0,0,0,,{\\an5\\pos(960,1025)}${c.assText}`);
  const ass = [...assHeader, ...assLines, ''].join('\n');

  return {ok: true, cueCount: cues.length, totalDurationSec: +offsetSec.toFixed(3), keywords: resolvedKeywords, staleSegments, staleScriptWarning, cues, srt, ass};
}

export async function burnSubtitles({video, assPath, out}) {
  const absVideo = path.resolve(video);
  const absAss = path.resolve(assPath);
  const absOut = path.resolve(out);
  if (!fs.existsSync(absVideo)) throw makeError('VIDEO_NOT_FOUND', `找不到输入视频：${absVideo}`);
  if (!fs.existsSync(absAss)) throw makeError('ASS_NOT_FOUND', `找不到 ASS 字幕文件：${absAss}`);

  const {width: W, height: H} = probeVideoInfo(absVideo);
  const is1080p = W === 1920 && H === 1080;
  const barX = is1080p ? 38 : Math.round(W * 0.02);
  const barW = is1080p ? 1844 : W - barX * 2;
  const barH = is1080p ? 90 : Math.round(H * 0.083);
  const barY = is1080p ? 980 : H - barH - Math.round(H * 0.01);
  const shadowOff = is1080p ? 6 : Math.max(4, Math.round(H * 0.0055));

  const outDir = path.dirname(absOut);
  await fsp.mkdir(outDir, {recursive: true});

  const tmpAssName = `_burn_sub_${process.pid}.ass`;
  const tmpAssPath = path.join(outDir, tmpAssName);
  await fsp.copyFile(absAss, tmpAssPath);

  const vf = [
    `drawbox=x=${barX + shadowOff}:y=${barY + shadowOff}:w=${barW}:h=${barH}:color=0xFFDB58@1:t=fill`,
    `drawbox=x=${barX + shadowOff}:y=${barY + shadowOff}:w=${barW}:h=${barH}:color=0x111111@1:t=3`,
    `drawbox=x=${barX}:y=${barY}:w=${barW}:h=${barH}:color=0x111111@1:t=fill`,
    `ass=${tmpAssName}`,
  ].join(',');

  try {
    const res = spawnSync(
      'ffmpeg',
      [
        '-y',
        '-hide_banner',
        '-i', absVideo,
        '-vf', vf,
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '17',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'copy',
        '-movflags', '+faststart',
        absOut,
      ],
      {cwd: outDir, encoding: 'utf8', timeout: 600000, windowsHide: true},
    );
    if (res.error || res.status !== 0) {
      throw makeError('SUBTITLE_BURN_FAILED', `FFmpeg 压制字幕失败：${String(res.stderr || res.error?.message || '').trim()}`);
    }
    return {ok: true, out: absOut, video: absVideo, ass: absAss};
  } finally {
    try { await fsp.unlink(tmpAssPath); } catch {}
  }
}

function parseCli(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--help' || tok === '-h') return {help: true};
    const val = argv[i + 1];
    if (!tok.startsWith('--') || val === undefined) throw makeError('ARGUMENT', `无效或缺失参数值的选项：${tok}`);
    i++;
    switch (tok) {
      case '--project': opts.project = val; break;
      case '--render-dir': opts.renderDir = val; break;
      case '--video': opts.video = val; break;
      case '--out': opts.out = val; break;
      case '--srt-out': opts.srtOut = val; break;
      case '--ass-out': opts.assOut = val; break;
      case '--font-size': opts.fontSize = Math.max(24, Number(val) || 66); break;
      case '--keywords': opts.keywords = val.split(',').map(s => s.trim()).filter(Boolean); break;
      default: throw makeError('ARGUMENT', `不支持的选项：${tok}`);
    }
  }
  return opts;
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  if (opts.help || !opts.project || !opts.video || !opts.out) {
    console.log('用法: node scripts/subtitle-burn.mjs --project <dir> --video <in.mp4> --out <out.mp4> [--render-dir <segDir>] [--srt-out <out.srt>] [--ass-out <out.ass>] [--font-size 66] [--keywords k1,k2]');
    return;
  }

  const built = await buildSubtitlesFromTimeline({
    project: opts.project,
    renderDir: opts.renderDir,
    keywords: opts.keywords,
    fontSize: opts.fontSize || 66,
  });

  const absOut = path.resolve(opts.out);
  const stem = absOut.replace(/\.mp4$/i, '');
  const srtPath = path.resolve(opts.srtOut || `${stem}.srt`);
  const assPath = path.resolve(opts.assOut || `${stem}.ass`);

  await fsp.mkdir(path.dirname(srtPath), {recursive: true});
  await fsp.mkdir(path.dirname(assPath), {recursive: true});
  await fsp.writeFile(srtPath, built.srt, 'utf8');
  await fsp.writeFile(assPath, built.ass, 'utf8');

  const burnRes = await burnSubtitles({video: opts.video, assPath, out: absOut});
  const maxUnits = built.cues.reduce((mx, c) => Math.max(mx, measureUnits(c.text)), 0);
  process.stdout.write(JSON.stringify({
    ok: true,
    out: burnRes.out,
    srt: srtPath,
    ass: assPath,
    cueCount: built.cueCount,
    totalDurationSec: built.totalDurationSec,
    maxCueUnits: +maxUnits.toFixed(2),
    staleSegments: built.staleSegments,
    staleScriptWarning: built.staleScriptWarning,
  }, null, 2) + '\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    process.stderr.write(JSON.stringify({ok: false, code: err.code || 'SUBTITLE_ERROR', message: err.message}) + '\n');
    process.exitCode = 1;
  });
}
