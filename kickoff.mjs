// The wire stream groups the low and high bytes of 16-bit pose deltas.
// Restore each original sample once at load time, before pose interpolation.
export function decodeMotion(split) {
  if (split.length%14) throw new Error('Incomplete poses');
  const data = new Int16Array(split.length/2);
  for (let i=0; i<data.length; i++) {
    const diff = split[i] | (split[i+data.length] << 8);
    data[i] = diff + (i<7 ? 0 : data[i-7]);
  }
  return new Uint8Array(data.buffer);
}

// The shared K1 motion is followed by five T2 tracks in replay order.
// Only the centre track is needed until the user opens the array.
export function layout(raw) {
  const [k1,t2,w,h] = new Uint16Array(raw,0,4);
  const prefix = 8 + w*h*12;
  const stride = 101*7*2;
  const start = prefix + k1*stride;
  const center = start + 2*t2*stride;
  return {prefix,start,center,end:center+t2*stride,size:start+5*t2*stride};
}

export function addTracks(raw,buffer) {
  const {start,center,end,size} = layout(raw);
  if (buffer.byteLength !== size-start-(end-center)) throw new Error('Incomplete tracks');
  const bytes = decodeMotion(new Uint8Array(buffer));
  const out = new Uint8Array(raw);
  out.set(bytes.subarray(0,center-start),start);
  out.set(bytes.subarray(center-start),end);
}

export function unpack(buffer) {
  const header = new DataView(buffer);
  const size = header.getUint32(0, true);
  const gridEnd = 8 + size + header.getUint32(4, true);
  if (gridEnd >= buffer.byteLength) throw new Error('Incomplete kickoff data');
  const {prefix,start,center,end,size:full} = layout(buffer.slice(8,16));
  const raw = new ArrayBuffer(full);
  const out = new Uint8Array(raw);
  out.set(new Uint8Array(buffer,8,prefix));
  const poses = decodeMotion(new Uint8Array(buffer,8+prefix,size-prefix));
  if (size === full) out.set(poses,prefix);
  else {
    if (size !== start+end-center) throw new Error('Incomplete motion data');
    out.set(poses.subarray(0,start-prefix),prefix);
    out.set(poses.subarray(start-prefix),center);
  }
  return {
    raw,
    gridData: buffer.slice(8 + size, gridEnd),
    records: JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, gridEnd)))
  };
}
