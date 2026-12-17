// Put like bytes together for HTTP compression. Copy the original IEEE
// float bytes verbatim, including UVs, normals and signed zeroes.
export function rearrange(bytes, encode) {
  const size = new DataView(bytes.buffer,bytes.byteOffset).getUint32(0,true);
  const start = 4+size;
  const {parts} = JSON.parse(new TextDecoder().decode(bytes.subarray(4,start)));
  const seen = new Set();
  for (const part of parts) {
    for (const [range,stride] of [[part.points,32],[part.indices,2]]) {
      if (!range || seen.has(range[0])) continue;
      const [offset,n] = range;
      if (n%stride || start+offset+n > bytes.length) throw new Error('Invalid scene geometry');
      seen.add(offset);
      const data = bytes.subarray(start+offset,start+offset+n);
      const src = Uint8Array.from(data);
      let k = 0;
      for (let lane=0; lane<stride; lane++) {
        for (let i=lane; i<n; i+=stride) {
          if (encode) data[k++] = src[i];
          else data[i] = src[k++];
        }
      }
    }
  }
}

export function restoreScene(base,a,b) {
  const start = 4 + new DataView(base.buffer,base.byteOffset).getUint32(0,true);
  const full = new Uint8Array(base.length+a.length+b.length);
  full.set(base.subarray(0,start));
  full.set(a,start);
  full.set(b,start+a.length);
  full.set(base.subarray(start),start+a.length+b.length);
  rearrange(full,false);
  return full.buffer;
}
