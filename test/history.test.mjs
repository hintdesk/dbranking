import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHistory } from '../site/history.js';

test('orders months chronologically and leaves gaps instead of inventing rankings', () => {
  const snapshots = [
    { month: '01.2027', rankings: [{ name: 'PostgreSQL', rank: 2, type: 'Relational' }] },
    { month: '11.2026', rankings: [{ name: 'PostgreSQL', rank: 1, type: 'Relational' }] },
    { month: '12.2026', rankings: [{ name: 'MySQL', rank: 1, type: 'Relational' }] },
  ];
  const result = buildHistory(snapshots);
  assert.deepEqual(result.months, ['11.2026', '12.2026', '01.2027']);
  assert.deepEqual(result.rows[0].ranks, [1, null, 2]);
});
