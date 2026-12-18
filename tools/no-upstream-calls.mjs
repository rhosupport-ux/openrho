// No upstream in a built OpenRho: OpenRho is a hard fork, so what ships never names OpenCode's servers (it would call
// them, or send people there) and never shows OpenCode's name, except the MIT notice and the About credit.
// usage: node tools/no-upstream-calls.mjs [--allow <file>] <built file or folder>...
//   exits 1 and prints "<file>[!<entry in app.asar>]: <term>: <context>" for every hit.
// Files are read as bytes, so compiled binaries (opencode-cli, rho) are checked as well as JS; each app.asar is opened
// and its entries checked one by one. Lowercase names that keep community plugins loading (@opencode-ai/plugin,
// opencode.json, .opencode/) are not terms here on purpose: OpenRho keeps loading the plugins people already use.
// The allow file (.upstream-allow at the repo root by default) lists exact literals, one per line, # for comments. Each
// line allows one occurrence in a file (or asar entry): a hit inside it passes, and a second copy is a hit again unless
// the literal is listed twice. Keep each literal as long as it can be.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Spelled in pieces, so this file is not itself a hit.
const TERMS = [['opencode', 'ai'].join('.'), ['opncd', 'ai'].join('.'), ['models', 'dev'].join('.'), ['Open', 'Code'].join('')];
const pattern = new RegExp(TERMS.map((t) => t.replace('.', '\\.')).map((t) => (/^[A-Z]/.test(t) ? `\\b${t}\\b` : t)).join('|'), 'g');

/** Every term in `text`, with where it sits; each listed literal covers its first not-yet-covered occurrence. */
export function hitsIn(text, allow = []) {
  const spans = [];
  const used = new Map();
  for (const literal of allow) {
    let at = used.get(literal) ?? -1;
    at = text.indexOf(literal, at + 1);
    if (at === -1) continue;
    used.set(literal, at);
    spans.push([at, at + literal.length]);
  }
  const hits = [];
  for (const m of text.matchAll(pattern)) {
    const allowed = spans.some(([from, to]) => from <= m.index && m.index + m[0].length <= to);
    if (!allowed) hits.push({ term: m[0], index: m.index, context: text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replace(/[^\x20-\x7e]/g, '.') });
  }
  return hits;
}

export function readAllow(file) {
  try {
    return readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

/** The entries of an asar archive: a pickled JSON header (size at 12, JSON at 16), then the files from 8 + its size. */
function* asarEntries(bytes) {
  const base = 8 + bytes.readUInt32LE(4);
  const header = JSON.parse(bytes.subarray(16, 16 + bytes.readUInt32LE(12)).toString('utf8'));
  function* walk(node, path) {
    for (const [name, child] of Object.entries(node.files ?? {})) {
      const at = path ? `${path}/${name}` : name;
      if (child.files) yield* walk(child, at);
      // Unpacked entries live beside the archive in app.asar.unpacked, which the folder walk reads.
      else if (!child.unpacked && !child.link) yield [at, bytes.subarray(base + Number(child.offset), base + Number(child.offset) + child.size)];
    }
  }
  yield* walk(header, '');
}

function* files(path) {
  if (statSync(path).isDirectory()) for (const name of readdirSync(path).sort()) yield* files(join(path, name));
  else yield path;
}

export function scan(targets, allow) {
  const out = [];
  for (const target of targets)
    for (const file of files(target)) {
      const bytes = readFileSync(file);
      const name = relative(statSync(target).isDirectory() ? target : join(target, '..'), file);
      const entries = file.endsWith('.asar') ? asarEntries(bytes) : [[undefined, bytes]];
      for (const [entry, data] of entries)
        for (const hit of hitsIn(data.toString('latin1'), allow)) out.push(`${name}${entry ? `!${entry}` : ''}: ${hit.term}: ${hit.context}`);
    }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--allow');
  const allowFile = at === -1 ? fileURLToPath(new URL('../.upstream-allow', import.meta.url)) : args.splice(at, 2)[1];
  if (!args.length) {
    console.error('usage: node tools/no-upstream-calls.mjs [--allow <file>] <built file or folder>...');
    process.exit(2);
  }
  const hits = scan(args, readAllow(allowFile));
  for (const hit of hits) console.log(hit);
  if (hits.length) console.error(`${hits.length} upstream name(s) in the build; fix them or, for the MIT notice and the About credit only, allow the exact literal in .upstream-allow`);
  process.exit(hits.length ? 1 : 0);
}
