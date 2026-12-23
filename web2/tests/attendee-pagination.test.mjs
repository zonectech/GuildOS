import test from 'node:test';
import assert from 'node:assert/strict';
import { attendeePage } from '../lib/attendee-pagination.ts';

test('all attendees remain reachable beyond the previous 200-person limit', () => {
  const rows = Array.from({ length: 253 }, (_, i) => i);
  const visited = [];
  for (let page = 0; ; page++) {
    const bounds = attendeePage(rows.length, page);
    visited.push(...rows.slice(bounds.start, bounds.end));
    if (!bounds.hasNext) break;
  }
  assert.deepEqual(visited, rows);
});

test('clamps pages after a refresh or filter reduces matching attendees', () => {
  assert.deepEqual(attendeePage(53, 9), { page: 1, start: 50, end: 53, hasPrevious: true, hasNext: false });
  assert.deepEqual(attendeePage(0, 9), { page: 0, start: 0, end: 0, hasPrevious: false, hasNext: false });
  assert.equal(attendeePage(100, 0).hasNext, true);
  assert.equal(attendeePage(100, 1).hasNext, false);
});