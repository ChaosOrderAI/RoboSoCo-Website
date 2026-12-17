// The wire stream groups the low and high bytes of 16-bit pose deltas.
// Restore each original sample once at load time, before pose interpolation.
export function unpack(buffer) {
  const header = new DataView(buffer);
  const size = header.getUint32(0, true);
  const gridEnd = 8 + size + header.getUint32(4, true);
  if (gridEnd >= buffer.byteLength) throw new Error('Incomplete kickoff data');
  const raw = buffer.slice(8, 8 + size);
  const [, , w, h] = new Uint16Array(raw, 0, 4);
  const data = new Int16Array(raw, 8 + w*h*12);
  const split = new Uint8Array(buffer, 8 + data.byteOffset, data.byteLength);
  for (let i=0; i<data.length; i++) {
    const diff = split[i] | (split[i+data.length] << 8);
    data[i] = diff + (i<7 ? 0 : data[i-7]);
  }
  return {
    raw,
    gridData: buffer.slice(8 + size, gridEnd),
    records: JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, gridEnd)))
  };
}
