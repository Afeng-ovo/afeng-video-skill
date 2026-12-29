#!/usr/bin/env python3
"""将定稿文字稿与语音词级时间戳强制对齐，生成无同音错字的同步字幕（subs.json 与 .srt）。

用法：
  python subtitle_align.py --text "定稿口播正文" --rms voice/rms.json --json voice/subs.json [--srt voice/subs.srt]
  python subtitle_align.py --script script.txt --audio voice/voice.wav --json voice/subs.json [--srt voice/subs.srt]

说明：
  - 优先复用 tts.mjs --analyze 写入 rms.json 里的 words 词级时间戳，避免重复跑 Whisper；
  - 若 rms.json 里没有 words（或直接传 --audio），自动调用 faster-whisper 提取词级时间戳；
  - 用定稿文字稿逐字对齐时间戳，彻底消除 ASR 同音错字与专名识别错误；
  - 按自然标点与 8-16 字阅读节奏断句，不拆散英文单词和数字，输出可直接供 kit/ip.js 渲染的 subs.json。
"""
import argparse
import difflib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


def normalize_char(c):
    if re.match(r"[\u4e00-\u9fff0-9A-Za-z]", c):
        return c.lower()
    return ""


def load_words_from_whisper(audio_path, model_name="small"):
    import numpy as np
    from faster_whisper import WhisperModel

    ff = os.environ.get("KIT_FFMPEG", "ffmpeg")
    raw = subprocess.run(
        [ff, "-v", "error", "-i", str(audio_path), "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
        capture_output=True,
        check=True,
    ).stdout
    audio = np.frombuffer(raw, np.int16).astype(np.float32) / 32768.0
    model = WhisperModel(model_name, device="cpu", compute_type="int8")
    segs, _ = model.transcribe(audio, language="zh", word_timestamps=True, vad_filter=True, initial_prompt="以下是普通话口播，使用简体中文。")
    words = []
    for s in segs:
        for w in (s.words or []):
            t = w.word.strip()
            if t:
                words.append({"word": t, "start": round(float(w.start), 3), "end": round(float(w.end), 3)})
    return words


def probe_duration(path):
    ff = os.environ.get("KIT_FFMPEG", "ffmpeg")
    ffprobe = os.path.join(os.path.dirname(ff), "ffprobe") if os.path.isabs(ff) else "ffprobe"
    out = subprocess.run(
        [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True,
        text=True,
    ).stdout.strip()
    return float(out) if out else 0.0


def words_to_char_times(words):
    """把词级时间戳拆成逐字符时间序列 [(norm_char, start, end), ...]"""
    out = []
    for w in words:
        s, e = float(w["start"]), float(w["end"])
        chars = [normalize_char(c) for c in str(w.get("word", ""))]
        chars = [c for c in chars if c]
        if not chars:
            continue
        dur = max(0.03, e - s)
        step = dur / len(chars)
        for i, c in enumerate(chars):
            out.append((c, s + i * step, s + (i + 1) * step))
    return out


def align_script_chars(script_text, asr_chars, total_dur):
    """把定稿文本的每个有效字符映射到时间戳 [start, end]"""
    script_norm = []
    script_idx_map = []  # normalized idx -> index in script_text
    for idx, ch in enumerate(script_text):
        nc = normalize_char(ch)
        if nc:
            script_norm.append(nc)
            script_idx_map.append(idx)

    n = len(script_norm)
    if n == 0:
        return {}

    if not asr_chars:
        # 无 ASR 兜底：按字数均匀分配
        step = max(total_dur, 0.5) / n
        return {script_idx_map[i]: (i * step, (i + 1) * step) for i in range(n)}

    asr_str = "".join(c for c, _, _ in asr_chars)
    scr_str = "".join(script_norm)
    sm = difflib.SequenceMatcher(None, scr_str, asr_str, autojunk=False)

    times = [None] * n
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                _, s, e = asr_chars[j1 + k]
                times[i1 + k] = (s, e)
        elif tag == "replace" and (i2 - i1) > 0 and (j2 - j1) > 0:
            s0 = asr_chars[j1][1]
            e0 = asr_chars[j2 - 1][2]
            step = max(0.03, e0 - s0) / (i2 - i1)
            for k in range(i2 - i1):
                times[i1 + k] = (s0 + k * step, s0 + (k + 1) * step)

    # 插值填补 delete（定稿里有、ASR 漏掉的字）
    i = 0
    while i < n:
        if times[i] is not None:
            i += 1
            continue
        j = i
        while j < n and times[j] is None:
            j += 1
        t_start = times[i - 1][1] if i > 0 else asr_chars[0][1]
        t_end = times[j][0] if j < n else max(total_dur, asr_chars[-1][2])
        if t_end <= t_start:
            t_end = t_start + 0.12 * (j - i)
        step = (t_end - t_start) / (j - i)
        for k in range(j - i):
            times[i + k] = (t_start + k * step, t_start + (k + 1) * step)
        i = j

    return {script_idx_map[i]: times[i] for i in range(n)}


def visual_len(s):
    return sum(1.0 if "\u4e00" <= c <= "\u9fff" else 0.55 for c in s)


def split_chunks(text, max_units=15.0):
    """按自然标点和长度切成易读短句，返回 [(start_idx, end_idx, clean_text), ...]"""
    # 先按强标点/换行切粗段，保留在原文中的索引区间
    raw_spans = []
    start = 0
    for m in re.finditer(r"[。！？!?；;\n]+", text):
        end = m.start()
        if end > start:
            raw_spans.append((start, end))
        start = m.end()
    if start < len(text):
        raw_spans.append((start, len(text)))

    # 再按逗号/顿号/冒号细拆过长句
    mid_spans = []
    for a, b in raw_spans:
        seg = text[a:b]
        if visual_len(seg.strip()) <= max_units:
            mid_spans.append((a, b))
            continue
        sub_a = a
        for m in re.finditer(r"[，,、：:—]+", seg):
            sub_b = a + m.start()
            if sub_b > sub_a:
                mid_spans.append((sub_a, sub_b))
            sub_a = a + m.end()
        if sub_a < b:
            mid_spans.append((sub_a, b))

    # 合并过短相邻片段（例如 ≤4 字的半句），或对仍超长片段按词/字符边界再拆
    final_spans = []
    for a, b in mid_spans:
        # 去除首尾空白和孤立标点
        while a < b and text[a] in " \t\r\n，,。！？!?；;、：:":
            a += 1
        while b > a and text[b - 1] in " \t\r\n，,。！？!?；;、：:":
            b -= 1
        if a >= b:
            continue
        seg = text[a:b]
        if visual_len(seg) <= max_units:
            final_spans.append((a, b))
        else:
            # 切分成 token（英文单词/数字不拆散，单个汉字为一个 token）
            tokens = [(m.start(), m.end()) for m in re.finditer(r"[A-Za-z0-9._%+-]+|\S|\s+", seg)]
            cur_s = a
            cur_u = 0.0
            for ts, te in tokens:
                tok = seg[ts:te]
                tu = visual_len(tok)
                if cur_u > 0 and cur_u + tu > max_units and tok.strip():
                    final_spans.append((cur_s, a + ts))
                    cur_s = a + ts
                    cur_u = tu
                else:
                    cur_u += tu
            if cur_s < b:
                final_spans.append((cur_s, b))

    # 避免出现 1-3 字孤儿句：绝不跨强句界（。！？；\n）合并；序数/起句词并入下一条而非上一条
    lead_re = re.compile(r"^(第[一二三四五六七八九十0-9]+|首先|其次|最后|另外|但是|不过|而且|所以)$")
    raw_items = []
    for a, b in final_spans:
        clean = re.sub(r"\s+", " ", text[a:b]).strip()
        if clean:
            raw_items.append([a, b, clean])

    def has_strong_break(i_prev_end, i_next_start):
        between = text[i_prev_end:i_next_start]
        return bool(re.search(r"[。！？!?；;\n]", between))

    def join_text(left, right, comma=False):
        if comma:
            return f"{left}，{right}"
        if (re.search(r"[A-Za-z0-9]$", left) and re.search(r"^[A-Za-z0-9\u4e00-\u9fff]", right)) or (
            re.search(r"[\u4e00-\u9fff]$", left) and re.search(r"^[A-Za-z0-9]", right)
        ):
            return f"{left} {right}"
        return left + right

    merged = []
    i = 0
    while i < len(raw_items):
        a, b, clean = raw_items[i]
        # 若当前是短起句/序数词且后面有同句内容，向前并入下一条
        if (
            lead_re.match(clean)
            and i + 1 < len(raw_items)
            and not has_strong_break(b, raw_items[i + 1][0])
            and visual_len(clean) + visual_len(raw_items[i + 1][2]) <= max_units + 3.0
        ):
            na, nb, ntxt = raw_items[i + 1]
            raw_items[i + 1] = [a, nb, join_text(clean, ntxt, comma=True)]
            i += 1
            continue
        # 仅在同一强句内部、且非起句词时，把 <=3.5 字尾孤儿合并到上一条
        if (
            merged
            and visual_len(clean) <= 3.5
            and not lead_re.match(clean)
            and not has_strong_break(merged[-1][1], a)
            and visual_len(merged[-1][2]) + visual_len(clean) <= max_units + 3.0
        ):
            pa, _, ptxt = merged[-1]
            merged[-1] = (pa, b, join_text(ptxt, clean))
        else:
            merged.append((a, b, clean))
        i += 1
    return merged


def fmt_srt_time(sec):
    ms = max(0, int(round(sec * 1000)))
    h, rem = divmod(ms, 3600000)
    m, rem = divmod(rem, 60000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--text", help="直接传入定稿口播文本")
    ap.add_argument("--script", help="定稿口播文本文件路径")
    ap.add_argument("--rms", help="tts.mjs 生成的 rms.json 路径")
    ap.add_argument("--audio", help="口播音频路径（当 rms.json 未含 words 时用于转写）")
    ap.add_argument("--model", default="small", help="faster-whisper 模型名，默认 small")
    ap.add_argument("--max-chars", type=float, default=15.0, help="每条字幕最大视觉字数，默认 15")
    ap.add_argument("--json", required=True, help="输出 subs.json 路径（给 ip.js 用）")
    ap.add_argument("--srt", help="可选：同时输出标准 .srt 字幕文件")
    a = ap.parse_args()

    if a.text:
        script_text = a.text.lstrip("\ufeff").strip()
    elif a.script:
        raw = Path(a.script).read_text(encoding="utf-8-sig")
        # 过滤 markdown 标题行和注释行
        lines = [l.strip() for l in raw.splitlines() if l.strip() and not l.strip().startswith(("#", "<!--", ">"))]
        script_text = "\n".join(lines)
    else:
        sys.exit("请提供 --text 或 --script")

    words = []
    total_dur = 0.0
    audio_path = a.audio

    if a.rms and Path(a.rms).is_file():
        rms_obj = json.loads(Path(a.rms).read_text(encoding="utf-8"))
        words = rms_obj.get("words") or []
        total_dur = float(rms_obj.get("durationSec") or 0.0)
        if not audio_path:
            audio_path = rms_obj.get("audioPath")

    if not words and audio_path and Path(audio_path).is_file():
        words = load_words_from_whisper(audio_path, model_name=a.model)
    if total_dur <= 0 and audio_path and Path(audio_path).is_file():
        total_dur = probe_duration(audio_path)

    asr_chars = words_to_char_times(words)
    char_times = align_script_chars(script_text, asr_chars, total_dur)
    chunks = split_chunks(script_text, max_units=a.max_chars)

    subs = []
    for idx, (ca, cb, clean) in enumerate(chunks):
        hits = [char_times[i] for i in range(ca, cb) if i in char_times]
        if not hits:
            continue
        t0 = round(hits[0][0], 3)
        t1 = round(hits[-1][1], 3)
        if t1 - t0 < 0.25:
            t1 = round(t0 + 0.25, 3)
        subs.append([t0, t1, clean])

    # 轻微平滑衔接，避免两条字幕间出现 <0.18s 的微闪烁黑隙，同时严防时间倒挂
    for i in range(len(subs) - 1):
        if subs[i + 1][0] < subs[i][1]:
            mid = round((subs[i][1] + subs[i + 1][0]) / 2, 3)
            subs[i][1] = mid
            subs[i + 1][0] = mid
        elif subs[i + 1][0] - subs[i][1] <= 0.18:
            subs[i][1] = subs[i + 1][0]
    if subs and total_dur > 0:
        subs[-1][1] = round(min(total_dur, subs[-1][1] + 0.15), 3)

    out_json = Path(a.json)
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps(subs, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    if a.srt:
        out_srt = Path(a.srt)
        out_srt.parent.mkdir(parents=True, exist_ok=True)
        srt_lines = []
        for idx, (t0, t1, txt) in enumerate(subs, 1):
            srt_lines.append(f"{idx}\n{fmt_srt_time(t0)} --> {fmt_srt_time(t1)}\n{txt}\n")
        out_srt.write_text("\n".join(srt_lines), encoding="utf-8")

    print(f"字幕对齐完成：{len(subs)} 条（ASR 词数 {len(words)}）-> {out_json}")
    for t0, t1, txt in subs:
        print(f"  [{t0:6.2f} - {t1:6.2f}] {txt}")


if __name__ == "__main__":
    main()
