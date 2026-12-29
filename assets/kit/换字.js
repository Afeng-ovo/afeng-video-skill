// 立体台面里的纸：到点把贴图上的英文擦成中文，从左往右，两种字不叠在一起。中文图用 换中文.py 出
//   import {换字} from './kit/换字.js';
//   init 里：const 换1=await 换字(纸,'图/条款_中.jpg',.5,.4);     frame 里画之前：换1(t)      （t 是段内秒）
// 平面网页不用它：两张 <img> 叠着，上面那张中文图 e.style.clipPath=`inset(0 ${100-100*k}% 0 0)`，k 从 0 到 1
export const 换字=async(纸,图,起,时=.4)=>{ const im=new Image; im.src=图; await im.decode(); const x=纸.料[0].map, c=x.image, g=c.getContext('2d'), 原=document.createElement('canvas'); 原.width=c.width; 原.height=c.height; 原.getContext('2d').drawImage(c,0,0);
 // 只在两张图不一样的那一段里擦，不然时间都花在空白页边上
 const n=400, 小=q=>{ const e=document.createElement('canvas'); e.width=n; e.height=n; const h=e.getContext('2d'); h.drawImage(q,0,0,n,n); return h.getImageData(0,0,n,n).data }, A=小(原), B=小(im); let a=n, b=0; for(let i=0;i<A.length;i+=4) if(Math.abs(A[i]-B[i])>12){ const k=i/4%n; a=Math.min(a,k); b=Math.max(b,k+1) } if(b<=a){ a=0; b=n }
 let 上=0; return t=>{ const p=Math.min(1,Math.max(0,(t-起)/时)), k=p*p*(3-2*p); if(k===上) return; 上=k; g.globalAlpha=1; g.drawImage(原,0,0); if(k>0){ const w=k===1?c.width:Math.round((a+(b-a)*k)/n*c.width); g.save(); g.beginPath(); g.rect(0,0,w,c.height); g.clip(); g.drawImage(im,0,0,c.width,c.height); g.restore() } x.needsUpdate=true } };
