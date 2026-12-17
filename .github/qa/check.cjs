const {run, plan} = require('./browser.cjs');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function test() {
  const out = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'website-qa-'));
  const results = [];
  await run(path.resolve(__dirname, '../..'), out, false, result => {
    results.push(result);
    if (!result.ok) console.error(result.failure, result.errors);
  });
  assert.deepEqual(results.map(r => r.name), plan(false));
  assert(results.length >= 14 && results.every(r => r.ok && r.images.length > 0));
  console.log('All browser scenarios passed:', results.length);
}
test().catch(error => {console.error(error); process.exitCode = 1});
