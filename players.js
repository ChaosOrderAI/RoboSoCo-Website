// The replay uses the visual geoms of the compiled RoboSoCo passing scene.
// Original robot meshes: BoosterRobotics/booster_assets, see lib/BOOSTER-LICENSE.txt.
import * as T from './lib/three.module.min.js';
import {MeshoptDecoder as decoder} from './lib/meshopt_decoder.module.js';

const offsets = [-200,-80,0,80,200];
const frames = 101, stride = frames*7;
async function bytes(path) {
  const r = await fetch(new URL(path,import.meta.url));
  if (!r.ok) throw new Error('Missing model data');
  return r.arrayBuffer();
}

// MuJoCo attaches the cameras, lenses and number plates as solid primitives.
// Their sizes and local frames come directly from the scene.
function solid({kind,s,p,q}) {
  const geometry = kind==='box'
    ? new T.BoxGeometry(2*s[0],2*s[1],2*s[2])
    : new T.CylinderGeometry(s[0],s[0],2*s[1],24).rotateX(Math.PI/2);
  return geometry.applyQuaternion(new T.Quaternion(...q)).translate(...p);
}

// Merge rigid links for one draw call per team. Each vertex follows exactly
// one body. CAD positions are in body coordinates, in units of 0.01 mm.
async function geometry(level) {
  const [buffer] = await Promise.all([bytes('./models/'+level+'.bin'),decoder.ready]);
  const header = new DataView(buffer).getUint32(0,true);
  const parts = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,header)));
  let cursor = 4+header, count = 0, indices = 0;
  for (const p of parts) {
    if (p.kind) {
      p.geom = solid(p);
      p.v = p.geom.attributes.position.count;
      p.n = p.geom.index.count;
    }
    count += p.v;
    indices += p.n;
  }
  const position = new Float32Array(count*3), normal = new Float32Array(count*3);
  const uv = new Float32Array(count*2), color = new Uint8Array(count*3);
  const bone = new Uint8Array(count*4), weight = new Uint8Array(count*4);
  const triangles = count>65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let v = 0, f = 0;
  for (const part of parts) {
    const {geom,b,c,n,org=[0,0,0]} = part;
    if (geom) {
      position.set(geom.attributes.position.array,v*3);
      normal.set(geom.attributes.normal.array,v*3);
      triangles.set(geom.index.array,f);
      geom.dispose();
    } else {
      const packed = new Uint8Array(part.v*8);
      decoder.decodeVertexBuffer(packed,part.v,8,new Uint8Array(buffer,cursor,part.vb));
      cursor += part.vb;
      const size = triangles.BYTES_PER_ELEMENT;
      decoder.decodeIndexBuffer(new Uint8Array(triangles.buffer,f*size,n*size),n,size,
        new Uint8Array(buffer,cursor,part.ib));
      cursor += part.ib;
      const xyz = new Int16Array(packed.buffer), oct = new Int8Array(packed.buffer);
      for (let i=0;i<part.v;i++) {
        const k = (i+v)*3;
        position[k] = xyz[i*4]*1e-5 + org[0];
        position[k+1] = xyz[i*4+1]*1e-5 + org[1];
        position[k+2] = xyz[i*4+2]*1e-5 + org[2];
        // Unfold the source normal from its two octahedral coordinates.
        let x = oct[i*8+6]/127, y = oct[i*8+7]/127;
        const z = 1-Math.abs(x)-Math.abs(y), t = Math.max(0,-z);
        x += x<0 ? t : -t;
        y += y<0 ? t : -t;
        const length = Math.sqrt(x*x+y*y+z*z) || 1;
        normal[k] = x/length;
        normal[k+1] = y/length;
        normal[k+2] = z/length;
      }
    }
    const rgb = new T.Color(...c).convertSRGBToLinear().toArray().map(x=>Math.round(x*255));
    for (let i=0;i<part.v;i++) {
      const k = v+i;
      color.set(rgb,k*3);
      uv[k*2] = part.uv ? (part.tex+part.uv[i*2])/3 : 5/6;
      uv[k*2+1] = part.uv ? part.uv[i*2+1] : .5;
      bone[k*4] = b;
      weight[k*4] = 1;
    }
    for (let i=f;i<f+n;i++) triangles[i] += v;
    v += part.v;
    f += n;
  }
  if (cursor!==buffer.byteLength) throw new Error('Invalid CAD stream');
  const g = new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(position,3));
  g.setAttribute('normal',new T.BufferAttribute(normal,3));
  g.setAttribute('color',new T.BufferAttribute(color,3,true));
  g.setAttribute('uv',new T.BufferAttribute(uv,2));
  g.setAttribute('skinIndex',new T.BufferAttribute(bone,4));
  g.setAttribute('skinWeight',new T.BufferAttribute(weight,4));
  g.setIndex(new T.BufferAttribute(triangles,1));
  g.name = level;
  return g;
}

// Every vertex belongs to one rigid link (weight.x = 1). The standard
// four-bone blend does three redundant texture lookups per vertex per pass.
function rigidLinks(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <skinbase_vertex>', 'mat4 linkMatrix = bindMatrixInverse * getBoneMatrix(skinIndex.x) * bindMatrix;')
    .replace('#include <skinnormal_vertex>', 'objectNormal = mat3(linkMatrix) * objectNormal;')
    .replace('#include <skinning_vertex>', 'transformed = (linkMatrix * vec4(transformed, 1.0)).xyz;');
}

export async function loadPlayers() {
  const [raw,grid] = await Promise.all([
    bytes('./players.bin?v=3'),geometry('grid')
  ]);
  const [k1,t2,w,h] = new Uint16Array(raw,0,4);
  const kitSize = 3*w*h*4;
  const data = new Int16Array(raw,8+kitSize);
  if (data.length!==(k1+t2*offsets.length)*stride) throw new Error('Incomplete replay');
  const map = new T.DataTexture(new Uint8Array(raw,8,kitSize),w*3,h);
  map.colorSpace = T.SRGBColorSpace;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  const material = new T.MeshPhongMaterial({vertexColors:true,map,shininess:24,specular:0x1c1d21});
  const depth = new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking});
  depth.onBeforeCompile = material.onBeforeCompile = rigidLinks;
  const levels = {grid};
  const requests = new Map();
  function createPair() {
    const group = new T.Group();
    const mesh = new T.SkinnedMesh(grid,material);
    mesh.customDepthMaterial = depth;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const skeleton = new T.Skeleton(Array.from({length:k1+t2},()=>new T.Bone()));
    mesh.bindMode = T.DetachedBindMode;
    mesh.bind(skeleton,new T.Matrix4());
    group.add(mesh);
    const p = new T.Vector3(), q = new T.Quaternion(), next = new T.Quaternion();
    const scale = new T.Vector3(1,1,1);
    group.pose = (offset,seconds) => {
      const trial = offsets.indexOf(Number(offset));
      const u = Math.min(100,Math.max(0,seconds*25));
      const frame = Math.min(99,Math.floor(u)), t = u-frame;
      for (let i=0;i<k1+t2;i++) {
        const a = stride*(i+(i<k1?0:t2*trial))+frame*7;
        p.set((data[a]*(1-t)+data[a+7]*t)*.0001,
          (data[a+1]*(1-t)+data[a+8]*t)*.0001,
          (data[a+2]*(1-t)+data[a+9]*t)*.0001);
        q.fromArray(data,a+3).normalize();
        if (t) q.slerp(next.fromArray(data,a+10).normalize(),t);
        skeleton.bones[i].matrixWorld.compose(p,q,scale);
      }
      return group;
    };
    group.detail = level => {
      mesh.geometry = levels[level] || grid;
      return mesh.geometry.name;
    };
    group.dispose = () => skeleton.dispose();
    return group;
  }
  createPair.load = level => {
    if (!requests.has(level)) {
      requests.set(level,geometry(level).then(mesh => { levels[level] = mesh; }));
    }
    return requests.get(level);
  };
  createPair.dispose = () => {
    for (const g of Object.values(levels)) g.dispose();
    map.dispose();
    material.dispose();
    depth.dispose();
  };
  return createPair;
}
