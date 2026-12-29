// 各段共用的小工具。用法见 样例页
const $=(t,c,s,h='')=>{const e=document.createElement(t); if(c)e.className=c; if(s)e.style.cssText=s; e.innerHTML=h; return e};
const cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)), P=(t,a,b)=>cl((t-a)/(b-a)), out=x=>1-(1-x)**3, io=x=>x<.5?4*x**3:1-(-2*x+2)**3/2, bk=(x,c=1.45)=>1+(c+1)*(x-1)**3+c*(x-1)**2, mix=(a,b,k)=>a+(b-a)*k;
const KIT={dir:document.currentScript.src.replace(/kit\.js.*/,'')};
const load=async(e,src)=>{ if(e.dataset.s===src) return; e.dataset.s=src; e.src=src; await e.decode() };
// 序列帧：seq(文件夹,帧数) → {el, at(第几帧)}；帧文件是 0001.jpg 起，用 抽帧.sh 出
const seq=(dir,n,css='')=>{ const el=new Image; el.className='a'; el.style.cssText=css; return {el,n,at:i=>load(el,`${dir}/${String(cl(Math.round(i),0,n-1)+1).padStart(4,'0')}.jpg`)} };
// 小标志：图放进 kit/标志/，chip('文件名.png',大小)
const chip=(k,size,css='')=>{ const e=new Image; e.className='a'; e.src=KIT.dir+`标志/${k}`; e.style.cssText=`width:${size}px;height:${size}px;${css}`; return e };
// 落下来的纸卡：k 从 0 到 1，从 (dx,dy) 滑进来，带一点转和模糊，影子由虚变实
const drop=(e,k,{dx=0,dy=-260,rot=0,from=rot-5,blur=9}={})=>{ const q=bk(k,1.1),o=out(P(k,0,.25)); e.style.opacity=o; e.style.transform=`translate(${(1-q)*dx}px,${(1-q)*dy}px) rotate(${mix(from,rot,q)}deg) scale(${mix(1.06,1,q)})`; e.style.filter=k<.6?`blur(${blur*(1-k/.6)}px)`:'none' };
