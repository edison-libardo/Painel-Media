import test from "node:test";
import assert from "node:assert/strict";
import {
  addFleetRecord,
  canAddFleetRecord,
  calculateFleetSummary,
  FLEET_TOTAL,
  reconcileFleetRowAfterDeleteFailure,
  removeFleetRecord,
  updateFleetRecord,
  validateFleetRecord,
} from "../js/services/fleet-availability-model.js";
import {
  enqueueSerialWrite,
  mergeWriteChanges,
} from "../js/services/serial-write-queue.js";

test("vazio não conta; qualquer campo preenchido torna veículo indisponível", () => {
  const summary = calculateFleetSummary([
    { plate: "", driver: "  ", reason: "", releaseDate: "" },
    { plate: "ABC1234", driver: "", reason: "", releaseDate: "" },
    { plate: "", driver: "", reason: "Sinistrado", releaseDate: "" },
  ]);
  assert.equal(summary.total, 91);
  assert.equal(summary.unavailableCount, 2);
  assert.equal(summary.availableCount, 89);
  assert.equal(summary.unavailablePercent, 2.2);
  assert.equal(summary.availablePercent, 97.8);
  assert.deepEqual(summary.categories.at(-1), {
    reason: "Motivo não informado",
    count: 1,
    percent: 50,
  });
  assert.equal(summary.categories.reduce((total, category) => total + category.percent, 0), 100);
});

test("percentuais de categoria usam o total de indisponíveis e reagem à mudança do motivo", () => {
  const records = [
    { plate: "A", reason: "Manutenção Preventiva" },
    { plate: "B", reason: "Manutenção Preventiva" },
    { plate: "C", reason: "Sinistrado" },
  ];
  let summary = calculateFleetSummary(records);
  assert.deepEqual(summary.categories.map(({ count, percent }) => [count, percent]), [
    [2, 66.7], [0, 0], [0, 0], [1, 33.3],
  ]);

  records[0].reason = "Sem Motorista";
  summary = calculateFleetSummary(records);
  assert.deepEqual(summary.categories.map(({ count, percent }) => [count, percent]), [
    [1, 33.4], [0, 0], [1, 33.3], [1, 33.3],
  ]);
  assert.equal(Number(summary.categories.reduce((sum, category) => sum + category.percent, 0).toFixed(1)), 100);
});

test("percentuais de três motivos somam 100,0% e incluem não categorizados", () => {
  const threeReasons = calculateFleetSummary([
    { plate: "A", reason: "Manutenção Preventiva" },
    { plate: "B", reason: "Manutenção Corretiva" },
    { plate: "C", reason: "Sinistrado" },
  ]);
  assert.deepEqual(
    threeReasons.categories.filter(({ count }) => count > 0).map(({ percent }) => percent),
    [33.4, 33.3, 33.3],
  );
  assert.equal(Number(threeReasons.categories.reduce((sum, category) => sum + category.percent, 0).toFixed(1)), 100);

  const withUncategorized = calculateFleetSummary([
    { plate: "A", reason: "Manutenção Preventiva" },
    { plate: "B", reason: "Manutenção Corretiva" },
    { plate: "C", reason: "" },
  ]);
  const uncategorized = withUncategorized.categories.find(({ reason }) => reason === "Motivo não informado");
  assert.deepEqual([uncategorized.count, uncategorized.percent], [1, 33.3]);
  assert.equal(Number(withUncategorized.categories.reduce((sum, category) => sum + category.percent, 0).toFixed(1)), 100);
});

test("limite de 91 registros e percentuais dentro da capacidade da frota", () => {
  assert.equal(canAddFleetRecord(FLEET_TOTAL - 1), true);
  assert.equal(canAddFleetRecord(FLEET_TOTAL), false);
  assert.equal(canAddFleetRecord(FLEET_TOTAL + 1), false);

  const summary = calculateFleetSummary(Array.from({ length: FLEET_TOTAL }, (_, index) => ({
    plate: `V${index}`,
    reason: "Sinistrado",
  })));
  assert.equal(summary.availableCount, 0);
  assert.equal(summary.availablePercent, 0);
  assert.equal(summary.unavailableCount, FLEET_TOTAL);
  assert.equal(summary.unavailablePercent, 100);
  assert.ok(summary.categories.every(({ percent }) => percent <= 100));
});

test("registros da frota preservam validação de campos", () => {
  const vehicle = {
    id: "vehicle-1",
    plate: "ABC1234",
    driver: "Motorista",
    reason: "Manutenção Preventiva",
    releaseDate: "2026-12-20",
  };
  assert.equal(validateFleetRecord(vehicle), vehicle);
  assert.throws(() => validateFleetRecord({ ...vehicle, reason: "Outro" }), /Motivo/);
  assert.throws(() => validateFleetRecord({ ...vehicle, plate: "A".repeat(21) }), /placa/);
  assert.throws(() => validateFleetRecord({ ...vehicle, extra: true }), /campos ausentes/);
});

test("operações de estado preservam campos não alterados e respeitam o limite", () => {
  const initial = {
    id: "vehicle-1",
    plate: "",
    driver: "",
    reason: "",
    releaseDate: "",
  };
  let records = addFleetRecord([], initial);
  records = updateFleetRecord(records, initial.id, { plate: "ABC1234" });
  records = updateFleetRecord(records, initial.id, { driver: "Motorista" });
  assert.deepEqual(records[0], {
    ...initial,
    plate: "ABC1234",
    driver: "Motorista",
  });
  assert.deepEqual(removeFleetRecord(records, initial.id), []);

  const atCapacity = Array.from({ length: FLEET_TOTAL }, (_, index) => ({
    ...initial,
    id: `vehicle-${index}`,
  }));
  assert.throws(() => addFleetRecord(atCapacity, {
    ...initial,
    id: "vehicle-extra",
  }), /Limite de 91/);
});

test("fila serial aguarda transação antiga e aplica por último o payload recente", async () => {
  const queues = new Map();
  const persisted = { plate: "" };
  let queued = { plate: "antigo" };
  let releaseFirst;
  let firstStarted;
  const firstStartedSignal = new Promise((resolve) => {
    firstStarted = resolve;
  });
  const firstGate = new Promise((resolve) => {
    releaseFirst = resolve;
  });

  const first = enqueueSerialWrite(queues, "vehicle-1", async () => {
    const payload = { ...queued };
    queued = {};
    firstStarted();
    await firstGate;
    Object.assign(persisted, payload);
  });
  await firstStartedSignal;

  queued = mergeWriteChanges(queued, { plate: "recente" });
  const second = enqueueSerialWrite(queues, "vehicle-1", async () => {
    const payload = { ...queued };
    queued = {};
    Object.assign(persisted, payload);
  });

  releaseFirst();
  await Promise.all([first, second]);
  assert.equal(persisted.plate, "recente");
  assert.equal(queues.has("vehicle-1"), false);
});

test("falha reencaminha alterações antigas sem sobrepor as mais recentes", async () => {
  const queues = new Map();
  let queued = { driver: "anterior" };
  let releaseFirst;
  let firstStarted;
  const firstStartedSignal = new Promise((resolve) => {
    firstStarted = resolve;
  });
  const firstGate = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  let savedDriver = "";

  const first = enqueueSerialWrite(queues, "vehicle-2", async () => {
    const payload = { ...queued };
    queued = {};
    firstStarted();
    try {
      await firstGate;
      throw new Error("Falha simulada");
    } catch (error) {
      queued = mergeWriteChanges(payload, queued);
      throw error;
    }
  });
  await firstStartedSignal;

  queued = mergeWriteChanges(queued, { driver: "mais recente" });
  const retry = enqueueSerialWrite(queues, "vehicle-2", async () => {
    const payload = { ...queued };
    queued = {};
    savedDriver = payload.driver;
  });
  releaseFirst();

  await assert.rejects(first, /Falha simulada/);
  await retry;
  assert.equal(savedDriver, "mais recente");
  assert.equal(queues.has("vehicle-2"), false);
});

test("erro de item ausente descarta snapshot local obsoleto após remoção concorrente", () => {
  const localRows = new Map([["vehicle-3", {
    id: "vehicle-3",
    plate: "ANTIGA",
    driver: "",
    reason: "",
    releaseDate: "",
  }]]);
  const snapshots = new Map([["vehicle-3", {
    id: "vehicle-3",
    plate: "ANTIGA",
    driver: "",
    reason: "",
    releaseDate: "",
  }]]);
  const alreadyRemoved = reconcileFleetRowAfterDeleteFailure(
    localRows,
    snapshots,
    "vehicle-3",
    new Error("O veículo não existe mais na frota."),
  );
  assert.equal(alreadyRemoved, true);
  assert.equal(localRows.has("vehicle-3"), false);
  assert.equal(snapshots.has("vehicle-3"), false);
});

test("outro erro de remoção restaura a versão atual confirmada no snapshot", () => {
  const localRows = new Map([["vehicle-3", {
    id: "vehicle-3",
    plate: "LOCAL",
    driver: "",
    reason: "",
    releaseDate: "",
  }]]);
  const snapshots = new Map([["vehicle-3", {
    id: "vehicle-3",
    plate: "ATUALIZADA",
    driver: "Motorista",
    reason: "",
    releaseDate: "",
  }]]);
  const alreadyRemoved = reconcileFleetRowAfterDeleteFailure(
    localRows,
    snapshots,
    "vehicle-3",
    new Error("Erro de rede"),
  );
  assert.equal(alreadyRemoved, false);
  assert.equal(localRows.get("vehicle-3").plate, "ATUALIZADA");
});
