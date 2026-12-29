// 蓝白卡纸：浅蓝亚麻布上的立体书。七种画面加一个接录屏的框，每种一个函数，用法看 说明.md，照着改 样例.html
// 底座用 ../kit/ 里的 场.js，这里不改它
import {开场 as 底开场,备字,T,夹,混,缓,读图} from '../kit/场.js';
export {备字,夹,混,T};
const 家=new URL('.',import.meta.url).href;
/* ───────── 定死的数：几个人一起做时谁都别改 ───────── */
export const 蓝={ 深:'#12384f', 纸:'#3b86ab', 中:'#56a9d0', 淡:'#dfe7eb', 白:'#eceff0', 橙:'#FF4A22', 灰字:'#2f6280' };
export const 定={ 布:家+'亚麻.jpg', 数体:"'DIN Alternate','Bahnschrift','Segoe UI',N,sans-serif", 汉体:'N',
 灯色:'#fff7ee', 补色:'#c9e8fb', 屋色:'#7fb0c8', 主光强:4.3, 环境:.53, 主光向:[-.72,.92,.82], 暗角:.25,   // 一盏略暖的灯，左前上方
 光宽:5.2, 光宽全:6.6,           // 照主角 / 照整屏。画面宽约 13
 镜宽:13.2, 仰:16, 绕:-5, 光圈:.07,
 头小:{x:0,半宽:6.1}, 头大:{x:2.72,半宽:3.55} };   // 左下角 IP 两档时内容摆在哪：大头时内容往右挪
/* ───────── 动作 ───────── */
const 簧=x=>x>=1?1:1-Math.exp(-6.2*x)*Math.cos(12.5*x)*(1-x);
const 抽=x=>x>=1?1:1-Math.pow(1-x,3)+Math.sin(x*Math.PI)*.03;
const 翻=(t,d,a,b)=>{ const x=夹(t/d); return 混(a,b,x*x*(3-2*x))+(t>d*.75?(b-a)*.055*Math.exp(-9*(t-d*.75))*Math.sin(15*(t-d*.75)):0) };
const 晃=(t,a,幅,f=17,阻=5.5)=>t<a?0:幅*Math.exp(-阻*(t-a))*Math.sin(f*(t-a));
/* ───────── 形和料 ───────── */
const 布=(w,h,f)=>{ const c=document.createElement('canvas'); c.width=Math.max(1,Math.round(w)); c.height=Math.max(1,Math.round(h)); f&&f(c.getContext('2d',{willReadFrequently:true}),c.width,c.height); return c };
const 贴=(c,色=true)=>{ const x=new T.CanvasTexture(c); if(色) x.colorSpace=T.SRGBColorSpace; x.anisotropy=16; return x };
const 色=c=>new T.Color(c), 哈=(i,b)=>{ let f=1,r=0; while(i>0){ f/=b; r+=f*(i%b); i=Math.floor(i/b) } return r };
const 裁=c=>{ const x=c.getContext('2d'),d=x.getImageData(0,0,c.width,c.height).data; let a=c.width,b=c.height,e=0,f=0; for(let y=0;y<c.height;y++) for(let i=0;i<c.width;i++) if(d[(y*c.width+i)*4+3]>100){ a=Math.min(a,i); e=Math.max(e,i); b=Math.min(b,y); f=Math.max(f,y) } const w=e-a+1,h=f-b+1; return 布(w,h,q=>q.drawImage(c,a,b,w,h,0,0,w,h)) };
const 圆角=(w,h,r)=>{ r=Math.min(r,w/2-1e-3,h/2-1e-3); const s=new T.Shape,x=w/2; s.moveTo(-x+r,0); s.lineTo(x-r,0); s.absarc(x-r,r,r,-Math.PI/2,0); s.lineTo(x,h-r); s.absarc(x-r,h-r,r,0,Math.PI/2); s.lineTo(-x+r,h); s.absarc(-x+r,h-r,r,Math.PI/2,Math.PI); s.lineTo(-x,r); s.absarc(-x+r,r,r,Math.PI,Math.PI*1.5); const p=s.getPoints(10).filter((q,i,L)=>!i||q.distanceTo(L[i-1])>1e-4); if(p[0].distanceTo(p.at(-1))<1e-4) p.pop(); return new T.Shape(p) };
const 挤=(形,厚,棱,w,h,段=10)=>{ const b=Math.min(棱,厚*.45), g=new T.ExtrudeGeometry(形,{depth:Math.max(.001,厚-2*b),bevelEnabled:b>0,bevelThickness:b,bevelSize:b,bevelOffset:-b,bevelSegments:3,curveSegments:段,UVGenerator:{generateTopUV:(g,v,a,b,c)=>[a,b,c].map(i=>new T.Vector2(v[i*3]/w+.5,v[i*3+1]/h)),generateSideWallUV:()=>[0,0,0,0].map(()=>new T.Vector2())}}); g.translate(0,0,b); return g };
// 从透明图描出轮廓（和 场.js 里那段一样，它没对外给）
function 描形(c,w,h,精=.3){ const W=c.width,H=c.height,A=c.getContext('2d').getImageData(0,0,W,H).data,a=(x,y)=>x<0||y<0||x>=W||y>=H?0:A[(y*W+x)*4+3],下一=new Map,点=new Map,键=(x,y,v)=>((y+1)*(W+3)+(x+1))*2+v,插=(x0,y0,x1,y1,k)=>{ const p=a(x0,y0),q=a(x1,y1),r=(127.5-p)/(q-p||1); 点.set(k,[x0+(x1-x0)*r,y0+(y1-y0)*r]); return k };
 for(let y=-1;y<H;y++) for(let x=-1;x<W;x++){ const m=(a(x,y)>127?1:0)|(a(x+1,y)>127?2:0)|(a(x+1,y+1)>127?4:0)|(a(x,y+1)>127?8:0); if(!m||m===15) continue; const 上=()=>插(x,y,x+1,y,键(x,y,0)),右=()=>插(x+1,y,x+1,y+1,键(x+1,y,1)),下=()=>插(x,y+1,x+1,y+1,键(x,y+1,0)),左=()=>插(x,y,x,y+1,键(x,y,1)),s=(p,q)=>下一.set(p(),q()); ({1:()=>s(左,上),2:()=>s(上,右),3:()=>s(左,右),4:()=>s(右,下),5:()=>{s(左,上);s(右,下)},6:()=>s(上,下),7:()=>s(左,下),8:()=>s(下,左),9:()=>s(下,上),10:()=>{s(上,右);s(下,左)},11:()=>s(下,右),12:()=>s(右,左),13:()=>s(右,上),14:()=>s(上,左)})[m]() }
 const 圈=[]; while(下一.size){ let k=下一.keys().next().value; const p=[]; while(下一.has(k)){ p.push(点.get(k)); const n=下一.get(k); 下一.delete(k); k=n } if(p.length>7) 圈.push(p) }
 const 简=(p,e)=>{ const 留=new Uint8Array(p.length); 留[0]=留[p.length-1]=1; const st=[[0,p.length-1]]; while(st.length){ const [i,j]=st.pop(); let m=0,k=0; const [ax,ay]=p[i],[bx,by]=p[j],l=Math.hypot(bx-ax,by-ay)||1e-6; for(let q=i+1;q<j;q++){ const d=Math.hypot(bx-ax,by-ay)<1e-6?Math.hypot(p[q][0]-ax,p[q][1]-ay):Math.abs((by-ay)*(p[q][0]-ax)-(bx-ax)*(p[q][1]-ay))/l; if(d>m){m=d;k=q} } if(m>e){ 留[k]=1; st.push([i,k],[k,j]) } } return p.filter((_,i)=>留[i]) };
 const 面=p=>p.reduce((s,q,i)=>{ const r=p[(i+1)%p.length]; return s+q[0]*r[1]-r[0]*q[1] },0)/2,在=(q,p)=>{ let c=false; for(let i=0,j=p.length-1;i<p.length;j=i++) if((p[i][1]>q[1])!==(p[j][1]>q[1])&&q[0]<(p[j][0]-p[i][0])*(q[1]-p[i][1])/(p[j][1]-p[i][1])+p[i][0]) c=!c; return c };
 const L=圈.map(p=>{ const h=p.length>>1,s=[...简([...p.slice(0,h+1)],精).slice(0,-1),...简([...p.slice(h),p[0]],精).slice(0,-1)]; return {p:s,s:面(p)} }).filter(q=>q.p.length>2&&Math.abs(q.s)>6),主=L.reduce((m,q)=>Math.abs(q.s)>Math.abs(m)?q.s:m,0),转=([x,y])=>new T.Vector2((x+.5)/W*w-w/2,h-(y+.5)/H*h),外=L.filter(q=>q.s*主>0),洞=L.filter(q=>q.s*主<0);
 return 外.map(o=>{ const sh=new T.Shape(o.p.map(转)); for(const q of 洞) if(在(q.p[0],o.p)&&!外.some(v=>v!==o&&Math.abs(v.s)<Math.abs(o.s)&&在(q.p[0],v.p))) sh.holes.push(new T.Path(q.p.map(转))); return sh }) }
// 纸的料。退：退成蓝纸；亮：染成橙。场.亮、只染 都认
const 退色=色('#5d9dbd'), 料=(q={},可染=0)=>{ const m=new T.MeshStandardMaterial({roughness:.86,envMapIntensity:.7,...q}); m.u={uG:{value:0},uA:{value:0},uC:{value:色(蓝.橙)},uT:{value:可染},uQ:{value:退色}}; m.onBeforeCompile=s=>{ Object.assign(s.uniforms,m.u); s.fragmentShader='uniform float uG,uA,uT;uniform vec3 uC,uQ;\n'+s.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\n{float y=dot(diffuseColor.rgb,vec3(.25,.65,.1)); diffuseColor.rgb=mix(diffuseColor.rgb,uQ*(.22+.9*y),uG); diffuseColor.rgb=mix(diffuseColor.rgb,uC,uA*uT);}').replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance*=1.-.6*uG;') }; m.customProgramCacheKey=()=>'蓝白卡纸'; return m };
const 纤=贴(布(512,512,(c,w,h)=>{ c.fillStyle='#808080'; c.fillRect(0,0,w,h); for(let i=0;i<2600;i++){ const x=哈(i+1,2)*w,y=哈(i+1,3)*h,a=哈(i+1,5)*6.28,l=5+哈(i+1,7)*15; c.strokeStyle=i%2?'rgba(255,255,255,.10)':'rgba(0,0,0,.10)'; c.lineWidth=.8+哈(i+3,5)*1.1; c.beginPath(); c.moveTo(x,y); c.quadraticCurveTo(x+Math.cos(a)*l*.5+2,y+Math.sin(a)*l*.5-2,x+Math.cos(a)*l,y+Math.sin(a)*l); c.stroke() } const d=c.getImageData(0,0,w,h); for(let i=0;i<w*h;i++){ const n=(Math.sin(i*12.9898)*43758.5453%1)*13; for(let k=0;k<3;k++) d.data[i*4+k]+=n } c.putImageData(d,0,0) }),false); 纤.wrapS=纤.wrapT=T.RepeatWrapping;
const 卡=(fc,w=1,h=1,q={},染=1)=>{ const b=纤.clone(); b.repeat.set(w/1.6,h/1.6); b.needsUpdate=true; return 料({color:色(fc),bumpMap:b,bumpScale:1,...q},染) };
const 印卡=(x,w,h,亮=.06,染=0)=>卡('#ffffff',w,h,{map:x,emissive:0xffffff,emissiveMap:x,emissiveIntensity:亮},染);
const 芯=()=>料({color:色('#fbfcfc'),roughness:.8,emissive:0xffffff,emissiveIntensity:.05});      // 切口露的白芯
const 画面=(w,h,px,f)=>贴(布(w*px,h*px,c=>{ c.scale(px,px); f(c) }));
const 写=(c,s,x,y,大,{色:fc=蓝.深,重=800,体=定.汉体,齐='left'}={})=>{ c.font=`${重} ${大*100}px ${体}`; c.textAlign=齐; c.textBaseline='alphabetic'; c.fillStyle=fc; c.save(); c.translate(x,y); c.scale(.01,.01); c.fillText(s,0,0); const w=c.measureText(s).width/100; c.restore(); return w };
const 量=(s,大,重=800,体=定.汉体)=>{ const c=布(1,1).getContext('2d'); c.font=`${重} ${大*100}px ${体}`; return c.measureText(s).width/100 };
const 收字=(s,大,宽,重)=>大*Math.min(1,宽/量(s,大,重));      // 太长就缩到放得下
const 白底标=u=>/gemini/i.test(u);                               // gemini.png 自带白底圆角
const 画标=(c,im,u,x,y,S,片)=>{ const 自=白底标(u); if(片&&!自){ c.fillStyle='#fff'; c.beginPath(); c.roundRect(x-S*.12,y-S*.12,S*1.24,S*1.24,S*.26); c.fill() } const k=S/Math.max(im.width,im.height)*(自?1.24:1); c.drawImage(im,x+S/2-im.width*k/2,y+S/2-im.height*k/2,im.width*k,im.height*k) };

/* ═════════ 开台：布、灯、纸件、七种画面 ═════════ */
export const 开台=async(o={})=>{ await 备字(); await document.fonts.load(`700 60px ${定.数体}`,'0'); const 次=o.次||+(new URLSearchParams(location.search).get('n')||0)||32;
 const 场=await 底开场({底:定.布,底宽:13,强调:蓝.橙,主光强:定.主光强,主光向:定.主光向,环境:定.环境,主光软:1.6,暗角:定.暗角,颗粒:.012,光晕:.05,漂:.22,...o,次}), S=场.景;
 // 把底座的平桌面换成一整幅往后弯上去的布
 { const 桌=S.children.find(q=>q.isMesh), m=桌.material, zb=-3.4,R=5,前=26,宽=70,弧=R*Math.PI/2,总=前-zb+弧+26,g=new T.PlaneGeometry(宽,总,280,440),a=g.attributes.position,u=g.attributes.uv,im=m.map.image,by=13*im.height/im.width,皱=(x,s)=>.11*(Math.sin(x*.55+s*.31+1.2)*.9+Math.sin(x*.23-s*.62+.4)*1.1+Math.sin(x*1.15+s*.5+Math.sin(s*.7)*1.3)*.35);
  for(let i=0;i<a.count;i++){ const x=a.getX(i),s=a.getY(i)+总/2,w=皱(x,s),f=前-zb; let y,z,ny,nz; if(s<f){ z=前-s; y=0; ny=1; nz=0 } else if(s<f+弧){ const q=(s-f)/R; z=zb-R*Math.sin(q); y=R*(1-Math.cos(q)); ny=Math.cos(q); nz=Math.sin(q) } else { z=zb-R; y=R+(s-f-弧); ny=0; nz=1 } const k=夹((zb+1.5-z)/3,0,1)*1.6; a.setXYZ(i,x,y+ny*w*k,z+nz*w*k); u.setXY(i,x/13+.5,s/by) } g.computeVertexNormals(); 桌.geometry=g; 桌.rotation.set(0,0,0); 桌.position.set(0,0,0); m.color.setScalar(.72); m.bumpScale=1.5; const 旧=m.onBeforeCompile; m.onBeforeCompile=s=>{ 旧(s); s.fragmentShader=s.fragmentShader.replace('clamp(dL,.4,1.8),.45)','clamp(dL,.4,1.8),.25)') }; m.customProgramCacheKey=()=>'亚麻'; m.needsUpdate=true }
 for(const l of S.children) if(l.isSpotLight) l.color.set(定.灯色); else if(l.isDirectionalLight) l.color.set(定.补色);
 // 反光环境换成浅蓝屋子，暗部才是蓝的不是灰的
 { let gl; S.onBeforeRender=r=>{ gl=r }; await 场.出(0); S.onBeforeRender=()=>{}; const e=new T.Scene; e.background=色(定.屋色); const 板=(x,y,z,w,h,c,I)=>{ const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:色(c).multiplyScalar(I),side:T.DoubleSide})); m.position.set(x,y,z); m.lookAt(0,0,0); e.add(m) }; 板(-6,8,3,8,6,'#fff3e2',7); 板(2,5,-11,16,2.4,'#dfeaff',2.6); 板(10,4,2,3,7,'#cfe0ff',1.6); S.environment=new T.PMREMGenerator(gl).fromScene(e,.03).texture }
 const 样=await 场.方块({宽:.1,高:.1}), 物=样.constructor; 场.物们.splice(场.物们.indexOf(样),1); S.remove(样.g);
 const 挂=(e,父,geo,...ms)=>{ const m=new T.Mesh(geo,ms.length>1?ms:ms[0]); m.castShadow=m.receiveShadow=true; (父||e.g).add(m); for(const q of ms) if(q.u&&!e.料.includes(q)) e.料.push(q); return m };
 const 组=e=>{ const g=new T.Group; g.matrixAutoUpdate=false; e.g.add(g); return g }, 阵=(x=0,y=0,z=0)=>new T.Matrix4().makeTranslation(x,y,z), 仰转=a=>new T.Matrix4().makeRotationX(a);
 // 底座先算好高度和歪斜才叫 变，所以每帧要改这两样得在它算之前改
 const 每帧=(e,f)=>{ e.算=function(t){ f(this.原,t); return 物.prototype.算.call(this,t) } };
 const 新=(w,h,d,名,起,止)=>{ const e=new 物(w,h,d,名); e.墩=true; if(起!=null) e.显(起,止); return e };
 let 镜表=[],光表=[]; const 排=()=>{ const 序=(a,b)=>a[0]-b[0]; 场.镜头(镜表.sort(序)); 场.主光(光表.sort(序)) };
 const 台={场,T,蓝,定,物,卡,芯,画面,写,量,印卡,新,挂,组,
  镜(...L){ 镜表.push(...L); 排(); return 台 }, 灯(...L){ 光表.push(...L); 排(); return 台 },
  出:async t=>{ 台.此刻=t; await 场.出(t); for(const f of 台.盖) await f(t) }, 盖:[],
  // 每种画面开头的机位和灯：起点硬切，之后慢推一次
  _开(起,{看=[0,1.42,0],宽=定.镜宽,仰=定.仰,绕=定.绕,推=[1.6,{绕:定.绕+4,宽:宽-.35}],焦=[0,1.8,.6],光圈=定.光圈,灯=[[0,2.2,.2],定.光宽全]}={}){ const 切=起>0?.01:0; 台.镜([起,切,{看,宽,仰,绕,焦,光圈}],[起+.02,推[0],推[1]]); 台.灯([起,切,{照:灯[0],宽:灯[1],亮:1.03}]) },

  /* 零件 */
  // 剪字：从卡纸上剪下来的大字，切口一圈白
  剪(s,{高=1,色:fc=蓝.橙,厚=.2,描,体,重,白边}={}){ const 汉=/[^\x00-\x7f¥]/.test(s); 体=体||(汉?定.汉体:定.数体); 重=重||(汉?900:700); 描=描??(汉?.012:.05); 白边=白边??(汉?.013:.028); if(汉) 厚=Math.min(厚,.13); const px=300,f=`${重} ${px}px ${体}`,m=布(1,1).getContext('2d'); m.font=f; const w=Math.ceil(m.measureText(s).width+px*.3),c=裁(布(w,px*1.5,k=>{ k.font=f; k.textBaseline='alphabetic'; k.fillStyle=k.strokeStyle='#fff'; k.lineJoin='round'; k.lineWidth=px*描; k.fillText(s,px*.15,px*1.15); if(描) k.strokeText(s,px*.15,px*1.15) })),W=高*c.width/c.height,e=新(W,高,厚,'剪字'); e.墩=false; e.正=卡(fc,W,高); e.加(挤(描形(c,W,高),厚,白边,W,高),e.正,芯()); return e },
  // 条：一条有厚度的卡，画(c,w,h) 往上印
  条({宽=4,高=.7,厚=.14,色:fc=蓝.白,画,角=.04,px=260,亮=.06}={}){ const e=新(宽,高,厚,'条'); e.墩=false; e.正=印卡(画面(宽,高,px,c=>{ c.fillStyle=fc; c.fillRect(0,0,宽,高); 画&&画(c,宽,高) }),宽,高,亮); e.加(挤(圆角(宽,高,角),厚,.02,宽,高),e.正,芯()); return e },
  // 牌：名字条上站着大数字，全片的数字都用它。位 是 ()=>[x,y,z] 条底边中心；立 写秒数就是从躺平翻起来
  async 牌({标,名,数,尾='',数高=1.3,色:fc=蓝.橙,字色=蓝.深,宽,条高=.64,位,起=0,止=1e9,立=null,厚=.2}){ const im=标&&await 读图(标),大=条高*.5,S0=条高*.62,W0=量(名,大)+(im?S0+条高*.22:0); 宽=宽||W0+.7; const k=Math.min(1,(宽-.3)/W0); const 条=台.条({宽,高:条高,厚:.16,画:(c,w,h)=>{ const 大1=大*k,S1=S0*k; let X=(w-W0*k)/2; if(im){ 画标(c,im,标,X,(h-S1)/2,S1); X+=S1+条高*.22*k } 写(c,名,X,h*.5+大1*.36,大1,{色:字色}) }}).显(起,止);
   if(typeof 位==='function') 条.随({_时:0,g:{matrix:new T.Matrix4,visible:true},算(){}},位); else 条.放({x:位[0],y:位[1],z:位[2]}); if(立!=null) 条.放({仰:88}).动([[立,.55,{仰:0},{缓:'弹'}]]);
   const 数件=数!=null?台.剪(String(数),{高:数高,色:fc,厚}).显(起,止):null,尾件=尾?台.剪(尾,{高:数高*.62,色:fc,厚:.13}).显(起,止):null,隙=数高*.16,总=(数件?.w||0)+(尾件?隙+尾件.w:0); if(数件) 数件.随(条,[-总/2+数件.w/2,条高-.01,-.02]); if(尾件) 尾件.随(条,[总/2-尾件.w/2,条高-.01,-.02]); return {条,数:数件,尾:尾件} },
  // 风箱：折纸弹簧，长 0–1 是压扁到弹起
  风箱({折=10,高=2,宽=2.5,深=.2,色:fc=蓝.白,暗='#d9e3e8',亮边='#ffffff'}={}){ const n=折*2,半=高/n,L=Math.hypot(半,深),e=新(宽,高,宽,'风箱'),g=new T.BufferGeometry,p=new Float32Array(n*4*6*3),u=new Float32Array(n*4*6*2); let j=0; for(let k=0;k<n;k++) for(let s=0;s<4;s++) for(const [a,b] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]){ u[j++]=a; u[j++]=k%2?1-b:b } g.setAttribute('position',new T.BufferAttribute(p,3)); g.setAttribute('uv',new T.BufferAttribute(u,2)); g.setAttribute('normal',new T.BufferAttribute(new Float32Array(p.length),3));
   const x=贴(布(1024,256,(c,w,h)=>{ const q=c.createLinearGradient(0,h,0,0); q.addColorStop(0,fc); q.addColorStop(1,暗); c.fillStyle=q; c.fillRect(0,0,w,h); c.fillStyle=亮边; c.fillRect(0,h-13,w,13); c.fillStyle='rgba(20,60,85,.16)'; c.fillRect(0,0,w,7) })); e.加(g,卡('#fff',宽,.5,{map:x,side:T.DoubleSide})).frustumCulled=false; e.高度=()=>高*(e.此?.长??1); let 上=-1;
   e.变=q=>{ const k=Math.max(.05,q.长); if(k===上) return; 上=k; const y1=半*k,内=Math.sqrt(Math.max(.0004,L*L-y1*y1)),W=宽/2,环=i=>{ const r=i%2?W-内:W,y=i*y1; return [[-r,y,r],[r,y,r],[r,y,-r],[-r,y,-r]] }; let i=0; for(let a=0;a<n;a++){ const A=环(a),B=环(a+1); for(let s=0;s<4;s++){ const t=(s+1)%4; for(const v of [A[s],A[t],B[t],A[s],B[t],B[s]]){ p[i++]=v[0]; p[i++]=v[1]; p[i++]=v[2] } } } g.attributes.position.needsUpdate=true; g.computeVertexNormals() };
   e.盖=台.条({宽:宽+.06,高:宽+.06,厚:.05}); e.盖.随(e,()=>[0,e.高度(),0]).放({仰:90}); return e },
  // 柱：一张纸折出来的，两侧是空的。升 写秒数就是说到时才从地缝里抽上来；套 是再抽一张橙卡盖住
  async 柱(书,{x=0,宽=2.25,高=3,深=1.25,厚=.07,字:s,字高=1.3,名=[],标,色:fc=蓝.中,升=null,套=null,大字,小字}={}){ const e=新(宽,高,深,'柱'),H=书?书.页厚:0,前=组(e),顶=组(e),套片=组(e),im=标&&await 读图(标),矮=高<2;
   const 印=底=>画面(宽,高,240,c=>{ c.fillStyle=底; c.fillRect(0,0,宽,高); if(大字){ const z=收字(大字,Math.min(1.05,宽*.46),宽-.3,900); 写(c,大字,宽/2,高*.5+z*.12,z,{色:'#fff',齐:'center',重:900}); if(小字){ const y=收字(小字,.46,宽-.26,800); 写(c,小字,宽/2,高*.5+z*.12+y*1.55,y,{色:'#fff',齐:'center'}) } return } const n=名.length,z=矮?.335:.42,行=z*1.2,底边=矮?.16:.26,Y=高-底边-(n-1)*行; 名.forEach((q,i)=>写(c,q,宽/2,Y+i*行,收字(q,i&&n>1?z*.92:z,宽-.2),{色:'#fff',齐:'center'})); if(im){ const S1=矮?.4:.6; 画标(c,im,标,宽/2-S1/2,Y-z*1.2-S1*1.12,S1,true) } });
   const 面=(父,geo,...ms)=>挂(e,父,geo,...ms); 面(前,挤(圆角(宽,高,.012),厚,.018,宽,高),印卡(印(fc),宽,高,.13),芯()).position.z=-厚; const tM=卡(fc,宽,深); 面(顶,new T.BoxGeometry(宽,厚,深),tM).position.set(0,-厚/2,深/2);
   let 数正=null; if(s!=null){ const 数=台.剪(String(s),{高:字高,色:fc,厚:.12}); for(const q of [...数.g.children]){ 前.add(q); q.position.set(0,高+.02,-.10) } e.料.push(...数.料); 数正=数.正; 场.物们.splice(场.物们.indexOf(数),1); S.remove(数.g) }
   if(套!=null) 面(套片,挤(圆角(宽+.1,高+.03,.03),.09,.024,宽+.1,高+.03),印卡(印(蓝.橙),宽,高,.05),芯()); const A=色(fc),B=色(蓝.橙);
   e.变=(p,t)=>{ const a=书?书.θ(t):Math.PI/2,转=Math.PI/2-a,沉=升==null?0:-(1-簧(夹((t-升)/.6)))*(高+(s!=null?字高+.1:.05)),u=[Math.sin(a),Math.cos(a)]; 前.visible=顶.visible=升==null||t>=升; 前.matrix.copy(阵(x,H,深)).multiply(仰转(转)).multiply(阵(0,沉,0)); 顶.matrix.copy(阵(x,H+u[0]*(高+沉),u[1]*(高+沉))); e.此高=高+沉; const k=套==null||t<套?0:抽(夹((t-套)/.34)); 套片.visible=k>0; 套片.matrix.copy(阵(x,H,深)).multiply(仰转(转)).multiply(阵(0,-(1-k)*(高+.1),.012)); const c=夹((k-.86)/.12); for(const m of [数正,tM]) if(m) m.color.lerpColors(A,B,c) }; if(书) e.随(书,[0,0,0]); return e },

  /* 一、比价：两根折纸弹簧，按数字弹高 */
  async 比价({起=0,止=1e9,项,注,亮=null,头='小'}){ const 最=Math.max(...项.map(q=>q.数)),步=3.67/最,C=定['头'+头].x,位=项.length>1?[-2.75,2.75]:[0],出=[]; for(const [i,q] of 项.entries()){ const x=C+位[i],高=q.数*步,主=!!q.主,字高=主?1.42:.9,从=q.弹??起+(主?-1:.1),身=台.风箱({折:Math.max(3,Math.round(12*q.数/最)),高,色:主?'#f4f6f6':蓝.纸,暗:主?'#d9e3e8':'#2d6f92',亮边:主?'#ffffff':'#cfe6f0'}).放({x,z:.5,长:.16}).显(起,止).动([[从,.95,{长:1},{缓:簧}],...(主&&亮!=null?[[亮,.12,{长:1.07}],[亮+.12,.6,{长:1},{缓:簧}]]:[])]); 身.盖.显(起,止);
    const 牌=await 台.牌({标:q.标,名:q.名,数:(q.前??'¥')+(q.写||q.数),数高:字高,色:主?蓝.橙:'#f6f8f8',宽:主?4.3:4,条高:主?.78:.62,位:()=>[0,0,0],起,止}); 牌.条.随(身,()=>[0,身.高度()+.05,.95]); 每帧(牌.条,(p,t)=>{ p.斜=晃(t,从+.12,2.6)+(主&&亮!=null?晃(t,亮,1.4):0) }); 出.push({身,...牌}) }
   if(注) (await 场.贴字({字:注,高:.42,拉:2.3,色:'#0f3247',重:700})).放({x:C+.85,z:2.7}).显(起,止);
   台._开(起,{看:[C-定['头'+头].x,1.42,0],绕:-7,推:[1.5,{绕:-3,宽:12.9}],灯:[[C,2.4,0],5.6]}); if(亮!=null) 台.灯([亮-.45,.7,{照:[C-1.7,2.7,.4],宽:5.5,亮:1.06}]); return 出 },

  // 书：一本摊开的卡，翻开后页一立，里面的东西跟着站起来
  书({宽=12.1,前=3,后=6.05,厚=.09,色:fc=蓝.淡,起=0,止=1e9,画,角}={}){ const e=新(宽,.2,前,'书',起,止),x=画面(宽,后,150,c=>{ c.fillStyle=fc; c.fillRect(0,0,宽,后); 画&&画(c,宽,后) }),页=挂(e,null,new T.BoxGeometry(宽,厚,前),卡(fc,宽,前)),G=组(e); 页.position.set(0,厚/2,前/2); 挂(e,G,挤(圆角(宽,后,.05),厚,.022,宽,后),卡('#fff',宽,后,{map:x}),芯()).position.z=-厚; 角=角||(t=>翻(t-起,.44,18,94)); e.θ=t=>角(t)*Math.PI/180; e.页厚=厚; e.变=(p,t)=>{ G.matrix.copy(阵(0,厚,0)).multiply(仰转(Math.PI/2-e.θ(t))) }; return e },
  /* 二、总分：立体书翻开，柱子站起来。柱的 出=说到时才抽上来，橙=直接是橙的 */
  async 总分({起=0,止=1e9,题,柱,满,头='小'}){ const C=定['头'+头],大=头==='大',宽=大?7:12.1,每=4.1/(满||Math.max(...柱.map(q=>q.分))),距=大?3.1:2.9,标们=await Promise.all(柱.map(q=>q.标&&读图(q.标))),书=台.书({宽,起,止,画:(c,w,h)=>{ if(题) 写(c,题,w-(大?.4:.55),大?.85:.95,大?.46:.54,{齐:'right',重:900}); 柱.forEach((q,i)=>{ if(q.出==null) return; const X=w/2+(i-(柱.length-1)/2)*距+.12; c.save(); c.strokeStyle='#8fb3c6'; c.lineWidth=.045; c.setLineDash([.16,.12]); c.beginPath(); c.roundRect(X-.68,h-1.3,1.36,1.14,.08); c.stroke(); c.globalAlpha=.5; if(标们[i]) 画标(c,标们[i],q.标,X-.3,h-1.04,.6); c.restore() }) }}).放({x:C.x,z:-1.35}),出=[]; for(const [i,q] of 柱.entries()) 出.push((await 台.柱(书,{x:(i-(柱.length-1)/2)*距,高:q.分*每,字:q.分,名:q.名,标:q.标,色:q.橙?蓝.橙:蓝.中,升:q.出??null,套:q.套??null})).显(起,止));
   台._开(起,{看:[0,1.72,0],宽:13.5,仰:19,绕:-17,推:[1.7,{绕:-8,宽:13.2,仰:17}],焦:[C.x,2,0],灯:[[C.x-.6,2.2,.2],5.4]}); for(const [i,q] of 柱.entries()){ const 时=q.出??q.套; if(时!=null) 台.灯([时-.15,.7,{照:[C.x+((i-(柱.length-1)/2)*距)*.55-.5,1.9,.4],宽:5.9,亮:1.05}]) } return {书,柱:出} },

  /* 三、作品：一条折页拉开，第一面最大正对着人，其余侧着退后 */
  async 作品({起=0,止=1e9,面,大字,条:条文,宽=5.6,窄=2.55,高=4.6}){ const 边=.13,底=.84,片=[],宽们=面.map((_,i)=>i?窄:宽),目=面.map((_,i)=>i?35:7),角=(i,t)=>翻(t-起,.42,81,目[i])*Math.PI/180; for(const [i,q] of 面.entries()){ const w0=宽们[i],px=i?260:300,c=布(w0*px,高*px),k=c.getContext('2d'),x=贴(c),e=新(w0,高,.03,'折页',起,止),G=组(e); 挂(e,G,挤(圆角(w0+.03,高,.006),.03,.008,w0,高),印卡(x,w0,高,.16),芯()); let 上=-1;
     e.备=async t=>{ const n=q.张>1?夹(Math.floor((t-起)*30+(q.从||0)),0,q.张-1):0; if(n===上) return; 上=n; const im=await 读图(q.张>1?q.帧.replace(/#+/,s=>String(n+1).padStart(s.length,'0')):q.帧),w=w0-边*2,h=高-边-底,r=w/h,sw=Math.min(im.width,im.height*r),sh=sw/r; k.setTransform(px,0,0,px,0,0); k.fillStyle=蓝.白; k.fillRect(0,0,w0,高); k.imageSmoothingQuality='high'; k.drawImage(im,夹((q.心??.5)*im.width-sw/2,0,im.width-sw),(im.height-sh)*(q.高心??.5),sw,sh,边,边,w,h); const z=i?.4:.54,y=高-(i?.27:.23),第=`第 ${q.第}`,橙=q.第==1,W=量(第,z,900); 写(k,q.名,边+.06,y,z); if(橙){ k.fillStyle=蓝.橙; k.beginPath(); k.roundRect(w0-边-W-.24,y-z*1.06,W+.24,z*1.42,.1); k.fill() } 写(k,第,w0-边-(橙?.12:.05),y,z,{齐:'right',色:橙?'#fff':蓝.深,重:900}); x.needsUpdate=true };
     e.变=(p,t)=>{ let X=0,Z=0; for(let j=0;j<i;j++){ const a=角(j,t); X+=宽们[j]*Math.cos(a); Z+=(j%2?-1:1)*宽们[j]*Math.sin(a) } G.matrix.copy(阵(X,0,Z)).multiply(new T.Matrix4().makeRotationY((i%2?1:-1)*角(i,t))).multiply(阵(w0/2,0,0)) }; 片.push(e.放({x:-5.95,z:-2.3})) }
    if(大字) { const im=条文?.标&&await 读图(条文.标),条=台.条({宽:6.2,高:.62,厚:.2,画:(c,w,h)=>{ let X=.24; if(im){ 画标(c,im,条文.标,.22,h*.5-.2,.4); X=.74 } 写(c,条文?.左||'',X,h*.69,.35,{重:900}); 写(c,条文?.右||'',w-.22,h*.69,.35,{重:700,齐:'right',色:蓝.灰字}) }}).放({x:-1.66,z:5.2,转:3,仰:88}).显(起,止).动([[起+.12,.6,{仰:0},{缓:'弹'}]]); const a=台.剪(大字[0],{高:1.4,厚:.24}).显(起,止),b=大字[1]&&台.剪(大字[1],{高:.84}).显(起,止),总=a.w+(b?.w||0)+.2,x0=-Math.min(3.05,总/2+.1); a.随(条,[x0+a.w/2,.61,-.02]); b&&b.随(条,[x0+a.w+.2+b.w/2,.61,-.02]) }
    台._开(起,{看:[0,.95,0],宽:13.5,仰:20,绕:-4,推:[1.8,{绕:1,宽:13.1}],焦:[0,1,1.4],光圈:.04,灯:[[-2.2,1.8,1.1],6]}); return 片 },

  /* 四、截图：原页立着，要看的那几条从页上切下来站到前面，原位留着空 */
  async 截图({起=0,止=1e9,图,宽=9.4,淡=.66,清=[],块,拎,x=0}){ 拎??=起+.45; const im=await 读图(图),高=宽*im.height/im.width,u=宽/im.width,页形=圆角(宽,高,.05); for(const b of 块){ const [l,t,r,d]=b.框,h=new T.Path; h.moveTo(l*u-宽/2,高-d*u); h.lineTo(r*u-宽/2,高-d*u); h.lineTo(r*u-宽/2,高-t*u); h.lineTo(l*u-宽/2,高-t*u); h.closePath(); 页形.holes.push(h) }
    const 面=贴(布(im.width,im.height,(c,w,h)=>{ c.drawImage(im,0,0); c.save(); const p=new Path2D; p.rect(0,0,w,h); for(const [l,t,r,d] of 清) p.rect(l,t,r-l,d-t); c.clip(p,'evenodd'); c.globalAlpha=淡; c.fillStyle='#f3f6f7'; c.fillRect(0,0,w,h); c.restore() })),页=新(宽,高,.09,'原页',起,止); 页.墩=false; 页.加(挤(页形,.09,.014,宽,高),印卡(面,宽,高,.08),芯()); 页.放({x,z:-2.6,仰:5}); 
    for(const [i,b] of 块.entries()){ const [l,t,r,d]=b.框,w=(r-l)*u,h=(d-t)*u,k=b.大||1.4,到=拎+i*.1,c=布((r-l)*2,(d-t)*2,(q,W,H)=>{ q.imageSmoothingQuality='high'; q.drawImage(im,l,t,r-l,d-t,0,0,W,H) }),e=新(w,h,.2,'切块',起,止); e.墩=false; e.加(挤(圆角(w,h,.012),.2,.016,w,h),印卡(贴(c),w,h,.1),芯()); e.放({x:x+(l+r)/2*u-宽/2,y:高-d*u,z:-2.6}).动([[到,.55,{x:b.x,y:0,z:b.z??.6,大:k},{缓:'进出'}]]); b.件=e;
     await 台.牌({标:b.标,名:b.名,数:b.数,数高:b.数高||1.55,色:b.色||蓝.橙,宽:b.宽||3.5,条高:.66,位:[b.x,h*k-.02,(b.z??.6)-.02],起:到+.4,止,立:到+.4}) }
    台._开(起,{看:[0,2.2,0],宽:13.6,仰:12,绕:-6,推:[1.8,{绕:-2,宽:13}],焦:[0,2.4,.6],光圈:.1,灯:[[块.reduce((s,b)=>s+b.x,0)/块.length,2.8,.4],5.4]}); return {页} },

  /* 五、判断：两个站在同一条底座上，说到"不是一个级别"那一下，高的那边一级一级升上去 */
  async 判断({起=0,止=1e9,底,面:面字,左,右,升,级高,左宽=3.5,右宽=3.6}){ 升??=起+.5; const 差=左.数-右.数,u=级高||3.3/左.数,步=Math.min(.5,2.3/差),座高=.74,总=左宽+差*步+右宽,x0=-总/2-.15,e=新(总,左.数*u,2.2,'台阶',起,止),r=t=>簧(夹((t-升)/.8)),面料=卡(蓝.中,3,3),边料=芯(); 边料.color.set('#f1f4f5'); const m=挂(e,null,new T.BufferGeometry,面料,边料),形=k=>{ const s=new T.Shape,b=右.数*u,h=差*u*k; s.moveTo(0,0); s.lineTo(0,b+h); let X=左宽; s.lineTo(X,b+h); for(let i=1;i<=差;i++){ const y=b+h*(1-i/差); if(h>.01) s.lineTo(X,y); if(i<差){ X+=步; s.lineTo(X,y) } else { s.lineTo(总,b) } } s.lineTo(总,0); s.closePath(); return new T.ExtrudeGeometry(s,{depth:2.2,bevelEnabled:true,bevelThickness:.02,bevelSize:.02,bevelOffset:-.02,bevelSegments:2,UVGenerator:{generateTopUV:(g,v,a,b,c)=>[a,b,c].map(i=>new T.Vector2(v[i*3]/3,v[i*3+1]/3)),generateSideWallUV:()=>[0,0,0,0].map(()=>new T.Vector2())}}) }; let 上=-1; e.变=(p,t)=>{ const k=Math.max(0,r(t)); if(k===上) return; 上=k; m.geometry.dispose(); m.geometry=形(k) }; e.放({x:x0,y:座高,z:-1.6}); const 高=t=>右.数*u+差*u*Math.max(0,r(t));
    台.条({宽:总+1,高:座高,厚:3,色:蓝.白,画:(c,w,h)=>写(c,底,w/2-.2,h*.68,.44,{齐:'center'})}).放({x:x0+总/2,z:-1.9}).显(起,止);
    if(面字) 台.条({宽:量(面字,.4,800)+.5,高:.66,厚:.06,画:(c,w,h)=>写(c,面字,w/2,h*.7,.4,{齐:'center'})}).放({x:x0+左宽/2+.1,y:座高+.55,z:.62}).显(起,止);
    await 台.牌({标:左.标,名:左.名,数:左.数,尾:左.尾||'分',数高:1.25,色:左.橙?蓝.橙:'#f6f8f8',宽:左宽-.3,条高:.6,位:()=>[x0+左宽/2,座高+高(台._t??台.此刻??0),-.2],起,止}); await 台.牌({标:右.标,名:右.名,数:右.数,尾:右.尾||'分',数高:1.25,色:右.橙===false?'#f6f8f8':蓝.橙,宽:右宽-.4,条高:.6,位:[x0+总-右宽/2,座高+右.数*u,-.2],起,止}); 每帧(e,(p,t)=>{ 台._t=t });
    台._开(起,{看:[0,1.95,0],宽:13.4,仰:15,绕:-10,推:[1.8,{绕:-5,宽:13}],焦:[0,2.6,.4],灯:[[-.2,2.6,.2],6]}); 台.灯([升+.5,.8,{照:[x0+总-右宽/2-1.2,2.4,.2],宽:5.4,亮:1.06}]); return e },

  /* 六、过程：一排卡一张张被它立起来，走到第几张停、躺下，有人来盯，再走完 */
  async 过程({起=0,止=1e9,走,格=10,停=7,停时,来时,续时,完时,牌:停牌,完:完牌,监,单}){ 停时=(停时??起+1.2)-起; 来时=(来时??起+停时+1.3)-起; 续时=(续时??起+来时+.65)-起; 完时=(完时??起+续时+.85)-起; const 宽=.98,隙=.08,x0=-(格*(宽+隙)-隙)/2,X=i=>x0+i*(宽+隙)+宽/2,立时=i=>i<停?起+停时*(i-.45)/停*.98:起+续时+(完时-续时)*(i-停+.2)/(格-停),Z=-.35,高=2.2; const 托=台.条({宽:格*(宽+隙)+.5,高:2.5,厚:.08,色:蓝.淡}).放({x:0,z:Z+.75,仰:90}).显(起,止);
    for(let i=0;i<格;i++) 台.条({宽,高,厚:.06,色:i<停?蓝.中:蓝.橙,亮:.1}).放({x:X(i),y:.1,z:Z,仰:i?-88:0}).显(起,止).动(立时(i)>起?[[立时(i),.32,{仰:0},{缓:'弹'}]]:[]);
    if(走.写) 台.条({宽:量(走.写,.42,900)+.5,高:.7,厚:.1,画:(c,w,h)=>写(c,走.写,w/2,h*.7,.42,{齐:'center',重:900})}).放({x:x0+(量(走.写,.42,900)+.5)/2-.1,z:Z+2.15}).显(起,止);
    const im=await 读图(走.标),身=台.条({宽:1.55,高:1.55,厚:.16,角:.3,色:'#ffffff',画:(c,w)=>{ 画标(c,im,走.标,w*.2,w*.2,w*.6) }}),步=[]; const 去=(a,b,s,e)=>{ const n=b-a; for(let i=0;i<n;i++) 步.push([s+(e-s)*i/n,(e-s)/n*.92,{x:X(a+i+1)},{缓:'进出',弧:.28}]) }; 身.放({x:X(0),y:.1,z:Z+1.25}).显(起,止); 去(0,停-1,起,起+停时); 步.push([起+停时+.12,.34,{仰:86,z:Z+1.1},{缓:'砸'}],[起+来时+.35,.32,{仰:0,z:Z+1.25},{缓:'弹'}]); 去(停-1,格-1,起+续时,起+完时); 身.动(步);
    const 牌位=[X(停)+.55,0],簧座=(文,s,e,从)=>{ const b=台.风箱({折:5,高:2.75,宽:1.5,深:.16}).放({x:牌位[0],z:-2.2,长:.05}).显(s,e).动([[从,.7,{长:1},{缓:簧}]]); b.盖.显(s,e); return 台.牌({名:文[1],数:文[0],数高:1.5,条高:.8,宽:文[2]||3.4,位:()=>[0,0,0],起:s,止:e}).then(q=>{ q.条.随(b,()=>[0,b.高度()+.05,.45]); 每帧(q.条,(p,t)=>{ p.斜=晃(t,从+.1,3) }) }) }; await 簧座(停牌,起+停时+.1,起+完时+.12,起+停时+.1); await 簧座(完牌,起+完时+.12,止,起+完时+.12);
    if(监){ const jm=await 读图(监.标); 台.条({宽:2.5,高:3.1,厚:.18,角:.22,色:'#ffffff',画:(c,w,h)=>{ 画标(c,jm,监.标,w*.22,.38,w*.56); 写(c,监.名,w/2,h-.42,收字(监.名,.5,w-.4,900),{齐:'center',重:900}) }}).放({x:X(0)+.9,y:2.0,z:-2.1,仰:-90}).显(起+来时,止).动([[起+来时,.45,{仰:0},{缓:'弹'}]]) }
    if(单) 台.条({宽:2.6,高:3.1,厚:.05,画:(c,w,h)=>{ 写(c,单.题,.24,.62,收字(单.题,.42,w-.48,900),{重:900}); c.fillStyle='#b9ccd6'; for(let i=0;i<6;i++){ c.beginPath(); c.roundRect(.24,.95+i*.33,(w-.48)*[1,.86,.95,.7,.9,.55][i],.13,.06); c.fill() } }}).放({x:X(3)+.55,y:2.0,z:-2.1,仰:-90}).显(起+来时+.18,止).动([[起+来时+.18,.45,{仰:0},{缓:'弹'}]]);
    台._开(起,{看:[0,1.62,0],宽:13.2,仰:17,绕:-5,推:[4,{绕:0,宽:12.9}],焦:[0,1.6,.3],灯:[[X(1),1.4,.4],5]}); 台.灯([起+.1,停时,{照:[X(停)-.6,2,.2],宽:4.8}],[起+来时-.1,.6,{照:[X(2)+.4,2.4,.2],宽:5.2,亮:1.06}],[起+续时+.1,.8,{照:[X(停)-.8,2.2,.2],宽:5.6,亮:1.06}]); return 身 },

  /* 七、理由：一块招牌，说一条就从下面顶起一根柱子，三根齐了才平 */
  async 理由({起=0,止=1e9,题,名,标,条}){ const n=条.length,距=n===3?3.95:5.4,H=2.55,W=距*(n-1)+3.1,L=条.map((_,i)=>(i-(n-1)/2)*距); for(const [i,q] of 条.entries()) (await 台.柱(null,{x:L[i],宽:3,高:H,深:1.7,大字:q.大,小字:q.小,色:q.橙?蓝.橙:蓝.纸,升:q.时})).显(起,止).放({z:-1});
    const k=(i,t)=>簧(夹((t-条[i].时)/.6)),板=台.条({宽:W,高:.16,厚:2.1,色:蓝.白}).放({z:-1.2,x:0}).显(起,止); const 态=t=>{ const a=k(0,t)*H,b=n>1?k(1,t):0,左=a,右=n===3?混(0,H,夹(b))+(b>1?(b-1)*H:0):b*H; return [左,Math.max(0,右)] };
    每帧(板,(p,t)=>{ const [a,b]=态(t); p.y=(a+b)/2+.03; p.斜=Math.atan2(b-a,W)*180/Math.PI }); const 牌=await 台.牌({标,名,数:题,数高:1.7,条高:.62,宽:3.6,位:[0,0,0],起,止}); 牌.条.随(板,[0,.15,.9]);
    台._开(起,{看:[0,1.85,0],宽:13.6,仰:14,绕:-7,推:[2,{绕:-3,宽:13.3}],焦:[0,2,.6],灯:[[0,3.2,.2],5.2]}); for(const [i,q] of 条.entries()) 台.灯([q.时-.1,.6,{照:[L[i]*.3,3,.3],宽:5.4,亮:1.06}]); return 板 },

  /* 接录屏：一张白边大卡，里面就是录屏。退=从满屏录屏退出来站到布上；进=推进去顶满，后面直接切录屏 */
  async 屏卡({起=0,止=1e9,帧,张=1,从=0,宽=7.4,x=-1.2,z=-1.2,退=null,进=null,回}){ const 边=.16,h=宽*3/4,w0=宽+边*2,h0=h+边*2,px=1600/宽,c=布(w0*px,h0*px),k=c.getContext('2d'),tx=贴(c),e=新(w0,h0,.12,'屏卡',起,止); e.墩=false; e.加(挤(圆角(w0,h0,.05),.12,.02,w0,h0),印卡(tx,w0,h0,.3),芯()); e.放({x,z}); const 径=n=>张>1?帧.replace(/#+/,s=>String(n+1).padStart(s.length,'0')):帧,号=t=>张>1?夹(Math.floor((t-起)*30+从+1e-4),0,张-1):0; let 上=-1; e.备=async t=>{ const n=号(t); if(n===上) return; 上=n; k.setTransform(px,0,0,px,0,0); k.fillStyle=蓝.白; k.fillRect(0,0,w0,h0); k.drawImage(await 读图(径(n)),边,边,宽,h); tx.needsUpdate=true };
    const 满={看:[x,h0/2,z+.12],宽,仰:0,绕:0,焦:[x,h0/2,z+.12],光圈:.001},常=回||{看:[0,1.75,0],宽:13.2,仰:14,绕:-5,焦:[x,2,z],光圈:.05}; if(退!=null){ 台.镜([退,退>0?.01:0,满],[退+.07,.6,常,'进出']); 台.灯([退,退>0?.01:0,{照:[x,2.4,z],宽:6.4,亮:1.03}]) } if(进!=null) 台.镜([进-.55,.5,满,'进出']);
    // 顶满前后盖一层原样的录屏，和卡面对齐着淡掉，接缝处颜色一点不跳
    const 图=new Image; 图.style.cssText='position:absolute;left:0;top:0;width:1920px;height:1440px;transform-origin:0 0;display:none'; 场.层.append(图); 台.盖.push(async t=>{ let a=0; if(退!=null&&t>=退-1e-4) a=1-夹((t-退-.1)/.3); if(进!=null&&t<=进+.1) a=Math.max(a,夹((t-进+.35)/.25)); if(t<起||t>=止) a=0; 图.style.display=a>0?'block':'none'; if(!a) return; const n=径(号(t)); if(图.dataset.n!==n){ 图.dataset.n=n; 图.src=n; await 图.decode() } const q=[[边/w0,1-边/h0],[1-边/w0,1-边/h0],[1-边/w0,边/h0],[边/w0,边/h0]].map(([u,v])=>场.点屏(e.处(u,v),t)),平=a>=1?夹(退!=null&&t>=退?1-(t-退)/.1:(t-进+.1)/.08):0,角=[[0,0],[innerWidth,0],[innerWidth,innerHeight],[0,innerHeight]],p=q.map((v,i)=>[混(v[0],角[i][0],平),混(v[1],角[i][1],平)]); 图.style.opacity=a; 图.style.transform=四点(p,1920,1440) }); return e } };
 const 四点=(p,w,h)=>{ const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=p,dx1=x1-x2,dx2=x3-x2,dx3=x0-x1+x2-x3,dy1=y1-y2,dy2=y3-y2,dy3=y0-y1+y2-y3,D=dx1*dy2-dx2*dy1,g=(dx3*dy2-dx2*dy3)/D,i=(dx1*dy3-dx3*dy1)/D,a=x1-x0+g*x1,b=x3-x0+i*x3,d=y1-y0+g*y1,f=y3-y0+i*y3; return `matrix3d(${a/w},${d/w},0,${g/w},${b/h},${f/h},0,${i/h},0,0,1,0,${x0},${y0},0,1)` };
 return 台 };
