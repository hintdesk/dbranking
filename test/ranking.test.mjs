import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDbEngines, parseBrandur, parseConsensus, fuse, makeSnapshot } from '../scripts/ranking.mjs';

const primary = `<table class="dbi"><tr><td>3 systems in ranking, December 2026<tr><td>1.<td>1.<td>1.<th><a href="/en/system/PostgreSQL">PostgreSQL</a><th><a>Relational</a>, Multi-model <span class="info"><span class="infobox">Relational DBMS<br>Graph DBMS</span></span><td>1
<tr><td>2.<td>2.<td>2.<th><a href="/en/system/Microsoft+SQL+Server">Microsoft SQL Server</a><th><a>Relational</a><td>2
<tr><td>3.<td>3.<td>3.<th><a href="/en/system/Alone">Alone</a><th><a>Document</a><td>3</table>`;
const brandur = `<button class="month">November 2026</button><button class="filter" data-category="">All <span class="count">2</span></button><table class="rankings"><thead><tr><th class="name">Database</th></tr></thead><tbody>
<tr><td class="rank">1</td><th class="name"><a>Postgres</a></th></tr>
<tr><td class="rank">2</td><th class="name"><a>SQL Server</a></th></tr></tbody></table>`;
const consensus = `<span class="posts-filter-count">2 databases, ranked.</span><span class="posts-filter-updated"><time datetime="2026-12-21T14:08:39Z"></time></span><section class="rankings-panel"><div class="job-row"><span class="company-rank">1</span><a class="local-company">SQL Server</a></div><div class="job-row"><span class="company-rank">2</span><a class="local-company">PostgreSQL</a></div></section>`;

test('parses each source and calculates RRF for matches, preserving primary metadata', () => {
  const db = parseDbEngines(primary);
  const br = parseBrandur(brandur);
  const tc = parseConsensus(consensus);
  assert.equal(br.period, 'November 2026');
  assert.equal(tc.period, '2026-12-21T14:08:39Z');
  const rows = fuse(db.rows, br.rows, tc.rows);
  assert.deepEqual(rows.map(row => row.name), ['PostgreSQL', 'Microsoft SQL Server']);
  assert.equal(rows[0].type, 'Relational, Multi-model');
  assert.equal(rows[0].score, 1 / 61 + 1 / 61 + 1 / 62);
  assert.deepEqual(rows[1].sourceRanks, { dbEngines: 2, brandur: 2, consensus: 1 });
});

test('rejects empty or incomplete rankings rather than publishing partial data', () => {
  assert.throws(() => parseDbEngines('<html></html>'));
  assert.throws(() => parseBrandur('<table class="rankings"></table>'));
  assert.throws(() => parseConsensus('<section class="rankings-panel"><div class="job-row"></div></section>'));
  assert.throws(() => fuse([{ name: 'Only', rank: 1, type: 'Document' }], [], []));
});

test('snapshot uses UTC month and stores the original source periods', () => {
  const snapshot = makeSnapshot(parseDbEngines(primary), parseBrandur(brandur), parseConsensus(consensus), new Date('2026-12-15T00:00:00Z'));
  assert.equal(snapshot.month, '12.2026');
  assert.equal(snapshot.sources.brandur.period, 'November 2026');
  assert.equal(snapshot.sources.consensus.period, '2026-12-21T14:08:39Z');
  assert.equal(snapshot.rankings[0].rank, 1);
});

test('ignores embedded vendor badges and recognizes verified aliases', () => {
  const withBadge = primary.replace('PostgreSQL</a>', 'PostgreSQL <span class="info">Detailed vendor information</span></a>');
  const db = parseDbEngines(withBadge);
  assert.equal(db.rows[0].name, 'PostgreSQL');
  const matches = fuse([{ name: 'Oracle', rank: 1, type: 'Relational' }], [{ name: 'Oracle Database', rank: 1 }], [{ name: 'Oracle', rank: 1 }]);
  assert.equal(matches[0].sourceRanks.brandur, 1);
});

test('rejects source pages whose advertised totals do not match parsed rows', () => {
  assert.throws(() => parseDbEngines(primary.replace('3 systems', '4 systems')));
  assert.throws(() => parseBrandur(brandur.replace('class="count">2', 'class="count">3')));
  assert.throws(() => parseConsensus(consensus.replace('2 databases', '3 databases')));
});
