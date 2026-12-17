// Camera previews and the timeline can start before WebGL is ready.
const trials = [0,80,-80,200,-200];
export const offset = i => trials[i%trials.length];

export function vision(invalidate, canShow) {
  const root = document.querySelector('#eyes');
  const feeds = Array.from(root.querySelectorAll('.feed'),(feed,i) => {
    const button = feed.querySelector('.projection');
    button.onclick = () => {
      button.setAttribute('aria-checked',String(button.getAttribute('aria-checked')!=='true'));
      feeds[i].enabled = button.getAttribute('aria-checked')==='true';
      invalidate();
    };
    return {button,enabled:true,enlarge:feed.querySelector('.enlarge'),ctx:feed.querySelector('canvas').getContext('2d',{alpha:false})};
  });
  // One side-by-side frame keeps both heads on the same simulation step.
  // Camera transforms are recorded at 120 Hz, previews at 60 Hz.
  const video = window.roboSoCoPreview || document.createElement('video');
  delete window.roboSoCoPreview;
  video.playsInline = video.muted = video.loop = true;
  const fps = 60;
  let trial, views, last, preview, running = false;
  // Paint the pair on video presentation, independently of 3D draw cost.
  function paint(seconds) {
    if (root.hidden || preview || video.readyState<2 || video.seeking) return;
    const frame = Math.min(4*fps-1,Math.floor(seconds*fps+.0001));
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
  // A full WebGL queue can skip the draw that would reveal the feeds.
  // Copy the first decoded pair directly, leaving ongoing presentation
  // and reduced-motion seeking on their original clocks.
  function firstPair() {
    if (trial == null || last != null || preview || video.error || video.seeking ||
        video.readyState < 2 || !canShow(trial)) return;
    draw(video.currentTime, true);
  }
  video.addEventListener('loadeddata', firstPair);
  video.addEventListener('seeked', firstPair);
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
    if (window.roboSoCoPerf) window.roboSoCoPerf.previewFallback = true;
    pause();
    last = undefined;
    preview = new Image();
    preview.onload = invalidate;
    preview.onerror = () => {
      if (preview?.complete && !preview.naturalWidth) {
        root.classList.add('missing');
        invalidate();
      }
    };
    preview.src = new URL('media/eyes-'+key(trial)+'.jpg',import.meta.url);
    invalidate();
  }
  video.addEventListener('error',usePreview);
  function load(offset) {
    pause();
    trial = offset;
    root.classList.remove('missing','no-projection');
    for (const feed of feeds) {
      feed.button.disabled = true;
      feed.button.setAttribute('aria-checked','false');
    }
    views = last = preview = undefined;
    const file = 'media/head-' + key(offset);
    video.preload = "auto";
    const src = new URL(file+'-small.mp4?v=2',import.meta.url).href;
    const probe = window.roboSoCoPerf;
    if (probe && probe.previewStart == null) {
      probe.previewStart = performance.now();
      video.addEventListener('loadeddata',()=>{probe.previewDecoded = performance.now();},{once:true});
    }
    if (video.src !== src) video.src = src;
    else if (video.error) usePreview();
    else firstPair();
    feeds.forEach(({enlarge},i) => {
      enlarge.dataset.src = new URL(file+(i ? '-t2' : '-k1')+'.mp4?v=2',import.meta.url);
    });
    fetch(new URL(file+'.json',import.meta.url)).then(r=>{
      if (!r.ok) throw new Error('Camera transforms unavailable');
      return r.json();
    }).then(data=>{
      if (trial !== offset) return;
      if (!Array.isArray(data) || data.length !== 480) throw new Error('Incomplete camera transforms');
      views = data;
      for (const feed of feeds) {
        feed.button.disabled = false;
        feed.button.setAttribute('aria-checked',String(feed.enabled));
      }
      invalidate();
    }).catch(()=>{
      if (trial === offset) root.classList.add('no-projection');
    });
  }
  // The 3D clock stays independent of the media thread. Only resync a
  // genuinely stalled decoder, measuring drift across the loop boundary.
  let lastSeek = -Infinity;
  function sync(offset,time,playing) {
    if (trial !== offset) load(offset);
    if (preview || video.error || !video.readyState || video.seeking) return;
    if (!playing && running) pause();
    const diff = Math.abs(video.currentTime-time);
    const drift = Math.min(diff,Math.abs(4-diff));
    const now = performance.now();
    if ((!running && drift > .008) || (drift > .15 && now-lastSeek > 1000 && video.readyState >= 3)) {
      video.currentTime = time;
      lastSeek = now;
    }
    if (!playing || running) return;
    running = true;
    video.play().catch(error=>{
      if (error.name !== 'AbortError' && running && trial === offset) usePreview();
    });
  }
  function draw(time,show,fields) {
    const hidden = !show || (preview ? !preview.complete || !preview.naturalWidth : last == null && (video.readyState<2 || video.seeking));
    if (root.hidden !== hidden) root.hidden = hidden;
    if (preview && !root.hidden) {
      const sample = Math.min(19,Math.floor(time*5));
      const frame = sample*fps/5;
      if (last !== frame) feeds.forEach(({ctx},i)=>{
        const n = sample*2+i;
        ctx.drawImage(preview,(n%4)*160,Math.floor(n/4)*120,160,120,0,0,ctx.canvas.width,ctx.canvas.height);
      });
      last = frame;
    } else if (!running || !video.requestVideoFrameCallback || last == null) {
      // A renderer can draw before the initial seek. Cache the frame we
      // actually copied so seeked can replace it at the requested pose.
      paint(video.currentTime);
    }
    if (!fields) return;
    const snapshot = views?.[last*2];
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
