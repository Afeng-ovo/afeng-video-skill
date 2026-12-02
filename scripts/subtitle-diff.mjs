#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// afeng-video 字幕对稿差分（v2.3 复盘第一层门禁）：
// 校验字幕是否 100% 来自实录配音稿 —— 校准版 t=60s 字幕是 Gemini 自编台词
// （“GLM 快手便宜、DeepSeek 性价比高、GPT 和 Claude 擅长啃硬菜”，稿里没有），
// 而交片时汇报的是“字幕 100% 忠实口播”。
// 两项检查：
//   (a) 对稿：每条字幕归一化后必须是口播稿归一化文本的子串，否则判
//       INVENTED_LINE（疑似自编台词）；
//   (b) 对时（需 --words 提供 faster-whisper 词级时间戳）：每条字幕的开始时间
//       必须落在它首词 onset 的 [-0.2s, +0.5s] 内，提前超过 0.2 秒判
//       EARLY_SUBTITLE（提前出字、剧透）；首词在词流里找不到判 WORDS_NOT_ALIGNED。
// 归一化：去 Markdown 标记、去全部标点与空白、ASCII 转小写；只留中文与字母数字。
// 注意：字幕与稿件措辞必须逐字一致才算通过；TTS 实录与稿件有出入时，
// 以实录配音（ASR 转录）为准重对，不要改字幕去迁就旧稿。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const SUBTITLE_DIFF_DEFAULTS = Object.freeze({
  earlyToleranceSec: 0.2,   // 字幕最多比首词 onset 提前 0.2 秒（预热）
  lateToleranceSec: 0.5,    // 字幕最多比首词 onset 滞后 0.5 秒
  minCueLength: 2,          // 归一化后短于 2 字不做对稿判定（无法判断）
});

function makeError(code, message) {
  return Object.assign(new Error(message), {code});
}

// 去 Markdown 结构与行内标记：标题符、粗体、链接、引用、代码、HTML 标签。
export function stripMarkdown(text) {
  return String(text || '')
    .replace(/!?\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/^[#>\-\*\s]+/gm, '')
    .replace(/[*_`~]+/g, '');
}

// 归一化：只留 CJK 与字母数字，ASCII 小写。标点、空白、emoji 全部去掉。
export function normalizeText(text) {
  return stripMarkdown(text)
    .replace(/[^\u4e00-\u9fff\u3400-\u4dbfA-Za-z0-9]/g, '')
    .replace(/[A-Z]/g, c => c.toLowerCase());
}

// 解析 SRT：返回 [{index, start, end, text}]，时间单位秒。
export function parseSrt(text) {
  const cues = [];
  const blocks = String(text || '').replace(/\r\n/g, '\n').split(/\n\s*\n/);
  for (const block of blocks) {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) continue;
    const timeLine = lines.find(l => l.includes('-->'));
    if (!timeLine) continue;
    const m = timeLine.match(/(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m) continue;
    const toSec = (h, mi, s, ms) => Number(h) * 3600 + Number(mi) * 60 + Number(s) + Number(ms) / 1000;
    const textLines = lines.filter(l => l !== timeLine && !/^\d+$/.test(l));
    cues.push({
      index: /^\d+$/.test(lines[0]) ? Number(lines[0]) : cues.length + 1,
      start: toSec(m[1], m[2], m[3], m[4]),
      end: toSec(m[5], m[6], m[7], m[8]),
      text: textLines.join(' '),
    });
  }
  if (!cues.length) throw makeError('SRT_PARSE_FAILED', 'SRT 文件中未解析到任何字幕条。');
  return cues;
}

function parseWords(raw) {
  let arr;
  try {
    arr = JSON.parse(raw);
  } catch {
    throw makeError('ARGUMENT', '词级时间戳 JSON 解析失败。');
  }
  if (!Array.isArray(arr) || !arr.length) throw makeError('ARGUMENT', '词级时间戳须为非空数组 [{word, start, end}]。');
  return arr
    .map((w, i) => {
      const start = Number(w?.start);
      if (!Number.isFinite(start) || start < 0) throw makeError('ARGUMENT', `第 ${i + 1} 个词时间无效：${JSON.stringify(w)}`);
      return {word: String(w?.word ?? ''), start, end: Number(w?.end ?? w?.start ?? 0)};
    })
    .filter(w => normalizeText(w.word).length > 0)
    .sort((a, b) => a.start - b.start);
}

// 在词流里按顺序找每条字幕首词 onset：从上一条的匹配位置之后继续找，
// 避免重复短语每次都命中第一次出现的位置。
function buildWordStream(words) {
  let stream = '';
  const charWord = [];
  for (const w of words) {
    const norm = normalizeText(w.word);
    for (const ch of norm) {
      stream += ch;
      charWord.push(w);
    }
  }
  return {stream, charWord};
}

export async function runSubtitleDiff({srt, script, words, out} = {}) {
  if (!srt) throw makeError('ARGUMENT', '必须提供 --srt <srt>');
  if (!script) throw makeError('ARGUMENT', '必须提供 --script <口播稿 txt/md>');
  if (!out) throw makeError('ARGUMENT', '必须提供 --out <dir>');
  const absSrt = path.resolve(srt);
  const absScript = path.resolve(script);
  if (!fs.existsSync(absSrt)) throw makeError('SRT_NOT_FOUND', `找不到字幕文件：${absSrt}`);
  if (!fs.existsSync(absScript)) throw makeError('SCRIPT_NOT_FOUND', `找不到口播稿：${absScript}`);
  const outDir = path.resolve(out);
  await fsp.mkdir(outDir, {recursive: true});

  const cues = parseSrt(await fsp.readFile(absSrt, 'utf8'));
  const scriptNorm = normalizeText(await fsp.readFile(absScript, 'utf8'));
  if (scriptNorm.length < 10) throw makeError('SCRIPT_TOO_SHORT', '口播稿归一化后不足 10 字，无法对稿。');

  let wordList = null, stream = null;
  if (words) {
    const absWords = path.resolve(words);
    if (!fs.existsSync(absWords)) throw makeError('WORDS_NOT_FOUND', `找不到词级时间戳文件：${absWords}`);
    wordList = parseWords(await fsp.readFile(absWords, 'utf8'));
    stream = buildWordStream(wordList);
  }

  let cursor = 0;
  const results = cues.map(cue => {
    const norm = normalizeText(cue.text);
    const res = {index: cue.index, start: cue.start, end: cue.end, text: cue.text, normLength: norm.length, inScript: null, onset: null, earlyBySec: null, pass: true, reasons: []};
    if (norm.length < SUBTITLE_DIFF_DEFAULTS.minCueLength) {
      res.inScript = 'skipped';
      res.reasons.push({code: 'CUE_TOO_SHORT', level: 'warn', message: '字幕过短，跳过对稿判定。'});
      return res;
    }
    if (!scriptNorm.includes(norm)) {
      res.inScript = false;
      res.pass = false;
      res.reasons.push({code: 'INVENTED_LINE', message: '该行字幕在口播稿中找不到原文，疑似自编台词。'});
    } else {
      res.inScript = true;
    }
    if (stream) {
      const pos = stream.stream.indexOf(norm, cursor);
      if (pos < 0) {
        res.pass = false;
        res.reasons.push({code: 'WORDS_NOT_ALIGNED', message: '该行字幕在词级时间戳流中找不到对应位置，无法核对出字时间。'});
      } else {
        const onsetWord = stream.charWord[pos];
        res.onset = onsetWord.start;
        cursor = pos + norm.length;
        const earlyBy = Math.round((onsetWord.start - cue.start) * 1000) / 1000;
        res.earlyBySec = earlyBy;
        if (cue.start < onsetWord.start - SUBTITLE_DIFF_DEFAULTS.earlyToleranceSec) {
          res.pass = false;
          res.reasons.push({code: 'EARLY_SUBTITLE', message: `字幕比首词 onset 提前 ${earlyBy.toFixed(2)} 秒出字（允许提前 ≤ ${SUBTITLE_DIFF_DEFAULTS.earlyToleranceSec} 秒）。`});
        } else if (cue.start > onsetWord.start + SUBTITLE_DIFF_DEFAULTS.lateToleranceSec) {
          res.pass = false;
          res.reasons.push({code: 'LATE_SUBTITLE', message: `字幕比首词 onset 滞后 ${(Math.round((cue.start - onsetWord.start) * 100) / 100).toFixed(2)} 秒（允许滞后 ≤ ${SUBTITLE_DIFF_DEFAULTS.lateToleranceSec} 秒）。`});
        }
      }
    }
    return res;
  });

  const failed = results.filter(r => !r.pass).length;
  const ok = failed === 0;
  const report = {
    ok,
    status: ok ? '通过' : '未通过',
    srt: absSrt,
    script: absScript,
    words: words ? path.resolve(words) : null,
    cueCount: cues.length,
    failedCount: failed,
    scriptNormLength: scriptNorm.length,
    thresholds: {earlyToleranceSec: SUBTITLE_DIFF_DEFAULTS.earlyToleranceSec, lateToleranceSec: SUBTITLE_DIFF_DEFAULTS.lateToleranceSec},
    cues: results,
    note: '对稿只认逐字一致；TTS 实录与稿件有出入时，以实录配音（ASR 转录）为准重对。',
  };
  await fsp.writeFile(path.join(outDir, 'subtitle-diff-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  return report;
}

function parseCli(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--help' || tok === '-h') return {help: true};
    const val = argv[i + 1];
    if (!tok.startsWith('--') || val === undefined) throw makeError('ARGUMENT', `无效参数：${tok}`);
    i++;
    if (tok === '--srt') opts.srt = val;
    else if (tok === '--script') opts.script = val;
    else if (tok === '--words') opts.words = val;
    else if (tok === '--out') opts.out = val;
    else throw makeError('ARGUMENT', `不支持的参数：${tok}`);
  }
  return opts;
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  if (opts.help || !opts.srt || !opts.script || !opts.out) {
    console.log('用法: node scripts/subtitle-diff.mjs --srt <srt> --script <口播稿> --out <dir> [--words <words.json>]');
    console.log('  words.json 格式：[{"word": "不同", "start": 60.1, "end": 60.4}]（faster-whisper 词级时间戳）。');
    return;
  }
  const report = await runSubtitleDiff(opts);
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (!report.ok) process.exitCode = 2;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    process.stderr.write(JSON.stringify({ok: false, code: err.code || 'SUBTITLE_DIFF_ERROR', message: err.message}) + '\n');
    process.exitCode = 1;
  });
}
