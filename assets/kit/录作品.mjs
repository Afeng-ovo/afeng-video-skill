// 录作品：node 录作品.mjs 任务.json 作品源文件夹   虚拟时钟逐帧截网页作品，不掉帧
// 任务是一个列表，每项 {page,w,h,dsf,wait,before:[{key|down|up|click|move|wheel|drag|sleep|eval|shot}],warm,frames,fps,each,vf,out}。wait、sleep 是秒；warm 是先空跑几步；each 是每帧跑一次的代码，里面有 i、n
import fs from 'fs'; import http from 'http'; import path from 'path'; import {spawn,spawnSync} from 'child_process'; import {fileURLToPath} from 'url';
import {puppeteer,CHROME,FF,显卡,PY} from './环境.mjs';
// 和出视频排同一个队，看住内存。为什么见 排队.py
if(process.platform==='darwin'&&!process.env.KIT_IN_QUEUE) process.exit(spawnSync(PY,[path.join(path.dirname(fileURLToPath(import.meta.url)),'排队.py'),process.execPath,...process.argv.slice(1)],{stdio:'inherit',env:{...process.env,KIT_FOLLOW_PARENT:'1'}}).status??1);
const ROOT=path.resolve(process.argv[3]||'作品源');
const J=JSON.parse(fs.readFileSync(process.argv[2]));
const MIME={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.jpg':'image/jpeg','.png':'image/png','.json':'application/json','.wasm':'application/wasm','.glb':'model/gltf-binary','.svg':'image/svg+xml','.hdr':'application/octet-stream'};
const srv=http.createServer((q,r)=>{let p=path.join(ROOT,decodeURIComponent(q.url.split('?')[0])); if(p.endsWith('/'))p+='index.html'; fs.readFile(p,(e,b)=>{ if(e){r.writeHead(404);r.end();return} r.writeHead(200,{'content-type':MIME[path.extname(p)]||'application/octet-stream'}); r.end(b)})});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:CHROME,headless:'new',args:['--enable-unsafe-webgpu','--enable-gpu',...显卡,'--ignore-gpu-blocklist','--hide-scrollbars','--mute-audio','--autoplay-policy=no-user-gesture-required','--force-color-profile=srgb'],protocolTimeout:180000});
try{
for(const T of [].concat(J)){
 const pg=await b.newPage(); await pg.setViewport({width:T.w||1920,height:T.h||1080,deviceScaleFactor:T.dsf||1});
 const errs=[]; pg.on('pageerror',e=>errs.push(String(e).slice(0,200))); pg.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,200))});
 await pg.evaluateOnNewDocument(()=>{ const R=window.requestAnimationFrame.bind(window),P=performance.now.bind(performance),D=Date.now.bind(Date); let on=false,base=0,v=0,q=new Map(),id=1,d0=D();
  performance.now=()=>on?base+v:P(); Date.now=()=>on?d0+base+v:D();
  window.requestAnimationFrame=f=>{ if(!on) return R(t=>f(t)); q.set(++id,f); return id+1e6 };
  const C=window.cancelAnimationFrame.bind(window); window.cancelAnimationFrame=i=>{ if(i>1e6) q.delete(i-1e6); else C(i) };
  window.__freeze=()=>{ base=P(); v=0; on=true };
  window.__step=dt=>new Promise(res=>R(()=>{ v+=dt; const L=[...q.values()]; q.clear(); for(const f of L) try{f(base+v)}catch(e){console.error(e.message)} R(()=>R(res)) })) });
 await pg.goto(`http://127.0.0.1:${port}/${T.page}`,{waitUntil:'load',timeout:120000});
 await new Promise(r=>setTimeout(r,(T.wait??6)*1000));
 if(T.css) await pg.addStyleTag({content:T.css});
 const act=async a=>{ if(a.eval) {const v=await pg.evaluate(a.eval); if(a.log) console.log('eval',JSON.stringify(v))} if(a.key) await pg.keyboard.press(a.key); if(a.down) await pg.keyboard.down(a.down); if(a.up) await pg.keyboard.up(a.up);
   if(a.click) await pg.mouse.click(...a.click); if(a.move) await pg.mouse.move(...a.move); if(a.wheel) {await pg.mouse.move(a.wheel[0],a.wheel[1]); for(let i=0;i<(a.n||1);i++) await pg.mouse.wheel({deltaY:a.wheel[2]});}
   if(a.drag){const [x,y,X,Y]=a.drag; await pg.mouse.move(x,y); await pg.mouse.down({button:a.button||'left'}); for(let i=1;i<=10;i++) await pg.mouse.move(x+(X-x)*i/10,y+(Y-y)*i/10); await pg.mouse.up({button:a.button||'left'});}
   if(a.sleep) await new Promise(r=>setTimeout(r,a.sleep*1000)); if(a.shot) await pg.screenshot({path:a.shot,type:a.shot.endsWith('png')?'png':'jpeg',...(a.shot.endsWith('png')?{}:{quality:88})}); };
 for(const a of T.before||[]) await act(a);
 if(T.frames){ await pg.evaluate(()=>window.__freeze()); const fps=T.fps||30, sub=T.sub||1;
  for(let i=0;i<(T.warm||0);i++) await pg.evaluate(d=>window.__step(d),1000/60);
  const ff=spawn(FF,['-y','-v','error','-f','image2pipe','-framerate',String(fps),'-c:v','png','-i','-',...(T.vf?['-vf',T.vf]:[]),'-c:v','libx264','-crf','8','-preset','veryfast','-pix_fmt','yuv444p',T.out],{stdio:['pipe','inherit','inherit']});
  const t0=Date.now(), rate=T.rate?new Function('i','return '+T.rate):null;
  for(let i=0;i<T.frames;i++){ for(const a of T.at||[]) if(a.f===i) await act(a); if(T.each) await pg.evaluate(new Function('i','n',T.each),i,T.frames);
   for(let k=0;k<sub;k++) await pg.evaluate(d=>window.__step(d),1000/fps/sub*(rate?rate(i):1)); const s=await pg.screenshot({type:'png',optimizeForSpeed:true}); if(!ff.stdin.write(s)) await new Promise(r=>ff.stdin.once('drain',r)); }
  ff.stdin.end(); await new Promise(r=>ff.on('close',r)); console.log(T.out,T.frames,'帧',((Date.now()-t0)/T.frames).toFixed(0)+'ms/帧'); }
 if(errs.length) console.log(T.page,'报错',[...new Set(errs)].slice(0,4)); await pg.close();
}} finally{ await Promise.race([b.close(),new Promise(r=>setTimeout(r,4000))]); b.process()?.kill('SIGKILL'); srv.close(); process.exit(0) }
