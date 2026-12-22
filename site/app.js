import { buildHistory } from './history.js';

const $ = selector => document.querySelector(selector);
const svgNS = 'http://www.w3.org/2000/svg';
let history = { months: [], rows: [] };

function svgElement(name, attributes = {}, content) {
  const element = document.createElementNS(svgNS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (content !== undefined) element.textContent = content;
  return element;
}

function color(name) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return ['#43866a', '#b57658', '#618ba0', '#9d8b63', '#7b8f70', '#a16e79'][hash % 6];
}

function drawChart(rows, months) {
  const container = $('#chart');
  container.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'chart-empty';
    empty.textContent = months.length ? 'No databases match your search.' : 'The chart will appear after the first successful update.';
    container.append(empty);
    return;
  }
  const maxRank = Math.max(...rows.flatMap(row => row.ranks.filter(rank => rank !== null)));
  const x = index => 190 + index * 150;
  const y = rank => 45 + rank * 30;
  const lastX = x(months.length - 1);
  const svg = svgElement('svg', { width: Math.max(560, lastX + 210), height: y(maxRank) + 35, role: 'img', 'aria-label': 'Database rankings over time; rank one is at the top.' });
  months.forEach((month, index) => {
    svg.append(svgElement('text', { x: x(index), y: 25, 'text-anchor': 'middle', fill: '#8a9b91', 'font-size': 11, 'font-weight': 700 }, month));
    svg.append(svgElement('line', { x1: x(index), x2: x(index), y1: 38, y2: y(maxRank) + 12, stroke: '#edf2ed' }));
  });
  for (const row of rows) {
    const hue = color(row.name);
    row.ranks.forEach((rank, index) => {
      if (rank === null) return;
      const currentX = x(index);
      if (index && row.ranks[index - 1] !== null) {
        const previousX = x(index - 1);
        const previousY = y(row.ranks[index - 1]);
        const middle = (previousX + currentX) / 2;
        svg.append(svgElement('path', { d: `M ${previousX} ${previousY} C ${middle} ${previousY}, ${middle} ${y(rank)}, ${currentX} ${y(rank)}`, fill: 'none', stroke: hue, 'stroke-width': 2.2 }));
      }
      svg.append(svgElement('circle', { cx: currentX, cy: y(rank), r: 10, fill: hue }));
      svg.append(svgElement('text', { x: currentX, y: y(rank) + 3.5, 'text-anchor': 'middle', fill: '#fff', 'font-size': 9, 'font-weight': 700 }, String(rank)));
      if (index === 0) svg.append(svgElement('text', { x: currentX - 18, y: y(rank) + 4, 'text-anchor': 'end', fill: '#526b5e', 'font-size': 11 }, row.name));
      if (index === months.length - 1) svg.append(svgElement('text', { x: currentX + 18, y: y(rank) + 4, fill: '#526b5e', 'font-size': 11 }, row.name));
    });
  }
  container.append(svg);
}

function render() {
  const query = $('#search').value.trim().toLowerCase();
  const rows = history.rows.filter(row => `${row.name} ${row.type}`.toLowerCase().includes(query));
  const body = $('#ranking-body');
  body.replaceChildren();
  for (const row of rows) {
    const tr = document.createElement('tr');
    for (const value of [String(row.rank).padStart(2, '0'), row.name, row.type]) {
      const td = document.createElement('td');
      td.textContent = value;
      tr.append(td);
    }
    const timeline = document.createElement('td');
    timeline.className = 'history-text';
    row.ranks.forEach((rank, index) => {
      const span = document.createElement('span');
      const label = document.createElement('small');
      label.textContent = history.months[index] + ' ';
      span.append(label, rank === null ? '—' : `#${rank}`);
      timeline.append(span);
    });
    const score = document.createElement('td');
    score.textContent = row.score.toFixed(5);
    tr.append(timeline, score);
    body.append(tr);
  }
  $('#status').textContent = rows.length ? '' : history.rows.length ? 'No databases match your search.' : 'No snapshots yet. In GitHub, run Actions → Update rankings and publish → Run workflow to collect the first ranking.';
  $('#ranking-table').hidden = !rows.length;
  drawChart(rows, history.months);
}

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

async function main() {
  const files = await getJson('data/index.json');
  if (!Array.isArray(files) || files.some(file => !/^(0[1-9]|1[0-2])\.\d{4}\.json$/.test(file))) throw new Error('Invalid snapshot manifest');
  const snapshots = await Promise.all(files.map(file => getJson(`data/${file}`)));
  history = buildHistory(snapshots);
  const latest = snapshots.at(-1);
  $('#database-count').textContent = String(history.rows.length).padStart(2, '0');
  if (latest) {
    $('#as-of').textContent = `SNAPSHOT ${latest.month}`;
    $('#period-label').textContent = `LATEST SNAPSHOT / ${latest.month}`;
    const names = { dbEngines: 'DB-Engines', brandur: 'Brandur', consensus: 'The Consensus' };
    $('#source-periods').textContent = 'Latest source periods: ' + Object.entries(names).map(([key, name]) => {
      const source = latest.sources[key];
      const archiveDate = source.archiveTimestamp && `${source.archiveTimestamp.slice(0, 4)}-${source.archiveTimestamp.slice(4, 6)}-${source.archiveTimestamp.slice(6, 8)}`;
      const provenance = source.access === 'file' ? ' (saved HTML)' : source.access === 'archive' ? ` (Wayback snapshot ${archiveDate})` : '';
      return `${name}: ${source.period ?? 'not specified'}${provenance}`;
    }).join(' · ');
  }
  render();
}

$('#search').addEventListener('input', render);
main().catch(error => {
  console.error(error);
  $('#status').textContent = `Could not load ranking data: ${error.message}`;
});
