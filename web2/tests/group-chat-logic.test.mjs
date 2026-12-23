import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeLatestPage, shouldReleaseBottomSnap } from '../lib/chat/group-chat-logic.ts';

const room = (id, messages, nextCursor = null) => ({ room: { id }, messages: messages.map(([mid, content]) => ({ id: mid, content })), pinned: null, pinnedMessages: [], nextCursor });

test('refresh keeps older loaded history, updates existing messages and appends new ones', () => {
  const current = room('a', [['1', 'old'], ['2', 'before']], 'cursor-1');
  const latest = room('a', [['2', 'updated'], ['3', 'new']], 'cursor-2');
  const merged = mergeLatestPage(current, latest);
  assert.deepEqual(merged.messages.map((m) => [m.id, m.content]), [['1', 'old'], ['2', 'updated'], ['3', 'new']]);
  assert.equal(merged.nextCursor, 'cursor-1');
});

test('switching rooms does not leak another room’s history', () => {
  const next = room('b', [['3', 'other']]);
  assert.equal(mergeLatestPage(room('a', [['1', 'first']]), next), next);
});

test('scrolling away from the latest messages suppresses bottom snapping', () => {
  assert.equal(shouldReleaseBottomSnap(300, 1000, 400), false);
  assert.equal(shouldReleaseBottomSnap(580, 1000, 400), true);
});