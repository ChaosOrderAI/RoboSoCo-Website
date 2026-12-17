// Hand-built replay shells. A pair is a single mesh, with rigid weights per part.
// Coordinates are Z-up and X-forward. All profiles below are in millimetres.
import * as T from './lib/three.module.min.js';

const offsets = [-200,-80,0,80,200];
const bones = [0,2,5,6,7,8,9,10,11,12,13,14,15,16,18,19,20,21,22,24,
  25,27,28,29,30,31,32,34,35,36,37,38,39,41,42,44,45,46,47,48,50,51,52,53,54,56];
const frames=101, stride=frames*7;
const porcelain=0xf4f6fc, ice=0xe6edf6, edge=0xc4cddc, tin=0x9caabc,
  dark=0x232c3e, carbon=0x111522, rubber=0x30384b, visor=0x0b1223,
  blue=0x1752e2, cyan=0x75efff, white=0xffffff;

export async function loadPlayers(){
  const response=await fetch(new URL('./players.bin',import.meta.url));
  if(!response.ok) throw new Error('Replay unavailable');
  const data=new Int16Array(await response.arrayBuffer());
  if(data.length!==150*stride) throw new Error('Incomplete replay');
  const material=new T.MeshPhongMaterial({vertexColors:true,shininess:32,specular:0x262a33});
  const shapes=[];
  function createPair({low=false}={}){
    const group=new T.Group(), index=Number(low);
    const geom=shapes[index]??=shells(low);
    const mesh=new T.SkinnedMesh(geom,material);
    // The static bound encloses both players across all five recordings.
    mesh.boundingSphere=new T.Sphere(new T.Vector3(-.9,.34,.66),2.55);
    mesh.castShadow=true;
    mesh.receiveShadow=true;
    const skeleton=new T.Skeleton(bones.map(()=>new T.Bone()));
    // The recorded transforms are relative to the pitch. The caller owns the
    // group transform and can stage other pitches at any offset and scale.
    mesh.bindMode=T.DetachedBindMode;
    mesh.bind(skeleton,new T.Matrix4());
    group.add(mesh);
    const p=new T.Vector3(), q=new T.Quaternion(), next=new T.Quaternion();
    const size=new T.Vector3(1,1,1);
    group.pose=(offset,seconds)=>{
      const trial=offsets.indexOf(Number(offset));
      const u=Math.min(100,Math.max(0,seconds*25));
      const frame=Math.min(99,Math.floor(u)),t=u-frame;
      for(let i=0;i<bones.length;i++){
        const a=stride*(i+(i<20?0:26*(trial<0?2:trial)))+frame*7;
        p.set((data[a]*(1-t)+data[a+7]*t)*.0001,
          (data[a+1]*(1-t)+data[a+8]*t)*.0001,
          (data[a+2]*(1-t)+data[a+9]*t)*.0001);
        q.fromArray(data,a+3).normalize();
        if(t) q.slerp(next.fromArray(data,a+10).normalize(),t);
        skeleton.bones[i].matrixWorld.compose(p,q,size);
      }
      return group;
    };
    group.dispose=()=>skeleton.dispose();
    return group.pose(0,0);
  }
  createPair.dispose=()=>{shapes.forEach(g=>g.dispose());material.dispose()};
  return createPair;
}

function shells(low) {
  const xyz=[],colors=[],index=[],skin=[],weights=[];
  const c=new T.Color();
  const curve=(x,k)=>Math.sign(x)*Math.pow(Math.abs(x),k);
  let pivot=0;
  function part(id){pivot=bones.indexOf(id)}
  function pt(x,y,z,color){
    xyz.push(.001*x,.001*y,.001*z);
    c.setHex(color);colors.push(c.r,c.g,c.b);
    skin.push(pivot,0,0,0);
    weights.push(1,0,0,0);
  }
  // Rounded sections are lofted in the chosen link's local frame.
  function loft(axis,s,[x,y,z],rings,color,k=.76,n=12,arc=0){
    n=low?(n===16?8:n>16?10:6):n;
    const base=xyz.length/3, count=arc?n+1:n;
    if(low && rings.length>6){
      rings=[rings[0],rings[1],rings[rings.length>>1],rings.at(-2),rings.at(-1)];
    }
    for(let i=0;i<rings.length;i++){
      const [h,a,b,dx=0,dy=0,tone=color]=rings[i];
      for(let j=0;j<count;j++){
        const u=arc?arc*(j*2/n-1):2*Math.PI*j/n;
        const r=arc?1-.13*Math.pow(j*2/n-1,8):1;
        const l=a*r*curve(Math.cos(u),k)+dx, m=b*r*curve(Math.sin(u),k)+dy;
        if(axis==='z')pt(x+l,y+m,z+h,tone);
        if(axis==='y')pt(x+l,y+s*h,z-s*m,tone);
        if(axis==='x')pt(x+s*h,y+s*l,z+m,tone);
        if(i){
          const p=base+(i-1)*count+j,q=p+1-(j+1===count?count:0);
          if(j<n)index.push(p,q,q+count,p,q+count,p+count);
        }
      }
    }
    if(arc)return;
    for(const [i,sign] of [[0,-1],[rings.length-1,1]]){
      const b=base+i*n;
      for(let j=1;j<n-1;j++){
        if(sign===1)index.push(b,b+j,b+j+1);
        else index.push(b,b+j+1,b+j);
      }
    }
  }
  function plug(axis,s,o,width,a,b,col,k=1,n=12) {
    const d=width*.5, h=Math.min(d*.76,a*.32,b*.32);
    if(!low && Math.min(a,b)<16)n=8;
    const m=low?[[-d,a,b],[d,a,b]]:
      [[-d,a-h,b-h],[-d+h,a,b],[d-h,a,b],[d,a-h,b-h]];
    loft(axis,s,o,m,col,k,n);
  }
  function cap(x,y,z,s,r){
    plug('y',s,[x,y,z],r*1.9,r,r,edge);
    if(!low){
      plug('y',s,[x,y+s*r*.94,z],r*.25,r*.82,r*.82,porcelain);
      plug('y',s,[x,y+s*r*1.1,z],r*.10,r*.47,r*.47,carbon);
      plug('y',s,[x,y+s*r*1.15,z],r*.12,r*.31,r*.31,tin);
    }
  }
  function badge(x,z,s,big){
    const w=big?71:56;
    plug('x',s,[x,0,z],8,w,w*1.06,blue,.22,16);
    function stripe(h,l,a,b){
      const start=xyz.length/3;
      for(const [u,v] of [[-a,-b],[a,-b],[a,b],[-a,b]]){
        pt(x+s*5.4,s*(h+u)*w,z+w*(l+v),white);
      }
      index.push(start,start+1,start+2,start,start+2,start+3);
    }
    if(!low)for(let i of [-1,1]){
      stripe(0,.94*i,.86,.019);
      stripe(.87*i,0,.019,.94);
    }
    if(big){
      for(let i of [-1,0,1])stripe(0,.53*i,.4,.103);
      for(let i of [-1,1])stripe(.292*i,.27*i,.108,.24);
    }else{
      stripe(.06,0,.142,.62);
      stripe(-.11,.51,.166,.112);
      stripe(.05,-.54,.35,.098);
    }
  }
  function head(big){
    const x=big?0:2,z=big?21:64,h=big?91:79;
    part(big?27:2);
    const o=[x,0,z];
    const rings=[[-.90,.42,.51],[-.79,.69,.72],[-.48,.86,.89],
      [-.14,.96,1],[.26,.95,1],[.51,.88,.93],[.74,.70,.77],
      [.9,.42,.54],[.95,.16,.20]];
    const profile=low?[rings[0],rings[2],rings[3],rings[4],rings[6],rings[8]]:rings;
    loft('z',1,o,profile.map(([a,b,d])=>[a*h,b*h,d*h,0,0,a<-.35?edge:porcelain]),porcelain,.78,20);
    loft('z',1,o,[[-.265,.91,.95],[-.208,1.002,1.025],[.265,1,1.022],[.348,.93,.976]]
      .map(([a,b,d])=>[a*h,b*h,d*h]),visor,.76,22,1.025);
    if(low){
      for(const s of [-1,1]){
        const first=xyz.length/3;
        for(let i=0;i<6;i++){
          const u=Math.PI*i/3;
          pt(x+h,h*(s*.31+.075*Math.cos(u)),z+h*(.08+.09*Math.sin(u)),cyan);
        }
        for(let i=1;i<5;i++)index.push(first,first+i,first+i+1);
      }
    }else{
      for(const s of [-1,1]){
        plug('y',s,[x-15,s*h*.976,z-6],9,.226*h,.226*h,rubber);
        for(let i=0;i<3;i++)plug('x',-1,[x-h*(.936-i*.01),h*(.28+i*.065)*s,z+h*.104],5,1.4,6,tin,.4,8);
        plug('y',s,[x-15,s*h*1.03,z-6],6,.172*h,.172*h,porcelain);
        plug('x',1,[x+h*.973,h*.31*s,z+h*.08],7,h*.115,h*.12,dark);
        plug('x',1,[x+h*1.005,h*.31*s,z+h*.08],4,h*.07,h*.084,cyan);
        plug('x',1,[x+h*.846,s*h*.082,z-h*.432],5,2.5,2.5,rubber);
      }
      plug('x',1,[x+h*1.006,0,z+h*.08],4,6,6,rubber);
      plug('x',1,[x+h*1.028,0,z+h*.08],2,3,3,carbon);
    }
  }
  function torso(big){
    part(big?25:0);
    const x=big?56:0;
    plug('z',1,[x,0,226],big?95:83,43,44,dark);
    if(!low)plug('z',1,[x,0,231],10,45,45,tin);
    const rings=big?
      [[-50,61,63],[-34,76,78],[28,91,100],[116,95,113],[181,85,117],[210,74,101],[225,53,71]]:
      [[-45,51,64],[-22,65,62],[42,68,84],[160,68,92],[198,62,88],[216,54,65]];
    loft('z',1,[x,0,0],rings,porcelain,.52,16);
    for(const s of [-1,1]){
      badge(x+s*(big?95:69),big?92:103,s,big);
      if(!low){
        const y=(big?112:90)*s;
        plug('y',s,[x,y,131],20,44,38,edge,.5);
        for(let i=0;i<3;i++)plug('y',s,[x-22,s*(big?110:88),67+8*i],7,15,1.8,rubber,.55,8);
        plug('x',s,[x+s*(big?84:65),0,big?186:180],8,21,3.5,rubber,.4);
      }
    }
    if(big){
      part(42);
      loft('z',1,[0,0,0],[[-110,41,42],[-89,54,50],[-47,46,46],[8,55,52],[44,60,60]],carbon,.82);
      if(!low)for(const t of [-57,-39,-21])plug('z',1,[0,0,t],9,55,54,rubber);
      part(44);
      loft('z',1,[0,0,0],[[-99,53,77],[-75,69,101],[-39,68,97],[-8,60,70],[3,53,52]],ice,.68);
    }else plug('y',1,[0,0,-57],130,49,52,ice);
    head(big);
  }
  function arm(big,s){
    const a=big?(s>0?28:35):(s>0?5:9);
    part(a);
    plug('y',s,[0,28*s,-4],big?89:94,big?49:42,big?48:42,ice,.85);
    part(a+1);
    const small=big?34:30;
    plug('y',s,[0,s*24,0],big?91:63,small,small,low?ice:dark);
    if(!low){
      plug('z',1,[0,0,0],small*2.1,small,small,porcelain);
      plug('z',1,[0,0,-s*small],9,small*.87,small*.87,tin);
      plug('z',1,[0,0,-s*(small+6)],5,small*.68,small*.68,porcelain);
      plug('z',1,[0,0,-s*(small+9)],3,small*.26,small*.26,rubber);
    }
    part(a+2);
    const off=big?-44:-9;
    loft('y',s,[0,0,0],[[off-8,29,29],[off,small+1,small],[71,small,small-1],[99,28,26],[108,22,23]],ice);
    part(a+3);
    plug('z',1,[0,0,0],small*2,small*1.04,small*1.04,edge);
    if(!low){
      plug('z',1,[0,0,-s*small],8,small*.72,small*.72,porcelain);
      plug('z',1,[0,0,-s*(small+5)],3,small*.42,small*.42,dark);
    }
    if(big) {
      loft('y',s,[0,0,0],[[7,29,28],[31,34,33],[78,36,36],[103,30,30]],ice);
      part(a+4);
      plug('y',s,[0,5*s,0],25,34,34,dark);
      loft('y',s,[0,0,0],[[14,32,32],[24,37,37],[60,36,36],[96,26,26],[105,25,25]],porcelain);
      part(a+6);
      plug('y',s,[0,0,0],48,24,24,rubber);
      plug('y',s,[0,48*s,0],76,27,30,ice,.66);
      if(!low){
        plug('y',s,[24,43*s,0],41,12,12,tin,.66);
        for(let i=-1;i<2;i++)plug('y',s,[6,(81+i*3)*s,18*i],24,21,8.4,edge,.45,8);
        plug('x',1,[26,42*s,0],6,8,8,dark);
        plug('x',1,[29,42*s,0],4,5,5,tin);
      }
    }else{
      loft('y',s,[0,0,0],[[12,21,21],[33,27,27],[111,23,23],[136,16,16]],ice);
      if(!low)plug('y',s,[0,126*s,0],12,22,22,rubber);
      plug('y',s,[0,150*s,0],44,22,23,edge,.68);
    }
  }
  function leg(big,s){
    const a=big?(s>0?45:51):(s>0?13:19);
    part(a);
    plug('z',1,[0,(big?21:0)*s,big?-31:-5],big?93:59,big?43:32,big?45:34,edge);
    plug('y',s,[0,(big?14:0)*s,0],big?110:74,big?47:39,big?47:39,ice);
    if(!low){
      plug('y',s,[0,(big?68:35)*s,0],9,big?33:28,big?33:28,tin);
      plug('y',s,[0,(big?73:40)*s,0],6,big?29:23,big?29:23,porcelain);
      plug('y',s,[0,(big?76:43)*s,0],3,9,9,dark);
    }
    part(a+1);
    plug('z',1,[0,0,-31],big?109:83,big?47:41,big?47:40,ice);
    if(!low)plug('z',1,[big?4:9,0,big?-75:-49],12,big?47:40,big?48:41,rubber);
    part(a+2);
    const ring=big?
      [[-214,39,38,-28],[-181,44,40,-23],[-110,51,49,-8],[-45,52,48,1],[-20,51,46],[-10,46,44]]:
      [[-125,34,33,-14],[-96,43,41,-11],[-49,47,42,-4],[-15,43,40],[-8,41,39]];
    loft('z',1,[0,0,0],ring,porcelain,.81);
    part(a+3);
    const r=big?49:41;
    cap(0,0,0,s,r);
    const shin=big?
      [[-326,23,25,29],[-303,33,31,30],[-221,39,37,23],[-130,51,43,17],[-83,55,47,12],[-49,48,44,9],[-24,36,38,7]]:
      [[-231,19,19],[-204,28,28],[-132,30,29,-3],[-81,36,35,-6],[-23,34,30]];
    loft('z',1,[0,0,0],shin,ice,.68);
    if(!low){
      plug('z',1,[big?34:3,0,big?-262:-187],big?114:84,17,19,tin);
      plug('z',1,[big?30:0,0,big?-320:-223],35,26,26,rubber);
      plug('x',1,[big?43:36,0,-10],18,big?35:28,big?36:32,ice,.58);
      for(let i=0;i<3;i++)plug('y',s,[big?9:-6,(big?45:33)*s,(big?-83:-67)-i*7],6,13-i*1.8,1.6,tin,.45,8);
    }
    part(a+5);
    const shoe=big?rubber:ice,d=big?-31:-38;
    loft('z',1,[0,0,0],[[d,big?107:90,big?40:36,big?42:27,0,carbon],
      [d+10,big?109:92,big?41:36,big?42:27,0,carbon],[d+15,big?109:92,big?41:36,big?42:27],
      [d+29,big?100:86,big?40:35,big?39:23],[d+37,big?80:65,big?36:33,big?25:15],
      [d+56,big?40:32,big?34:27,0]],shoe,.59);
    if(!low){
      plug('y',s,[0,0,3],58,24,25,edge);
      if(!big){
        for(let i=0;i<3;i++)plug('z',1,[39+11*i,0,-1.5-i],8,2.5,19-i,tin,.5,8);
      }
      plug('y',s,[0,31*s,3],4,13,13,dark);
    }
  }
  for(const big of [false,true]){
    torso(big);
    for(const s of [-1,1]){arm(big,s);leg(big,s)}
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(skin,4));
  geo.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}
