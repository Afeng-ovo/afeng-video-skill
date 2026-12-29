# 找出动画里画面几乎不动的区间，人头那块不算
# 用法: idle.py <动画> [阈值=0.35] [人头=无 | x,y,直径]   坐标按动画原尺寸写
import sys, subprocess, json
from PIL import Image, ImageChops, ImageDraw
src = sys.argv[1]; fps = 10; thr = float(sys.argv[2]) if len(sys.argv) > 2 else 0.35; minlen = 1.5
头 = sys.argv[3] if len(sys.argv) > 3 else '无'
p = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', src], capture_output=True, text=True).stdout)['streams'][0]
W = 480; H = round(p['height'] * W / p['width'] / 2) * 2; 比 = W / p['width']
cmd = ['ffmpeg', '-v', 'error', '-i', src, '-vf', f'fps={fps},scale={W}:{H},format=gray', '-f', 'rawvideo', '-']
raw = subprocess.run(cmd, capture_output=True).stdout
n = len(raw) // (W*H)
mask = Image.new('L', (W, H), 255)
if 头 != '无':
    x, y, d = (float(v) * 比 for v in 头.split(','))
    ImageDraw.Draw(mask).ellipse((x-d/2-6, y-d/2-6, x+d/2+6, y+d/2+6), fill=0)
prev = None; diffs = []
for i in range(n):
    im = Image.frombytes('L', (W, H), raw[i*W*H:(i+1)*W*H])
    if prev is not None:
        d = ImageChops.difference(im, prev)
        d = ImageChops.multiply(d, mask)
        h = d.histogram(); tot = sum(k*v for k, v in enumerate(h)) / (W*H)
        diffs.append(tot)
    prev = im
runs = []; start = None
for i, v in enumerate(diffs):
    t = (i+1)/fps
    if v < thr:
        if start is None: start = t
    else:
        if start is not None and t - start >= minlen: runs.append((start, t))
        start = None
if start is not None and n/fps - start >= minlen: runs.append((start, n/fps))
tot = sum(b-a for a, b in runs)
print(f'frames={n} idle_windows={len(runs)} idle_total={tot:.1f}s')
for a, b in runs: print(f'  {a:7.1f} - {b:7.1f}  ({b-a:.1f}s)')
