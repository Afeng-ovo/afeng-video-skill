#!/usr/bin/env python3
"""
一只阿风｜方案一绿幕 I2V 前后处理工具
用法：
  1) 把透明立绘垫成 16:9 纯绿幕首帧：
     python3 03_greenscreen_to_seq.py pad --input p1_closed.png --out p1_gs.png
  2) 把图生视频返回的绿幕 MP4 自动抠像并抽成透明 PNG 序列帧（供 AfengStage.updateFrameSeq 播放）：
     python3 03_greenscreen_to_seq.py extract --video flow_clip.mp4 --out-dir ./clip_seq --fps 15
"""
import argparse, os, subprocess, sys
from PIL import Image

def cmd_pad(args):
    fg = Image.open(args.input).convert("RGBA")
    w, h = args.width, args.height
    bg = Image.new("RGBA", (w, h), (0, 255, 0, 255))
    scale = (h * args.fill_ratio) / fg.height
    nw, nh = int(fg.width * scale), int(fg.height * scale)
    fg_r = fg.resize((nw, nh), Image.Resampling.LANCZOS)
    x = (w - nw) // 2
    y = h - nh
    bg.paste(fg_r, (x, y), fg_r)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    bg.convert("RGB").save(args.out)
    print(f"[OK] 已生成绿幕首帧: {args.out} ({w}x{h})")

def cmd_extract(args):
    os.makedirs(args.out_dir, exist_ok=True)
    out_pattern = os.path.join(args.out_dir, "f_%04d.png")
    vf = (
        f"fps={args.fps},"
        f"chromakey=0x00FF00:{args.similarity}:{args.blend},"
        f"despill=type=green:mix=0.5:expand=0"
    )
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", args.video, "-vf", vf, out_pattern]
    subprocess.run(cmd, check=True)
    frames = sorted(f for f in os.listdir(args.out_dir) if f.startswith("f_") and f.endswith(".png"))
    print(f"[OK] 已去绿幕并导出 {len(frames)} 帧透明 PNG 到: {args.out_dir}")

def main():
    p = argparse.ArgumentParser(description="一只阿风绿幕 I2V 垫底与抠像抽帧工具")
    sub = p.add_subparsers(dest="cmd", required=True)

    p_pad = sub.add_parser("pad", help="将透明立绘垫上纯绿幕 (#00FF00) 首帧")
    p_pad.add_argument("--input", required=True)
    p_pad.add_argument("--out", required=True)
    p_pad.add_argument("--width", type=int, default=1280)
    p_pad.add_argument("--height", type=int, default=720)
    p_pad.add_argument("--fill-ratio", type=float, default=0.86)
    p_pad.set_defaults(func=cmd_pad)

    p_ext = sub.add_parser("extract", help="将绿幕 MP4 去绿幕并导出透明 PNG 序列帧")
    p_ext.add_argument("--video", required=True)
    p_ext.add_argument("--out-dir", required=True)
    p_ext.add_argument("--fps", type=int, default=15)
    p_ext.add_argument("--similarity", type=float, default=0.16)
    p_ext.add_argument("--blend", type=float, default=0.06)
    p_ext.set_defaults(func=cmd_extract)

    args = p.parse_args()
    args.func(args)

if __name__ == "__main__":
    main()
