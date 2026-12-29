# 拼图.py 出.jpg 图1 图2 …            几张静帧拼一张，照图自己的横竖比例
# 拼图.py 出.jpg 片.mp4 [起 止] [每秒几张]   把视频抽帧拼起来，左上角标秒数；默认每半秒一张，看动作写 10。一张放不下就出 出-1.jpg、出-2.jpg
import sys,math,io,os,subprocess
from PIL import Image,ImageDraw,ImageFont
出,片=sys.argv[1],sys.argv[2]; 是片=片.lower().endswith(('.mp4','.mov','.m4v'))
if 是片:
    n=[float(x) for x in sys.argv[3:]]; 起,止=(n+[0,0])[:2] if len(n)>1 else (0,0); 每=n[2] if len(n)>2 else (n[0] if len(n)==1 else 2); FF=os.environ.get('KIT_FFMPEG','ffmpeg')
    r=subprocess.run([FF,'-v','error','-ss',str(起)]+(['-t',str(止-起)] if 止 else [])+['-i',片,'-vf',f'fps={每},scale=640:640:force_original_aspect_ratio=decrease:force_divisible_by=2','-f','image2pipe','-c:v','bmp','-'],capture_output=True).stdout
    ims=[]; i=0
    while i<len(r): k=int.from_bytes(r[i+2:i+6],'little'); ims.append(Image.open(io.BytesIO(r[i:i+k])).convert('RGB')); i+=k
    if not ims: raise SystemExit('没抽到画面：'+片)
    f=ImageFont.load_default(34)
    for k,m in enumerate(ims): d=ImageDraw.Draw(m); t='%.1f'%(起+k/每); d.rectangle([0,0,18+19*len(t),42],fill='#000'); d.text((8,3),t,font=f,fill='#fff')
else: ims=[Image.open(f).convert('RGB') for f in sys.argv[2:]]
w,h=ims[0].size; q=640/max(w,h); w,h=round(w*q),round(h*q); 列=5 if w>=h else 8; 每张=列*(5 if w>=h else 3)
for j in range(0,len(ims),每张):
    g=ims[j:j+每张]; W=Image.new('RGB',(列*(w+6),math.ceil(len(g)/列)*(h+6)),(255,0,255))
    for i,m in enumerate(g): W.paste(m.resize((w,h),Image.LANCZOS),(i%列*(w+6),i//列*(h+6)))
    p=出 if len(ims)<=每张 else f'{os.path.splitext(出)[0]}-{j//每张+1}.jpg'; W.save(p,quality=88); print(p,W.size)
