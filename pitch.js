import * as T from './lib/three.module.min.js';
import {offset} from './vision.js?v=4';
import {loadPlayers} from './players.js?v=6';
import {loadScenery} from './scenery.js';

const clamp = T.MathUtils.clamp, mix = T.MathUtils.lerp;
const WIDTH = 11.04, HEIGHT = 8.12;
const V = T.Vector3;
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

export async function stadium(stage, records, invalidate, enter, fallback, cameras) {
  const [createPair,{pitch,football,poseBall}] = await Promise.all([
    loadPlayers(),loadScenery()
  ]);
  const renderer = new T.WebGLRenderer({antialias:true,alpha:true});
  const canvas = renderer.domElement;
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
  const origin = i => new V((i%8-3.5)*dx,(1.5-Math.floor(i/8))*dy,0);
  const cells = Array.from({length:32},(_,i) => origin(i));
  const models = [], balls = [];
  // Batch repeated scenery. Only allocate the lower-detail teams on demand.
  function buildArray() {
    if (models.length) return;
    const matrix = new T.Matrix4();
    for (const part of pitch.children) {
      const instances = new T.InstancedMesh(part.geometry,part.material,32);
      part.updateMatrix();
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
  const labels = ['#tagA','#tagB'].map(id => stage.querySelector(id));
  const badge = stage.querySelector('.field-name');
  const highlight = place(scene,new T.PlaneGeometry(WIDTH,HEIGHT),
    new T.MeshBasicMaterial({color:0x89ccff,transparent:true,opacity:.28,depthWrite:false}));
  let width, height, aspect;
  function fit() {
    width = stage.clientWidth;
    height = stage.clientHeight || 1;
    aspect = width/height;
    renderer.setPixelRatio(Math.min(devicePixelRatio, width<720 ? 2 : 1.5,Math.sqrt(1450000/(width*height))));
    renderer.setSize(width,height,false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    invalidate();
  }
  fit();
  new ResizeObserver(fit).observe(stage);
  let active = 0, mode = 'single', hovered = -1, drag, transition;
  let yaw = .24, elevation = width<780 ? .77 : .48;
  const center = new V(), position = new V();
  const pose = {yaw,elevation,span:0,center:new V()};
  const sample = new Array(7);
  function update(team, ball, i, t) {
    const n = Math.min(99,Math.floor(t*25)), f = t*25-n;
    const key = offset(i), frames = records[key];
    team.pose(key,t);
    for (let j=0;j<7;j++) sample[j] = mix(frames[n][j],frames[n+1][j],f);
    ball.position.set(sample[4],sample[5],sample[6]);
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
    yaw = mode === 'chase' ? .76 : mode === 'single' ? .24 : 0;
    elevation = mode === 'top' ? Math.PI/2-.0001 : mode === 'array' ? .87 : mode === 'chase' ? .39 : width<780 ? .77 : .48;
  }
  function project(node,x,y,z,margin) {
    position.set(x,y,z).project(camera);
    const px = (position.x+1)*width/2, py = (1-position.y)*height/2-margin;
    node.style.visibility = px<12 || px>width-12 || py<0 || py>height+25 ? 'hidden' : 'visible';
    node.style.transform = 'translate(' + px.toFixed(1) + 'px,' + py.toFixed(1) + 'px) translate(-50%,-100%)';
  }
  const sine = Math.sin, cosine = Math.cos;
  // Avoid uploading the original CAD meshes while playing or scrubbing.
  let detailTimer, settled = false, highStarted = false;
  let previousTime, previousYaw, previousElevation;
  let shadowTime = -1, shadowField, shadowDetail;
  // Avoid queuing stale poses while the GPU is still drawing a previous
  // frame. The video clock and pointer events stay on the browser timeline.
  const gl = renderer.getContext();
  const pending = [];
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
    const eligible = playing && !transition && (mode === 'single' || mode === 'top');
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
    const grid = mode === 'array', chasing = mode === 'chase', top = mode === 'top';
    const point = cells[active];
    one.position.copy(point);
    update(high, football, active, grid ? localTime(active,time) : time);
    center.copy(point);
    const a = Math.abs(sine(yaw)), b = Math.abs(cosine(yaw));
    const projectedWidth = WIDTH*b+HEIGHT*a, depth = WIDTH*a+HEIGHT*b;
    const mobile = width<780;
    let span;
    if (grid) {
      center.set(0,0,.14);
      if (mobile) elevation = 1.38;
      span = Math.max(38,(mobile ? 99 : 113)/aspect);
    } else if (chasing) {
      // Keep both players in shot as the ball crosses the centre line.
      center.x += sample[4]*.55 + (sample[0]+sample[2])*.225;
      center.y += sample[5]*.55 + (sample[1]+sample[3])*.225;
      center.z = .68;
      span = Math.max(2.44,3.9/aspect);
    } else {
      center.z = top ? 0 : -.38;
      const room = width>900 ? Math.min(.54,1690/width*.54) : 1;
      span = Math.max((projectedWidth+1.85)/(aspect*room),
        depth*sine(elevation)+(top?1.25:1.9));
    }
    const f = transition ? clamp((now-transition.start)/680,0,1) : 1;
    const ease = f*f*(3-2*f);
    if (transition && f<1) {
      pose.yaw = mix(transition.yaw,yaw,ease);
      pose.elevation = mix(transition.elevation,elevation,ease);
      pose.span = transition.span*Math.pow(span/transition.span,ease);
      pose.center.lerpVectors(transition.center,center,ease);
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
    const inspecting = !playing && !drag && !transition && one.visible;
    if (!inspecting || time!==previousTime || yaw!==previousYaw || elevation!==previousElevation) {
      clearTimeout(detailTimer);
      detailTimer = null;
      settled = false;
    }
    previousTime = time;
    previousYaw = yaw;
    previousElevation = elevation;
    if (inspecting && !settled && !detailTimer) {
      detailTimer = setTimeout(()=>{
        settled = true;
        createPair.load('native').then(invalidate).catch(() => { stage.dataset.native = 'unavailable'; });
      },400);
    }
    // Studio's distance meshes suffice at pitch scale. Load the closer
    // view only on a tracking shot and reserve full CAD for inspection.
    if (chasing && !highStarted) {
      highStarted = true;
      createPair.load('high').then(invalidate).catch(() => { stage.dataset.high = 'unavailable'; });
    }
    let level = settled ? 'native' : chasing ? 'high' : 'grid';
    if (limited && eligible && !many.visible) {
      // Include the near side of the play, not just the pitch centre.
      level = wideDetail(canvas.height/pose.span * dist/Math.max(1,dist-4));
    }
    const detail = many.visible ? 'grid' : high.detail(level);
    if (stage.dataset.detail !== detail) stage.dataset.detail = detail;
    if (many.visible) {
      const base = grid ? time : arrayTime(active,time);
      // Each tile is 1/8 the width of the grid. Use the same screen-space
      // budget here, without triggering a lower level in single-pitch mode.
      const distant = adapt && playing ? wideDetail(canvas.height/pose.span) : 'grid';
      for (let i=0;i<32;i++) {
        models[i].detail(distant);
        update(models[i], balls[i], i, localTime(i,base));
      }
    }
    sun.target.position.copy(point);
    sun.position.set(4,-5,8).add(point);
    // Orbiting the camera does not change the light or the shadow casters.
    if (one.visible && (active!==shadowField || detail!==shadowDetail ||
        Math.abs(time-shadowTime) >= (playing ? 1/30 : .0001))) {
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
    if (!one.visible || transition || chasing) {
      labels.forEach(label => label.style.visibility = 'hidden');
    } else {
      project(labels[0],point.x+sample[0],point.y+sample[1],1.02,top?20:7);
      project(labels[1],point.x+sample[2],point.y+sample[3],1.39,top?20:7);
    }
    cameras.draw(time,one.visible && !transition && !chasing && !grid,fields);
    renderer.render(scene,camera);
    meter?.(playing ? now : null);
    if (playing) pending.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0));
    return !!transition;
  }
  const ray = new T.Raycaster();
  const plane = new T.Plane(new V(0,0,1),0);
  const mouse = new T.Vector2();
  function pick(e) {
    const rect = stage.getBoundingClientRect();
    mouse.set((e.clientX-rect.left)/width*2-1,1-(e.clientY-rect.top)/height*2);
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
      hovered = hovered<0 ? active : (hovered+dir[0]+8*dir[1]+32)%32;
      invalidate();
    } else orbit(dir[0]*.15,-dir[1]*.1);
  };
  function suspend() {
    meter?.(null);
    windowStart = undefined;
    clearTimeout(detailTimer);
    detailTimer = null;
  }
  return {render,go,localTime,arrayTime,suspend};
}
