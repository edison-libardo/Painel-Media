(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.PainelDetalhado = api;
  }
})(globalThis, function () {
  "use strict";

  const SOURCES = Object.freeze({
    TRUCKPAG: "cartão-truckpag",
    A_PRAZO: "a-prazo",
  });
  const FUELS = Object.freeze(["diesel", "arla"]);
  const SOURCE_LABELS = Object.freeze({
    [SOURCES.TRUCKPAG]: "Cartão TruckPag",
    [SOURCES.A_PRAZO]: "Á Prazo",
  });
  const FUEL_LABELS = Object.freeze({
    diesel: "Diesel",
    arla: "Arla 32",
  });
  const UTILITY_PLATES = new Set([
    "EMP000",
    "EMP0000",
    "RAH0I63",
    "SFI4F04",
    "FZJ3C73",
    "QJW8426",
    "TPN2E04",
    "SXV3D91",
  ]);
  const SOURCE_KEYS = Object.freeze(Object.values(SOURCES));

  function normalize(value) {
    return String(value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLocaleUpperCase("pt-BR");
  }

  function normalizePlate(value) {
    return normalize(value).replace(/[\s-]/g, "");
  }

  function tagTruckPagEntry(entry) {
    return { ...entry, source: SOURCES.TRUCKPAG };
  }

  function getEntryId(entry) {
    return String(entry?.id ?? "").trim();
  }

  function getDateDay(value) {
    const isDate = value instanceof Date || Object.prototype.toString.call(value) === "[object Date]";
    if (isDate && Number.isFinite(value.getTime())) {
      return `${value.getFullYear()}-${value.getMonth() + 1}-${value.getDate()}`;
    }
    const raw = String(value ?? "").trim();
    const brazilianDate = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (brazilianDate) {
      return `${Number(brazilianDate[3])}-${Number(brazilianDate[2])}-${Number(brazilianDate[1])}`;
    }
    const isoDate = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return isoDate ? `${Number(isoDate[1])}-${Number(isoDate[2])}-${Number(isoDate[3])}` : "";
  }

  function getFallbackSignature(entry) {
    const date = getDateDay(entry?.date);
    const station = normalize(entry?.stationKey || entry?.station);
    const plate = normalizePlate(entry?.plate);
    const fuel = normalize(entry?.fuel);
    if (!date || !station || !plate || !fuel ||
        !Number.isFinite(entry?.quantity) || !Number.isFinite(entry?.value)) {
      return "";
    }
    return JSON.stringify([
      date,
      station,
      plate,
      fuel,
      entry.quantity,
      entry.value,
    ]);
  }

  function enrichCanonicalEntry(transaction, analytical) {
    const merged = { ...analytical, ...transaction };
    for (const field of ["plate", "driver", "station", "stationKey", "date", "location", "city", "uf"]) {
      const current = merged[field];
      const isMissing = current === undefined || current === null || current === "";
      const isUnknown = (field === "city" && normalize(current) === normalize("Cidade não identificada")) ||
        (field === "uf" && normalize(current) === "N/D");
      if ((isMissing || isUnknown) && analytical[field] !== undefined && analytical[field] !== "") {
        merged[field] = analytical[field];
      }
    }
    return merged;
  }

  function reconcileEntries(transactionEntries, analyticalEntries) {
    const transactions = [];
    const otherCanonicalEntries = [];
    const transactionIndexesById = new Map();
    const seenTransactionIds = new Set();
    for (const entry of transactionEntries) {
      if (entry?.source === SOURCES.A_PRAZO) {
        otherCanonicalEntries.push(entry);
        continue;
      }
      if (entry?.source !== SOURCES.TRUCKPAG) continue;
      const id = getEntryId(entry);
      if (id && seenTransactionIds.has(id)) continue;
      const index = transactions.length;
      transactions.push({ ...entry, id });
      if (id) {
        seenTransactionIds.add(id);
        transactionIndexesById.set(id, index);
      }
    }

    const analytics = [];
    const seenAnalyticIds = new Set();
    for (const entry of analyticalEntries) {
      if (entry?.source !== SOURCES.TRUCKPAG) continue;
      const id = getEntryId(entry);
      if (id && seenAnalyticIds.has(id)) continue;
      if (id) seenAnalyticIds.add(id);
      analytics.push({ ...entry, id });
    }

    const entries = [...transactions, ...otherCanonicalEntries];
    const matchedAnalytics = new Set();
    analytics.forEach((entry, analyticIndex) => {
      if (!entry.id || !transactionIndexesById.has(entry.id)) return;
      const transactionIndex = transactionIndexesById.get(entry.id);
      entries[transactionIndex] = enrichCanonicalEntry(entries[transactionIndex], entry);
      matchedAnalytics.add(analyticIndex);
    });

    const transactionsBySignature = new Map();
    transactions.forEach((entry, index) => {
      const signature = getFallbackSignature(entry);
      if (!signature) return;
      const indexes = transactionsBySignature.get(signature) ?? [];
      indexes.push(index);
      transactionsBySignature.set(signature, indexes);
    });

    const analyticsBySignature = new Map();
    analytics.forEach((entry, index) => {
      if (matchedAnalytics.has(index)) return;
      const signature = getFallbackSignature(entry);
      if (!signature) return;
      const indexes = analyticsBySignature.get(signature) ?? [];
      indexes.push(index);
      analyticsBySignature.set(signature, indexes);
    });

    const excludedAnalytics = new Set();
    analytics.forEach((entry, index) => {
      if (matchedAnalytics.has(index)) return;
      const signature = getFallbackSignature(entry);
      if (entry.id || signature) return;
      excludedAnalytics.add(index);
    });

    for (const [signature, analyticIndexes] of analyticsBySignature) {
      const transactionIndexes = transactionsBySignature.get(signature) ?? [];
      const candidatesByAnalytic = new Map();
      const candidatesByTransaction = new Map();

      for (const analyticIndex of analyticIndexes) {
        const analytic = analytics[analyticIndex];
        const candidates = transactionIndexes.filter((transactionIndex) =>
          !analytic.id || !transactions[transactionIndex].id);
        candidatesByAnalytic.set(analyticIndex, candidates);
        for (const transactionIndex of candidates) {
          const pairedAnalytics = candidatesByTransaction.get(transactionIndex) ?? [];
          pairedAnalytics.push(analyticIndex);
          candidatesByTransaction.set(transactionIndex, pairedAnalytics);
        }
      }

      for (const analyticIndex of analyticIndexes) {
        const candidates = candidatesByAnalytic.get(analyticIndex);
        if (candidates.length === 1 &&
            candidatesByTransaction.get(candidates[0])?.length === 1) {
          const transactionIndex = candidates[0];
          entries[transactionIndex] = enrichCanonicalEntry(entries[transactionIndex], analytics[analyticIndex]);
          matchedAnalytics.add(analyticIndex);
        } else if (candidates.length > 0) {
          excludedAnalytics.add(analyticIndex);
        }
      }
    }

    analytics.forEach((entry, index) => {
      if (matchedAnalytics.has(index) || excludedAnalytics.has(index)) return;
      if (!entry.id && !getFallbackSignature(entry)) {
        excludedAnalytics.add(index);
        return;
      }
      entries.push(entry);
    });

    return {
      entries,
      excludedAnalyticCount: excludedAnalytics.size,
    };
  }

  function createFuelTotals() {
    return { transactions: 0, quantity: 0, value: 0 };
  }

  function createSourceTotals() {
    return Object.fromEntries(SOURCE_KEYS.map((source) => [
      source,
      Object.fromEntries(FUELS.map((fuel) => [fuel, createFuelTotals()])),
    ]));
  }

  function addEntry(totals, entry) {
    totals.transactions += 1;
    totals.quantity += entry.quantity;
    totals.value += entry.value;
  }

  function isUtilityPlate(plate) {
    return UTILITY_PLATES.has(normalizePlate(plate));
  }

  function filterUtilityPlates(entries, includeUtilities) {
    return includeUtilities
      ? entries
      : entries.filter((entry) => !isUtilityPlate(entry.plate));
  }

  function aggregateByPlate(entries, { includeUtilities = true } = {}) {
    const totals = createSourceTotals();
    const groups = new Map();

    filterUtilityPlates(entries, includeUtilities).forEach((entry) => {
      if (!SOURCE_KEYS.includes(entry.source) || !FUELS.includes(entry.fuel)) return;
      if (!Number.isFinite(entry.quantity) || !Number.isFinite(entry.value)) return;

      const sourcePlate = String(entry.plate ?? "").trim();
      const plate = sourcePlate || "Não informada";
      const key = sourcePlate ? normalizePlate(sourcePlate) : normalize(plate);
      const group = groups.get(key) ?? {
        plate,
        driversByKey: new Map(),
        totals: createSourceTotals(),
      };
      const driver = String(entry.driver ?? "").trim();
      if (driver) group.driversByKey.set(normalize(driver), driver);

      addEntry(totals[entry.source][entry.fuel], entry);
      addEntry(group.totals[entry.source][entry.fuel], entry);
      groups.set(key, group);
    });

    return {
      totals,
      groups: Array.from(groups.values(), (group) => ({
        plate: group.plate,
        drivers: Array.from(group.driversByKey.values()).sort((first, second) =>
          first.localeCompare(second, "pt-BR")),
        totals: group.totals,
      })).sort((first, second) => {
        const firstQuantity = SOURCE_KEYS.reduce((sum, source) =>
          sum + FUELS.reduce((fuelSum, fuel) =>
            fuelSum + first.totals[source][fuel].quantity, 0), 0);
        const secondQuantity = SOURCE_KEYS.reduce((sum, source) =>
          sum + FUELS.reduce((fuelSum, fuel) =>
            fuelSum + second.totals[source][fuel].quantity, 0), 0);
        return secondQuantity - firstQuantity ||
          first.plate.localeCompare(second.plate, "pt-BR");
      }),
    };
  }

  return {
    FUELS,
    FUEL_LABELS,
    SOURCE_LABELS,
    SOURCES,
    UTILITY_PLATES,
    aggregateByPlate,
    filterUtilityPlates,
    isUtilityPlate,
    reconcileEntries,
    tagTruckPagEntry,
  };
});
