import * as T from './lib/three.module.min.js';
import {loadPlayers} from './players.js';

const clamp = T.MathUtils.clamp, mix = T.MathUtils.lerp;
const WIDTH = 10.7, HEIGHT = 7.16;
const V = T.Vector3;
const solid = color => new T.MeshPhongMaterial({color});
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

// Nine by six metres between the touchlines. The pixel noise is fixed on
// the turf, so the blades stay in place when the camera moves.
function grass(zone) {
  return texture(2048,1370,(ctx,w,h) => {
    const data = ctx.createImageData(w,h);
    let seed = 428;
    function rand() {
      seed = Math.imul(1664525,seed) + 1013904223 | 0;
      return (seed >>> 0) / 4294967296;
    }
    for (let y=0,k=0; y<h; ++y) {
      for (let x=0; x<w; ++x) {
        const dx = (x/w-.5)*WIDTH, dy = (y/h-.5)*HEIGHT;
        const stripe = Math.floor(dx/.75) & 1;
        const noise = (rand()+rand()-1)*34 + Math.sin(x*.19+y*.07)*1.5;
        const l = noise + stripe*14 - (Math.abs(dx)>4.5 || Math.abs(dy)>3 ? 7 : 0);
        data.data[k++] = 85 + l;
        data.data[k++] = 149 + l;
        data.data[k++] = 64 + l*.62;
        data.data[k++] = 255;
      }
    }
    ctx.putImageData(data,0,0);
    ctx.translate(w/2,h/2);
    ctx.scale(w/WIDTH,-h/HEIGHT);
    ctx.strokeStyle = '#f6fff3';
    ctx.lineWidth = .046;
    ctx.strokeRect(-4.5,-3,9,6);
    ctx.beginPath();
    ctx.moveTo(0,3); ctx.lineTo(0,-3);
    ctx.moveTo(.75,0); ctx.arc(0,0,.75,0,Math.PI*2);
    for (const x of [-1,1]) {
      ctx.rect(x*4.5,-2.5,-2*x,5);
      ctx.rect(x*4.5,-1.5,-x,3);
      ctx.moveTo(x*3-.07,0); ctx.lineTo(x*3+.07,0);
      ctx.moveTo(x*3,-.07); ctx.lineTo(x*3,.07);
    }
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-.05,-.05,.1,.1);
    ctx.fillStyle = '#ffdb15';
    for (const [x,y] of zone) {
      ctx.beginPath(); ctx.arc(x,y,.116,0,Math.PI*2); ctx.fill();
    }
  });
}
function makePitch(zone) {
  const pitch = new T.Group();
  const ground = place(pitch,new T.PlaneGeometry(WIDTH,HEIGHT),
    new T.MeshLambertMaterial({map:grass(zone)}));
  ground.receiveShadow = true;
  const base = solid(0x24293a);
  place(pitch,new T.BoxGeometry(WIDTH+.04,HEIGHT+.04,.115),base,0,0,-.078);
  const shadow = texture(512,400,ctx => {
    ctx.filter = 'blur(16px)';
    ctx.fillStyle = '#0f1f36';
    ctx.fillRect(51,54,410,292);
  });
  const shade = flat(shadow);
  shade.transparent = true;
  shade.opacity = .26;
  shade.depthWrite = false;
  place(pitch,new T.PlaneGeometry(13.3,9.85),shade,0,.1,-.22);
  const board = flat(texture(2048,64,(ctx,w,h) => {
    ctx.fillStyle = '#141926'; ctx.fillRect(0,0,w,h);
    ctx.fillStyle = '#f6f7f9'; ctx.textAlign = 'center';
    ctx.font = '600 39px Manrope, sans-serif';
    for (let i=0;i<5;i++) ctx.fillText('RoboSoCo',(i+.5)*w/5,46);
  }));
  board.side = T.DoubleSide;
  const back = new T.PlaneGeometry(WIDTH,.27);
  const post = solid(0xf7f8ff);
  const crossbar = new T.CylinderGeometry(.042,.042,2.68,16);
  const upright = new T.CylinderGeometry(.042,.042,1.21,16);
  const netMap = texture(1024,512,(ctx,w,h) => {
    ctx.strokeStyle = '#feffff'; ctx.lineWidth = 3;
    ctx.beginPath();
    for(let x=0;x<=w;x+=32) { ctx.moveTo(x,0); ctx.lineTo(x,h); }
    for(let y=0;y<=h;y+=32) { ctx.moveTo(0,y); ctx.lineTo(w,y); }
    ctx.stroke();
  });
  const net = flat(netMap);
  net.transparent = true; net.side = T.DoubleSide; net.depthWrite = false;
  const panel = (w,h,x,y,z,rx,ry,rz) => {
    const geometry = new T.PlaneGeometry(w,h);
    const uv = geometry.attributes.uv;
    for(let i=0;i<4;i++) uv.setXY(i,uv.getX(i)*w/2.6,uv.getY(i)*h/1.3);
    place(pitch,geometry,net,x,y,z).rotation.set(rx,ry,rz,'ZXY');
  };
  for (const s of [-1,1]) {
    const y = s*HEIGHT/2;
    // Double-sided advertising rails.
    place(pitch,new T.BoxGeometry(WIDTH,.052,.27),base,0,y,.133);
    for (const d of [-1,1])
      place(pitch,back,board,0,y+d*.027,.133).rotation.set(Math.PI/2,0,d>0?Math.PI:0,'ZXY');
    place(pitch,new T.BoxGeometry(.048,HEIGHT,.27),base,s*WIDTH/2,0,.133);
    const x = s*4.5;
    const bar = place(pitch,crossbar,post,x,0,1.2);
    bar.castShadow = true;
    for (const d of [-1,1]) {
      const pole = place(pitch,upright,post,x,d*1.3,.6);
      pole.rotation.x = Math.PI/2;
      pole.castShadow = true;
      panel(.6,1.2,x+s*.3,d*1.3,.6,Math.PI/2,0,0);
    }
    panel(2.6,1.2,x+s*.6,0,.6,Math.PI/2,0,Math.PI/2);
    panel(2.6,.6,x+s*.3,0,1.2,0,0,Math.PI/2);
  }
  return pitch;
}

// Project the 12 pentagons of a truncated icosahedron on a smooth sphere.
function ballTexture() {
  const vertices = new T.IcosahedronGeometry(1,0).attributes.position;
  const poles = [];
  for (let i=0;i<vertices.count;i++) {
    const p = new V().fromBufferAttribute(vertices,i);
    if (!poles.some(v => v.distanceTo(p)<.001)) poles.push(p);
  }
  return texture(384,192,(ctx,w,h) => {
    const pixels = ctx.createImageData(w,h);
    for (let y=0,k=0;y<h;y++) {
      const phi = (y+.5)*Math.PI/h;
      for (let x=0;x<w;x++) {
        const theta = (x+.5)*2*Math.PI/w;
        const u = -Math.cos(theta)*Math.sin(phi), v = Math.cos(phi), z = Math.sin(theta)*Math.sin(phi);
        let a=-2,b=-2;
        for (const p of poles) {
          const d = u*p.x+v*p.y+z*p.z;
          if (d>a) { b=a; a=d; } else if (d>b) b=d;
        }
        const value = a-b>.226 ? 24 : a-b<.012 ? 176 : 254;
        pixels.data[k++] = value;
        pixels.data[k++] = value;
        pixels.data[k++] = Math.min(255,value+6);
        pixels.data[k++] = 255;
      }
    }
    ctx.putImageData(pixels,0,0);
  });
}

export async function stadium(stage, records, invalidate, enter, fallback) {
  const createPair = await loadPlayers();
  const renderer = new T.WebGLRenderer({antialias:true,alpha:true});
  const canvas = renderer.domElement;
  canvas.addEventListener('webglcontextlost', fallback);
  stage.prepend(canvas);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(23,1,.1,450);
  camera.up.set(0,0,1);
  const hemi = new T.HemisphereLight(0xf5f8ff,0xb9c2d6,2.1);
  hemi.position.set(0,0,1);
  const sun = new T.DirectionalLight(0xfffbf6,2.15);
  sun.position.set(-4,-5,8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536,1536);
  sun.shadow.bias = -.0002;
  sun.shadow.normalBias = .003;
  Object.assign(sun.shadow.camera,{left:-7,right:7,bottom:-7,top:7,near:.1,far:22});
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun,hemi,sun.target);
  const pitch = makePitch(records.zone);
  const high = createPair(), one = new T.Group(), many = new T.Group();
  const football = new T.Mesh(new T.SphereGeometry(.11,32,24),new T.MeshPhongMaterial({map:ballTexture()}));
  football.castShadow = true;
  one.add(pitch,high,football);
  scene.add(one,many);

  const dx = 11.45, dy = 7.95;
  const trials = [0,80,-80,200,-200];
  const offset = i => trials[i%5];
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
      const team = models[i] = createPair({low:true});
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
    renderer.setPixelRatio(Math.min(devicePixelRatio, width<720 ? 2 : 1.5));
    renderer.setSize(width,height,false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    invalidate();
  }
  fit();
  new ResizeObserver(fit).observe(stage);
  let active = 0, mode = 'single', hovered = -1, drag, transition;
  let yaw = .24, elevation = width<780 ? .82 : .52;
  const center = new V(), position = new V();
  const pose = {yaw,elevation,span:0,center:new V()};
  const sample = new Array(7);
  function update(team, ball, i, t) {
    const n = Math.min(99,Math.floor(t*25)), f = t*25-n;
    const key = offset(i), frames = records.trials[key].frames;
    team.pose(key,t);
    for (let j=0;j<7;j++) sample[j] = mix(frames[n][j],frames[n+1][j],f);
    ball.position.set(sample[4],sample[5],sample[6]);
    ball.rotation.y = sample[4]/.11;
    ball.rotation.x = -sample[5]/.11;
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
    elevation = mode === 'top' ? Math.PI/2-.0001 : mode === 'array' ? .87 : mode === 'chase' ? .46 : width<780 ? .82 : .52;
  }
  function project(node,x,y,z,margin) {
    position.set(x,y,z).project(camera);
    const px = (position.x+1)*width/2, py = (1-position.y)*height/2-margin;
    node.style.visibility = px<12 || px>width-12 || py<0 || py>height+25 ? 'hidden' : 'visible';
    node.style.transform = 'translate(' + px.toFixed(1) + 'px,' + py.toFixed(1) + 'px) translate(-50%,-100%)';
  }
  const sine = Math.sin, cosine = Math.cos;
  function render(time, now) {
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
      span = Math.max(33, (mobile ? 96 : 108)/aspect);
    } else if (chasing) {
      center.x += sample[4];
      center.y += sample[5];
      center.z = .52;
      span = Math.max(3.05,4.5/aspect);
    } else {
      center.z = top ? 0 : -.38;
      span = Math.max((projectedWidth+1.85)/aspect,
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
    if (many.visible) {
      for (let i=0;i<32;i++) {
        const base = grid ? time : arrayTime(active,time);
        update(models[i], balls[i], i, localTime(i,base));
      }
    }
    sun.target.position.copy(point);
    sun.position.set(-4,-5,8).add(point);
    renderer.shadowMap.autoUpdate = one.visible;
    highlight.visible = grid && hovered>=0;
    badge.hidden = !highlight.visible;
    if (highlight.visible) {
      const q = cells[hovered];
      highlight.position.set(q.x,q.y,.01);
      badge.textContent = '#' + String(hovered+1).padStart(2,'0') + '  /  ' +
        (offset(hovered)>0?'+':'') + offset(hovered) + ' ms';
      project(badge,q.x,q.y,0,8);
    }
    if (!one.visible || transition || chasing) {
      labels.forEach(label => label.style.visibility = 'hidden');
    } else {
      project(labels[0],point.x+sample[0],point.y+sample[1],1.02,top?20:7);
      project(labels[1],point.x+sample[2],point.y+sample[3],1.39,top?20:7);
    }
    renderer.render(scene,camera);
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
  return {render,go,offset,localTime,arrayTime,dragging:() => !!drag};
}
