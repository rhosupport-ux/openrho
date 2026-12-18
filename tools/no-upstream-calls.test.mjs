// The upstream guard (tools/no-upstream-calls.mjs): a built OpenRho carries no OpenCode address or brand, inside
// plain files, app.asar archives and binaries alike, except what .upstream-allow lets through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hitsIn, readAllow } from '../tools/no-upstream-calls.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
// Spelled in pieces, so this file is not itself a hit when the guard scans the repo's tools.
const domain = ['opencode', 'ai'].join('.');
const brand = ['Open', 'Code'].join('');

/** An asar archive as electron-builder writes it: a pickled JSON header, then the files' bytes. */
function asar(files) {
  const tree = { files: {} };
  let offset = 0;
  const data = [];
  for (const [name, text] of Object.entries(files)) {
    const bytes = Buffer.from(text);
    tree.files[name] = { size: bytes.length, offset: String(offset) };
    offset += bytes.length;
    data.push(bytes);
  }
  const json = Buffer.from(JSON.stringify(tree));
  const padded = Math.ceil(json.length / 4) * 4;
  const header = Buffer.alloc(16 + padded);
  header.writeUInt32LE(4, 0);
  header.writeUInt32LE(8 + padded, 4);
  header.writeUInt32LE(4 + padded, 8);
  header.writeUInt32LE(json.length, 12);
  json.copy(header, 16);
  return Buffer.concat([header, ...data]);
}

function run(dir, allow) {
  return spawnSync(process.execPath, [join(root, 'tools/no-upstream-calls.mjs'), ...(allow ? ['--allow', allow] : []), dir], { encoding: 'utf8' });
}

test('finds the upstream domains and the brand, not the lowercase plugin-compat names', () => {
  assert.deepEqual(hitsIn(`fetch("https://${domain}/changelog.json")`).map((h) => h.term), [domain]);
  assert.deepEqual(hitsIn('models.dev/api.json and opncd.ai/s/x').map((h) => h.term), ['models.dev', 'opncd.ai']);
  assert.deepEqual(hitsIn(`Welcome to ${brand}`).map((h) => h.term), [brand]);
  assert.deepEqual(hitsIn('import { tool } from "@opencode-ai/plugin"; read("opencode.json")'), []);
});

test('fails on a hit in a plain file, an asar entry or a binary, and names where', () => {
  const dir = mkdtempSync(join(tmpdir(), 'upstream-'));
  try {
    mkdirSync(join(dir, 'resources'));
    writeFileSync(join(dir, 'resources', 'app.asar'), asar({ 'main.js': 'ok()', 'renderer.js': `open("https://${domain}/go")` }));
    writeFileSync(join(dir, 'rho'), Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(`${brand} upgrade failed`), Buffer.from([0])]));
    const r = run(dir);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /resources\/app\.asar!renderer\.js: opencode\.ai/);
    assert.match(r.stdout, /rho: OpenCode/);
    assert.doesNotMatch(r.stdout, /main\.js/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('each listed literal allows one occurrence, so a copy of it is still a hit', () => {
  const credit = `Built on ${brand} (MIT)`;
  assert.deepEqual(hitsIn(`${credit}; ${credit}`, [credit]).map((h) => h.index), [credit.length + 2 + 'Built on '.length]);
  assert.deepEqual(hitsIn(`${credit}; ${credit}`, [credit, credit]), []);
});

test('an allowed literal passes; the same term elsewhere still fails', () => {
  const dir = mkdtempSync(join(tmpdir(), 'upstream-'));
  try {
    const allow = join(dir, 'allow');
    writeFileSync(allow, `# credit\nBuilt on ${brand} (MIT)\n`);
    assert.deepEqual(readAllow(allow), [`Built on ${brand} (MIT)`]);
    mkdirSync(join(dir, 'app'));
    writeFileSync(join(dir, 'app', 'about.js'), `text("Built on ${brand} (MIT)")`);
    assert.equal(run(join(dir, 'app'), allow).status, 0);
    writeFileSync(join(dir, 'app', 'help.js'), `text("${brand} help")`);
    assert.equal(run(join(dir, 'app'), allow).status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
