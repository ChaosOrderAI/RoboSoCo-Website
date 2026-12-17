import {openingBytes} from './opening.js';
import * as T from './lib/three.module.min.js';
import {offset} from './vision.js?v=7';
import {unpack,addTracks} from './kickoff.mjs';
import {loadPlayers} from './players.js?v=6';
import {loadScenery} from './scenery.js?v=2';

const clamp = T.MathUtils.clamp, mix = T.MathUtils.lerp;
const WIDTH = 11.04, HEIGHT = 8.12;
const V = T.Vector3;

// Filter only the spectator target. Preserve every recorded contact and
// pose. A cosine window over the circular track pans back through the cut
// instead of snapping across the field when the four-second trial restarts.
function trackingPath(frames) {
  const radius = 19;
  return Array.from({length:100},(_,i)=>{
    const target = new V();
    let weight = 0;
    for (let k=-radius;k<=radius;k++) {
      const [ax,ay,bx,by,x,y] = frames[(i+k+100)%100];
      const w = 1+Math.cos(Math.PI*k/radius);
      target.x += w*(x*.44+(ax+bx)*.28);
      target.y += w*(y*.44+(ay+by)*.28);
      weight += w;
    }
    return target.multiplyScalar(1/weight);
  });
}
const flat = map => new T.MeshBasicMaterial({map});
function texture(w,h,draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d'),w,h);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
function place(group, geometry, material, x=0, y=0, z=0) {
  const mesh = new T.Mesh(geometry,material);
  mesh.position.set(x,y,z);
  group.add(mesh);
  return mesh;
}

function footprint(color) {
  const material = new T.ShaderMaterial({
    uniforms: {
      eye: {value:new T.Vector3()}, axes: {value:new T.Matrix3()},
      tint: {value:new T.Color(color)}, halfY:{value:Math.tan(58*Math.PI/360)}
    },
    transparent:true, depthWrite:false, side:T.FrontSide,
    vertexShader:`
      uniform vec3 eye;
      uniform mat3 axes;
      varying vec3 ray;
      void main() {
        // Affine in the pitch coordinates. Perspective interpolation gives
        // the same ray without repeating the transform for every fragment.
        ray = (position - eye) * axes;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader:`
      uniform vec3 tint;
      uniform float halfY;
      varying vec3 ray;
      void main() {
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

// Optional local diagnostic. Count submitted 3D frames, excluding animation
// callbacks that only present a video frame or wait for the graphics queue.
function frameMeter(note) {
  let start, count = 0;
  return now => {
    if (now == null) {
      start = undefined;
      count = 0;
      delete note.dataset.fps;
    } else if (start == null) {
      start = now;
    } else {
      count++;
      if (now - start < 1000) return;
      note.dataset.fps = (1000*count/(now-start)).toFixed(1);
      start = now;
      count = 0;
    }
  };
}

export async function stadium(stage, invalidate, enter, fallback, cameras, fullReplay) {
  const renderer = new T.WebGLRenderer({antialias:true,alpha:true});
  // Create the context while the preloaded scene and motion streams arrive.
  // Keep the cover intact until both are ready to render.
  const canvas = renderer.domElement;
  async function motion(file) {
    const response = await fetch(new URL(file,import.meta.url));
    if (!response.ok) throw new Error('Missing kickoff data');
    return response.arrayBuffer();
  }
  const completeMotion = () => motion('./kickoff.bin?v=1').then(unpack);
  const poses = fullReplay ? completeMotion() : openingBytes('opening-motion', () => motion('./near-kickoff.bin')).then(unpack).catch(() => {
    fullReplay = true;
    return completeMotion();
  });
  const [{createPair,records,raw},{pitch,football,poseBall}] = await Promise.all([
    poses.then(async ({raw,gridData,records}) => {
      return {createPair:await loadPlayers(raw,gridData),records,raw};
    }),
    loadScenery()
  ]).catch(error => {
    renderer.dispose();
    throw error;
  });
  if (renderer.getContext().isContextLost()) throw new Error('WebGL unavailable');
  canvas.addEventListener('webglcontextlost', fallback);
  stage.prepend(canvas);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(23,1,.1,450);
  camera.up.set(0,0,1);
  const hemi = new T.HemisphereLight(0xf5f8ff,0xb9c2d6,2.1);
  hemi.position.set(0,0,1);
  const sun = new T.DirectionalLight(0xfffbf6,2.15);
  sun.position.set(4,-5,8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024,1024);
  sun.shadow.bias = -.0002;
  sun.shadow.normalBias = .003;
  Object.assign(sun.shadow.camera,{left:-7,right:7,bottom:-7,top:7,near:.1,far:22});
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun,hemi,sun.target);
  // The only presentation geometry is a soft shadow beneath the stadium.
  const shade = flat(texture(512,400,ctx => {
    ctx.filter = 'blur(16px)';
    ctx.fillStyle = '#0f1f36';
    ctx.fillRect(51,54,410,292);
  }));
  shade.transparent = true;
  shade.opacity = .24;
  shade.depthWrite = false;
  place(pitch,new T.PlaneGeometry(13.8,11.15),shade,0,.1,-.10);
  const high = createPair(), one = new T.Group(), many = new T.Group();
  one.add(pitch,high,football);
  scene.add(one,many);
  const fields = [footprint(0x338bff),footprint(0xffae24)];
  one.add(...fields);

  const dx = 11.75, dy = 8.75;
  const shift = i => (i*1.31)%4;
  const localTime = (i,t) => (t+shift(i))%4;
  const arrayTime = (i,t) => (t+4-shift(i))%4;
  const cells = Array.from({length:32},() => new V());
  const matrix = new T.Matrix4();
  const models = [], balls = [];
  let columns;
  function arrange(count) {
    if (columns === count) return;
    columns = count;
    cells.forEach((v,i) => {
      v.set((i%columns-(columns-1)/2)*dx, ((32/columns-1)/2-Math.floor(i/columns))*dy,0);
      models[i]?.position.copy(v);
    });
    for (const mesh of many.children) {
      if (!mesh.isInstancedMesh) continue;
      cells.forEach((v,i)=>mesh.setMatrixAt(i,matrix.makeTranslation(v).multiply(mesh.userData.local)));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }
  // Batch repeated scenery. Only allocate the lower-detail teams on demand.
  function buildArray() {
    if (models.length) return;
    for (const part of pitch.children) {
      const instances = new T.InstancedMesh(part.geometry,part.material,32);
      part.updateMatrix();
      instances.userData.local = part.matrix;
      cells.forEach((v,i) => instances.setMatrixAt(i,matrix.makeTranslation(v).multiply(part.matrix)));
      many.add(instances);
    }
    cells.forEach((v,i) => {
      const team = models[i] = createPair();
      team.position.copy(v);
      team.children[0].castShadow = false;
      const ball = balls[i] = football.clone();
      ball.castShadow = false;
      many.add(team, ball);
    });
  }
  const tracks = new Map();
  const badge = stage.querySelector('.field-name');
  const highlight = place(scene,new T.PlaneGeometry(WIDTH,HEIGHT),
    new T.MeshBasicMaterial({color:0x89ccff,transparent:true,opacity:.28,depthWrite:false}));
  // Keep composition in the original field viewport and extend the
  // frustum above it. The logo and text overlay the additional rows.
  const mast = stage.closest('.hero').querySelector('.mast');
  let width, height, aspect, headroom, fullHeight;
  const pending = [];
  function fit() {
    const w = stage.clientWidth || 1, h = stage.clientHeight || 1;
    const extra = mast.offsetHeight;
    if (w === width && h === height && extra === headroom) return;
    width = w;
    height = h;
    headroom = extra;
    fullHeight = height + headroom;
    canvas.style.setProperty('--headroom', headroom+'px');
    // Resizing clears the drawing buffer. Never skip the first fresh frame.
    for (const fence of pending.splice(0)) renderer.getContext().deleteSync(fence);
    aspect = width/height;
    arrange(width < 620 ? 4 : 8);
    renderer.setPixelRatio(Math.min(devicePixelRatio, width<720 ? 2 : 1.5,Math.sqrt(1450000/(width*height))));
    renderer.setSize(width,fullHeight,false);
    camera.setViewOffset(width,height,0,-headroom,width,fullHeight);
  }
  fit();
  // Leave the last frame intact while the pitch is offscreen. Changing
  // drawing-buffer size and drawing its replacement must happen together.
  let resizePending = false;
  const resize = new ResizeObserver(() => {
    resizePending = true;
    invalidate();
  });
  resize.observe(stage);
  resize.observe(mast);
  let active = 0, mode = 'chase', hovered = -1, drag, transition;
  let yaw = .76, elevation = .39;
  const center = new V(), position = new V();
  const pose = {yaw,elevation,span:0,center:new V()};
  function update(team, ball, i, t) {
    const n = Math.min(99,Math.floor(t*25)), f = t*25-n;
    const key = offset(i), frames = records[key];
    team.pose(key,t);
    ball.position.fromArray(frames[n],4).lerp(position.fromArray(frames[n+1],4),f);
    poseBall(ball,key,t);
    if (team !== high) ball.position.add(cells[i]);
  }
  function go(next, i, instant) {
    if (next === 'array') buildArray();
    transition = instant ? null : {...pose,center:pose.center.clone(),start:performance.now(),grid:mode==='array'};
    stage.style.cursor = next === 'array' ? 'pointer' : 'grab';
    active = i;
    hovered = -1;
    drag = null;
    mode = next;
    yaw = mode === 'array' ? 0 : .76;
    elevation = mode === 'array' ? .87 : .39;
  }
  function project(node,x,y,z,margin) {
    position.set(x,y,z).project(camera);
    const px = (position.x+1)*width/2, py = (1-position.y)*fullHeight/2-headroom-margin;
    node.style.visibility = px<12 || px>width-12 || py<0 || py>height+25 ? 'hidden' : 'visible';
    node.style.transform = 'translate(' + px.toFixed(1) + 'px,' + py.toFixed(1) + 'px) translate(-50%,-100%)';
  }
  const sine = Math.sin, cosine = Math.cos;
  let highStarted = false;
  let shadowTime = -1, shadowField, shadowDetail;
  // Avoid queuing stale poses while the GPU is still drawing a previous
  // frame. The video clock and pointer events stay on the browser timeline.
  const gl = renderer.getContext();
  const params = new URLSearchParams(location.search);
  const meter = params.get('fps') === '1' ? frameMeter(document.querySelector('#sourceNote')) : null;
  // Use measured backpressure, not screen size or user-agent guesses. Ignore
  // startup, mode changes and interruptions. Once sustained drops are detected,
  // keep the choice for this visit to avoid oscillation as performance improves.
  const adapt = params.get('detail') !== 'full';
  let limited = false, windowStart, missed = 0, samples = 0;
  const requested = new Set();
  function sampleLoad(now, eligible, blocked) {
    if (!adapt || limited) return;
    if (!eligible || windowStart == null || now - windowStart > 1500) {
      windowStart = eligible ? now : undefined;
      missed = samples = 0;
      return;
    }
    samples++;
    if (blocked) missed++;
    const elapsed = now - windowStart;
    if (elapsed < 900) return;
    // Don't penalize e.g. a 120 Hz panel already sustaining 60 rendered fps.
    limited = missed >= 6 && (samples-missed)*1000 < 54*elapsed;
    windowStart = now;
    samples = missed = 0;
  }
  function wideDetail(pixelsPerMetre) {
    // The distance meshes use the exact same links, kit UVs and recorded
    // poses. Keep estimated simplification error below half a display pixel.
    const level = pixelsPerMetre <= 120 ? 'distant' : pixelsPerMetre <= 240 ? 'medium' : 'grid';
    if (level !== 'grid' && !requested.has(level)) {
      requested.add(level);
      createPair.load(level).then(invalidate).catch(()=>{ stage.dataset[level] = 'unavailable'; });
    }
    return level;
  }
  function render(time, now, playing=false) {
    if (resizePending) {
      resizePending = false;
      fit();
    }
    const eligible = playing && !transition && mode === 'chase';
    while (pending.length) {
      if (playing && gl.clientWaitSync(pending[0],0,0)===gl.TIMEOUT_EXPIRED) {
        if (pending.length >= 2) {
          sampleLoad(now,eligible,true);
          return true;
        }
        break;
      }
      gl.deleteSync(pending.shift());
    }
    sampleLoad(now,eligible,false);
    const grid = mode === 'array';
    const point = cells[active];
    one.position.copy(point);
    const mobile = width<780;
    let span;
    if (grid) {
      center.set(0,0,.14);
      // Portrait displays use four columns and eight rows for larger touch targets.
      elevation = mobile || aspect < 1.9 ? 1.38 : .87;
      span = columns === 4 ? Math.max(93,52/aspect) : Math.max(42,(mobile ? 99 : 113)/aspect);
    } else {
      update(high, football, active, time);
      const key = offset(active);
      if (!tracks.has(key)) tracks.set(key,trackingPath(records[key]));
      const path = tracks.get(key), frame = time*25, i = Math.floor(frame);
      center.lerpVectors(path[i],path[(i+1)%100],frame-i).add(point);
      center.z = .60;
      // Keep room for the paired camera previews on either side.
      span = Math.max(2.44,(width>900 ? 6.45 : 4.45)/aspect);
    }
    const f = transition ? clamp((now-transition.start)/680,0,1) : 1;
    const ease = f*f*(3-2*f);
    if (transition && f<1) {
      pose.yaw = mix(transition.yaw,yaw,ease);
      pose.elevation = mix(transition.elevation,elevation,ease);
      pose.span = transition.span*Math.pow(span/transition.span,ease);
      // Move across the array when the camera is far enough away.
      // A linear pan at the start of a logarithmic zoom races past pitches.
      const travel = Math.abs(span-transition.span) < .001 ? ease :
        (pose.span-transition.span)/(span-transition.span);
      pose.center.lerpVectors(transition.center,center,travel);
    } else {
      transition = null;
      Object.assign(pose,{yaw,elevation,span});
      pose.center.copy(center);
    }
    const dist = pose.span/(2*Math.tan(camera.fov*Math.PI/360));
    camera.near = dist*.13;
    camera.far = dist+100;
    camera.updateProjectionMatrix();
    const h = cosine(pose.elevation)*dist;
    camera.position.set(sine(pose.yaw)*h,-cosine(pose.yaw)*h,sine(pose.elevation)*dist).add(pose.center);
    camera.lookAt(pose.center);
    camera.updateMatrixWorld();

    many.visible = grid || !!(transition?.grid && pose.span>span*1.2);
    one.visible = !many.visible;
    if (!grid && !highStarted) {
      highStarted = true;
      createPair.load('high').then(invalidate).catch(() => { stage.dataset.high = 'unavailable'; });
    }
    const fieldPixels = canvas.height*height/fullHeight;
    const level = limited && fieldPixels/pose.span <= 215 ? 'grid' : 'high';
    const detail = many.visible ? 'grid' : high.detail(level);
    if (stage.dataset.detail !== detail) stage.dataset.detail = detail;
    if (many.visible) {
      const base = grid ? time : arrayTime(active,time);
      // Each tile is 1/8 the width of the grid. Use the same screen-space
      // budget here, without triggering a lower level in single-pitch mode.
      const distant = adapt && playing ? wideDetail(fieldPixels/pose.span) : 'grid';
      for (let i=0;i<32;i++) {
        models[i].detail(distant);
        update(models[i], balls[i], i, localTime(i,base));
      }
    }
    sun.target.position.copy(point);
    sun.position.set(4,-5,8).add(point);
    // A stale shadow map reprojects old limbs onto the current pose.
    // Refresh on the same submitted frames as the moving geometry.
    if (one.visible && (active!==shadowField || detail!==shadowDetail || time!==shadowTime)) {
      renderer.shadowMap.needsUpdate = true;
      shadowTime = time;
      shadowField = active;
      shadowDetail = detail;
    }
    highlight.visible = grid && hovered>=0;
    badge.hidden = !highlight.visible;
    if (highlight.visible) {
      const q = cells[hovered];
      highlight.position.set(q.x,q.y,.01);
      badge.textContent = '#' + String(hovered+1).padStart(2,'0');
      project(badge,q.x,q.y,0,8);
    }
    cameras.draw(time,!grid && (!transition || width<=900),fields);
    renderer.render(scene,camera);
    meter?.(playing ? now : null);
    if (playing) pending.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0));
    return !!transition;
  }
  const ray = new T.Raycaster();
  const plane = new T.Plane(new V(0,0,1),0);
  const mouse = new T.Vector2();
  function pick(e) {
    const rect = canvas.getBoundingClientRect();
    mouse.set((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2);
    ray.setFromCamera(mouse,camera);
    if (!ray.ray.intersectPlane(plane,position)) return -1;
    return cells.findIndex(p => Math.abs(position.x-p.x)<dx/2 && Math.abs(position.y-p.y)<dy/2);
  }
  function orbit(x,y) {
    yaw += x;
    elevation = clamp(elevation+y,.21,Math.PI/2-.0001);
    invalidate();
  }
  stage.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    drag = {x:e.clientX,y:e.clientY,id:e.pointerId};
    stage.setPointerCapture(e.pointerId);
    if (mode!=='array') stage.style.cursor = 'grabbing';
    invalidate();
  };
  stage.onpointermove = e => {
    if (mode === 'array') {
      const i = pick(e);
      if (i !== hovered) { hovered = i; invalidate(); }
    } else if (drag && drag.id===e.pointerId) {
      orbit((drag.x-e.clientX)*.008,(e.clientY-drag.y)*.006);
      drag.x = e.clientX;
      drag.y = e.clientY;
    }
  };
  stage.onpointerleave = () => { hovered = -1; invalidate(); };
  stage.onpointerup = e => {
    if (drag?.id !== e.pointerId) return;
    if (mode==='array' && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<12) {
      const i = pick(e);
      if (i>=0) enter(i);
    }
    drag = null;
    invalidate();
  };
  stage.onlostpointercapture = () => {
    drag = null;
    stage.style.cursor = mode === 'array' ? 'pointer' : 'grab';
    invalidate();
  };
  stage.onkeydown = e => {
    if (mode==='array' && (e.key==='Enter' || e.key===' ')) {
      e.preventDefault();
      enter(hovered<0?active:hovered);
      return;
    }
    const dir = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if (!dir) return;
    e.preventDefault();
    if (mode==='array') {
      const step = dir[0]+columns*dir[1];
      hovered = hovered<0 ? active : (hovered+step+32)%32;
      invalidate();
    } else orbit(dir[0]*.15,-dir[1]*.1);
  };
  function suspend() {
    meter?.(null);
    windowStart = undefined;
  }
  // The pose interpolator already points at raw. Fill only the unused
  // tracks, without changing any GPU buffers or per-frame work.
  let variants = fullReplay ? Promise.resolve() : null;
  function loadVariants() {
    return variants ??= fetch(new URL('./variants.bin',import.meta.url)).then(async r=>{
      if (!r.ok) throw new Error('Missing replay variants');
      addTracks(raw,await r.arrayBuffer());
    }).catch(async () => {
      const complete = await completeMotion();
      new Uint8Array(raw).set(new Uint8Array(complete.raw));
    }).catch(error=>{variants = null; throw error;});
  }
  return {render,go,localTime,arrayTime,suspend,loadVariants};
}
