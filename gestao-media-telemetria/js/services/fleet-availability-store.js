import {
  collection,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { db } from "./firebase-client.js";
import {
  addFleetRecord,
  removeFleetRecord,
  normalizeFleetRecord,
  updateFleetRecord,
  FLEET_TOTAL,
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
  transaction.set(stateReference, {
    schemaVersion: 1,
    vehicles: nextVehicles,
    updatedAt: serverTimestamp(),
  });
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

export const updateFleetVehicle = (id, changes) =>
  commitFleetMutation((vehicles) => updateFleetRecord(vehicles, id, changes));

export const removeFleetVehicle = (id) =>
  commitFleetMutation((vehicles) => removeFleetRecord(vehicles, id));
