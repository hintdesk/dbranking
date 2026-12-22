import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { makeSnapshot, parseBrandur, parseConsensus, parseDbEngines, sources } from './ranking.mjs';

const execFileAsync = promisify(execFile);

export async function fetchPage(url, timeout = 30000) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'DBRanking/1.0 (+https://github.com/hintdesk/dbranking)', 'Accept': 'text/html' },
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}

export async function fetchConsensus(url) {
  const script = fileURLToPath(new URL('./fetch_consensus.py', import.meta.url));
  const { stdout } = await execFileAsync('python', [script, url], { timeout: 35000, maxBuffer: 10 * 1024 * 1024 });
  return stdout;
}

async function loadConsensus(fetchLive, fallback) {
  try {
    return { data: parseConsensus(await fetchLive(sources.consensus)), access: 'direct' };
  } catch (error) {
    console.warn(`The Consensus live source failed (${error.message}); using ${fallback}.`);
    try {
      return { data: parseConsensus(await readFile(fallback, 'utf8')), access: 'file' };
    } catch (fallbackError) {
      throw new AggregateError([error, fallbackError], `The Consensus live source and saved file ${fallback} both failed: ${fallbackError.message}`);
    }
  }
}

export async function update({ directory = 'data', now = new Date(), fetchPage: fetchSource = fetchPage, fetchConsensus: fetchLive = fetchConsensus, consensusFallback = 'data/consensus.html' } = {}) {
  const [dbHtml, brandurHtml, consensus] = await Promise.all([
    fetchSource(sources.dbEngines),
    fetchSource(sources.brandur),
    loadConsensus(fetchLive, consensusFallback),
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
