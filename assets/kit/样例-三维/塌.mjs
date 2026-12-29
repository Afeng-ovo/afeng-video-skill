// 塌：东西倒下来、纸片涌进来，先算好存成 json，页面里 .播(F,名) 照着走。每次算出来都一样
// 用法：node 塌.mjs 素材/塔.json 素材/塔-算好.json
// 输入：{"起":.8,"止":4, 几秒开始倒、算到几秒
//  "块":[{"名":"砖1","位":[x,y,z],"大":[宽,高,深],"重":1,"转":0}],     位是底边中心，和页面里 .放 一样
//  "墙":[{"位":[x,y,z],"大":[宽,高,深]}],                              不动的东西，别的会撞上它
//  "推":[{"秒":.8,"名":"砖","速":[x,y,z],"旋":[x,y,z],"散":0,"高于":0}],  名是开头几个字；越高推得越狠，所以会倒而不是平移；散是随机的乱劲
//  "涌":[{"名":"纸","数":60,"从":1,"到":2.4,"大":[1.9,1.2,.05],"重":.3,"在":[[x小,x大],[y小,y大],[z小,z大]],"速":[-12,2,0],"散":3}]}
import * as C from './cannon-es.mjs'; import fs from 'fs';
const [,,入,出]=process.argv; if(!出){ console.log('node 塌.mjs 摆法.json 算好.json'); process.exit(1) }
const S=JSON.parse(fs.readFileSync(入,'utf8')), 起=S.起??0, 止=S.止??起+3, 速=S.速||30, 步=240, dt=1/步, V=a=>new C.Vec3(...a); let 种=S.种||7; const 随=()=>(种=种*16807%2147483647)/2147483647, 乱=k=>(随()-.5)*2*k;
const w=new C.World({gravity:V([0,-(S.重力||30),0])}); w.solver.iterations=40; Object.assign(w.defaultContactMaterial,{friction:S.摩擦??.38,restitution:.08,contactEquationStiffness:5e7});
const 地=new C.Body({mass:0,shape:new C.Plane()}); 地.quaternion.setFromEuler(-Math.PI/2,0,0); w.addBody(地);
const 做=(o,重,时=0)=>{ const [a,b,c]=o.大, q=new C.Body({mass:重,shape:new C.Box(V([a/2-.004,b/2-.002,c/2-.004])),linearDamping:.05,angularDamping:.08}); q.position.set(o.位[0],o.位[1]+b/2,o.位[2]); q.quaternion.setFromEuler(0,(o.转||0)*Math.PI/180,0); q.大=o.大; q.名=o.名; q.时=时; return q };
for(const o of S.墙||[]) w.addBody(做(o,0));
const B=(S.块||[]).map(o=>{ const b=做(o,o.重||1); w.addBody(b); return b }), 顶=Math.max(1,...B.map(b=>b.position.y));
for(const g of S.涌||[]) for(let i=0;i<g.数;i++){ const b=做({大:g.大,名:g.名+i,位:g.在.map(([a,c])=>a+(c-a)*随())},g.重||.3,g.从+(g.到-g.从)*i/g.数),s=g.散??3; b.quaternion.setFromEuler(乱(.8)-.6,乱(3),乱(.6)); b.velocity.set(...g.速.map(v=>v*(.7+随()*.6)+乱(s*.5))); b.angularVelocity.set(乱(s*1.5),乱(s),乱(s*1.5)); B.push(b) }
const F={起,速,名:B.map(b=>b.名),出:B.map(b=>b.时),尺:B.map(b=>({宽:b.大[0],高:b.大[1],深:b.大[2],厚:b.大[2]})),帧:[]}, 推=(S.推||[]).map(p=>({...p}));
for(let i=0;i<=Math.round((止-起)*步);i++){ const t=起+i*dt; for(const b of B) if(b.时&&!b.入&&t>=b.时){ b.入=1; w.addBody(b) }
 for(const p of 推) if(!p.完&&t>=p.秒){ p.完=1; for(const b of B) if(b.名.startsWith(p.名||'')&&(!b.时||b.入)){ if(b.position.y<(p.高于||0)) continue; const k=b.position.y/顶,[x,y,z]=p.速||[0,0,0],[m,n,o]=p.旋||[0,0,0],s=p.散||0; b.velocity.x+=x*k+乱(s); b.velocity.y+=y*k+随()*s; b.velocity.z+=z*k+乱(s); b.angularVelocity.x+=m*k+乱(s); b.angularVelocity.y+=n*k+乱(s); b.angularVelocity.z+=o*k+乱(s) } }
 if(i%(步/速)===0) F.帧.push(B.map(b=>[b.position.x,b.position.y,b.position.z,b.quaternion.x,b.quaternion.y,b.quaternion.z,b.quaternion.w].map(v=>+v.toFixed(3)))); w.step(dt) }
fs.writeFileSync(出,JSON.stringify(F)); console.log(`${B.length} 样东西，${F.帧.length} 帧，${(fs.statSync(出).size/1024).toFixed(0)} KB`);
