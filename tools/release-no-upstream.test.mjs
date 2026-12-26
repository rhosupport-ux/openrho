// The release scripts never reach OpenCode's servers (OpenRho is a hard fork): a real upload or update registration
// stops with a clear error, and every URL they print names our release host. node --test tools/release-no-upstream.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const release = fileURLToPath(new URL('../.github/release/', import.meta.url));
const SCRIPTS = ['lib.sh', 'publish-desktop.sh', 'render-homebrew.sh', 'render-winget.sh', 'backfill-blockmaps.sh'];

const run = (script, env) =>
  spawnSync('bash', ['-c', script], { cwd: release, encoding: 'utf8', env: { PATH: process.env.PATH, OPENRHO_VERSION: '9.9.9', OPENRHO_CHANNEL: 'latest', ...env } });

test('the release scripts name no OpenCode server, tap or issue tracker', () => {
  for (const file of SCRIPTS) {
    const text = readFileSync(join(release, file), 'utf8');
    assert.doesNotMatch(text, /opencode\.ai|anomalyco|anoma\.ly|opencode-production-files/, file);
  }
});

test('a real upload stops: nothing is sent to a server we do not own', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'rel-')), 'a.zip');
  writeFileSync(file, 'x');
  const result = run(`. ./lib.sh; upload_files '${file}'`, { OPENRHO_RELEASE_BASE: 'https://models.rhobear.ai/releases' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /does not publish to servers that are not ours/);
});

test('a real update registration stops', () => {
  const result = run(`. ./lib.sh; publish_update desktop opencode '{}'`, {});
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /does not publish to servers that are not ours/);
});

test('without OPENRHO_RELEASE_BASE the base URL fails loudly instead of defaulting', () => {
  const result = run('. ./lib.sh; release_base', {});
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /OPENRHO_RELEASE_BASE/);
});

test('a dry run prints our release host in the file map', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'rel-')), 'a.zip');
  writeFileSync(file, 'x');
  const result = run(`. ./lib.sh; upload_files '${file}'`, { OPENRHO_DRY_RUN: 'true', OPENRHO_DRY_RUN: 'true', OPENRHO_RELEASE_BASE: 'https://models.rhobear.ai/releases/' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /https:\/\/models\.rhobear\.ai\/releases\/bin\/9\.9\.9\/a\.zip/);
});

test('every workflow that runs the release scripts sets OPENRHO_RELEASE_BASE', () => {
  for (const file of ['release.yml', 'release-cli-rs.yml', 'backfill-blockmaps.yml']) {
    const text = readFileSync(join(release, '..', 'workflows', file), 'utf8');
    assert.match(text, /OPENRHO_RELEASE_BASE: https:\/\/models\.rhobear\.ai\/releases/, file);
  }
});
