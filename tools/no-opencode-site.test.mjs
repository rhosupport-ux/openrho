// OpenCode's own website (services/site) and its deploy workflows are not part of OpenRho: we ship no OpenCode site.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

test('OpenCode’s site and its deploy workflows are gone', () => {
  for (const path of ['services/site', '.github/workflows/deploy-site.yml', '.github/workflows/check-docs.yml', '.github/release/deploy-site.sh'])
    assert.equal(existsSync(root + path), false, path);
});
