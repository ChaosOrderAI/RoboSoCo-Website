// Camera previews and the timeline can start before WebGL is ready.
const trials = [0,80,-80,200,-200];
export const offset = i => trials[i%trials.length];

// Start the default preview while the document and stylesheet are in flight.
// Hand the very same decoder to the viewer so there is no second range request.
let warmed, initialized = false;
export function warmPreview() {
  if (initialized || warmed) return;
  warmed = document.createElement('video');
  warmed.muted = warmed.playsInline = true;
  warmed.preload = 'auto';
  warmed.src = new URL('media/head-0-small.mp4',import.meta.url);
}

export function vision(invalidate) {
  initialized = true;
  const root = document.querySelector('#eyes');
  const feeds = Array.from(root.querySelectorAll('.feed'),(feed,i) => {
    const button = feed.querySelector('.projection');
    button.onclick = () => {
      button.setAttribute('aria-checked',String(button.getAttribute('aria-checked')!=='true'));
      invalidate();
    };
    return {button,enlarge:feed.querySelector('.enlarge'),ctx:feed.querySelector('canvas').getContext('2d',{alpha:false})};
  });
  // One side-by-side frame keeps both heads on the same simulation step.
  // Eight seconds of 60 fps footage cover four simulation seconds.
  const video = warmed || document.createElement('video');
  warmed = null;
  video.playsInline = video.muted = video.loop = true;
  const stretch = 2, fps = 60;
  let trial, views, last, preview, running = false;
  // Paint the pair on video presentation, independently of 3D draw cost.
  function paint(seconds) {
    if (root.hidden || preview || video.readyState<2 || video.seeking) return;
    const frame = Math.min(4*stretch*fps-1,Math.floor(seconds*fps+.0001));
    if (frame === last) return;
    feeds.forEach(({ctx},i) => {
      const {width,height} = ctx.canvas;
      ctx.drawImage(video,i*width,0,width,height,0,0,width,height);
    });
    last = frame;
  }
  function present(now,metadata) {
    if (running) paint(metadata.mediaTime);
    video.requestVideoFrameCallback(present);
  }
  video.requestVideoFrameCallback?.(present);
  for (const event of ['loadedmetadata','loadeddata','seeked']) {
    video.addEventListener(event,invalidate);
  }
  function pause() {
    if (!video.paused) video.pause();
    running = false;
  }
  // Keep the original sensor frames available on devices that cannot
  // decode the wide H.264 stream or disallow muted playback.
  const key = offset => (offset<0?'early-':'') + Math.abs(offset);
  function usePreview() {
    if (preview || trial == null) return;
    pause();
    last = undefined;
    preview = new Image();
    preview.onload = invalidate;
    preview.src = new URL('media/eyes-'+key(trial)+'.jpg',import.meta.url);
    invalidate();
  }
  video.addEventListener('error',usePreview);
  function load(offset) {
    pause();
    trial = offset;
    views = last = preview = undefined;
    const file = 'media/head-' + key(offset);
    video.preload = "auto";
    const src = new URL(file+'-small.mp4',import.meta.url).href;
    if (video.src !== src) video.src = src;
    else if (video.error) usePreview();
    feeds.forEach(({enlarge},i) => {
      enlarge.dataset.src = new URL(file+(i ? '-t2' : '-k1')+'.mp4',import.meta.url);
    });
    fetch(new URL(file+'.json',import.meta.url)).then(r=>r.json()).then(data=>{
      if (trial !== offset) return;
      views = data;
      invalidate();
    }).catch(()=>{ /* Camera playback can continue without field overlays. */ });
  }
  // During playback the decoder owns the clock, including loop boundaries.
  // Seek only on explicit time changes, never once per animation frame.
  function sync(offset,time,rate) {
    if (trial !== offset) load(offset);
    if (preview || video.error || !video.readyState) return time;
    if (!rate && running) pause();
    if (!running) {
      const target = Math.min(time*stretch,video.duration-.001);
      if (Math.abs(video.currentTime-target)>.001) video.currentTime = target;
      if (!rate) return time;
      running = true;
      video.play().catch(error=>{
        if (error.name !== 'AbortError' && running && trial === offset) usePreview();
      });
    }
    if (video.playbackRate !== rate*stretch) video.playbackRate = rate*stretch;
    return Math.min(video.currentTime,video.duration-.001)/stretch;
  }
  function draw(time,show,fields) {
    const hidden = !show || (preview ? !preview.naturalWidth : last == null && video.readyState<2);
    if (root.hidden !== hidden) root.hidden = hidden;
    if (preview && !root.hidden) {
      const sample = Math.min(19,Math.floor(time*5));
      const frame = sample*stretch*fps/5;
      if (last !== frame) feeds.forEach(({ctx},i)=>{
        const n = sample*2+i;
        ctx.drawImage(preview,(n%4)*160,Math.floor(n/4)*120,160,120,0,0,ctx.canvas.width,ctx.canvas.height);
      });
      last = frame;
    } else if (!running || !video.requestVideoFrameCallback || last == null) {
      paint(time*stretch);
    }
    if (!fields) return;
    const snapshot = views?.[last];
    fields.forEach((field,i) => {
      const {button} = feeds[i];
      field.visible = !root.hidden && !!snapshot && button.getAttribute('aria-checked')==='true';
      if (!field.visible) return;
      const u = field.material.uniforms;
      u.eye.value.fromArray(snapshot[i]);
      u.axes.value.fromArray(snapshot[i],3).transpose();
    });
  }
  return {sync,draw,pause};
}
