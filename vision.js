import * as T from './lib/three.module.min.js';

// Same 160×120 head RGB sensors as the isolated passing interface. Each
// 25 Hz replay holds the last image and its extrinsics for five ticks.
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
  const feeds = Array.from(root.querySelectorAll('button'),(button,i) => {
    const field = footprint(i ? 0xffae24 : 0x338bff);
    group.add(field);
    button.onclick = () => {
      button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));
      invalidate();
    };
    return {button,field,ctx:button.querySelector('canvas').getContext('2d')};
  });
  const images = new Map();
  let views, last;
  fetch(new URL('media/eyes.json',import.meta.url)).then(res=>res.json()).then(data=>{
    views=data;
    invalidate();
  }).catch(()=>{ root.hidden = true; });
  return (offset,t,show) => {
    if (show && !images.has(offset)) {
      const img = new Image();
      images.set(offset,img);
      img.onload = invalidate;
      img.src = new URL('media/eyes-'+(offset<0?'early-':'')+Math.abs(offset)+'.jpg',import.meta.url);
    }
    const img = images.get(offset);
    const frame = Math.min(19,Math.floor(t*5));
    const snapshot = views?.[offset]?.[frame];
    root.hidden = !show || !snapshot || !img?.naturalWidth;
    feeds.forEach(({button,field,ctx},i) => {
      field.visible = !root.hidden && button.getAttribute('aria-pressed')==='true';
      if (root.hidden || last===snapshot) return;
      const n = frame*2+i;
      ctx.drawImage(img,(n%4)*160,Math.floor(n/4)*120,160,120,0,0,160,120);
      const u = field.material.uniforms;
      u.eye.value.fromArray(snapshot[i]);
      u.axes.value.fromArray(snapshot[i],3).transpose();
    });
    if (!root.hidden) last=snapshot;
  };
}
