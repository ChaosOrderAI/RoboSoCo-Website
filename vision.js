import * as T from './lib/three.module.min.js';

function footprint(color) {
  const material = new T.ShaderMaterial({
    uniforms: {
      eye: {value:new T.Vector3()}, axes: {value:new T.Matrix3()},
      tint: {value:new T.Color(color)}, halfY:{value:Math.tan(58*Math.PI/360)}
    },
    transparent:true, depthWrite:false, side:T.DoubleSide,
    vertexShader:`
      varying vec3 p;
      void main() {
        p = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader:`
      uniform vec3 eye, tint;
      uniform mat3 axes;
      uniform float halfY;
      varying vec3 p;
      void main() {
        vec3 ray = (p - eye) * axes;
        if(ray.z >= 0.) discard;
        vec2 side = abs(ray.xy) / (-ray.z * halfY * vec2(4./3.,1.));
        float edge = 1. - max(side.x,side.y);
        float aa = max(fwidth(edge),.001);
        if(edge < -aa) discard;
        float line = 1.-smoothstep(.0,1.6*aa,abs(edge));
        float fade = 1.-smoothstep(1.,6.,-ray.z);
        gl_FragColor = vec4(tint,(.06 + .13*fade + .63*line)*smoothstep(-aa,aa,edge));
        #include <colorspace_fragment>
      }`
  });
  const field = new T.Mesh(new T.PlaneGeometry(11,8),material);
  field.position.z = .009;
  field.visible = false;
  field.renderOrder = 2;
  return field;
}

export function vision(group, invalidate) {
  const root = document.querySelector('#eyes');
  const feeds = Array.from(root.querySelectorAll('.feed'),(feed,i) => {
    const button = feed.querySelector('.projection');
    const field = footprint(i ? 0xffae24 : 0x338bff);
    group.add(field);
    button.onclick = () => {
      button.setAttribute('aria-checked',String(button.getAttribute('aria-checked')!=='true'));
      invalidate();
    };
    return {button,field,enlarge:feed.querySelector('.enlarge'),ctx:feed.querySelector('canvas').getContext('2d',{alpha:false})};
  });
  // One side-by-side frame keeps both heads on the same simulation step.
  // Eight seconds of 60 fps footage cover four simulation seconds.
  const video = document.createElement('video');
  video.playsInline = video.muted = video.loop = true;
  const stretch = 2, fps = 60;
  let trial, views, last, preview, running = false;
  // Paint the pair on video presentation, independently of 3D draw cost.
  function paint(seconds) {
    if (root.hidden || !views || preview || video.readyState<2 || video.seeking) return;
    const frame = Math.min(views.length-1,Math.floor(seconds*fps+.0001));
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
    video.src = new URL(file+'-small.mp4',import.meta.url);
    feeds.forEach(({enlarge},i) => {
      enlarge.dataset.src = new URL(file+(i ? '-t2' : '-k1')+'.mp4',import.meta.url);
    });
    fetch(new URL(file+'.json',import.meta.url)).then(r=>r.json()).then(data=>{
      if (trial !== offset) return;
      views = data;
      invalidate();
    }).catch(()=>{ if (trial === offset) pause(); });
  }
  // During playback the decoder owns the clock, including loop boundaries.
  // Seek only on explicit time changes, never once per animation frame.
  function sync(offset,time,rate) {
    if (trial !== offset) load(offset);
    if (!views || preview || video.error || !video.readyState) return time;
    if (!rate) pause();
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
  function draw(time,show) {
    root.hidden = !show || !views || (preview ? !preview.naturalWidth : last == null && video.readyState<2);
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
    const snapshot = views?.[last];
    feeds.forEach(({button,field},i) => {
      field.visible = !root.hidden && !!snapshot && button.getAttribute('aria-checked')==='true';
      if (!field.visible) return;
      const u = field.material.uniforms;
      u.eye.value.fromArray(snapshot[i]);
      u.axes.value.fromArray(snapshot[i],3).transpose();
    });
  }
  return {sync,draw,pause};
}
