#!/usr/bin/env python3
"""把视频按 30 帧/秒抽成 0001.jpg…，给 kit.js 的 seq() 用（Windows/跨平台版 抽帧.sh）。
用法: python 抽帧.py <视频> <出图文件夹> [滤镜，默认不变]
"""
import os
import subprocess
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


def main():
    if len(sys.argv) < 3:
        sys.exit("用法: python 抽帧.py <视频> <出图文件夹> [滤镜]")
    src, out_dir = sys.argv[1], Path(sys.argv[2])
    extra = sys.argv[3] if len(sys.argv) > 3 else ""
    out_dir.mkdir(parents=True, exist_ok=True)
    ff = os.environ.get("KIT_FFMPEG", "ffmpeg")
    vf = f"fps=30,{extra}" if extra else "fps=30"
    r = subprocess.run([ff, "-y", "-v", "error", "-i", src, "-vf", vf, "-q:v", "2", str(out_dir / "%04d.jpg")])
    if r.returncode:
        sys.exit(r.returncode)
    print(len(list(out_dir.glob("*.jpg"))))


if __name__ == "__main__":
    main()
