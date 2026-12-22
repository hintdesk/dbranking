import { parse } from 'parse5';
import { adapter } from 'parse5-htmlparser2-tree-adapter';

function parseDocument(html) {
  return parse(html, { treeAdapter: adapter });
}

const sources = {
  dbEngines: 'https://db-engines.com/en/ranking',
  brandur: 'https://db-rankings.brandur.org/',
  consensus: 'https://theconsensus.dev/databases.html',
};

function elements(node, predicate) {
  const found = [];
  function visit(current) {
    if (current.type === 'tag' && predicate(current)) found.push(current);
    for (const child of current.children ?? []) visit(child);
  }
  visit(node);
  return found;
}

function hasClass(node, name) {
  return (node.attribs?.class ?? '').split(/\s+/).includes(name);
}

function text(node) {
  if (!node) return '';
  if (node.type === 'text') return node.data;
  return (node.children ?? []).map(text).join('');
}

function clean(value) {
  return value.replace(/\s+/g, ' ').trim();
}

function one(node, predicate) {
  return elements(node, predicate)[0];
}

function validate(rows, label, expected) {
  if (!rows.length || rows.some(row => !row.name || !Number.isInteger(row.rank) || row.rank < 1)) {
    throw new Error(`${label}: invalid or empty ranking`);
  }
  if (expected !== undefined && rows.length !== expected) {
    throw new Error(`${label}: expected ${expected} rows, parsed ${rows.length}`);
  }
  const names = new Set(rows.map(row => normalize(row.name)));
  if (names.size !== rows.length) throw new Error(`${label}: duplicate database names`);
}

export function parseDbEngines(html) {
  const doc = parseDocument(html);
  const table = one(doc, node => node.name === 'table' && hasClass(node, 'dbi'));
  if (!table) throw new Error('DB-Engines: ranking table missing');
  const header = clean(text(table));
  const count = header.match(/(\d+)\s+systems in ranking,\s+([A-Za-z]+\s+\d{4})/);
  if (!count) throw new Error('DB-Engines: ranking count or period missing');
  const rows = [];
  for (const row of elements(table, node => node.name === 'tr')) {
    const cells = (row.children ?? []).filter(node => node.name === 'td' || node.name === 'th');
    const link = one(row, node => node.name === 'a' && /\/en\/system\//.test(node.attribs?.href ?? ''));
    if (!link) continue;
    const rank = Number.parseInt(clean(text(cells[0])), 10);
    const typeCell = cells.find((cell, index) => index > 0 && cells[index - 1] && one(cells[index - 1], node => node === link));
    const type = clean((typeCell?.children ?? []).filter(node => !(node.type === 'tag' && hasClass(node, 'info'))).map(text).join(''));
    if (!type) throw new Error(`DB-Engines: missing type for ${clean(text(link))}`);
    const name = clean((link.children ?? []).filter(node => !(node.type === 'tag' && hasClass(node, 'info'))).map(text).join(''));
    rows.push({ name, rank, type });
  }
  validate(rows, 'DB-Engines', Number(count[1]));
  return { rows, period: count[2] };
}

export function parseBrandur(html) {
  const doc = parseDocument(html);
  const table = one(doc, node => node.name === 'table' && hasClass(node, 'rankings'));
  if (!table) throw new Error('Brandur: ranking table missing');
  const rows = elements(table, node => node.name === 'tr').filter(row => one(row, node => hasClass(node, 'rank') && node.name === 'td')).map(row => ({
    rank: Number.parseInt(clean(text(one(row, node => node.name === 'td' && hasClass(node, 'rank')))), 10),
    name: clean(text(one(row, node => node.name === 'th' && hasClass(node, 'name')))),
  }));
  const allFilter = one(doc, node => node.name === 'button' && hasClass(node, 'filter') && node.attribs?.['data-category'] === '');
  const countText = clean(text(one(allFilter ?? doc, node => hasClass(node, 'count'))));
  if (!allFilter || !/^\d+$/.test(countText)) throw new Error('Brandur: ranking count missing');
  validate(rows, 'Brandur', Number(countText));
  const period = clean(text(one(doc, node => node.name === 'button' && hasClass(node, 'month'))));
  if (!period) throw new Error('Brandur: ranking period missing');
  return { rows, period };
}

export function parseConsensus(html) {
  const doc = parseDocument(html);
  const panel = one(doc, node => node.name === 'section' && hasClass(node, 'rankings-panel'));
  if (!panel) throw new Error('The Consensus: ranking panel missing');
  const rows = elements(panel, node => hasClass(node, 'job-row')).map(row => ({
    rank: Number.parseInt(clean(text(one(row, node => hasClass(node, 'company-rank')))), 10),
    name: clean(text(one(row, node => hasClass(node, 'local-company')))),
  }));
  const countText = clean(text(one(doc, node => hasClass(node, 'posts-filter-count'))));
  const count = countText.match(/(\d+)\s+databases,\s+ranked/i);
  if (!count) throw new Error('The Consensus: ranking count missing');
  validate(rows, 'The Consensus', Number(count[1]));
  const updated = one(doc, node => hasClass(node, 'posts-filter-updated'));
  const period = one(updated ?? doc, node => node.name === 'time')?.attribs?.datetime ?? null;
  return { rows, period };
}

const aliases = new Map([
  ['postgres', 'postgresql'],
  ['sql server', 'microsoft sql server'],
  ['cassandra', 'apache cassandra'],
  ['dynamodb', 'amazon dynamodb'],
  ['bigquery', 'google bigquery'],
  ['firestore', 'google cloud firestore'],
  ['spanner', 'google cloud spanner'],
  ['redshift', 'amazon redshift'],
  ['oracle database', 'oracle'],
  ['cosmos db', 'microsoft azure cosmos db'],
  ['hbase', 'apache hbase'],
  ['bigtable', 'google cloud bigtable'],
  ['druid', 'apache druid'],
  ['pinot', 'apache pinot'],
  ['doris', 'apache doris'],
]);

function normalize(name) {
  const key = clean(name).toLowerCase();
  return aliases.get(key) ?? key;
}

export function fuse(primary, brandur, consensus) {
  validate(primary, 'DB-Engines');
  validate(brandur, 'Brandur');
  validate(consensus, 'The Consensus');
  const lookup = rows => new Map(rows.map(row => [normalize(row.name), row.rank]));
  const br = lookup(brandur);
  const tc = lookup(consensus);
  const result = primary.flatMap(row => {
    const sourceRanks = { dbEngines: row.rank, brandur: br.get(normalize(row.name)) ?? null, consensus: tc.get(normalize(row.name)) ?? null };
    const ranks = Object.values(sourceRanks).filter(rank => rank !== null);
    if (ranks.length < 2) return [];
    return [{ name: row.name, type: row.type, score: ranks.reduce((sum, rank) => sum + 1 / (60 + rank), 0), sourceRanks }];
  });
  if (!result.length) throw new Error('No databases matched across at least two sources');
  result.sort((a, b) => b.score - a.score || a.sourceRanks.dbEngines - b.sourceRanks.dbEngines || a.name.localeCompare(b.name));
  return result.map((row, index) => ({ rank: index + 1, ...row }));
}

export function makeSnapshot(dbEngines, brandur, consensus, now = new Date()) {
  const month = `${String(now.getUTCMonth() + 1).padStart(2, '0')}.${now.getUTCFullYear()}`;
  return {
    month,
    generatedAt: now.toISOString(),
    sources: Object.fromEntries(Object.entries({ dbEngines, brandur, consensus }).map(([key, data]) => [key, { url: sources[key], period: data.period }])),
    rankings: fuse(dbEngines.rows, brandur.rows, consensus.rows),
  };
}

export { sources };
