// Opt-in only. Nothing is persisted, transmitted or copied automatically.
const seconds = n => Number.isFinite(n) ? (n/1000).toFixed(2)+' s' : '—';
const ms = n => Number.isFinite(n) ? Math.round(n)+' ms' : '—';
const total = a => a.reduce((s,v)=>s+v,0);
const p95 = sorted => sorted[Math.ceil(sorted.length*.95)-1];
function stats(gaps) {
  const sorted = [...gaps].sort((a,b)=>a-b);
  return [(1000*gaps.length/total(gaps)).toFixed(1),
    ms(p95(sorted)),
    String(sorted.filter(t=>t>50).length),ms(sorted.at(-1))];
}

export function start(marks) {
  const stage = document.querySelector('#stage'), world = document.querySelector('#world');
  const nav = performance.getEntriesByType('navigation')[0];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const box = document.createElement('aside');
  box.id = 'device-test';
  box.lang = 'zh-CN';
  box.setAttribute('aria-label','RoboSoCo 性能测试');
  // Keep the probe out of layout and leave the pitch free for pointer input.
  box.style.cssText = 'position:fixed;top:max(8px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:50;width:min(414px,96vw);color:#131925;background:white;border:1px solid #ccd3e1;border-radius:14px;box-shadow:0 6px 26px #08173524;padding:12px 15px;font:14px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums;pointer-events:none';
  const status = document.createElement('div');
  status.style.cssText='font-size:16px;font-weight:650';
  status.setAttribute('role','status');
  const tip = document.createElement('div');
  tip.style.color='#334788';
  box.append(status,tip);
  document.body.append(box);
  const idle = [], drag = [], input = [];
  let idleTime = 0, dragTime = 0, firstInput;
  let gl, original, timer, startAt, pressed, lastMove, prev, done, lastX, active = false;
  const listeners = new AbortController();
  const on = (event,fn) => stage.addEventListener(event,fn,{passive:true,signal:listeners.signal});

  function finish(error) {
    if (done) return;
    done = true;
    listeners.abort();
    clearInterval(timer);
    if (gl && original) gl.fenceSync = original;
    box.style.cssText += ';pointer-events:auto;max-height:94svh;overflow:auto;overscroll-behavior:contain';
    status.textContent = 'RoboSoCo · '+(error?'测试中断':'测试完成');
    const canvas = stage.querySelector('canvas');
    tip.textContent = error || innerWidth+' × '+innerHeight+'　画布 '+canvas.width+' × '+canvas.height;
    const lines = [status.textContent,tip.textContent];
    function row(values,heading=false) {
      const el=document.createElement('div');
      el.style.cssText='display:grid;grid-template-columns:1.2fr 1fr 1fr 1fr 1.1fr;font-size:clamp(11px,3.3vw,14px);padding:5px 0;border-bottom:1px solid #e6e9ef';
      if (heading) el.style.color='#53627b';
      for (const value of values) {
        const cell = document.createElement('span');
        cell.textContent=value;
        el.append(cell);
      }
      box.append(el);
      lines.push(values.join('  '));
    }
    row(['首字节','首绘','封面加载','3D 就绪','相机'],true);
    row([nav?.responseStart,performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
      marks.cover,marks.ready,marks.eyes].map(seconds));
    if (!error) {
      row(['3D 提交','FPS','P95','>50ms','最长'],true);
      row(['播放',...stats(idle)]);
      row(['拖动',...stats(drag)]);
    }
    const files = performance.getEntriesByType('resource').filter(r=>
      r.name.startsWith(location.origin+'/') && !r.name.includes('device-test.js') &&
      r.startTime <= (marks.ready ?? performance.now()));
    const slow = files.filter(r=>r.responseEnd <= marks.ready && /\.(js|bin|json)(\?|$)/.test(r.name) &&
      !/\/(high[.]bin|head-.*[.]json)/.test(r.name)).sort((a,b)=>b.responseEnd-a.responseEnd)[0];
    const detail = document.createElement('p');
    detail.style.cssText='margin:10px 0;font-size:12px;color:#53627b;overflow-wrap:anywhere';
    detail.textContent = (marks.titlePaint ? '标题显示 '+seconds(marks.titlePaint)+'。' : '')+
      // Element Timing can report alt text after an image fails. Require a loaded bitmap.
      (marks.cover && marks.coverPaint && document.querySelector('.backdrop img')?.naturalWidth ? '球场封面显示 '+seconds(marks.coverPaint)+'。' : '')+
      (input.length ? '拖动事件至提交 P95 '+ms(p95(input.sort((a,b)=>a-b)))+'。' : '')+
      (slow ? '场景依赖最后收到 '+slow.name.split('/').at(-1).split('?')[0]+' · '+seconds(slow.responseEnd)+'。' : '')+
      (error?'':'P95 和最长为帧间隔，>50ms 为次数。')+'仅本机显示，请截图或复制结果。';
    lines.push(detail.textContent);
    box.append(detail);
    const bar=document.createElement('div');
    bar.style.cssText='display:flex;gap:8px';
    const button = (label,fn) => {
      const b = document.createElement('button');
      b.textContent=label;
      b.style.cssText='flex:1;min-height:44px;background:#eff3ff;color:#163dcc;border-radius:9px;font-size:14px;font-weight:600';
      b.onclick=fn;
      bar.append(b);
      return b;
    };
    const copy = button('复制结果',async()=>{
      try {await navigator.clipboard.writeText(lines.join('\n'));copy.textContent='已复制'}
      catch {copy.textContent='请截图'}
    });
    button('刷新重测',()=>{
      // Start the same near-view trial even after scrolling or changing views.
      const url = new URL(location.href);
      url.search = '?perf=1&lang='+(document.documentElement.lang==='en'?'en':'zh');
      url.hash = '';
      history.scrollRestoration = 'manual';
      history.replaceState(null,'',url);
      window.scrollTo({top:0,behavior:'instant'});
      location.reload();
    });
    button('关闭',()=>box.remove());
    box.append(bar);
  }

  // One fence follows each actual pitch render. Do not count skipped rAFs.
  // Bind only the pitch context in this test, and restore it on completion.
  function sample(t) {
    if (t < startAt || done) return;
    if (!active) {
      if (prev != null) {idle.push(t-prev);idleTime+=t-prev}
      prev=t;
      if (idleTime>=4000) {
        prev=undefined;
        pressed=undefined;
        active=true;
        update();
      }
    } else if (active && pressed != null && lastMove != null) {
      // Ignore holds between swipes. Keep slow frames that span active movement.
      if (prev != null && lastMove>=prev-150) {drag.push(t-prev);dragTime+=t-prev}
      if (firstInput != null) {
        input.push(t-firstInput);
        firstInput=undefined;
      }
      prev=t;
      if (dragTime>=4000) finish();
    }
  }
  on('pointerdown',e=>{
    if (!e.isPrimary || e.button!==0) return;
    if (!active) {idle.length=0;idleTime=0;startAt=performance.now()+500}
    pressed=e.pointerId;
    lastX=e.clientX;
    prev=lastMove=firstInput=undefined;
  });
  on('pointermove',e=>{
    if (e.pointerId!==pressed || e.clientX===lastX) return;
    lastX=e.clientX;
    lastMove=performance.now();
    // Use the first pending sample, not just the most recent coalesced move.
    if (e.timeStamp>0 && e.timeStamp<=lastMove) firstInput ??= e.timeStamp;
  });
  const end=e=>{
    if (e.pointerId!==pressed) return;
    pressed=prev=lastMove=firstInput=undefined;
    if (!active) startAt=performance.now()+500;
  };
  for (const event of ['pointerup','pointercancel','lostpointercapture']) on(event,end);

  function update() {
    if (done) return;
    if (marks.interrupted || document.hidden || scrollY>10 || world.dataset.view==='array' ||
        document.querySelector('dialog[open]')) return finish('请保留首屏近景并刷新重测。');
    if (world.classList.contains('unavailable')) return finish('3D 场景加载失败，请截图。');
    if (reduced.matches) return finish('系统已开启减少动态效果，无法测量连续播放。');
    if (!marks.ready) {
      status.textContent='正在加载球场 · '+seconds(performance.now());
      tip.textContent='等待 3D 就绪，请留在此页。';
      if (performance.now()>60000) finish('等待 3D 超过 60 秒，请截图。');
      return;
    }
    if (!gl) {
      gl=stage.querySelector('canvas')?.getContext('webgl2');
      if (!gl?.fenceSync) return finish('无法读取 3D 帧，请截图。');
      original=gl.fenceSync;
      startAt=performance.now()+1200;
      gl.fenceSync=function(...args){
        const fence=original.apply(this,args);
        if (active || pressed==null) sample(performance.now());
        return fence;
      };
    }
    if (performance.now()-marks.ready>120000) return finish('等待操作超时，请刷新重测。');
    const remaining=Math.ceil((4000-(active?dragTime:idleTime))/1000);
    const label=active?'在球场上左右拖动 · 还需 '+remaining+' 秒':'自动测播放 · 请勿触碰 · '+remaining+' 秒';
    if (status.textContent!==label) {
      status.textContent=label;
      tip.textContent=active?'按住球场横向来回滑动，可分几次完成。':'3D 就绪 '+seconds(marks.ready)+'，稍后按提示拖动。';
    }
  }
  timer=setInterval(update,200);
  update();
}
