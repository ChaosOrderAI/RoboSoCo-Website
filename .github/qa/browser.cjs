const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const origin='https://chaosorderai.github.io/RoboSoCo-Website/';
const types={html:'text/html',css:'text/css',js:'text/javascript',json:'application/json',
  svg:'image/svg+xml',jpg:'image/jpeg',png:'image/png',webp:'image/webp',woff2:'font/woff2',
  mp4:'video/mp4',webm:'video/webm',txt:'text/plain',bin:'application/octet-stream'};

// Serve the candidate under the actual base path, including HTTP video seeking.
function local(site,route,missingBase=false) {
  const request=route.request(), u=new URL(request.url());
  if(!u.href.startsWith(origin))return route.abort();
  const rel=decodeURIComponent(u.pathname.slice(new URL(origin).pathname.length))||'index.html';
  const file=path.resolve(site,rel);
  if(!file.startsWith(site+path.sep) || rel.split('/').some(x=>x.startsWith('.')) ||
     !fs.existsSync(file) || fs.realpathSync(file)!==file || !fs.statSync(file).isFile())
    return route.fulfill({status:404});
  const size=fs.statSync(file).size, range=request.headers().range;
  const headers={'Accept-Ranges':'bytes'};
  const contentType=types[path.extname(file).slice(1)]||'application/octet-stream';
  // A missing stadium now requires both the document payload and the
  // stand-alone recovery paths to fail. Keep blocking the recovery URLs.
  if (missingBase && rel==='index.html') {
    const html=fs.readFileSync(file,'utf8');
    const body=html.replace(/<script [^>]*id="opening-base"[^>]*>[^<]*<\/script>/,'');
    assert.notEqual(body.length,html.length,'Embedded stadium fixture not found');
    return route.fulfill({body,contentType,headers});
  }
  if(!range)return route.fulfill({path:file,contentType,headers});
  const m=/^bytes=(\d+)-(\d*)$/.exec(range);
  const start=m?Number(m[1]):-1, end=m?.[2]?Math.min(+m[2],size-1):size-1;
  if(start<0 || end<start)return route.fulfill({status:416});
  headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
  const fd=fs.openSync(file,'r'), body=Buffer.alloc(end-start+1);
  try {fs.readSync(fd,body,0,body.length,start)} finally {fs.closeSync(fd)}
  return route.fulfill({status:206,headers,contentType,body});
}
const screens={desktop:[1366,768,'zh'],phone:[390,844,'en'],wide:[1920,945,'en'],
  narrow:[320,640,'zh'],landscape:[844,390,'en'],tablet:[912,1368,'en']};
const failures={studio:/showcase_studio_light/,movie:/kits\.(webm|mp4)/,video:/kits\.mp4/,
  field:/scenery\.bin/,projection:/head-0\.json/,heads:/(eyes-0\.jpg|head-0-small)/,hdr:/head-0-k1/,webgl:null};
const plan=live=>live?['desktop','phone']:[...Object.keys(screens),...Object.keys(failures)];

async function run(site,out,live,record) {
  let pw;
  try {pw=require('playwright')} catch {pw=require('playwright-core')}
  const browser=await pw.chromium.launch({executablePath:process.env.PW_CHROME,headless:true,
    args:['--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  try {
    for(const name of plan(live)){
      const [width,height,lang]=screens[name]||screens.phone;
      const p=await browser.newPage({viewport:{width,height},hasTouch:width<1000,isMobile:width<900,deviceScaleFactor:1});
      p.setDefaultTimeout(live?26000:13000);
      const c={name,width,height,lang,images:[],errors:[],ok:false};
      const snap=async tag=>{
        const file=name+'-'+tag+'.png';
        await p.screenshot({path:path.join(out,file),scale:'css'});
        c.images.push(file);
      };
      let block=true;
      const blocked=new Set();
      p.on('pageerror',e=>c.errors.push(e.message));
      p.on('response',r=>{if(r.status()>=400)c.errors.push(r.status()+' '+r.url())});
      p.on('requestfailed',r=>{
        const reason=r.failure()?.errorText;
        if(reason!=='net::ERR_ABORTED' && !failures[name]?.test(r.url())) c.errors.push(reason+' '+r.url());
      });
      try {
        if(!live)await p.route('**/*',r=>{
          const url=r.request().url();
          if(block && failures[name]?.test(url)){
            blocked.add(new URL(url).pathname.split('/').pop());
            return r.abort();
          }
          return local(site,r,name==='field');
        });
        await p.addInitScript(broken=>{
          if(broken){
            const get=HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext=function(id,...a){return id.startsWith('webgl')?null:get.call(this,id,...a)};
          }
          const gl=WebGL2RenderingContext.prototype, fence=gl.fenceSync;
          window.submissions=0;
          gl.fenceSync=function(...args){window.submissions++;return fence.apply(this,args)};
        },name==='webgl');
        const hash=name==='studio'||name==='tablet'?'#studio':['video','movie'].includes(name)?'#kits':'';
        await p.goto(origin+'?lang='+lang+'&qa='+Date.now()+hash,{waitUntil:'domcontentloaded'});
        if(screens[name])await normal(p,c,snap);
        else await fault(p,name,snap,()=>{block=false});
        if (!live && name==='field') {
          for(const path of ['base-scenery.bin','scenery.bin']) {
            assert(blocked.has(path),'Untested fallback '+path);
          }
        }
        if (!live && name==='phone') await frozenCameras(p);
        assert.equal(c.errors.length,0,c.errors.join('\n'));
        c.ok=true;
      }catch(e){
        c.failure=String(e.stack||e);
        await snap('failure').catch(()=>{});
      }finally{
        await p.close();
        record(c);
        console.log(c.ok?'PASS':'FAIL',name,c.failure?.split('\n')[0]||'');
      }
    }
  }finally{await browser.close()}
}
module.exports={run,plan};

async function normal(p,c,snap) {
  const one=s=>p.locator(s).first();
  const click=s=>one(s).click();
  const wait=fn=>p.waitForFunction(fn);
  const fits=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal overflow');
  await wait(()=>document.querySelector('h1 img').naturalWidth>0);
  if(c.name==='tablet'){
    await p.evaluate(()=>scrollTo({top:document.body.scrollHeight,behavior:'instant'}));
    await wait(()=>document.querySelector('nav a[aria-current]')?.hash==='#studio');
    await snap('bottom');
    // Tap the visible fixed header directly. Locator.click can scroll the page first.
    const rect=await one('#language').boundingBox();
    await p.touchscreen.tap(rect.x+rect.width/2,rect.y+rect.height/2);
    await wait(()=>document.documentElement.lang==='zh-CN');
    await p.waitForTimeout(750);await fits();
    assert(await p.evaluate(()=>document.querySelector('nav a[aria-current]')?.hash==='#studio' &&
      Math.abs(scrollY+innerHeight-document.documentElement.scrollHeight)<=2),'Tablet lost Studio after language change');
    await snap('language');
    return;
  }
  await wait(()=>document.querySelector('.world.ready #stage canvas')&&!document.querySelector('#eyes').hidden);
  const bounds=await p.evaluate(()=>['.mast','#stage canvas','#stage'].map(s=>document.querySelector(s).getBoundingClientRect().top));
  c.bounds=bounds;
  assert(Math.abs(bounds[0]-bounds[1])<1,'Canvas clipped below the mast');
  assert.equal(await p.locator('#motion,#speed,#scrub,.hero-panel').count(),0);
  await fits();await snap('near');
  const start=await p.evaluate(()=>submissions);
  const box=await one('#stage').boundingBox();
  await p.mouse.move(box.width*.44,box.y+box.height*.43);
  await p.mouse.down();await p.mouse.move(box.width*.57,box.y+box.height*.49,{steps:8});await p.mouse.up();
  await p.waitForFunction(n=>submissions>n+2,start);
  await click('[data-mode=array]');
  await p.waitForTimeout(230);await snap('zoom-out');
  await p.waitForTimeout(750);await snap('far');
  assert.equal(await one('#world').getAttribute('data-view'),'array');
  await click('[data-mode=chase]');
  await p.waitForTimeout(265);await snap('zoom-in');
  await wait(()=>!document.querySelector('#eyes').hidden);
  if(!['desktop','phone'].includes(c.name))return;

  await click('.projection');
  assert.equal(await one('.projection').getAttribute('aria-checked'),'false');
  await click('.enlarge');
  for(const id of ['k1','t2']){
    if(id==='t2')await click('[data-camera=t2]');
    await p.waitForFunction(k=>{
      const v=document.querySelector('#cameraDialog video');
      return v.currentSrc.includes('-'+k+'.mp4') && v.readyState>=2 && v.videoWidth===1440 && !v.paused && v.playbackRate===1;
    },id);
  }
  await snap('hd');await p.keyboard.press('Escape');
  await click('.try');
  await wait(()=>document.querySelector('#touch video').currentTime>0.25);
  await p.waitForTimeout(1000);
  const state=()=>p.evaluate(()=>[submissions,document.querySelector('#touch video').currentTime]);
  const a=await state();await p.waitForTimeout(1200);const z=await state();
  c.offscreen=[a,z];
  assert(a[0]===z[0]&&a[1]!==z[1],'Check hidden WebGL and visible video');
  for(const id of ['touch','team','kits']){
    await one('#'+id+' video').evaluate(v=>v.scrollIntoView({behavior:'instant',block:'center'}));
    await p.waitForFunction(id=>{
      const v=document.querySelector('#'+id+' video');return v.readyState>=2&&!v.paused&&v.currentTime>0;
    },id);
    await snap(id);await fits();
  }
  const chapters=p.locator('.chapters button');
  assert.equal(await chapters.count(),5);
  for(const tab of (await chapters.all()).reverse()){
    const start=Number(await tab.getAttribute('data-start'));
    await tab.click();
    await p.waitForFunction(t=>{
      const v=document.querySelector('#kitFilm');
      return !v.paused && !v.seeking && v.currentTime>=t && v.currentTime<t+2 &&
        Number(document.querySelector('.chapters [aria-current]')?.dataset.start)===t;
    },start);
  }
  await one('#studio').evaluate(el=>el.scrollIntoView({behavior:'instant'}));
  await wait(()=>[...document.querySelectorAll('#film video')].every(v=>v.paused));
  if(c.width<700){
    await one('#menu').evaluate(el=>el.focus({preventScroll:true}));
    const y=await p.evaluate(()=>scrollY);
    await p.keyboard.press('Enter');
    for(const hash of ['#top','#film','#studio']){
      assert.equal(await p.evaluate(()=>document.activeElement.hash),hash);
      await p.keyboard.press('Tab');
    }
    await p.waitForTimeout(400);
    assert.equal(await p.evaluate(()=>scrollY),y);
  }
  for(const tab of await p.locator('#studio [data-view]').all()){
    await tab.click();
    await wait(()=>document.querySelector('#zoom[data-state=ready] img')?.naturalWidth>0);
    await fits();
  }
  await snap('studio');
  for(const [button,dialog] of [['#zoom','#lightbox'],['#fleetOpen','#fleet']]){
    await click(button);await one(dialog).waitFor();
    assert(await one(dialog).getAttribute('aria-labelledby')||await one(dialog).getAttribute('aria-label'));
    if(dialog==='#fleet')assert(!/半速|暂停后|half-speed|Pausing loads/.test(await one(dialog).textContent()));
    await snap(dialog.slice(1));await p.keyboard.press('Escape');
  }
  await click('#language');await fits();
  await p.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
  await p.waitForFunction(n=>submissions>n+2,z[0]);
  await snap('returned');
}

async function fault(p,fail,snap,unblock) {
  const s=sel=>p.locator(sel);
    if(fail==='studio'){
      await s('#zoom .retry').waitFor();await snap('blocked');
      unblock();await s('#zoom').click();await s('#zoom[data-state=ready]').waitFor();await s('#zoom').click();
      assert(await s('#lightbox').isVisible());
    }else if(fail==='movie'){
      await s('#kits .media-retry').waitFor();await snap('blocked');
      assert(await s('[data-scene=shot]').isDisabled());assert.equal(await s('.chapters [aria-current]').count(),0);
      unblock();await s('#kits .media-retry').click();await p.waitForFunction(()=>kitFilm.readyState>=2&&!kitFilm.paused);
      await s('[data-scene=shot]').click();await p.waitForFunction(()=>kitFilm.currentTime>=14)
    }else if(fail==='video'){
      await p.waitForFunction(()=>kitFilm.readyState>=2&&!kitFilm.paused);assert((await s('#kitFilm').evaluate(v=>v.currentSrc)).includes('webm'));
    }else if(fail==='field'||fail==='webgl'||fail==='heads'){
      await s(fail==='heads'?'.ready #eyes.missing':'.world.unavailable').waitFor({state:'attached'});
      await p.waitForTimeout(170);await snap('blocked');assert(await s('#eyes').isHidden());
      const gap=await p.evaluate(()=>world.getBoundingClientRect().bottom-document.querySelector('.backdrop').getBoundingClientRect().bottom);assert(gap<1);
      if(fail!=='heads'){assert(!await s('#stage').getAttribute('title'));assert(await s('#views').isHidden())}
      await s('.try').click();await p.waitForFunction(()=>!document.querySelector('#touch video').paused);
    }else if(fail==='projection'){
      await s('#eyes.no-projection').waitFor();assert(await s('.projection').first().isDisabled());await snap('blocked');
    }else{
      await s('.enlarge').first().click();await s('#cameraDialog [role=status]').waitFor();await snap('blocked');
      await s('[data-camera=t2]').click();await p.waitForFunction(()=>document.querySelector('#cameraDialog video').readyState>=2);assert(await s('#cameraDialog [role=status]').isHidden());
    }
  await snap('result');
}


// A late first animation callback used to leave both camera canvases on
// frame zero even though the reduced-motion replay was frozen at 1.42s.
async function frozenCameras(p) {
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.addInitScript(()=>{
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    const frames = window.previewFrames = {};
    CanvasRenderingContext2D.prototype.drawImage = function(source,...args) {
      const result = draw.call(this,source,...args);
      if (source instanceof HTMLVideoElement && this.canvas.closest('#eyes')) {
        frames[args[0]] = source.currentTime;
      }
      return result;
    };
    const raf = requestAnimationFrame;
    window.requestAnimationFrame = f=>raf(()=>setTimeout(()=>f(performance.now()),360));
  });
  await p.goto(origin+'?lang=zh&detail=full',{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>{
    const times = Object.values(window.previewFrames);
    return document.querySelector('.world.ready') && times.length===2 &&
      times.every(t=>Math.abs(t-1.42)<.008);
  });
}
