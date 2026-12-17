import {openingBytes} from './opening.js';
import {restoreScene} from './scene-pack.mjs';
import * as T from './lib/three.module.min.js';

// The exported mesh corners retain MuJoCo's position, normal and UV indices.
// For native solid primitives, apply the original sizes and Z-up transforms.
function nativeGeometry(part) {
  const [r,h,d] = part.size;
  const geom = part.shape === 'box' ? new T.BoxGeometry(2*r,2*h,2*d)
    : part.shape === 'capsule' ? new T.CapsuleGeometry(r,2*h,4,12)
    : new T.CylinderGeometry(r,r,2*h,16);
  if (part.shape !== 'box') geom.rotateX(Math.PI/2);
  return geom.applyMatrix4(new T.Matrix4().set(...part.transform,0,0,0,1));
}

function joinParts(parts,read) {
  const positions=[],normals=[],uvs=[],colors=[],faces=[];
  for (const part of parts) {
    const vertexBase = positions.length/3;
    const c = new T.Color(...part.color).convertSRGBToLinear();
    let indices;
    if (part.shape) {
      const geom = nativeGeometry(part);
      const {position,normal,uv} = geom.attributes;
      positions.push(...position.array);
      normals.push(...normal.array);
      uvs.push(...uv.array);
      indices = geom.index.array;
    } else {
      const points = read(Float32Array,part.points);
      for (let j=0;j<points.length;j+=8) {
        positions.push(points[j],points[j+1],points[j+2]);
        normals.push(points[j+3],points[j+4],points[j+5]);
        uvs.push(points[j+6],points[j+7]);
      }
      indices = read(Uint16Array,part.indices);
    }
    for (let i=vertexBase;i<positions.length/3;i++) colors.push(c.r,c.g,c.b);
    for (const idx of indices) faces.push(vertexBase+idx);
  }
  const mesh = new T.BufferGeometry();
  mesh.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  mesh.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  mesh.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));
  mesh.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  mesh.setIndex(faces);
  return mesh;
}

async function loadMap(bytes) {
  const src = URL.createObjectURL(new Blob([bytes],{type:'image/webp'}));
  try {
    const map = await new T.TextureLoader().loadAsync(src);
    map.flipY = false;
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    map.wrapS = map.wrapT = T.RepeatWrapping;
    return map;
  } finally {
    URL.revokeObjectURL(src);
  }
}

async function readScene(file) {
  const response = await fetch(new URL(file,import.meta.url));
  if (!response.ok) throw new Error('Stadium unavailable');
  return response.arrayBuffer();
}

async function sceneBytes() {
  const [base,a,b] = await Promise.all([
    openingBytes('opening-base', () => readScene('./base-scenery.bin')),
    openingBytes('opening-turf', () => readScene('./turf-a.bin')),
    openingBytes('opening-turf-end', () => readScene('./turf-b.bin'))
  ]);
  return restoreScene(new Uint8Array(base),new Uint8Array(a),new Uint8Array(b));
}

export async function loadScenery() {
  const bytes = await sceneBytes().catch(()=>readScene('./scenery.bin'));
  const size = new DataView(bytes).getUint32(0,true);
  const {parts,angles} = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,4,size)));
  const read = (Type,[offset,n]) => new Type(bytes,4+size+offset,n/Type.BYTES_PER_ELEMENT);
  const pitch = new T.Group();
  const layers = new Map();
  for (const part of parts) {
    if (!layers.has(part.layer)) layers.set(part.layer,[]);
    layers.get(part.layer).push(part);
  }
  const meshes = await Promise.all([...layers].map(async ([name,items]) => {
    const map = items[0].map ? await loadMap(read(Uint8Array,items[0].map)) : null;
    // Suppress subpixel grass and net shimmer in moving oblique views.
    if (map && (name === 'turf' || name === 'net')) {
      map.anisotropy = 8;
    }
    const options = {vertexColors:true,map};
    let material;
    if (name === 'led') material = new T.MeshBasicMaterial(options);
    else if (name === 'net') material = new T.MeshBasicMaterial({...options,transparent:true,depthWrite:false,opacity:.98});
    else if (name === 'goals' || name === 'ball') material = new T.MeshPhongMaterial({...options,shininess:23,specular:0x191919});
    else material = new T.MeshLambertMaterial({...options,alphaTest:name==='spots' ? .4 : 0});
    // The paint sits fractions of a millimetre above the turf. Preserve its
    // recorded geometry while avoiding depth ties in the long views.
    if (name==='spots' || name==='lines') {
      material.polygonOffset = true;
      material.polygonOffsetFactor = -1;
      material.polygonOffsetUnits = name==='spots' ? -6 : -3;
    }
    const mesh = new T.Mesh(joinParts(items,read),material);
    mesh.name = name;
    mesh.receiveShadow = !['led','net'].includes(name);
    mesh.castShadow = ['goals','ball'].includes(name);
    return mesh;
  }));
  const football = meshes.find(mesh=>mesh.name==='ball');
  for (const part of meshes) if (part !== football) pitch.add(part);

  // Interpolate the actual orientation from the same 25 Hz samples as the two robots.
  const offsets = [-200,-80,0,80,200], samples = read(Int16Array,angles);
  const q = new T.Quaternion();
  function poseBall(ball,offset,time) {
    const t = T.MathUtils.clamp(time*25,0,100);
    const frame = Math.min(99,Math.floor(t));
    const i = 4*(101*offsets.indexOf(Number(offset))+frame);
    ball.quaternion.fromArray(samples,i).normalize();
    if (t>frame) ball.quaternion.slerp(q.fromArray(samples,i+4).normalize(),t-frame);
  }
  return {pitch,football,poseBall};
}
