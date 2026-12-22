import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { fetchPage, update } from '../scripts/update.mjs';

const api = 'https://archive.org/wayback/available?url=https://theconsensus.dev/databases.html';
const direct = 'https://theconsensus.dev/databases.html';
const archived = 'https://web.archive.org/web/20261219235112/https://theconsensus.dev/databases.html';
const archivedHttp = archived.replace('https://web.archive.org', 'http://web.archive.org');
const consensusHtml = '<span class="posts-filter-count">1 databases, ranked.</span><span class="posts-filter-updated"><time datetime="2026-12-01T00:00:00Z"></time></span><section class="rankings-panel"><div class="job-row"><span class="company-rank">3</span><a class="local-company">TestDB</a></div></section>';
const pages = {
  'https://db-engines.com/en/ranking': '<table class="dbi"><tr><td>1 systems in ranking, December 2026<tr><td>1.<th><a href="/en/system/TestDB">TestDB</a><th>Relational</table>',
  'https://db-rankings.brandur.org/': '<button class="month">November 2026</button><button class="filter" data-category=""><span class="count">1</span></button><table class="rankings"><tr><td class="rank">2</td><th class="name">TestDB</th></tr></table>',
  [direct]: '<html>blocked</html>',
  [api]: JSON.stringify({ archived_snapshots: { closest: { status: '200', available: true, url: archivedHttp, timestamp: '20261219235112' } } }),
  [archived]: consensusHtml,
};

test('uses the direct Consensus ranking without requesting Wayback', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    const requests = [];
    const snapshot = await update({
      directory: dir,
      consensusFallback: join(dir, 'missing.html'),
      now: new Date('2026-12-15T00:00:00Z'),
      fetchPage: async url => {
        requests.push(url);
        return url === direct ? consensusHtml : pages[url];
      },
    });
    assert.equal(snapshot.sources.consensus.access, 'direct');
    assert.equal(snapshot.sources.consensus.period, '2026-12-01T00:00:00Z');
    assert.equal(snapshot.rankings[0].sourceRanks.consensus, 3);
    assert.ok(requests.includes(direct));
    assert.ok(!requests.includes(api));
    assert.ok(!requests.includes(archived));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('falls back to Wayback when the direct Consensus request fails or has invalid HTML', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    for (const fail of ['request', 'html']) {
      const requests = [];
      const snapshot = await update({
        directory: dir,
        consensusFallback: join(dir, 'missing.html'),
        now: new Date('2026-12-15T00:00:00Z'),
        fetchPage: async url => {
          requests.push(url);
          if (url === direct && fail === 'request') throw new Error('HTTP 403');
          return pages[url];
        },
      });
      assert.equal(snapshot.sources.consensus.access, 'archive');
      assert.ok(requests.indexOf(direct) < requests.indexOf(api));
      assert.ok(requests.includes(direct));
      assert.ok(requests.includes(archived));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a failed source leaves an existing monthly snapshot untouched', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    const file = join(dir, '12.2026.json');
    await writeFile(file, 'previous data');
    await assert.rejects(update({ directory: dir, now: new Date('2026-12-15T00:00:00Z'), fetchPage: async () => { throw new Error('HTTP 403'); } }), /403/);
    assert.equal(await readFile(file, 'utf8'), 'previous data');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a successful update replaces the monthly snapshot with fused source data', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    await writeFile(join(dir, '12.2026.json'), 'old data');
    await update({ directory: dir, now: new Date('2026-12-15T00:00:00Z'), fetchPage: async url => pages[url] });
    const saved = JSON.parse(await readFile(join(dir, '12.2026.json'), 'utf8'));
    assert.equal(saved.rankings[0].name, 'TestDB');
    assert.equal(saved.rankings[0].score, 1 / 61 + 1 / 62 + 1 / 63);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('uses the saved Consensus HTML on HTTP failure and records its provenance', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    const fallback = join(dir, 'consensus.html');
    await writeFile(fallback, consensusHtml);
    let archiveTimeout;
    const snapshot = await update({
      directory: dir,
      consensusFallback: fallback,
      now: new Date('2026-12-15T00:00:00Z'),
      fetchPage: async (url, timeout) => {
        if (url === archived) {
          archiveTimeout = timeout;
          throw new Error('HTTP 403');
        }
        return pages[url];
      },
    });
    assert.equal(archiveTimeout, 400);
    assert.equal(snapshot.sources.consensus.access, 'file');
    assert.equal(snapshot.sources.consensus.period, '2026-12-01T00:00:00Z');
    assert.equal(snapshot.rankings[0].sourceRanks.consensus, 3);
    const saved = JSON.parse(await readFile(join(dir, '12.2026.json'), 'utf8'));
    assert.equal(saved.sources.consensus.access, 'file');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('uses the closest archived Consensus ranking when available', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    const snapshot = await update({ directory: dir, consensusFallback: join(dir, 'missing.html'), now: new Date('2026-12-15T00:00:00Z'), fetchPage: async (url, timeout) => {
      if (url === archived) assert.equal(timeout, 400);
      assert.ok(url in pages, `Unexpected URL ${url}`);
      return pages[url];
    } });
    assert.equal(snapshot.sources.consensus.access, 'archive');
    assert.equal(snapshot.sources.consensus.archiveUrl, archived);
    assert.equal(snapshot.sources.consensus.archiveTimestamp, '20261219235112');
    assert.equal(snapshot.sources.consensus.period, '2026-12-01T00:00:00Z');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('uses saved HTML when the archived response has no valid ranking', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    const fallback = join(dir, 'consensus.html');
    await writeFile(fallback, consensusHtml);
    const snapshot = await update({
      directory: dir,
      consensusFallback: fallback,
      now: new Date('2026-12-15T00:00:00Z'),
      fetchPage: async url => url === archived ? '<html>blocked</html>' : pages[url],
    });
    assert.equal(snapshot.sources.consensus.access, 'file');
    assert.equal(snapshot.rankings[0].sourceRanks.consensus, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('does not overwrite a snapshot if both archived and saved Consensus data are invalid', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    const file = join(dir, '12.2026.json');
    const fallback = join(dir, 'consensus.html');
    await writeFile(file, 'previous data');
    await writeFile(fallback, '<html>invalid</html>');
    await assert.rejects(update({ directory: dir, consensusFallback: fallback, now: new Date('2026-12-15T00:00:00Z'), fetchPage: async url => url === archived ? '<html>blocked</html>' : pages[url] }), /Consensus/);
    assert.equal(await readFile(file, 'utf8'), 'previous data');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a missing saved file fails without overwriting the existing snapshot', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    const file = join(dir, '12.2026.json');
    await writeFile(file, 'previous data');
    await assert.rejects(update({
      directory: dir,
      consensusFallback: join(dir, 'missing.html'),
      now: new Date('2026-12-15T00:00:00Z'),
      fetchPage: async url => {
        if (url === archived) throw new Error('HTTP 403');
        return pages[url];
      },
    }), /missing\.html/);
    assert.equal(await readFile(file, 'utf8'), 'previous data');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a stalled response body times out after 400 ms and triggers the saved HTML', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  const server = createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.write('partial');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const fallback = join(dir, 'consensus.html');
    await writeFile(fallback, consensusHtml);
    const start = performance.now();
    const snapshot = await update({
      directory: dir,
      consensusFallback: fallback,
      now: new Date('2026-12-15T00:00:00Z'),
      fetchPage: (url, timeout) => url === archived
        ? fetchPage(`http://127.0.0.1:${server.address().port}`, timeout)
        : Promise.resolve(pages[url]),
    });

    const elapsed = performance.now() - start;
    assert.ok(elapsed >= 300 && elapsed < 2000, `timeout took ${elapsed} ms`);
    assert.equal(snapshot.sources.consensus.access, 'file');
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});

test('uses saved HTML when no archived snapshot exists', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    const fallback = join(dir, 'consensus.html');
    await writeFile(fallback, consensusHtml);
    const snapshot = await update({
      directory: dir,
      consensusFallback: fallback,
      now: new Date('2026-12-15T00:00:00Z'),
      fetchPage: async url => url === api ? '{"archived_snapshots":{}}' : pages[url],
    });
    assert.equal(snapshot.sources.consensus.access, 'file');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('rejects archived URLs for a different host or target', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'db-ranking-'));
  try {
    const fallback = join(dir, 'consensus.html');
    await writeFile(fallback, consensusHtml);
    const cases = [
      'https://example.com/web/20261219235112/https://theconsensus.dev/databases.html',
      'https://web.archive.org/web/20261219235112/https://example.com/',
    ];
    for (const url of cases) {
      const metadata = JSON.stringify({ archived_snapshots: { closest: { status: '200', available: true, url, timestamp: '20261219235112' } } });
      const requests = [];
      const snapshot = await update({
        directory: dir,
        consensusFallback: fallback,
        now: new Date('2026-12-15T00:00:00Z'),
        fetchPage: async requested => {
          requests.push(requested);
          return requested === api ? metadata : pages[requested];
        },
      });
      assert.equal(snapshot.sources.consensus.access, 'file');
      assert.ok(!requests.includes(url));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
