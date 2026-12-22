import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../scripts/build.mjs';

test('build publishes a chronological manifest and copies monthly data', async () => {
  const root = await mkdtemp(join(tmpdir(), 'db-build-'));
  try {
    await mkdir(join(root, 'site'));
    await mkdir(join(root, 'data'));
    await writeFile(join(root, 'site', 'index.html'), 'site');
    await writeFile(join(root, 'data', '01.2027.json'), '{"month":"01.2027","rankings":[]}');
    await writeFile(join(root, 'data', '12.2026.json'), '{"month":"12.2026","rankings":[]}');
    await build(root);
    assert.deepEqual(JSON.parse(await readFile(join(root, '_site', 'data', 'index.json'), 'utf8')), ['12.2026.json', '01.2027.json']);
    assert.equal(await readFile(join(root, '_site', 'index.html'), 'utf8'), 'site');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
