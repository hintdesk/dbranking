import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { fetchPage, update } from '../scripts/update.mjs';

const consensusHtml = '<span class="posts-filter-count">1 databases, ranked.</span><span class="posts-filter-updated"><time datetime="2026-12-01T00:00:00Z"></time></span><section class="rankings-panel"><div class="job-row"><span class="company-rank">3</span><a class="local-company">TestDB</a></div></section>';
const pages = {
  'https://db-engines.com/en/ranking': '<table class="dbi"><tr><td>1 systems in ranking, December 2026<tr><td>1.<th><a href="/en/system/TestDB">TestDB</a><th>Relational</table>',
  'https://db-rankings.brandur.org/': '<button class="month">November 2026</button><button class="filter" data-category=""><span class="count">1</span></button><table class="rankings"><tr><td class="rank">2</td><th class="name">TestDB</th></tr></table>',
};

test('prefers the live Consensus ranking over the saved HTML', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    const savedHtml = join(dir, 'consensus.html');
    await writeFile(savedHtml, consensusHtml.replace('>3</span>', '>8</span>'));
    await writeFile(join(dir, '12.2026.json'), 'old data');
    const requests = [];
    const snapshot = await update({
      directory: dir,
      consensusFallback: savedHtml,
      fetchConsensus: async url => {
        assert.equal(url, 'https://theconsensus.dev/databases.html');
        return consensusHtml;
      },
      now: new Date('2026-12-15T00:00:00Z'),
      fetchPage: async url => {
        requests.push(url);
        return pages[url];
      },
    });
    assert.deepEqual(requests.sort(), [
      'https://db-engines.com/en/ranking',
      'https://db-rankings.brandur.org/',
    ]);
    assert.equal(snapshot.sources.consensus.access, 'direct');
    assert.equal(snapshot.sources.consensus.period, '2026-12-01T00:00:00Z');
    assert.equal(snapshot.rankings[0].sourceRanks.consensus, 3);
    const saved = JSON.parse(await readFile(join(dir, '12.2026.json'), 'utf8'));
    assert.equal(saved.sources.consensus.access, 'direct');
    assert.equal(saved.rankings[0].name, 'TestDB');
    assert.equal(saved.rankings[0].score, 1 / 61 + 1 / 62 + 1 / 63);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('uses saved Consensus HTML when live fetch fails or returns invalid data', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    const savedHtml = join(dir, 'consensus.html');
    await writeFile(savedHtml, consensusHtml);
    for (const fetchConsensus of [
      async () => { throw new Error('HTTP 403'); },
      async () => '<html>invalid</html>',
    ]) {
      const snapshot = await update({
        directory: dir,
        consensusFallback: savedHtml,
        fetchConsensus,
        now: new Date('2026-12-15T00:00:00Z'),
        fetchPage: async url => pages[url],
      });
      assert.equal(snapshot.sources.consensus.access, 'file');
      assert.equal(snapshot.rankings[0].sourceRanks.consensus, 3);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a failed source leaves an existing monthly snapshot untouched', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    const file = join(dir, '12.2026.json');
    const savedHtml = join(dir, 'consensus.html');
    await writeFile(file, 'previous data');
    await writeFile(savedHtml, consensusHtml);
    await assert.rejects(update({ directory: dir, consensusFallback: savedHtml, fetchConsensus: async () => consensusHtml, now: new Date('2026-12-15T00:00:00Z'), fetchPage: async () => { throw new Error('HTTP 403'); } }), /403/);
    assert.equal(await readFile(file, 'utf8'), 'previous data');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a missing or invalid saved Consensus file leaves the existing snapshot untouched', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    const file = join(dir, '12.2026.json');
    const savedHtml = join(dir, 'consensus.html');
    await writeFile(file, 'previous data');
    const options = { directory: dir, consensusFallback: savedHtml, fetchConsensus: async () => { throw new Error('Live unavailable'); }, now: new Date('2026-12-15T00:00:00Z'), fetchPage: async url => pages[url] };
    await assert.rejects(update(options), /consensus\.html/);
    assert.equal(await readFile(file, 'utf8'), 'previous data');
    await writeFile(savedHtml, '<html>invalid</html>');
    await assert.rejects(update(options), /Consensus/);
    assert.equal(await readFile(file, 'utf8'), 'previous data');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('fetchPage times out when a response body stalls', async () => {
  const server = createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.write('partial');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const start = performance.now();
    await assert.rejects(fetchPage(`http://127.0.0.1:${server.address().port}`, 400), /abort|timeout/i);
    const elapsed = performance.now() - start;
    assert.ok(elapsed >= 300 && elapsed < 2000, `timeout took ${elapsed} ms`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
