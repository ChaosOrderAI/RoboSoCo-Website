// Run from the site root with esbuild 0.25.12 on PATH. No network or image conversion.
import { readFileSync as read, writeFileSync as write } from 'node:fs';
import { execFileSync as exec } from 'node:child_process';
import assert from 'node:assert/strict';
import { unpack } from '../../kickoff.mjs';

const players = read('players.bin');
const grid = read('models/grid.bin');
const records = read('media/trajectories.json');
const prefix = 8 + 12 * players.readUInt16LE(4) * players.readUInt16LE(6);
const encoded = Buffer.from(players);
const count = (players.length-prefix)/2;
for (let i=0; i<count; i++) {
  const offset = prefix+2*i;
  const delta = players.readInt16LE(offset) - (i<7 ? 0 : players.readInt16LE(offset-14));
  encoded[prefix+i] = delta & 255;
  encoded[prefix+count+i] = (delta>>8) & 255;
}
const header = Buffer.alloc(8);
header.writeUInt32LE(players.length, 0);
header.writeUInt32LE(grid.length, 4);
const packed = Buffer.concat([header, encoded, grid, records]);
const decoded = unpack(Uint8Array.from(packed).buffer);
assert(Buffer.from(decoded.raw).equals(players));
assert(Buffer.from(decoded.gridData).equals(grid));
assert.deepEqual(decoded.records,JSON.parse(records));
write('kickoff.bin',packed);

assert.equal(exec('esbuild',['--version'],{encoding:'utf8'}).trim(),'0.25.12');
exec('esbuild',['pitch.js','--bundle','--format=esm','--target=es2022','--minify','--supported:template-literal=false','--outfile=pitch.bundle.js']);
// Ship the small UI controller with the document so slow connections can
// use the page even before the optional 3D bundle finishes downloading.
const app = exec('esbuild',['main.js','--bundle','--format=esm','--target=es2022','--minify','--external:./pitch.bundle.js*'],{encoding:'utf8'});
assert(!/<\/script/i.test(app));
const html = read('index.html','utf8')
  .replace(/(<img id="brand-mark" src=")[^"]+"/,'$1data:image/svg+xml;base64,'+read('brand.svg').toString('base64')+'"')
  .replace(/<script id="site-app" type="module">[\s\S]*?<\/script>/,()=>'<script id="site-app" type="module">'+app+'</script>')
  .replace(/<style id="site-style">[\s\S]*?<\/style>/,()=>'<style id="site-style">\n'+read('style.css','utf8')+'</style>')
  .replace(/(<h1 id="title"><img src=")[^"]+"/,'$1data:image/svg+xml;base64,'+read('wordmark.svg').toString('base64')+'"');
write('index.html',html);
