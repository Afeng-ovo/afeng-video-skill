#!/usr/bin/env python3
"""把开头动画叠到原视频上，生成同步检查用的预览，并报告响度（Windows/跨平台版 preview.sh）。
用法: python preview.py <原视频> <动画.mp4> <输出.mp4> [x=0] [y=0] [秒数=动画长度+2]
"""
import os
import re
import subprocess
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

FF = os.environ.get("KIT_FFMPEG", "ffmpeg")
FFPROBE = os.path.join(os.path.dirname(FF), "ffprobe") if os.path.isabs(FF) else "ffprobe"


def run_out(cmd):
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")


def loud(path, dur=None):
    cmd = [FF, "-hide_banner", "-i", path]
    if dur is not None:
        cmd += ["-t", str(dur)]
    cmd += ["-vn", "-af", "ebur128", "-f", "null", "-"]
    out = run_out(cmd).stderr
    matches = re.findall(r"^\s+I:\s+([-0-9.]+)\s+LUFS", out, re.M)
    return f"{matches[-1]} LUFS" if matches else "未知"


def main():
    if len(sys.argv) < 4:
        sys.exit("用法: python preview.py <原视频> <动画.mp4> <输出.mp4> [x=0] [y=0] [秒数=动画长度+2]")
    src, anim, out = sys.argv[1:4]
    x = sys.argv[4] if len(sys.argv) > 4 else "0"
    y = sys.argv[5] if len(sys.argv) > 5 else "0"

    ad = float(run_out([FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", anim]).stdout.strip())
    t = sys.argv[6] if len(sys.argv) > 6 else str(round(ad + 2, 2))
    hasa = run_out([FFPROBE, "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", anim]).stdout.strip()

    if hasa:
        af = "[0:a][1:a]amix=inputs=2:duration=first:normalize=0[a]"
    else:
        af = "[0:a]anull[a]"

    fc = f"[0:v][1:v]overlay={x}:{y}:eof_action=pass,scale=720:-2[v];{af}"
    cmd = [
        FF, "-y", "-v", "error", "-i", src, "-i", anim, "-t", t,
        "-filter_complex", fc, "-map", "[v]", "-map", "[a]",
        "-c:v", "libx264", "-crf", "23", "-preset", "veryfast",
        "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", out,
    ]
    r = subprocess.run(cmd)
    if r.returncode:
        sys.exit(r.returncode)

    print(f"预览：{out}（前 {t}s）")
    print(f"原视频口播响度（前 {t}s）：{loud(src, t)}")
    if hasa:
        print(f"动画音效响度：{loud(anim)}（整段平均，只供参考；每一下多响照 references/sfx.md 查）")
    vd = run_out([FF, "-hide_banner", "-i", out, "-af", "volumedetect", "-f", "null", "-"]).stderr
    m = re.search(r"max_volume:\s*[-0-9.]+\s*dB", vd)
    print(f"预览峰值：{m.group(0) if m else '未知'}")


if __name__ == "__main__":
    main()
