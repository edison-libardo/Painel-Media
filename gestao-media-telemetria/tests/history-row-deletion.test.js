import assert from "node:assert/strict";
import test from "node:test";
import { removeHistorySampleRows } from "../js/services/history-row-deletion.js";

test("removes row source records and remaps remaining historical overrides", () => {
  const state = {
    fuel: [{ id: "fuel-0" }, { id: "fuel-1" }, { id: "fuel-2" }],
    telemetry: [{ id: "telemetry-0" }, { id: "telemetry-1" }, { id: "telemetry-2" }],
    sampleOverrides: [
      { fuelIndex: 0, telemetryIndex: 0, values: { km: 100 } },
      { fuelIndex: 1, telemetryIndex: 1, values: { km: 200 } },
      { fuelIndex: 2, telemetryIndex: 2, values: { km: 300 } },
    ],
  };

  const result = removeHistorySampleRows(state, [{ fuelIndex: 1, telemetryIndex: 1 }]);

  assert.deepEqual(result.fuel, [{ id: "fuel-0" }, { id: "fuel-2" }]);
  assert.deepEqual(result.telemetry, [{ id: "telemetry-0" }, { id: "telemetry-2" }]);
  assert.deepEqual(result.sampleOverrides, [
    { fuelIndex: 0, telemetryIndex: 0, values: { km: 100 } },
    { fuelIndex: 1, telemetryIndex: 1, values: { km: 300 } },
  ]);
});

test("removes all source rows represented by a grouped line", () => {
  const state = {
    fuel: [{ id: "fuel-0" }, { id: "fuel-1" }, { id: "fuel-2" }],
    telemetry: [{ id: "telemetry-0" }, { id: "telemetry-1" }],
    sampleOverrides: [
      { fuelIndex: 0, telemetryIndex: 0, values: { km: 100 } },
      { fuelIndex: 1, telemetryIndex: -1, values: { km: 200 } },
      { fuelIndex: 2, telemetryIndex: 1, values: { km: 300 } },
    ],
  };

  const result = removeHistorySampleRows(state, [
    { fuelIndex: 0, telemetryIndex: 0 },
    { fuelIndex: 1, telemetryIndex: -1 },
  ]);

  assert.deepEqual(result.fuel, [{ id: "fuel-2" }]);
  assert.deepEqual(result.telemetry, [{ id: "telemetry-1" }]);
  assert.deepEqual(result.sampleOverrides, [
    { fuelIndex: 0, telemetryIndex: 0, values: { km: 300 } },
  ]);
});

test("rejects a row without valid source indices", () => {
  assert.throws(
    () => removeHistorySampleRows({ fuel: [], telemetry: [] }, [{ fuelIndex: -1, telemetryIndex: -1 }]),
    /Não foi possível localizar/,
  );
});
