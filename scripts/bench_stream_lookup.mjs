#!/usr/bin/env node
// Run from the repository root with Node 24. Measures lookup only, not rendering.
import assert from "node:assert/strict";
import { createTimeLookup } from "../apps/web/features/activity/lib/stream-time-lookup.ts";

const points = Array.from({ length: 50_000 }, (_, i) => ({ timeSec: i, value: 100 + i % 50 }));
const queries = Array.from({ length: 200 }, (_, i) => (i * 197) % points.length + (i % 3) * 0.5);
const rounds = 7;

function previousLookup(time) {
  const intervals = points.slice(1).map((point, i) => point.timeSec - points[i].timeSec).filter((gap) => gap > 0);
  const tolerance = Math.max(20, intervals.length ? Math.max(...intervals) : 20);
  let best = null;
  let distance = Infinity;
  for (const point of points) {
    const delta = Math.abs(point.timeSec - time);
    if (delta < distance) {
      best = point;
      distance = delta;
    }
  }
  return best && distance <= tolerance ? best.value : null;
}

const warmLookup = createTimeLookup(points);
for (const time of queries.slice(0, 20)) assert.equal(previousLookup(time), warmLookup(time));
const cases = [
  () => queries.map(previousLookup),
  () => {
    const lookup = createTimeLookup(points);
    return queries.map((time) => lookup(time));
  },
];
const samples = [[], []];
for (let round = 0; round < rounds; round += 1) {
  const results = [];
  for (const index of round % 2 ? [1, 0] : [0, 1]) {
    const start = performance.now();
    results[index] = cases[index]();
    samples[index].push(performance.now() - start);
  }
  assert.deepEqual(results[0], results[1]);
}
const [previousMs, currentMs] = samples.map((values) => values.toSorted((a, b) => a - b)[Math.floor(rounds / 2)]);
console.log(JSON.stringify({
  node: process.version,
  rounds,
  points: points.length,
  queries: queries.length,
  equivalent: true,
  previousMs,
  currentMs,
  speedup: previousMs / currentMs,
  samplesMs: samples,
}, null, 2));
