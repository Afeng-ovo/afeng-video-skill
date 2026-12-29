# 音效。from sfx import mix
#   mix(片长, [(时刻, 素材, 动作秒, 轻重, 说明), …], 出.wav, base=-41, 片='07-总账')
# 时刻：笔写落笔那一帧；其余写碰到、落定那一帧，素材最响的点自动对上去。动作秒：画面上这个动作多长，声音就多长，多出来的截掉收尾。
# 轻重：-3 到 3，超出按 3 算。base：默认 -41 只适合人声说话约 -29 dB 的口播；先跑 python3 sfx.py 人声 <口播文件>，照它报的正文、开头两个数传。
# 片：必填，和交付文件名去掉后缀一致（两段重名就带上文件夹，如 '结尾/总账'）。出.wav 旁边会多一份 出.wav.json，记着每一下在第几秒，回头检查用。
# 素材：技能的 assets/sfx/ 里的文件名，不带 .wav；也可以写绝对路径。第六项写 dict：变调=半音；低音=(Hz,dB)，只给砸下这种重的；原声=-44，生成片自带的动作声整条放进来，数字是它最响能到多少 dB。
import numpy as np, wave, subprocess, os, sys, json
from pathlib import Path
if hasattr(sys.stdout,'reconfigure'): sys.stdout.reconfigure(encoding='utf-8')
SR=48000; _K=Path(__file__).resolve().parent; _记=_K/'技能位置.txt'; LIB=str(Path(_记.read_text(encoding='utf8').strip())/'assets/sfx' if _记.exists() else _K.parent/'sfx')+'/'; FF=os.environ.get('KIT_FFMPEG','ffmpeg'); _c={}; _a={}
笔=('荧光笔','铅笔'); 重=('砸下','硬卡'); 纸=('纸','便条','照片','翻面','撕纸')+笔     # 笔：从落笔开始对齐，跟着画面那一笔的长度。重：只有这几类带一点房间回声。纸：算密度时当一类
def load(name):
    if name not in _c:
        p=name if os.path.isabs(name) else LIB+name+'.wav'; x=np.frombuffer(subprocess.run([FF,'-v','error','-i',p,'-ac','1','-ar',str(SR),'-f','f32le','-'],capture_output=True).stdout,'<f4').astype(float)
        if not len(x): raise SystemExit('没有这个素材：'+p)
        a=np.abs(x); x=x[max(0,int(np.argmax(a>.05*a.max()))-96):]; _c[name]=x/np.abs(x).max()
    return _c[name]
def shift(x,s): return x if not s else np.interp(np.arange(0,len(x)-1,2**(s/12)),np.arange(len(x)),x)
def rms(x): w=int(.05*SR); e=np.convolve(x**2,np.ones(w)/w) if len(x)>=w else np.array([(x**2).sum()/w]); return 10*np.log10(max(e.max(),1e-12))
def ear(x):     # 耳朵对 2000 以上更敏感，按听感再量一次，尖的声音因此会被压得更低
    n=len(x)+SR//10; f=np.fft.rfftfreq(n,1/SR); return rms(np.fft.irfft(np.fft.rfft(x,n)*(1+.6*(f/1500)**2/(1+(f/1500)**2)),n)[:len(x)])
def loud(x): return max(rms(x),ear(x))
def peak(x): w=int(.006*SR); return int(np.argmax(np.convolve(np.abs(x),np.ones(w)/w,'same')))
def thump(f0,dur=.2): t=np.arange(int(SR*dur))/SR; x=np.sin(2*np.pi*np.cumsum(f0*np.exp(-t*7)+38)/SR)*np.exp(-t/.06); return x/np.abs(x).max()
def fit(x,L,pen):   # 截到动作那么长，自然收尾；返回声音和它的对齐点
    n=int(L*SR)
    if pen:
        if len(x)<n<=len(x)*1.25: x=np.interp(np.linspace(0,len(x)-1,n),np.arange(len(x)),x)
        p=0; k0=.28
    else:
        p=peak(x); a=max(0,p-int(n*.45)); x=x[a:]; p-=a; k0=.5
    y=x[:n].copy(); k=max(int(.02*SR),int(len(y)*k0)) if len(x)>n else int(.02*SR); k=min(k,len(y)-p) if not pen else k; y[len(y)-k:]*=np.cos(np.linspace(0,np.pi/2,k))**1.5; k=min(len(y),int(.005*SR)); y[:k]*=np.linspace(0,1,k); return y,p
def room(x):
    rng=np.random.default_rng(3); n=int(SR*.22); ir=rng.normal(size=n)*np.exp(-np.arange(n)/SR/.05); X=np.fft.rfft(ir); f=np.fft.rfftfreq(n,1/SR); ir=np.fft.irfft(X/(1+(250/np.maximum(f,1))**4)/(1+(f/4500)**4),n); ir/=np.sqrt((ir**2).sum()); y=np.convolve(x,ir)*10**(-15/20); y[:len(x)]+=x; return y
def one(name,L,g,kw={}):
    if '原声' in kw: x=音(name)[:int(L*SR)].astype(float); g=kw['原声']; k=min(len(x),int(.03*SR)); x[len(x)-k:]*=np.linspace(1,0,k); return x*10**((g-rms(x))/20),0
    if kw.get('低音') and not name.startswith('砸下'): print('  要改：低音只给砸下这种重的，',name)
    if name.startswith(笔): print('  要改：%.2f 秒的短笔不配声'%L) if L<=.5 else print('  要改：%s 只有 %.2f 秒，响不到 %.2f 秒收笔，换长录音或者不配'%(name,len(load(name))/SR,L)) if len(shift(load(name),kw.get('变调',0)))*1.25<L*SR else None
    x,p=fit(shift(load(name),kw.get('变调',0)),L,name.startswith(笔))
    if kw.get('低音'): b=thump(kw['低音'][0])*10**(kw['低音'][1]/20)*np.abs(x).max(); y=np.zeros(max(len(x),p+len(b))); y[:len(x)]+=x; y[p:p+len(b)]+=b; x=y
    if name.startswith(重): x=room(x)
    x*=10**((g-loud(x))/20); c=10**((g+13)/20); return c*np.tanh(x/c),p
def 密(ts): # 纸声、笔声的时刻 → 挨得太近的
    ts=sorted(ts); return ['%.2f 和 %.2f 秒隔不到 1.5 秒'%q for q in zip(ts,ts[1:]) if q[1]-q[0]<1.5]+['%.2f 到 %.2f 秒，4 秒里有 3 下'%(a,b) for a,b in zip(ts,ts[2:]) if b-a<4]
def mix(dur,ev,out,base=-41,片=None):
    if not 片: raise SystemExit('片 没填：写交付文件名，去掉后缀。'+out)
    N=int(round(SR*dur)); y=np.zeros(N+SR); log=[]
    for e in ev:
        t,name,L,w,note=e[:5]; kw=e[5] if len(e)>5 else {}; print('  轻重 %s 超出 -3 到 3，按边上算：%s'%(w,note)) if abs(w)>3 else None; x,p=one(name,L,base+max(-3,min(3,w)),kw); i=int(round(t*SR))-p; x=x[max(0,-i):]; i=max(0,i); x=x[:len(y)-i]; y[i:i+len(x)]+=x; log.append(dict(秒=t,素材=name,动作秒=L,轻重=w,说明=note,起=round(i/SR,3),止=round((i+len(x))/SR,3),**({'原声':kw['原声']} if '原声' in kw else {})))
    挤=密([e['秒'] for e in log if e['素材'].startswith(纸)])
    y=y[:N]; k=int(.03*SR); y[-k:]*=np.linspace(1,0,k); s=(np.stack([y,y],1).clip(-1,1)*32767).astype('<i2'); f=wave.open(out,'w'); f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR); f.writeframes(s.tobytes()); f.close()
    with open(out+'.json','w',encoding='utf-8') as _jf: json.dump(dict(片=片,片长=dur,base=base,事件=log),_jf,ensure_ascii=False,indent=1)
    print(out,'%d 下'%len(ev),'；纸声、笔声太密：'+'；'.join(挤) if 挤 else '')
def 音(p):
    if p not in _a: _a[p]=np.frombuffer(subprocess.run([FF,'-v','error','-i',p,'-vn','-ac','1','-ar',str(SR),'-af','aresample=async=1:min_hard_comp=0.01:first_pts=0','-f','f32le','-'],capture_output=True).stdout,'<f4')     # 几段拼起来的口播，接头处有小空隙，要按时间戳补上，不然后半段会错位
    return _a[p]
def 说话(x):    # 正常说话有多响：50 毫秒一格，去掉没说话的格子，取偏响的那四分之一的下沿
    v=20*np.log10(np.sqrt((x[:len(x)//2400*2400].reshape(-1,2400).astype(float)**2).mean(1))+1e-7); return float(np.percentile(v[v>np.percentile(v,95)-15],75))
if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[1]=='人声': v=说话(音(sys.argv[2])); print('正常说话约 %.0f dB。base：正文、结尾 %.0f，开头 %.0f；生成片原声最响 %.0f'%(v,v-12,v-6,v-15))
    else: print('用法：python3 sfx.py 人声 <口播或原视频>')
