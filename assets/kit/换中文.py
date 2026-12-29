#!/usr/bin/env python3
"""外文原页在原位换成中文：那几句擦掉、同一位置写上中文、角上标「中译」，其余压淡，并给出要划的词在哪。
  uv run --with pillow python 换中文.py 原页.png 出.jpg --译 "第一句的中文" [--译 "第二句的中文"] [--划 "要划的词" …]
位置从哪来（三选一）：
  默认读 原页.json，就是 截网页.mjs --划 "英文原句" 顺手记下的那份；几句 --划 就对几句 --译，顺序一样
  --区 x,y,宽,高     自己给像素框，一个 --译 配一个 --区
  --句 "英文原句"    原页写成 文件.pdf#页码 时用，一个 --译 配一个 --句；要多装一个：uv run --with pillow --with pymupdf python …
可调：--字号 像素（不写就尽量撑满原来那块，手机上看嫌小就写大，会往下盖住后面的字）、--体 宋|黑、--淡 0.72（别的字压掉几成）
译文里用 | 手动换行，不写就自动折。人名、数字、单位留原文。那几行会整行擦掉，所以英文给整句，别只给半句。
出两个文件（原页是 pdf 的多一张 出-原.jpg，换之前先放它）：出.jpg；出.json 里每个要划的词有 像素 [x,y,宽,高] 和 纸 [左,下,右,上]（0–1，直接填进 场.js 的 纸.划([...],秒,用时)）。"""
import argparse, json, os, statistics, sys
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont
if hasattr(sys.stdout, 'reconfigure'): sys.stdout.reconfigure(encoding='utf-8')
def 找(变量, *候选):
    for x in [os.environ.get(变量), *候选]:
        if x and os.path.exists(os.path.expanduser(x)): return os.path.expanduser(x)
黑 = 找('KIT_FONT_HEI', '~/Library/Fonts/NotoSansSC-VF.ttf', '/Library/Fonts/NotoSansSC-VF.ttf', '~/Library/Fonts/NotoSansSC[wght].ttf', 'C:/Windows/Fonts/NotoSansSC-VF.ttf', '/System/Library/Fonts/Hiragino Sans GB.ttc', 'C:/Windows/Fonts/msyhbd.ttc', 'C:/Windows/Fonts/msyh.ttc'); 宋 = 找('KIT_FONT_SONG', '/System/Library/Fonts/Supplemental/Songti.ttc', 'C:/Windows/Fonts/NotoSerifSC-VF.ttf', 'C:/Windows/Fonts/simsun.ttc') or 黑
黑 or sys.exit('没找到中文字体，用 KIT_FONT_HEI 写一个字体文件的路径')
p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
p.add_argument('原'); p.add_argument('出')
for k in ('译', '区', '句', '划'): p.add_argument('--'+k, action='append', default=[])
p.add_argument('--字号', type=int); p.add_argument('--体', choices=('宋', '黑'), default='宋'); p.add_argument('--淡', type=float, default=.72)
a = p.parse_args(); 停 = lambda s: sys.exit('没做成：'+s)
def 字体(px, 体=a.体, 重=500):
    f = ImageFont.truetype(宋 if 体 == '宋' else 黑, max(8, round(px)), index=1 if 体 == '宋' and 宋.endswith('Songti.ttc') else 0)
    if 体 == '黑' and 'NotoSansSC' in 黑: f.set_variation_by_axes([重])
    return f

# 1 原页和每句的位置
if '.pdf#' in a.原:
    import pymupdf as fitz
    文, 页 = a.原.rsplit('#', 1); 页 = fitz.open(文)[int(页)-1]; 倍 = 3000/页.rect.width; x = 页.get_pixmap(matrix=fitz.Matrix(倍, 倍), alpha=False)
    im = Image.frombytes('RGB', (x.width, x.height), x.samples); 位 = [[[v*倍 for v in (r.x0, r.y0, r.width, r.height)] for r in 页.search_for(q)] for q in a.句]
    for q, L in zip(a.句, 位): L or 停(f'这一页里没找到「{q[:40]}」，短一点、照原文抄')
else:
    im = Image.open(a.原).convert('RGB')
    if a.区: 位 = [[[float(v) for v in q.split(',')]] for q in a.区]
    else:
        j = Path(a.原).with_suffix('.json'); j.is_file() or 停(f'没有 {j.name}。截网页时加 --划 "英文原句"，或用 --区 x,y,宽,高')
        位 = [q['行'] for q in json.loads(j.read_text(encoding='utf-8'))]; all(位) or 停('有一句在网页里没找到，重截时照原文抄')
len(位) == len(a.译) or 停(f'位置有 {len(位)} 处，--译 有 {len(a.译)} 句，要一一对上')
W, H = im.size

# 2 底色取那块附近最多的颜色；有墨的地方 = 和底色差得多
def 底色(b):
    c = im.crop((max(0, b[0]-60), max(0, b[1]-60), min(W, b[2]+60), min(H, b[3]+60))); c.thumbnail((400, 400), Image.NEAREST); return max(c.getcolors(160000))[1]
def 有墨(b, 底):
    b = [max(0, round(b[0])), max(0, round(b[1])), min(W, round(b[2])), min(H, round(b[3]))]
    return b[2] > b[0] and b[3] > b[1] and max(v[1] for v in ImageChops.difference(im.crop(b), Image.new('RGB', (b[2]-b[0], b[3]-b[1]), 底)).getextrema()) > 48
def 折(s, f, 宽):
    出 = []
    for 段 in s.split('|'):
        行 = ''
        for c in 段:
            if 行 and f.getlength(行+c) > 宽 and c not in '，。、；：！？”’）》%':
                # 英文单词和数字不拆开
                k = len(行)
                while c.isascii() and c.isalnum() and k and 行[k-1].isascii() and 行[k-1].isalnum(): k -= 1
                k = k or len(行); 出.append(行[:k].rstrip()); 行 = 行[k:].lstrip()
            行 += c
        出.append(行)
    return 出

块 = []
for L, 译 in zip(位, a.译):
    行高 = statistics.median(r[3] for r in L); b = [min(r[0] for r in L), min(r[1] for r in L), max(r[0]+r[2] for r in L), max(r[1]+r[3] for r in L)]; 底 = 底色([round(v) for v in b])
    # 这一栏有多宽：往两边找到一道够宽的空白为止
    左, 右 = b[0], b[2]; 缝 = 行高*.9
    def 扩(左, 右, 下):
        while 左 > 0 and 有墨((左-缝, b[1], 左-2, 下), 底): 左 -= 缝/3
        while 右 < W and 有墨((右+2, b[1], 右+缝, 下), 底): 右 += 缝/3
        return max(0, 左), min(W, 右)
    if not a.区: 左, 右 = 扩(左, 右, b[3])
    可宽 = 右-左
    def 排(号):
        f = 字体(号); 行 = 折(译, f, 可宽); return f, 行, 号*1.42
    if a.字号: 号 = a.字号
    else:
        号 = 行高*3
        while 号 > 行高*.6 and (lambda q: len(q[1])*q[2] > (b[3]-b[1])*1.12 or max(q[0].getlength(s) for s in q[1]) > 可宽)(排(号)): 号 -= 1
    f, 行, 距 = 排(号); 底边 = max(b[3], b[1]+len(行)*距)
    for _ in range(3):   # 字大了会盖到后面几行：往下擦到整行空白为止，头尾也一起擦，不留半截字
        while 底边 < H and 有墨((左, 底边, 右, 底边+3), 底): 底边 += 2
        左, 右 = 扩(左, 右, 底边)
    块.append(dict(b=b, 左=左, 右=右, 底=底, 行高=行高, f=f, 行=行, 距=距, 号=号, 底边=底边))

# 3 压淡、擦掉、写中文
主底 = 块[0]['底']
out = Image.blend(im, Image.new('RGB', im.size, 主底), a.淡); d = ImageDraw.Draw(out); 字框 = []; 上一块 = None
for k in 块:
    if 上一块 and k['b'][1] < 上一块['底边'] and 上一块['b'][1] < k['底边'] and k['左'] < 上一块['右'] and 上一块['左'] < k['右']: print(f"注意：「{k['行'][0][:10]}」和上一句叠住了，把两句合成一句，或字号写小")
    左, 右, 底 = k['左'], k['右'], k['底']; 下 = k['底边']; 垫 = k['行高']*.12
    行 = k['行']; 擦右 = max(右, 左+max(k['f'].getlength(s) for s in 行)); 擦右 > W and print('注意：有一行比页面还宽，加 | 换行或字号写小')
    混 = tuple(round(x+(y-x)*a.淡) for x, y in zip(底, 主底)); d.rectangle((左-垫, k['b'][1]-垫, 擦右+垫, 下), fill=混)
    墨 = (24, 22, 20) if sum(底) > 380 else (244, 241, 234); 起y = k['b'][1]
    for n, s in enumerate(行):
        y = 起y+n*k['距']+(k['距']-k['号'])/2-k['号']*.12; x = k['b'][0] if k['b'][0]+max(k['f'].getlength(q) for q in 行) <= 右+2 else 左
        d.text((x, y), s, font=k['f'], fill=墨); t = d.textbbox((x, y), '国', font=k['f']); 字框.append((s, x, t[1], t[3], k['f']))
    小 = 字体(max(k['号']*.42, 22), '黑', 600); 末 = 字框[-1]; x = 末[1]+末[4].getlength(末[0])+k['号']*.5; y = 末[3]-小.size*1.2
    if x+小.getlength('中译') > max(擦右, k['b'][2])+2: x, y = 擦右-小.getlength('中译'), k['b'][1]-小.size*1.6; d.rectangle((x-6, y, x+小.getlength('中译')+6, y+小.size*1.4), fill=混)
    d.text((x, y), '中译', font=小, fill=tuple((m+n)//2 for m, n in zip(墨, 混))); 上一块 = k

# 4 要划的词
划 = []
for 词 in a.划:
    串 = ''.join(s for s, *_ in 字框); 净 = 词.replace('|', ''); at = 串.find(净)
    if at < 0: print(f'没划上：译文里没有「{词}」'); continue
    过 = 0
    for s, x, 上, 下, f in 字框:
        i, j = max(at, 过)-过, min(at+len(净), 过+len(s))-过; 过 += len(s)
        if j <= i: continue
        l, r, 边 = x+f.getlength(s[:i]), x+f.getlength(s[:j]), f.size*.08; 上_, 下_ = 上-边*1.6, 下+边*1.6; l -= 边; r += 边
        划.append(dict(词=s[i:j], 像素=[round(l), round(上_), round(r-l), round(下_-上_)], 纸=[round(l/W, 4), round(1-下_/H, 4), round(r/W, 4), round(1-上_/H, 4)]))
out.save(a.出, quality=95); '.pdf#' in a.原 and im.save(str(Path(a.出).with_suffix(''))+'-原.jpg', quality=95); Path(a.出).with_suffix('.json').write_text(json.dumps(dict(宽=W, 高=H, 划=划), ensure_ascii=False), encoding='utf-8')
print(f"{a.出}  {W}×{H}  字号 "+'、'.join(str(round(k['号'])) for k in 块))
for q in 划: print(f"划「{q['词']}」 像素 {q['像素']}  纸.划({q['纸']}, 秒, .4)")
