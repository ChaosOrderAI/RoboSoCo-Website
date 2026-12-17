// Run from the site root with esbuild 0.25.12 on PATH. No network or image conversion.
import { readFileSync as read, writeFileSync as write } from 'node:fs';
import { execFileSync as exec } from 'node:child_process';
import assert from 'node:assert/strict';
import { rearrange, restoreScene } from '../../scene-pack.mjs';
import { unpack, layout, addTracks } from '../../kickoff.mjs';

const players = read('players.bin');
const grid = read('models/grid.bin');
const records = read('media/trajectories.json');
const {prefix,start,center,end} = layout(Uint8Array.from(players).buffer);
function deltas(bytes) {
  const encoded = Buffer.alloc(bytes.length);
  const count = bytes.length/2;
  for (let i=0; i<count; i++) {
    const delta = bytes.readInt16LE(2*i) - (i<7 ? 0 : bytes.readInt16LE(2*i-14));
    encoded[i] = delta & 255;
    encoded[count+i] = (delta>>8) & 255;
  }
  return encoded;
}
function pack(motion) {
  const header = Buffer.alloc(8);
  header.writeUInt32LE(prefix+motion.length, 0);
  header.writeUInt32LE(grid.length, 4);
  return Buffer.concat([header,players.subarray(0,prefix),deltas(motion),grid,records]);
}
const near = pack(Buffer.concat([players.subarray(prefix,start),players.subarray(center,end)]));
const variants = deltas(Buffer.concat([players.subarray(start,center),players.subarray(end)]));
const full = pack(players.subarray(prefix));
for (const data of [near,full]) {
  const decoded = unpack(Uint8Array.from(data).buffer);
  const raw = Buffer.from(decoded.raw);
  assert(raw.subarray(0,start).equals(players.subarray(0,start)));
  assert(raw.subarray(center,end).equals(players.subarray(center,end)));
  if (data === near) addTracks(decoded.raw,Uint8Array.from(variants).buffer);
  assert(raw.equals(players));
  assert(Buffer.from(decoded.gridData).equals(grid));
  assert.deepEqual(decoded.records,JSON.parse(records));
}
write('kickoff.bin',full);
write('near-kickoff.bin',near);
write('variants.bin',variants);

// Split out the original WebP as a separate, cacheable transfer. Never
// re-encode the textures or quantize vertices to save bandwidth.
const source = read('scenery.bin');
const scene = Buffer.from(source);
rearrange(scene,true);
const startMap = 4 + scene.readUInt32LE(0);
const turf = JSON.parse(scene.subarray(4,startMap)).parts.find(p=>p.layer==='turf');
assert.equal(turf.map[0],0);
const grass = scene.subarray(startMap,startMap+turf.map[1]);
const cut = Math.ceil(grass.length/2);
write('turf-a.bin',grass.subarray(0,cut));
write('turf-b.bin',grass.subarray(cut));
const base = Buffer.concat([scene.subarray(0,startMap),scene.subarray(startMap+grass.length)]);
assert(Buffer.from(restoreScene(base,grass.subarray(0,cut),grass.subarray(cut))).equals(source));
write('base-scenery.bin',base);

assert.equal(exec('esbuild',['--version'],{encoding:'utf8'}).trim(),'0.25.12');
exec('esbuild',['pitch.js','--bundle','--format=esm','--target=es2022','--minify','--supported:template-literal=false','--outfile=pitch.bundle.js']);
// Stream the UI and engine before the original motion and texture bytes.
const app = exec('esbuild',['main.js','--bundle','--format=esm','--target=es2022','--minify','--supported:template-literal=false'],{encoding:'utf8'});
function data(id,bytes) {
  const text = bytes.toString('base64');
  assert(Buffer.from(text,'base64').equals(bytes));
  return '<script type="application/octet-stream" id="opening-'+id+'" data-size="'+bytes.length+'">'+text+'</script>';
}
// Put the font rules after the scene. The browser can paint the title
// without waiting for fonts or scheduling them ahead of the camera.
const css = read('style.css','utf8');
const faces = css.match(/^@font-face.*$/gm);
assert.equal(faces.length,2);
const payload = [
  data('motion',near),
  '<script>window.roboSoCoMotion?.()</script>',
  data('base',base),
  data('turf',grass.subarray(0,cut)),
  data('turf-end',grass.subarray(cut)),
  '<style id="site-fonts">\n'+faces.join('\n')+'\n</style>'
].join('\n');
assert(!/<\/script/i.test(app));
const html = read('index.html','utf8')
  .replace(/(<img id="brand-mark" src=")[^"]+"/,'$1data:image/svg+xml;base64,'+read('brand.svg').toString('base64')+'"')
  .replace(/<script id="site-app" type="module" async>[\s\S]*?(?=\n\s*<\/body>)/,()=>'<script id="site-app" type="module" async>'+app+'</script>\n'+payload)
  .replace(/<style id="site-style">[\s\S]*?<\/style>/,()=>'<style id="site-style">\n' + css.replace(/^@font-face.*\n/gm,'') + '</style>')
  .replace(/(<h1 id="title"><img src=")[^"]+"/,'$1data:image/svg+xml;base64,'+read('wordmark.svg').toString('base64')+'"');
assert(html.includes(app) && html.includes(payload));
write('index.html',html);
