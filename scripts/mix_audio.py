#!/usr/bin/env python3
"""将 AI 配音（-16 LUFS）与 sfx.py 音效轨无压缩叠加成最终音轨，人声音量不变。

用法：
  python mix_audio.py --voice voice.wav [--sfx sfx.wav] [--bgm bgm.wav --bgm-db -20] --out final_audio.wav
"""
import argparse
import os
import re
import subprocess
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

FF = os.environ.get("KIT_FFMPEG", "ffmpeg")


def run_err(cmd):
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--voice", required=True, help="主口播音频（-16 LUFS）")
    ap.add_argument("--sfx", help="可选：sfx.py 生成的动作音效轨")
    ap.add_argument("--bgm", help="可选：背景音乐（默认不铺）")
    ap.add_argument("--bgm-db", type=float, default=-20.0, help="背景音乐相对增益 dB，默认 -20")
    ap.add_argument("--out", required=True, help="输出合成音轨 .wav")
    a = ap.parse_args()

    out = Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)

    inputs = ["-i", a.voice]
    labels = ["[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[v0]"]
    mix_in = ["[v0]"]
    idx = 1

    if a.sfx:
        inputs += ["-i", a.sfx]
        labels.append(f"[{idx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[v{idx}]")
        mix_in.append(f"[v{idx}]")
        idx += 1

    if a.bgm:
        inputs += ["-stream_loop", "-1", "-i", a.bgm]
        labels.append(f"[{idx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume={a.bgm_db}dB[v{idx}]")
        mix_in.append(f"[v{idx}]")
        idx += 1

    if len(mix_in) == 1:
        fc = labels[0] + ";[v0]alimiter=limit=0.95[out]"
    else:
        fc = ";".join(labels) + f";{''.join(mix_in)}amix=inputs={len(mix_in)}:duration=first:normalize=0,alimiter=limit=0.95[out]"

    cmd = [FF, "-y", "-v", "error", *inputs, "-filter_complex", fc, "-map", "[out]", "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(out)]
    r = subprocess.run(cmd)
    if r.returncode:
        sys.exit(r.returncode)

    eb = run_err([FF, "-hide_banner", "-i", str(out), "-vn", "-af", "ebur128", "-f", "null", "-"]).stderr
    vd = run_err([FF, "-hide_banner", "-i", str(out), "-vn", "-af", "volumedetect", "-f", "null", "-"]).stderr
    lufs = re.findall(r"^\s+I:\s+([-0-9.]+)\s+LUFS", eb, re.M)
    peak = re.search(r"max_volume:\s*[-0-9.]+\s*dB", vd)
    print(f"混音完成：{out}｜响度 {lufs[-1] + ' LUFS' if lufs else '未知'}｜峰值 {peak.group(0) if peak else '未知'}")


if __name__ == "__main__":
    main()
