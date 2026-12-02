import assert from "node:assert/strict";
import test from "node:test";
import { weightedRealAverage } from "../js/components/driver-group-summary.js";

test("recalculates the grouped real average using edited row values", () => {
  const records = [
    { real: 6.53, liters: 250 },
    { real: 3.52, liters: 1410.93 },
  ];

  assert.equal(weightedRealAverage(records), (6.53 * 250 + 3.52 * 1410.93) / (250 + 1410.93));

  records[0].real = 5;

  assert.equal(weightedRealAverage(records), (5 * 250 + 3.52 * 1410.93) / (250 + 1410.93));
});

test("ignores rows without a valid real average or positive liters", () => {
  assert.equal(weightedRealAverage([
    { real: null, liters: 100 },
    { real: 4, liters: 0 },
    { real: 3, liters: 150 },
  ]), 3);
  assert.equal(weightedRealAverage([{ real: null, liters: 100 }]), null);
});
