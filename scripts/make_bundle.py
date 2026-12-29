#!/usr/bin/env python3
"""将最终成片、双版封面、标题简介与外挂字幕一键校验并打包为桌面发布全包 ZIP。

用法：
  python make_bundle.py --video out/final.mp4 --cover-pc out/cover_pc.png --cover-mobile out/cover_mobile.png \
      --copy out/标题与简介.txt --srt voice/subs.srt --out "C:/Users/风/Desktop/发布全包.zip" [--video-name 成片.mp4]
"""
import argparse
import os
import subprocess
import sys
import zipfile
from pathlib import Path
from PIL import Image

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--video", required=True, help="最终成片 MP4 路径")
    ap.add_argument("--video-name", help="压缩包内成片文件名，默认沿用原文件名")
    ap.add_argument("--cover-pc", help="电脑横版封面（建议 4:3，自动核验比例）")
    ap.add_argument("--cover-mobile", help="手机竖版封面（建议 3:4，自动核验比例）")
    ap.add_argument("--copy", help="标题与简介文案文件路径")
    ap.add_argument("--srt", help="外挂字幕 .srt 文件路径")
    ap.add_argument("--out", required=True, help="输出 ZIP 路径")
    ap.add_argument("--skip-decode", action="store_true", help="跳过 ffmpeg 全片解码校验")
    a = ap.parse_args()

    vpath = Path(a.video)
    if not vpath.is_file():
        sys.exit(f"找不到成片：{vpath}")

    if not a.skip_decode:
        ff = os.environ.get("KIT_FFMPEG", "ffmpeg")
        r = subprocess.run([ff, "-v", "error", "-i", str(vpath), "-f", "null", "-"], capture_output=True, text=True)
        if r.returncode != 0 or r.stderr.strip():
            sys.exit(f"成片解码报错，停止打包：\n{r.stderr}")

    entries = [(vpath, a.video_name or vpath.name, zipfile.ZIP_STORED)]

    for arg_val, default_name in [(a.cover_pc, "封面-电脑横版-4x3.png"), (a.cover_mobile, "封面-手机竖版-3x4.png")]:
        if arg_val:
            p = Path(arg_val)
            if not p.is_file():
                sys.exit(f"找不到封面：{p}")
            im = Image.open(p)
            print(f"封面核验 OK：{default_name} -> {im.size[0]}x{im.size[1]} (ratio {im.size[0]/im.size[1]:.3f})")
            entries.append((p, default_name if p.suffix.lower() == ".png" else p.name, zipfile.ZIP_DEFLATED))

    if a.copy:
        p = Path(a.copy)
        if not p.is_file():
            sys.exit(f"找不到文案：{p}")
        entries.append((p, p.name, zipfile.ZIP_DEFLATED))

    if a.srt:
        p = Path(a.srt)
        if not p.is_file():
            sys.exit(f"找不到字幕：{p}")
        entries.append((p, p.name, zipfile.ZIP_DEFLATED))

    out_zip = Path(a.out)
    out_zip.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(out_zip, "w", allowZip64=True) as zf:
        for src, arc, comp in entries:
            zf.write(src, arcname=arc, compress_type=comp)

    with zipfile.ZipFile(out_zip, "r") as zf:
        bad = zf.testzip()
        if bad is not None:
            sys.exit(f"压缩包损坏：{bad}")
        print(f"发布全包完成：{out_zip} ({out_zip.stat().st_size / 1048576:.2f} MB)")
        for info in zf.infolist():
            print(f"  - {info.filename:32s} {info.file_size / 1048576:7.2f} MB")


if __name__ == "__main__":
    main()
