import test from "node:test";
import assert from "node:assert/strict";
import {
  addFleetRecord,
  canAddFleetRecord,
  calculateCapturedPlateReasonSummary,
  calculateMonthlyFleetAverage,
  calculateMonthlyUnavailableReasons,
  calculateFleetSummary,
  daysInFleetMonth,
  FLEET_TOTAL,
  formatFleetDate,
  isValidFleetDate,
  isUnavailable,
  normalizeFleetRecord,
  reconcileFleetRowAfterDeleteFailure,
  removeFleetRecord,
  updateFleetRecord,
  validateFleetSnapshot,
  validateFleetRecord,
} from "../js/services/fleet-availability-model.js";
import {
  enqueueSerialWrite,
  enqueueSerialWriteWithRetries,
  mergeWriteChanges,
  takeQueuedWriteChanges,
} from "../js/services/serial-write-queue.js";
import {
  createDebouncer,
  FLEET_SAVE_DEBOUNCE_MS,
} from "../js/services/fleet-save-debounce.js";

class FakeScheduler {
  constructor() {
    this.now = 0;
    this.nextId = 0;
    this.timers = new Map();
  }

  setTimeout(callback, delay) {
    const id = this.nextId;
    this.nextId += 1;
    this.timers.set(id, { callback, dueAt: this.now + delay });
    return id;
  }

  clearTimeout(id) {
    this.timers.delete(id);
  }

  advanceBy(duration) {
    const target = this.now + duration;
    while (true) {
      const next = [...this.timers.entries()]
        .filter(([, timer]) => timer.dueAt <= target)
        .sort((left, right) => left[1].dueAt - right[1].dueAt)[0];
      if (!next) break;
      const [id, timer] = next;
      this.timers.delete(id);
      this.now = timer.dueAt;
      timer.callback();
    }
    this.now = target;
  }
}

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
    occurrenceStartDate: "2026-12-12",
    noReleaseDate: false,
  };
  assert.equal(validateFleetRecord(vehicle), vehicle);
  assert.throws(() => validateFleetRecord({ ...vehicle, reason: "Outro" }), /Motivo/);
  assert.throws(() => validateFleetRecord({ ...vehicle, plate: "A".repeat(21) }), /placa/);
  assert.throws(() => validateFleetRecord({ ...vehicle, extra: true }), /campos ausentes/);
  assert.throws(() => validateFleetRecord({ ...vehicle, occurrenceStartDate: "2026-02-29" }), /início de ocorrência/i);
  assert.throws(() => validateFleetRecord({ ...vehicle, releaseDate: "2026-13-01" }), /previsão de liberação/);
  assert.throws(() => validateFleetRecord({ ...vehicle, noReleaseDate: "true" }), /Sem Previsão/);
  assert.throws(() => validateFleetRecord({ ...vehicle, noReleaseDate: true }), /deve ficar vazia/);
});

test("normaliza registros legados e valida os novos campos sem perder dados", () => {
  const legacyRecord = {
    id: "legacy-vehicle",
    plate: "ABC1234",
    driver: "Motorista",
    reason: "Manutenção Corretiva",
    releaseDate: "2026-12-20",
  };
  const normalized = normalizeFleetRecord(legacyRecord);
  assert.deepEqual(normalized, {
    ...legacyRecord,
    occurrenceStartDate: "",
    noReleaseDate: false,
  });
  assert.equal(validateFleetRecord(normalized), normalized);

  const noForecast = normalizeFleetRecord({
    ...legacyRecord,
    releaseDate: "",
    occurrenceStartDate: "2024-02-29",
    noReleaseDate: true,
  });
  assert.deepEqual(noForecast, {
    ...legacyRecord,
    releaseDate: "",
    occurrenceStartDate: "2024-02-29",
    noReleaseDate: true,
  });
  assert.equal(validateFleetRecord(noForecast), noForecast);
  assert.throws(() => validateFleetRecord(normalizeFleetRecord({
    ...legacyRecord,
    noReleaseDate: null,
  })), /Sem Previsão/);
  assert.throws(() => normalizeFleetRecord({ ...legacyRecord, extra: true }), /campos ausentes/);
});

test("marcador Sem Previsão conta a ocorrência como indisponível", () => {
  assert.equal(isUnavailable({
    plate: "",
    driver: "",
    reason: "",
    releaseDate: "",
    occurrenceStartDate: "",
    noReleaseDate: true,
  }), true);
  assert.equal(isUnavailable({
    plate: "",
    driver: "",
    reason: "",
    releaseDate: "",
    occurrenceStartDate: "",
    noReleaseDate: false,
  }), false);
});

test("datas e limites dos meses são calculados sem depender de fuso horário", () => {
  assert.equal(isValidFleetDate("2024-02-29"), true);
  assert.equal(isValidFleetDate("2025-02-29"), false);
  assert.equal(isValidFleetDate("2026-13-01"), false);
  assert.equal(daysInFleetMonth(2024, 1), 29);
  assert.equal(daysInFleetMonth(2025, 1), 28);
  assert.equal(formatFleetDate(2026, 0, 3), "2026-01-03");
});

test("capturas diárias validam schema, data do documento, veículos e duplicatas", () => {
  const vehicle = {
    id: "snapshot-vehicle",
    plate: "",
    driver: "",
    reason: "",
    releaseDate: "",
    occurrenceStartDate: "",
    noReleaseDate: false,
  };
  const snapshot = {
    schemaVersion: 1,
    date: "2026-12-15",
    capturedAt: { toDate: () => new Date("2026-12-15T12:00:00Z") },
    updatedAt: { toDate: () => new Date("2026-12-15T12:00:00Z") },
    capturedBy: "admin-uid",
    vehicles: [vehicle],
  };
  assert.deepEqual(validateFleetSnapshot(snapshot, "2026-12-15").vehicles, [vehicle]);
  assert.equal(validateFleetSnapshot({
    ...snapshot,
    updatedBy: "consultant-uid",
  }).updatedBy, "consultant-uid");
  assert.equal(validateFleetSnapshot(snapshot).updatedBy, undefined);
  assert.throws(() => validateFleetSnapshot(snapshot, "2026-12-14"), /não corresponde/);
  assert.throws(() => validateFleetSnapshot({ ...snapshot, schemaVersion: 2 }), /estrutura inválida/);
  assert.throws(() => validateFleetSnapshot({
    ...snapshot,
    vehicles: [vehicle, vehicle],
  }), /duplicados/);
  assert.throws(() => validateFleetSnapshot({ ...snapshot, unexpected: true }), /campos ausentes/);
  assert.throws(() => validateFleetSnapshot({
    ...snapshot,
    updatedBy: "",
  }), /metadados inválidos/);
});

test("média mensal considera somente capturas existentes até a data selecionada", () => {
  const vehiclesForUnavailable = (count) => Array.from({ length: count }, (_, index) => ({
    id: `unavailable-${count}-${index}`,
    plate: `P${index}`,
    driver: "",
    reason: "",
    releaseDate: "",
    occurrenceStartDate: "",
    noReleaseDate: false,
  }));
  const snapshots = [
    { date: "2026-12-01", vehicles: vehiclesForUnavailable(1) },
    { date: "2026-12-04", vehicles: vehiclesForUnavailable(3) },
    { date: "2026-11-30", vehicles: vehiclesForUnavailable(20) },
    { date: "2026-12-20", vehicles: vehiclesForUnavailable(50) },
  ];

  const average = calculateMonthlyFleetAverage(snapshots, "2026-12-10");
  assert.equal(average.snapshotCount, 2);
  assert.equal(average.averageAvailableCount, 89);
  assert.equal(average.averagePercent, 97.8);
  const referenceDays = calculateMonthlyFleetAverage([
    { date: "2026-12-01", vehicles: vehiclesForUnavailable(10) },
    { date: "2026-12-02", vehicles: vehiclesForUnavailable(8) },
  ], "2026-12-02");
  assert.equal(referenceDays.averageAvailableCount, 82);
  assert.equal(referenceDays.averagePercent, 90.1);
  assert.deepEqual(calculateMonthlyFleetAverage(snapshots, "2026-12-01"), {
    snapshotCount: 1,
    averageAvailableCount: 90,
    averagePercent: 98.9,
  });
  assert.deepEqual(calculateMonthlyFleetAverage([], "2026-12-01"), {
    snapshotCount: 0,
    averageAvailableCount: null,
    averagePercent: null,
  });
  assert.throws(() => calculateMonthlyFleetAverage([], "2026-02-30"), /Data inválida/);
});

test("acumula indisponibilidades por motivo nas capturas do mês até a data selecionada", () => {
  const snapshots = [
    {
      date: "2026-12-01",
      vehicles: [
        { plate: "RYZ-3H41", reason: "Manutenção Corretiva" },
        { plate: "RYD-5A96", reason: "Sinistrado" },
        { plate: "RLP-8H70", reason: "" },
      ],
    },
    {
      date: "2026-12-03",
      vehicles: [
        { plate: "RYZ-3H41", reason: "Manutenção Corretiva" },
        { plate: "RXP-9G24", reason: "Manutenção Preventiva" },
      ],
    },
    { date: "2026-11-30", vehicles: [{ plate: "RYY-7D51", reason: "Sinistrado" }] },
    { date: "2026-12-04", vehicles: [{ plate: "RYV-4B37", reason: "Sinistrado" }] },
  ];

  const summary = calculateMonthlyUnavailableReasons(snapshots, "2026-12-03");
  assert.equal(summary.snapshotCount, 2);
  assert.equal(summary.unavailableCount, 5);
  assert.deepEqual(
    summary.categories.filter(({ count }) => count > 0),
    [
      { reason: "Manutenção Preventiva", count: 1, percent: 20 },
      { reason: "Manutenção Corretiva", count: 2, percent: 40 },
      { reason: "Sinistrado", count: 1, percent: 20 },
      { reason: "Motivo não informado", count: 1, percent: 20 },
    ],
  );
  assert.equal(
    calculateMonthlyUnavailableReasons([], "2026-12-03").unavailableCount,
    0,
  );
  assert.throws(
    () => calculateMonthlyUnavailableReasons([], "2026-02-30"),
    /Data inválida/,
  );
});

test("resume placas únicas por motivo e registra os dias de cada captura", () => {
  const snapshots = [
    {
      date: "2026-12-01",
      vehicles: [
        { plate: "RYE-1A31", reason: "Sinistrado" },
        { plate: "rye1a31", reason: "Sinistrado" },
        { plate: "RYE-4J30", reason: "Manutenção Preventiva" },
        { plate: "", reason: "Manutenção Corretiva" },
      ],
    },
    {
      date: "2026-12-03",
      vehicles: [
        { plate: "RYE-1A31", reason: "Manutenção Corretiva" },
        { plate: "RYE-1A31", reason: "Sinistrado" },
        { plate: "RYE-4J30", reason: "Manutenção Preventiva" },
      ],
    },
    { date: "2026-11-30", vehicles: [{ plate: "RYE-1A31", reason: "Sinistrado" }] },
    { date: "2026-12-04", vehicles: [{ plate: "RYE-1A31", reason: "Sinistrado" }] },
  ];

  const summary = calculateCapturedPlateReasonSummary(snapshots, "2026-12-03");
  assert.equal(summary.snapshotCount, 2);
  assert.deepEqual(summary.rows.map(({ plate }) => plate), ["RYE-1A31", "RYE-4J30"]);
  assert.deepEqual(summary.rows[0], {
    plate: "RYE-1A31",
    reasons: {
      "Manutenção Preventiva": { count: 0, dates: [] },
      "Manutenção Corretiva": { count: 1, dates: ["2026-12-03"] },
      "Sem Motorista": { count: 0, dates: [] },
      Sinistrado: { count: 2, dates: ["2026-12-01", "2026-12-03"] },
      "Motivo não informado": { count: 0, dates: [] },
    },
    total: 3,
  });
  assert.equal(summary.rows[1].reasons["Manutenção Preventiva"].count, 2);
  assert.deepEqual(
    calculateCapturedPlateReasonSummary([], "2026-12-03").rows,
    [],
  );
  assert.throws(
    () => calculateCapturedPlateReasonSummary([], "2026-02-30"),
    /Data inválida/,
  );
});

test("operações de estado preservam campos não alterados e respeitam o limite", () => {
  const initial = {
    id: "vehicle-1",
    plate: "",
    driver: "",
    reason: "",
    releaseDate: "",
    occurrenceStartDate: "",
    noReleaseDate: false,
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

test("debounce de linha aguarda 10000ms desde a última alteração e reinicia o timer", () => {
  const scheduler = new FakeScheduler();
  const debouncer = createDebouncer(scheduler);
  let saves = 0;

  assert.equal(FLEET_SAVE_DEBOUNCE_MS, 10_000);
  debouncer.schedule("vehicle-1", () => { saves += 1; });
  scheduler.advanceBy(6_000);
  debouncer.schedule("vehicle-1", () => { saves += 1; });
  scheduler.advanceBy(9_999);
  assert.equal(saves, 0);
  scheduler.advanceBy(1);
  assert.equal(saves, 1);

  debouncer.schedule("vehicle-1", () => { saves += 1; });
  debouncer.cancel("vehicle-1");
  scheduler.advanceBy(FLEET_SAVE_DEBOUNCE_MS);
  assert.equal(saves, 1);
});

test("lote serial captura mudanças maduras e combina retries sem antecipar o próximo debounce", async () => {
  const scheduler = new FakeScheduler();
  const debouncer = createDebouncer(scheduler);
  const queues = new Map();
  const queuedChanges = new Map();
  const retryChanges = new Map();
  const queuedOperations = [];
  const persistedPayloads = [];
  const id = "vehicle-serial-retry";
  let releaseFirstWrite;
  let notifyFirstWriteStarted;
  const firstWriteStarted = new Promise((resolve) => {
    notifyFirstWriteStarted = resolve;
  });
  const firstWriteGate = new Promise((resolve) => {
    releaseFirstWrite = resolve;
  });

  const scheduleWrite = () => debouncer.schedule(id, () => {
    const payload = takeQueuedWriteChanges(queuedChanges, id);
    const operation = enqueueSerialWriteWithRetries(
      queues,
      id,
      payload,
      retryChanges,
      async (writePayload) => {
        persistedPayloads.push({ ...writePayload });
        if (persistedPayloads.length === 1) {
          notifyFirstWriteStarted();
          await firstWriteGate;
          throw new Error("Falha na primeira gravação");
        }
      },
    );
    operation.catch(() => {});
    queuedOperations.push(operation);
  }, FLEET_SAVE_DEBOUNCE_MS);

  queuedChanges.set(id, {
    plate: "PLACA-ANTIGA",
    occurrenceStartDate: "2026-12-01",
  });
  scheduleWrite();
  scheduler.advanceBy(FLEET_SAVE_DEBOUNCE_MS);
  await firstWriteStarted;

  queuedChanges.set(id, {
    plate: "PLACA-NOVA",
    driver: "Motorista",
  });
  scheduleWrite();
  scheduler.advanceBy(FLEET_SAVE_DEBOUNCE_MS - 1);
  assert.deepEqual(persistedPayloads, [{
    plate: "PLACA-ANTIGA",
    occurrenceStartDate: "2026-12-01",
  }]);
  assert.deepEqual(queuedChanges.get(id), {
    plate: "PLACA-NOVA",
    driver: "Motorista",
  });
  scheduler.advanceBy(1);

  assert.deepEqual(persistedPayloads, [{
    plate: "PLACA-ANTIGA",
    occurrenceStartDate: "2026-12-01",
  }]);
  assert.equal(queuedChanges.has(id), false);

  releaseFirstWrite();
  await assert.rejects(queuedOperations[0], /Falha na primeira gravação/);
  await queuedOperations[1];
  assert.deepEqual(persistedPayloads, [
    {
      plate: "PLACA-ANTIGA",
      occurrenceStartDate: "2026-12-01",
    },
    {
      plate: "PLACA-NOVA",
      occurrenceStartDate: "2026-12-01",
      driver: "Motorista",
    },
  ]);
  assert.equal(retryChanges.has(id), false);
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
  const confirmedRecord = {
    id: "vehicle-3",
    plate: "ABC1234",
    driver: "",
    reason: "Sinistrado",
    releaseDate: "",
  };
  const localRows = new Map([["vehicle-3", {
    ...confirmedRecord,
    plate: "ALTERADA LOCALMENTE",
  }]]);
  const snapshots = new Map([["vehicle-3", confirmedRecord]]);
  assert.equal(calculateFleetSummary([...snapshots.values()]).unavailableCount, 1);
  const alreadyRemoved = reconcileFleetRowAfterDeleteFailure(
    localRows,
    snapshots,
    "vehicle-3",
    new Error("O veículo não existe mais na frota."),
  );
  assert.equal(alreadyRemoved, true);
  assert.equal(localRows.has("vehicle-3"), false);
  assert.equal(snapshots.has("vehicle-3"), false);
  const summaryAfterDelete = calculateFleetSummary([...snapshots.values()]);
  assert.equal(summaryAfterDelete.unavailableCount, 0);
  assert.equal(summaryAfterDelete.availableCount, FLEET_TOTAL);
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
