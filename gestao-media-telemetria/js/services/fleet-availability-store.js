import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { auth, db } from "./firebase-client.js";
import {
  validatePlate,
  validatePlateRecords,
  validatePlateRecordsBeforeWrite,
} from "./plate-registry.js";
import {
  addFleetRecord,
  removeFleetRecord,
  normalizeFleetRecord,
  updateFleetRecord,
  FLEET_TOTAL,
  formatFleetDate,
  isValidFleetDate,
  validateFleetSnapshot,
  validateFleetSnapshotVehicles,
  validateFleetRecord,
} from "./fleet-availability-model.js";

const stateReference = doc(collection(db, "fleetAvailability"), "current");
const emptyState = () => ({ schemaVersion: 1, vehicles: [] });
const stateKeys = ["schemaVersion", "vehicles", "updatedAt"];

const readVehicles = (snapshot) => {
  if (!snapshot.exists()) return [];
  const state = snapshot.data();
  const keys = Object.keys(state);
  if (
    keys.length !== stateKeys.length
    || !stateKeys.every((key) => Object.hasOwn(state, key))
    || state.schemaVersion !== 1
    || !Array.isArray(state.vehicles)
    || state.vehicles.length > FLEET_TOTAL
  ) {
    throw new Error("O documento fleetAvailability/current tem estrutura inválida.");
  }

  const ids = new Set();
  return state.vehicles.map((record) => {
    const normalizedRecord = normalizeFleetRecord(record);
    validateFleetRecord(normalizedRecord);
    if (ids.has(normalizedRecord.id)) {
      throw new Error("O estado da frota contém identificadores duplicados.");
    }
    ids.add(normalizedRecord.id);
    return normalizedRecord;
  });
};

const commitFleetMutation = (mutate) => runTransaction(db, async (transaction) => {
  const snapshot = await transaction.get(stateReference);
  const currentVehicles = snapshot.exists()
    ? readVehicles(snapshot)
    : emptyState().vehicles;
  const nextVehicles = mutate(currentVehicles);
  if (nextVehicles.length > FLEET_TOTAL) {
    throw new Error(`A frota não pode conter mais de ${FLEET_TOTAL} registros.`);
  }
  nextVehicles.forEach(validateFleetRecord);
  validatePlateRecordsBeforeWrite(nextVehicles, () => transaction.set(stateReference, {
    schemaVersion: 1,
    vehicles: nextVehicles,
    updatedAt: serverTimestamp(),
  }));
});

export const subscribeToFleetAvailability = (onValue, onError) =>
  onSnapshot(stateReference, (snapshot) => {
    try {
      onValue(readVehicles(snapshot));
    } catch (error) {
      onError(error);
    }
  }, onError);

export const createFleetVehicle = async (record) => {
  validatePlate(record.plate);
  const vehicle = validateFleetRecord({
    id: doc(collection(db, "fleetAvailability")).id,
    plate: record.plate || "",
    driver: record.driver || "",
    reason: record.reason || "",
    releaseDate: record.releaseDate || "",
    occurrenceStartDate: Object.hasOwn(record, "occurrenceStartDate")
      ? record.occurrenceStartDate
      : "",
    noReleaseDate: Object.hasOwn(record, "noReleaseDate")
      ? record.noReleaseDate
      : false,
  });
  await commitFleetMutation((vehicles) => {
    return addFleetRecord(vehicles, vehicle);
  });
  return vehicle.id;
};

export const updateFleetVehicle = (id, changes) => {
  if (Object.hasOwn(changes, "plate")) validatePlate(changes.plate);
  return commitFleetMutation((vehicles) => updateFleetRecord(vehicles, id, changes));
};

export const removeFleetVehicle = (id) =>
  commitFleetMutation((vehicles) => removeFleetRecord(vehicles, id));

export const subscribeToFleetSnapshots = (year, monthIndex, onValue, onError) => {
  const firstDay = formatFleetDate(year, monthIndex, 1);
  const lastDay = formatFleetDate(
    year,
    monthIndex,
    new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate(),
  );
  const snapshotsQuery = query(
    collection(db, "fleetAvailabilitySnapshots"),
    where("date", ">=", firstDay),
    where("date", "<=", lastDay),
    orderBy("date"),
  );
  return onSnapshot(snapshotsQuery, (querySnapshot) => {
    try {
      const snapshots = querySnapshot.docs.map((document) =>
        validateFleetSnapshot(document.data({ serverTimestamps: "estimate" }), document.id));
      onValue(snapshots);
    } catch (error) {
      onError(error);
    }
  }, onError);
};

const snapshotConflict = () => {
  const error = new Error(
    "Conflito: este dia mudou em outra sessão. Atualize a página para carregar a versão nova e reaplique suas alterações.",
  );
  error.code = "fleet/snapshot-conflict";
  return error;
};

const timestampsMatch = (left, right) => {
  if (!left || !right) return left === right;
  if (typeof left.isEqual === "function") return left.isEqual(right);
  if (typeof right.isEqual === "function") return right.isEqual(left);
  return left.toMillis() === right.toMillis();
};

export const saveFleetSnapshot = async (date, vehicles, expectedUpdatedAt = null) => {
  if (!isValidFleetDate(date)) throw new Error("Selecione uma data válida para a captura.");
  const today = new Date();
  const todayDate = formatFleetDate(today.getFullYear(), today.getMonth(), today.getDate());
  if (date > todayDate) throw new Error("Não é possível salvar dados para uma data futura.");
  if (!auth.currentUser?.uid) throw new Error("É necessário estar autenticado para salvar.");
  const normalizedVehicles = validateFleetSnapshotVehicles(vehicles);
  const reference = doc(collection(db, "fleetAvailabilitySnapshots"), date);
  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(reference);
    const existingData = existing.exists()
      ? validateFleetSnapshot(existing.data(), reference.id)
      : null;
    validatePlateRecords(normalizedVehicles);
    if (existingData) {
      if (!expectedUpdatedAt || !timestampsMatch(existingData.updatedAt, expectedUpdatedAt)) {
        throw snapshotConflict();
      }
    } else if (expectedUpdatedAt !== null) {
      throw snapshotConflict();
    }

    const editedMetadata = {
      vehicles: normalizedVehicles,
      updatedBy: auth.currentUser.uid,
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      transaction.set(reference, { ...existingData, ...editedMetadata });
      return;
    }
    transaction.set(reference, {
      schemaVersion: 1,
      date,
      capturedAt: serverTimestamp(),
      capturedBy: auth.currentUser.uid,
      ...editedMetadata,
    });
  });
  const saved = await getDoc(reference);
  return validateFleetSnapshot(saved.data({ serverTimestamps: "estimate" }), date);
};
