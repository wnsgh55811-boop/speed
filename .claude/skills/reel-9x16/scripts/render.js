// usage:
//   node render.js <workdir> <page.html> <timeline.json> <W> <H> test "1,4.5,10"   -> <workdir>/test/t_<t>.jpg
//   node render.js <workdir> <page.html> <timeline.json> <W> <H> full               -> <workdir>/frames/%05d.jpg (30fps)
//   node render.js <workdir> <page.html> <timeline.json> <W> <H> safe     -> 9:16 only: list anything under Instagram's buttons
//   node render.js <workdir> <page.html> <timeline.json> <W> <H> range ranges.json  -> re-render [[t0,t1],...] only
// Then: ffmpeg -framerate 30 -i frames/%05d.jpg -i in/voice.* -c:v libx264 -preset medium -crf 18|20 \
//         -pix_fmt yuv420p -c:a aac -b:a 192k -shortest -movflags +faststart out.mp4
const {chromium}=require('playwright'); const fs=require('fs'); const path=require('path');
const [dir,html,tlf,W,H,mode,arg]=process.argv.slice(2);
(async()=>{
  const b=await chromium.launch(); const p=await b.newPage({viewport:{width:+W,height:+H}});
  await p.goto('file://'+path.resolve(dir,html));
  const TL=JSON.parse(fs.readFileSync(path.resolve(dir,tlf),'utf8'));
  await p.evaluate(tl=>{window.TL=tl},TL);
  await p.evaluate(async()=>{for(const f of ['500 10px GA1','700 10px GA1','900 10px GA1','10px Pen','10px Emo'])
    await document.fonts.load(f,'가😊').catch(()=>{});await document.fonts.ready});
  if(mode==='safe'){ // forbidden areas in 1080x1920 px: top bar, right button column (+ mirrored left), caption, cropped edges
    const T=new Set([0.05]); for(const c of TL.chunks) T.add(c.s+.02);
    for(const s of TL.scenes){T.add(s.start+.02); for(const e of (s.ev||[])) if(typeof e[0]==='number') T.add(e[0]+.02);}
    let bad=0; const ts=[...T].sort((a,b)=>a-b);
    for(const t of ts){ const r=await p.evaluate(async t=>{window.renderAt(t); await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));
        const out=[]; for(const e of document.querySelectorAll('#title div,#sub span,.el .say:not(.none),.el svg,.el img,.el .cap,.el .card,.el .bub,.el .pill,.el .brand')){
          const g=document.createRange(); g.selectNodeContents(e); const txt=e.matches('#title div,.cap,.brand'); const b=(txt?g:e).getBoundingClientRect(); if(!b.width) continue;
          const z=[]; if(b.top<270)z.push('top'); if(b.bottom>1640)z.push('bottom'); if(b.left<60||b.right>1020)z.push('edge'); if(b.bottom>885&&(b.right>914||b.left<166))z.push('buttons');
          if(z.length) out.push(`${z} [${Math.round(b.left)},${Math.round(b.top)} - ${Math.round(b.right)},${Math.round(b.bottom)}] ${(e.innerText||e.tagName).slice(0,30)}`);}
        const s=document.querySelector('#sub span'),k=[...document.querySelectorAll('.el .say:not(.none),.el svg,.el img,.el .card,.el .bub')]; if(s&&k.length&&Math.max(...k.map(x=>x.getBoundingClientRect().bottom))>s.getBoundingClientRect().top) out.push('image overlaps subtitle');
        const q=document.querySelector('#title .t2'),c=[...document.querySelectorAll('.el .cap,.el .say:not(.none),.el img')]; if(q&&c.length&&Math.min(...c.map(x=>x.getBoundingClientRect().top))<q.getBoundingClientRect().bottom) out.push('title overlaps image');
        return out;},t); for(const x of r){bad++;console.log(t.toFixed(2),x);} }
    console.log(bad?`SAFE ZONE: ${bad} problem(s)`:`SAFE ZONE OK (${ts.length} moments)`); await b.close(); return; }
  const shot=async(t,file)=>{
    await p.evaluate(async t=>{renderAt(t);await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})))},t);
    await p.screenshot({path:file,type:'jpeg',quality:93});
  };
  if(mode==='test'){ fs.mkdirSync(path.join(dir,'test'),{recursive:true});
    for(const t of arg.split(',').map(Number)) await shot(t,path.join(dir,'test',`t_${t}.jpg`)); }
  else { fs.mkdirSync(path.join(dir,'frames'),{recursive:true});
    const frames=[];
    if(mode==='range'){ for(const [a,z] of JSON.parse(fs.readFileSync(arg,'utf8'))) for(let i=Math.floor(a*30);i<=Math.ceil(z*30);i++) frames.push(i); }
    else { const n=Math.ceil(TL.dur*30); for(let i=0;i<n;i++) frames.push(i); }
    for(const [k,i] of frames.entries()){ await shot(i/30,path.join(dir,'frames',String(i).padStart(5,'0')+'.jpg'));
      if(k%300===0) console.log(k,'/',frames.length); } }
  await b.close();
})();
