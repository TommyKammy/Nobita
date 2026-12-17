import assert from 'node:assert/strict';
import test from 'node:test';
import { checkUpdate, measureUpdates } from './benchmark-check.mjs';

test('10k absolute cap and same-run 50% regression check are independent', () => {
  assert.deepEqual(checkUpdate(10000, 15, 10), []);
  assert.deepEqual(checkUpdate(10000, 15.01, 14), ['10000 blocks exceeded 15 ms']);
  assert.deepEqual(checkUpdate(10000, 6.01, 4), ['10000 blocks more than 50% slower']);
  // A slow runner should not fail just because a different machine took 3.5 ms.
  assert.deepEqual(checkUpdate(10000, 7.3, 7.9), []);
  assert.equal(checkUpdate(10000, 16, 5).length, 2);
});

test('invalid timings cannot make a comparison pass', () => {
  for (const value of [0, -1, NaN, Infinity]) {
    assert.throws(() => checkUpdate(10000, value, 4));
    assert.throws(() => checkUpdate(10000, 4, value));
  }
});

test('both pages are primed, measured in alternating order and compared by round medians', async () => {
  const calls = [];
  const target = (name, time) => {
    let n = 0;
    return count => {
      assert.equal(count, 10000);
      calls.push(name);
      if (n++ === 0) return 500;
      return n <= 6 ? 100 : time;
    };
  };
  const result = await measureUpdates(10000, target('B', 7), target('A', 6));
  assert.deepEqual(result, { current: 7, before: 6 });
  assert.equal(calls.join(''), 'AB' + 'AAAAABBBBBBBBBBAAAAA'.repeat(3));
});

test('single-page measurement still takes the median of five after priming', async () => {
  const samples = [40, 1, 3, 9, 2, 4];
  assert.deepEqual(await measureUpdates(200, () => samples.shift()), { current: 3, before: undefined });
  assert.equal(samples.length, 0);
});
