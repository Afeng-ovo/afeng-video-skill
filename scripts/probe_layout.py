"""分析口播视频开头的画面结构：哪里是空白/黑边、空白持续到几秒、之后那块区域变成什么。

用法:
  python probe_layout.py <视频> [--until 60] [--step 0.5] [--out 目录]

输出:
  - 视频分辨率、时长
  - 按时间分段：每段里上/下/左/右的纯色边（黑或白）各占多少像素
  - 每段结束后该区域的平均颜色（用来决定动画底色，让动画和后面的画面接得上）
  - <out>/frames.jpg：抽帧拼图，供人眼核对
只依赖 ffmpeg/ffprobe 和标准库。
"""
import argparse, json, os, subprocess, sys

sys.stdout.reconfigure(encoding="utf-8")


def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=width,height,r_frame_rate:format=duration", "-of", "json", path],
                         capture_output=True, text=True, check=True).stdout
    d = json.loads(out)
    s = d["streams"][0]
    return s["width"], s["height"], float(d["format"]["duration"])


def frames(path, w, h, until, step):
    """逐帧读灰度原分辨率画面（按 step 抽样）。"""
    cmd = ["ffmpeg", "-v", "error", "-t", str(until), "-i", path, "-vf",
           f"fps=1/{step},format=gray", "-f", "rawvideo", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    size = w * h
    i = 0
    while True:
        buf = p.stdout.read(size)
        if len(buf) < size:
            break
        yield i * step, buf
        i += 1
    p.wait()


def solid(seg, lo=24, hi=232):
    """一行/一列是否为纯色：全黑(<=lo) 返回 'black'，全白(>=hi) 返回 'white'。"""
    mx, mn = max(seg), min(seg)
    if mx <= lo:
        return "black"
    if mn >= hi:
        return "white"
    return None


def bands(buf, w, h):
    rows = [buf[y * w:(y + 1) * w] for y in range(h)]

    def run(idx, getter):
        kind, n = None, 0
        for i in idx:
            k = solid(getter(i))
            if k is None or (kind and k != kind):
                break
            kind, n = k, n + 1
        return (kind, n) if n >= 4 else (None, 0)

    top = run(range(h), lambda y: rows[y])
    bottom = run(range(h - 1, -1, -1), lambda y: rows[y])
    col = lambda x: buf[x::w]
    left = run(range(w), col)
    right = run(range(w - 1, -1, -1), col)
    return {"top": top, "bottom": bottom, "left": left, "right": right}


def avg_color(path, t, x, y, cw, ch):
    if cw <= 0 or ch <= 0:
        return None
    out = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(t), "-i", path, "-frames:v", "1", "-vf",
                          f"crop={cw}:{ch}:{x}:{y},scale=1:1:flags=area,format=rgb24", "-f", "rawvideo", "-"],
                         capture_output=True).stdout
    return "#%02x%02x%02x" % tuple(out[:3]) if len(out) >= 3 else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--until", type=float, default=60)
    ap.add_argument("--step", type=float, default=0.5)
    ap.add_argument("--out", default=".")
    a = ap.parse_args()
    w, h, dur = probe(a.video)
    print(f"分辨率 {w}x{h}（{'竖屏' if h > w else '横屏'}），时长 {dur:.2f}s")

    segs = []
    for t, buf in frames(a.video, w, h, min(a.until, dur), a.step):
        b = bands(buf, w, h)
        key = tuple((k, b[k][0], b[k][1] // 4) for k in ("top", "bottom", "left", "right"))
        if segs and segs[-1]["key"] == key:
            segs[-1]["end"] = t + a.step
        else:
            segs.append({"key": key, "start": t, "end": t + a.step, "bands": b})

    print(f"\n前 {min(a.until, dur):.0f}s 的纯色边（抽样间隔 {a.step}s，时间精度约 ±{a.step}s）：")
    report = []
    for s in segs:
        b = s["bands"]
        desc = [f"{side} {b[side][0]} {b[side][1]}px" for side in ("top", "bottom", "left", "right") if b[side][1]]
        print(f"  {s['start']:6.2f}–{s['end']:6.2f}s : " + ("；".join(desc) if desc else "无纯色边（满画面内容）"))
        report.append({"start": s["start"], "end": s["end"],
                       "bands": {k: {"kind": v[0], "px": v[1]} for k, v in b.items()}})

    # 第一段有纯色边时：报告它在何时被内容填上、填上的内容是什么颜色
    first = segs[0]["bands"] if segs else None
    if first:
        for side in ("top", "bottom", "left", "right"):
            kind, px = first[side]
            if not px:
                continue
            end = next((s["start"] for s in segs if s["bands"][side][1] < px * 0.5), None)
            if side in ("top", "bottom"):
                region = (0, 0 if side == "top" else h - px, w, px)
            else:
                region = (0 if side == "left" else w - px, 0, px, h)
            later = avg_color(a.video, end + 1.0, *region) if end is not None else None
            print(f"\n开头 {side} 侧 {kind} 边 {px}px（区域 x,y,w,h = {region}）"
                  + (f"，约 {end:.2f}s 被内容填满，之后该区域平均色 {later}" if end is not None else "，在分析范围内一直存在"))

    os.makedirs(a.out, exist_ok=True)
    sheet = os.path.join(a.out, "frames.jpg")
    n = 12
    stepf = max(min(a.until, dur) / n, 0.5)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-t", str(min(a.until, dur)), "-i", a.video, "-vf",
                    f"fps=1/{stepf},scale=240:-1,tile=6x2", "-frames:v", "1", sheet])
    with open(os.path.join(a.out, "layout.json"), "w", encoding="utf-8") as f:
        json.dump({"width": w, "height": h, "duration": dur, "segments": report}, f, ensure_ascii=False, indent=1)
    print(f"\n抽帧拼图：{sheet}（每格间隔 {stepf:.1f}s）")


if __name__ == "__main__":
    main()
