export const limits = { 200: 2.6, 1000: 10, 3000: 12, 10000: 15 };
export const counts = Object.keys(limits).map(Number);

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Prime both pages for the same IDs before timing. Alternate which page goes
// first so warmup and runner contention aren't consistently charged to one side.
export async function measureUpdates(count, candidate, reference) {
  const targets = reference ? [reference, candidate] : [candidate];
  const rounds = reference ? 6 : 1;
  const results = new Map();
  for (const target of targets) {
    results.set(target, []);
    await target(count);
  }
  for (let round = 0; round < rounds; round++) {
    for (const target of targets) {
      const samples = [];
      for (let n = 0; n < 5; n++) samples.push(await target(count));
      results.get(target).push(median(samples));
    }
    targets.reverse();
  }
  return {
    current: median(results.get(candidate)),
    before: reference ? median(results.get(reference)) : undefined,
  };
}

export function checkUpdate(count, current, before) {
  const limit = limits[count];
  if (!Number.isFinite(current) || current <= 0 || !limit) throw new Error('Invalid update measurement');
  const warnings = [];
  if (current > limit) warnings.push(`${count} blocks exceeded ${limit} ms`);
  if (before !== undefined) {
    if (!Number.isFinite(before) || before <= 0) throw new Error('Invalid baseline measurement');
    if (current > before * 1.5) warnings.push(`${count} blocks more than 50% slower`);
  }
  return warnings;
}
