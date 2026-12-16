import { normalizePlate, REGISTERED_PLATES } from "./plate-registry.js";

export const FLEET_TOTAL = 91;

export const canAddFleetRecord = (recordCount) =>
  Number.isInteger(recordCount) && recordCount >= 0 && recordCount < FLEET_TOTAL;

export const FLEET_REASONS = [
  "Manutenção Preventiva",
  "Manutenção Corretiva",
  "Sem Motorista",
  "Sinistrado",
];

const fields = ["plate", "driver", "reason", "releaseDate", "occurrenceStartDate"];
const recordFields = ["id", ...fields, "noReleaseDate"];
const legacyRecordFields = ["id", "plate", "driver", "reason", "releaseDate"];
const unspecifiedReason = "Motivo não informado";
const canonicalPlateByKey = new Map(
  REGISTERED_PLATES.map((plate) => [normalizePlate(plate), plate]),
);
const releaseDatePattern = /^\d{4}-\d{2}-\d{2}$/;
const snapshotDatePattern = /^\d{4}-\d{2}-\d{2}$/;

export const isValidFleetDate = (value) => {
  if (typeof value !== "string" || !snapshotDatePattern.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (month < 1 || month > 12 || day < 1) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
};

export const daysInFleetMonth = (year, monthIndex) =>
  new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

export const formatFleetDate = (year, monthIndex, day) =>
  `${String(year).padStart(4, "0")}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

const snapshotsForMonthThroughDate = (
  snapshots,
  throughDate,
  invalidDateMessage = "Data inválida para o cálculo mensal da frota.",
) => {
  if (!isValidFleetDate(throughDate)) {
    throw new Error(invalidDateMessage);
  }
  const monthStart = `${throughDate.slice(0, 7)}-01`;
  return snapshots.filter((snapshot) =>
    snapshot.date >= monthStart
    && snapshot.date <= throughDate
    && Array.isArray(snapshot.vehicles));
};

export const validateFleetSnapshotVehicles = (records) => {
  if (!Array.isArray(records) || records.length > FLEET_TOTAL) {
    throw new Error("A captura diária da frota tem estrutura inválida.");
  }
  const ids = new Set();
  return records.map((record) => {
    const vehicle = normalizeFleetRecord(record);
    validateFleetRecord(vehicle);
    if (ids.has(vehicle.id)) throw new Error("A captura contém veículos duplicados.");
    ids.add(vehicle.id);
    return vehicle;
  });
};

export const validateFleetSnapshot = (snapshot, expectedDate = snapshot?.date) => {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new Error("Captura diária da frota inválida.");
  }
  const requiredKeys = [
    "schemaVersion", "date", "capturedAt", "capturedBy", "vehicles", "updatedAt",
  ];
  const keys = Object.keys(snapshot);
  if (
    (keys.length !== requiredKeys.length && keys.length !== requiredKeys.length + 1)
    || !requiredKeys.every((key) => Object.hasOwn(snapshot, key))
    || keys.some((key) => !requiredKeys.includes(key) && key !== "updatedBy")
  ) {
    throw new Error("A captura diária da frota tem campos ausentes ou não permitidos.");
  }
  if (!isValidFleetDate(snapshot.date) || snapshot.date !== expectedDate) {
    throw new Error("A data da captura não corresponde ao documento.");
  }
  if (snapshot.schemaVersion !== 1) {
    throw new Error("A captura diária da frota tem estrutura inválida.");
  }
  if (
    !snapshot.capturedAt || typeof snapshot.capturedAt.toDate !== "function"
    || !snapshot.updatedAt || typeof snapshot.updatedAt.toDate !== "function"
    || typeof snapshot.capturedBy !== "string" || !snapshot.capturedBy
    || (Object.hasOwn(snapshot, "updatedBy")
      && (typeof snapshot.updatedBy !== "string" || !snapshot.updatedBy))
  ) throw new Error("A captura diária da frota tem metadados inválidos.");
  const vehicles = validateFleetSnapshotVehicles(snapshot.vehicles);
  return { ...snapshot, vehicles };
};

export const calculateMonthlyFleetAverage = (snapshots, throughDate) => {
  const included = snapshotsForMonthThroughDate(
    snapshots,
    throughDate,
    "Data inválida para o cálculo da média mensal.",
  );
  const dailySummaries = included.map((snapshot) =>
    calculateFleetSummary(snapshot.vehicles));
  const averageAvailableCount = included.length
    ? dailySummaries.reduce((total, summary) => total + summary.availableCount, 0) / included.length
    : null;
  const averageDailyPercent = included.length
    ? dailySummaries.reduce((total, summary) => total + summary.availablePercent, 0) / included.length
    : null;
  return {
    snapshotCount: included.length,
    averageAvailableCount,
    averagePercent: averageDailyPercent === null
      ? null
      : Number(averageDailyPercent.toFixed(1)),
  };
};

const isValidISODate = (value) => {
  if (!releaseDatePattern.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (month < 1 || month > 12 || day < 1) return false;
  const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysPerMonth = [31, isLeapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysPerMonth[month - 1];
};

export const normalizeFleetRecord = (record) => {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw new Error("Registro da frota inválido.");
  }
  const keys = Object.keys(record);
  const hasOnlyKnownFields = keys.every((field) => recordFields.includes(field));
  const hasRequiredLegacyFields = legacyRecordFields.every((field) =>
    Object.hasOwn(record, field));
  if (!hasOnlyKnownFields || !hasRequiredLegacyFields) {
    throw new Error("Registro da frota contém campos ausentes ou não permitidos.");
  }
  return {
    ...record,
    occurrenceStartDate: Object.hasOwn(record, "occurrenceStartDate")
      ? record.occurrenceStartDate
      : "",
    noReleaseDate: Object.hasOwn(record, "noReleaseDate")
      ? record.noReleaseDate
      : false,
  };
};

export class FleetVehicleNotFoundError extends Error {
  constructor() {
    super("O veículo não existe mais na frota.");
    this.name = "FleetVehicleNotFoundError";
    this.code = "fleet/vehicle-not-found";
  }
}

export const isFleetVehicleNotFoundError = (error) =>
  error?.code === "fleet/vehicle-not-found"
  || error?.message === "O veículo não existe mais na frota.";

export const validateFleetRecord = (record) => {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw new Error("Registro da frota inválido.");
  }
  const keys = Object.keys(record);
  if (
    keys.length !== recordFields.length
    || !recordFields.every((field) => Object.hasOwn(record, field))
  ) {
    throw new Error("Registro da frota contém campos ausentes ou não permitidos.");
  }
  if (typeof record.id !== "string" || !record.id.trim() || record.id.length > 100) {
    throw new Error("Identificador de veículo inválido.");
  }
  if (typeof record.plate !== "string" || record.plate.length > 20) {
    throw new Error("A placa deve ser um texto de até 20 caracteres.");
  }
  if (typeof record.driver !== "string" || record.driver.length > 120) {
    throw new Error("O motorista deve ser um texto de até 120 caracteres.");
  }
  if (!FLEET_REASONS.includes(record.reason) && record.reason !== "") {
    throw new Error("Motivo de indisponibilidade inválido.");
  }
  if (
    typeof record.releaseDate !== "string"
    || record.releaseDate.length > 10
    || (record.releaseDate !== "" && !isValidISODate(record.releaseDate))
  ) {
    throw new Error("A previsão de liberação deve estar no formato AAAA-MM-DD.");
  }
  if (
    typeof record.occurrenceStartDate !== "string"
    || record.occurrenceStartDate.length > 10
    || (record.occurrenceStartDate !== "" && !isValidISODate(record.occurrenceStartDate))
  ) {
    throw new Error("O início de ocorrência deve estar no formato AAAA-MM-DD.");
  }
  if (typeof record.noReleaseDate !== "boolean") {
    throw new Error("O marcador Sem Previsão deve ser verdadeiro ou falso.");
  }
  if (record.noReleaseDate && record.releaseDate !== "") {
    throw new Error("A previsão deve ficar vazia quando Sem Previsão estiver ativo.");
  }
  return record;
};

export const addFleetRecord = (records, record) => {
  if (!canAddFleetRecord(records.length)) {
    throw new Error(`Limite de ${FLEET_TOTAL} veículos atingido.`);
  }
  validateFleetRecord(record);
  if (records.some((vehicle) => vehicle.id === record.id)) {
    throw new Error("Identificador de veículo duplicado.");
  }
  return [...records, record];
};

export const updateFleetRecord = (records, id, changes) => {
  const index = records.findIndex((vehicle) => vehicle.id === id);
  if (index < 0) throw new FleetVehicleNotFoundError();
  const updated = validateFleetRecord({ ...records[index], ...changes });
  return records.map((vehicle, vehicleIndex) => vehicleIndex === index ? updated : vehicle);
};

export const removeFleetRecord = (records, id) => {
  const next = records.filter((vehicle) => vehicle.id !== id);
  if (next.length === records.length) throw new FleetVehicleNotFoundError();
  return next;
};

export const reconcileFleetRowAfterDeleteFailure = (rows, confirmedRows, id, error) => {
  if (isFleetVehicleNotFoundError(error)) {
    confirmedRows.delete(id);
    rows.delete(id);
    return true;
  }
  const confirmedRecord = confirmedRows.get(id);
  if (confirmedRecord) rows.set(id, { ...confirmedRecord });
  else rows.delete(id);
  return false;
};

export const isUnavailable = (record = {}) =>
  record.noReleaseDate === true
  || fields.some((field) => String(record[field] ?? "").trim() !== "");

export const calculateFleetSummary = (records = []) => {
  const unavailable = records.filter(isUnavailable);
  const unavailableCount = unavailable.length;
  const availableCount = Math.max(0, FLEET_TOTAL - unavailableCount);
  const uncategorizedCount = unavailable
    .filter((record) => !FLEET_REASONS.includes(record.reason)).length;
  const percentage = (count, denominator) => denominator
    ? Number(Math.min(100, (count / denominator) * 100).toFixed(1))
    : 0;
  const categoryCounts = [
    ...FLEET_REASONS.map((reason) => ({
      reason,
      count: unavailable.filter((record) => record.reason === reason).length,
    })),
    ...(uncategorizedCount
      ? [{ reason: unspecifiedReason, count: uncategorizedCount }]
      : []),
  ];
  const exactTenths = categoryCounts.map(({ count }) =>
    unavailableCount ? (count * 1000) / unavailableCount : 0);
  const roundedTenths = exactTenths.map(Math.floor);
  let remainder = unavailableCount
    ? 1000 - roundedTenths.reduce((sum, value) => sum + value, 0)
    : 0;
  const largestRemainders = exactTenths
    .map((value, index) => ({ index, fraction: value - roundedTenths[index] }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index);
  for (let index = 0; index < remainder; index += 1) {
    roundedTenths[largestRemainders[index].index] += 1;
  }

  return {
    total: FLEET_TOTAL,
    unavailableCount,
    availableCount,
    unavailablePercent: percentage(unavailableCount, FLEET_TOTAL),
    availablePercent: percentage(availableCount, FLEET_TOTAL),
    categories: categoryCounts.map(({ reason, count }, index) => ({
      reason,
      count,
      percent: roundedTenths[index] / 10,
    })),
  };
};

export const calculateMonthlyUnavailableReasons = (snapshots, throughDate) => {
  const included = snapshotsForMonthThroughDate(snapshots, throughDate);
  const summary = calculateFleetSummary(
    included.flatMap((snapshot) => snapshot.vehicles),
  );
  return {
    snapshotCount: included.length,
    unavailableCount: summary.unavailableCount,
    categories: summary.categories,
  };
};

export const calculateCapturedPlateReasonSummary = (snapshots, throughDate) => {
  const included = snapshotsForMonthThroughDate(snapshots, throughDate);
  const rowsByPlate = new Map();

  included.forEach((snapshot) => {
    const seenInSnapshot = new Set();
    snapshot.vehicles.forEach((record) => {
      const plateKey = normalizePlate(record.plate);
      if (!plateKey || !isUnavailable(record)) return;
      const reason = FLEET_REASONS.includes(record.reason)
        ? record.reason
        : unspecifiedReason;
      const snapshotKey = `${plateKey}\u0000${reason}`;
      if (seenInSnapshot.has(snapshotKey)) return;
      seenInSnapshot.add(snapshotKey);

      if (!rowsByPlate.has(plateKey)) {
        rowsByPlate.set(plateKey, {
          plate: canonicalPlateByKey.get(plateKey)
            || String(record.plate).trim().toUpperCase(),
          reasons: new Map([
            ...FLEET_REASONS.map((fleetReason) => [fleetReason, new Set()]),
            [unspecifiedReason, new Set()],
          ]),
        });
      }
      rowsByPlate.get(plateKey).reasons.get(reason).add(snapshot.date);
    });
  });

  const rows = [...rowsByPlate.values()].map(({ plate, reasons }) => {
    const reasonTotals = Object.fromEntries(
      [...reasons].map(([reason, dates]) => {
        const sortedDates = [...dates].sort();
        return [reason, { count: sortedDates.length, dates: sortedDates }];
      }),
    );
    return {
      plate,
      reasons: reasonTotals,
      total: Object.values(reasonTotals).reduce((sum, reason) => sum + reason.count, 0),
    };
  }).sort((left, right) => left.plate.localeCompare(right.plate, "pt-BR"));

  return { snapshotCount: included.length, rows };
};
