import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeSnapshot, parseBrandur, parseConsensus, parseDbEngines, sources } from './ranking.mjs';

export async function fetchPage(url, timeout = 30000) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'DBRanking/1.0 (+https://github.com/hintdesk/dbranking)', 'Accept': 'text/html' },
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}

async function loadConsensus(fetchSource, fallback) {
  try {
    const html = await fetchSource(sources.consensus, 400);
    return { data: parseConsensus(html), access: 'live' };
  } catch (error) {
    console.warn(`The Consensus live source failed (${error.message}); using ${fallback}.`);
    try {
      return { data: parseConsensus(await readFile(fallback, 'utf8')), access: 'file' };
    } catch (fallbackError) {
      throw new AggregateError([error, fallbackError], `The Consensus live source and fallback file ${fallback} both failed: ${fallbackError.message}`);
    }
  }
}

export async function update({ directory = 'data', now = new Date(), fetchPage: fetchSource = fetchPage, consensusFallback = 'data/consensus.html' } = {}) {
  const [dbHtml, brandurHtml, consensus] = await Promise.all([
    fetchSource(sources.dbEngines),
    fetchSource(sources.brandur),
    loadConsensus(fetchSource, consensusFallback),
  ]);
  const snapshot = makeSnapshot(parseDbEngines(dbHtml), parseBrandur(brandurHtml), consensus.data, now);
  snapshot.sources.consensus.access = consensus.access;
  await mkdir(directory, { recursive: true });
  const staging = await mkdtemp(join(directory, '.snapshot-'));
  try {
    const temporary = join(staging, snapshot.month + '.json');
    await writeFile(temporary, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
    await rename(temporary, join(directory, snapshot.month + '.json'));
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return snapshot;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  update().then(snapshot => console.log(`Saved ${snapshot.rankings.length} databases for ${snapshot.month}`)).catch(error => {
    console.error('Update failed:', error);
    process.exitCode = 1;
  });
}
