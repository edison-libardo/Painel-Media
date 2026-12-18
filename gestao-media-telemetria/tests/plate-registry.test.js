import assert from "node:assert/strict";
import test from "node:test";
import {
  collectPlateValidationError,
  isRegisteredPlate,
  normalizePlate,
  REGISTERED_PLATES,
  searchRegisteredPlates,
  validateAnalysisPlateSources,
  validateChangedPlateRecords,
  validatePlate,
  validatePlateRecords,
  validatePlateRecordsBeforeWrite,
} from "../js/services/plate-registry.js";

test("the master registry contains exactly 91 unique normalized plates", () => {
  assert.equal(REGISTERED_PLATES.length, 91);
  assert.equal(new Set(REGISTERED_PLATES.map(normalizePlate)).size, 91);
  assert.equal(isRegisteredPlate(" r y z-3h41 "), true);
  assert.equal(isRegisteredPlate(" ryz-3h41 "), true);
});

test("normalization ignores case, whitespace, and hyphens", () => {
  assert.equal(normalizePlate("  ryz - 3h41 "), "RYZ3H41");
  assert.equal(validatePlate(" ryz - 3h41 "), " ryz - 3h41 ");
  assert.equal(normalizePlate(" ryy-7e22 "), "RYY7E22");
  assert.equal(isRegisteredPlate(" ryy7e22 "), true);
  assert.equal(isRegisteredPlate(" RYY - 7E22 "), true);
});

test("registered plate search ignores case and separators", () => {
  assert.deepEqual(searchRegisteredPlates(" rye - 4 "), [
    "RYE-4J30",
    "RYE-4H50",
    "RYE-4I30",
  ]);
  assert.deepEqual(searchRegisteredPlates("not-a-plate"), []);
  assert.equal(searchRegisteredPlates("").length, REGISTERED_PLATES.length);
});

test("unknown plates fail with the required clear status and empty plates may be allowed", () => {
  assert.throws(
    () => validatePlate(" bad-123 "),
    { message: "Placa inexistente no cadastro: bad-123" },
  );
  assert.equal(validatePlate(""), "");
  assert.equal(validatePlate("  "), "  ");
  assert.throws(() => validatePlate("", { allowEmpty: false }), /Placa inexistente no cadastro:/);
});

test("validates a full batch without modifying it and permits temporary blank plates", () => {
  const records = [{ plate: "RYZ-3H41" }, { plate: "" }];
  assert.equal(validatePlateRecords(records), records);

  const invalidBatch = [{ plate: "RYZ-3H41" }, { plate: "BAD-123" }];
  assert.throws(() => validatePlateRecords(invalidBatch), /Placa inexistente no cadastro: BAD-123/);
  assert.deepEqual(invalidBatch, [{ plate: "RYZ-3H41" }, { plate: "BAD-123" }]);
});

test("collects restore validation failures in the existing error list instead of rejecting", () => {
  const restoreErrors = [];
  const completed = collectPlateValidationError(restoreErrors, () =>
    validatePlateRecords([{ plate: "BAD-123" }]), "Não foi possível restaurar transações: ");

  assert.equal(completed, false);
  assert.deepEqual(restoreErrors, [
    "Não foi possível restaurar transações: Placa inexistente no cadastro: BAD-123",
  ]);
});

test("validates the full rewritten batch, including unchanged legacy plates", () => {
  const oldRecords = [{ plate: "LEGACY-1" }, { plate: "RYZ-3H41" }];
  assert.throws(
    () => validateChangedPlateRecords([{ plate: "LEGACY-1" }, { plate: "RYZ-3H41" }], oldRecords),
    /Placa inexistente no cadastro: LEGACY-1/,
  );
});

test("validates restored transaction and analytic sources independently", () => {
  assert.throws(
    () => validateAnalysisPlateSources({ transactions: [{ plate: "BAD-123" }] }),
    /Placa inexistente no cadastro: BAD-123/,
  );
  assert.throws(
    () => validateAnalysisPlateSources({
      locations: { platesById: new Map([["row", "BAD-456"]]) },
    }),
    /Placa inexistente no cadastro: BAD-456/,
  );
  assert.doesNotThrow(() => validateAnalysisPlateSources({ transactions: [{ plate: "RYZ-3H41" }] }));
});

test("rejects a mixed batch before persistence and preserves the existing state", () => {
  const existing = [{ plate: "BAD-123" }, { plate: "RYZ-3H41" }];
  let storedState = existing;
  assert.throws(
    () => validatePlateRecordsBeforeWrite(existing, () => {
      storedState = [];
    }),
    /Placa inexistente no cadastro: BAD-123/,
  );
  assert.equal(storedState, existing);
  assert.deepEqual(storedState, [{ plate: "BAD-123" }, { plate: "RYZ-3H41" }]);
});

test("snapshot writes reject unknown plates even when they are unchanged", () => {
  const previous = [{ id: "historic-row", plate: "LEGACY-1", reason: "Antigo" }];
  assert.throws(
    () => validateChangedPlateRecords([
      { id: "historic-row", plate: "LEGACY-1", reason: "Atualizado" },
    ], previous),
    /Placa inexistente no cadastro: LEGACY-1/,
  );
  assert.throws(
    () => validateChangedPlateRecords([
      ...previous,
      { id: "new-row", plate: "LEGACY-1" },
    ], previous),
    /Placa inexistente no cadastro: LEGACY-1/,
  );
});
