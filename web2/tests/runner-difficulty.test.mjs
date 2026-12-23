import test from 'node:test';
import assert from 'node:assert/strict';
import { runnerDifficulty } from '../components/home/runner-difficulty.ts';

test('campus run gets progressively faster and harder, then stays capped', () => {
  const levels = Array.from({ length: 8 }, (_, i) => runnerDifficulty(i * 12, 100));
  assert.deepEqual(levels.map((level) => level.stage), [1, 2, 3, 4, 5, 6, 7, 8]);
  for (let i = 1; i < levels.length; i++) {
    assert.ok(levels[i].speed > levels[i - 1].speed);
    assert.ok(levels[i].minGapSeconds < levels[i - 1].minGapSeconds);
    assert.ok(levels[i].tallChance > levels[i - 1].tallChance);
  }
  assert.deepEqual(runnerDifficulty(10000, 100), levels[7]);
});

test('obstacles leave recovery time and difficulty scales with scene size', () => {
  for (let i = 0; i < 8; i++) {
    const level = runnerDifficulty(i * 12, 100);
    assert.ok(level.minGapSeconds > 0.73);
    assert.ok(level.tallChance >= 0 && level.tallChance <= 1);
    assert.equal(runnerDifficulty(i * 12, 50).speed, level.speed / 2);
  }
  assert.equal(runnerDifficulty(-10, 100).stage, 1);
});