const plateRegistry = await new Promise((resolve, reject) => {
  const findRegistry = () => {
    try {
      return window.parent.PainelPlateRegistry || window.PainelPlateRegistry;
    } catch (error) {
      return null;
    }
  };
  const existing = findRegistry();
  if (existing) {
    resolve(existing);
    return;
  }
  const startedAt = Date.now();
  const wait = () => {
    const registry = findRegistry();
    if (registry) {
      resolve(registry);
    } else if (Date.now() - startedAt > 5000) {
      reject(new Error("O cadastro central de placas não foi carregado."));
    } else {
      window.setTimeout(wait, 25);
    }
  };
  wait();
});
const { isRegisteredPlate, normalizePlate } = plateRegistry;

"use strict";

(() => {
  const { createElement: h, useEffect, useMemo, useState } = React;
  const detailedModel = window.PainelDetalhado;
  const STORAGE_KEY = "painel-cnpj:analysis:v1";
  const UI_STORAGE_KEY = "painel-cnpj:ui:v1";

  function findUnregisteredAnalysisPlates(transactions, locations) {
    const plates = new Set([
      ...(transactions ?? []).map(({ plate }) => plate),
      ...(locations?.platesById?.values() ?? []),
      ...(locations?.detailedEntries ?? []).map(({ plate }) => plate),
      ...(locations?.priceEntries ?? []).map(({ plate }) => plate),
      ...(locations?.internalEntries?.values() ?? []).map(({ plate }) => plate),
    ].map(normalizePlate).filter(Boolean));
    return Array.from(plates)
      .filter((plate) => !isRegisteredPlate(plate))
      .sort((first, second) => first.localeCompare(second, "pt-BR"));
  }

  function readUiState() {
    try {
      return JSON.parse(localStorage.getItem(UI_STORAGE_KEY) || "{}");
    } catch (error) {
      return {};
    }
  }

  function saveUiState(patch) {
    const ui = { ...readUiState(), ...patch };
    localStorage.setItem(UI_STORAGE_KEY, JSON.stringify(ui));
  }
  const DIESEL_TYPES = new Set([
    "diesel comum",
    "diesel s10",
    "diesel aditivado",
    "diesel s10 aditivado",
  ]);
  const { SOURCES, SOURCE_LABELS, FUELS, FUEL_LABELS } = detailedModel;
  const BRAZILIAN_UFS = [
    "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA",
    "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN",
    "RS", "RO", "RR", "SC", "SP", "SE", "TO",
  ];
  const INTERNAL_STATION_NAME = "BOMBA INTERNA";
  const INTERNAL_STATION_KEY = normalize("BOMBA INTERNA - LIBARDO TRANSPORTES E DISTRIBUICAO");
  const STATE_STATION_COLORS = ["#2878e8", "#15966b"];

  function stateStationColor(index) {
    if (index < STATE_STATION_COLORS.length) return STATE_STATION_COLORS[index];
    return `hsl(${Math.round(((index - 2) * 137.508 + 281) % 360)} 65% 48%)`;
  }
  const currency = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
  const liters = new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  });
  const integer = new Intl.NumberFormat("pt-BR");
  const percentage = new Intl.NumberFormat("pt-BR", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const dateFormatter = new Intl.DateTimeFormat("pt-BR");

  function normalize(value) {
    return String(value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLocaleLowerCase("pt-BR");
  }

  function parseDelimitedText(text) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;

    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];
      if (quoted) {
        if (character === '"' && text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else if (character === '"') {
          quoted = false;
        } else {
          field += character;
        }
      } else if (character === '"' && field.length === 0) {
        quoted = true;
      } else if (character === ";") {
        row.push(field);
        field = "";
      } else if (character === "\n" || character === "\r") {
        if (character === "\r" && text[index + 1] === "\n") index += 1;
        row.push(field);
        if (row.some((cell) => cell.trim())) rows.push(row);
        row = [];
        field = "";
      } else {
        field += character;
      }
    }

    row.push(field);
    if (row.some((cell) => cell.trim())) rows.push(row);
    if (quoted) throw new Error("O CSV contém um campo entre aspas sem fechamento.");
    return rows;
  }

  function locateHeader(rows, requiredColumns) {
    for (let index = 0; index < rows.length; index += 1) {
      const headers = rows[index].map(normalize);
      if (requiredColumns.every((column) => headers.includes(column))) {
        return {
          rowIndex: index,
          columns: Object.fromEntries(
            requiredColumns.map((column) => [column, headers.indexOf(column)]),
          ),
        };
      }
    }
    throw new Error(`Não encontrei as colunas obrigatórias: ${requiredColumns.join(", ")}.`);
  }

  function parseBrazilianNumber(value) {
    let normalized = String(value ?? "")
      .trim()
      .replace(/[^\d,.-]/g, "");
    if (!normalized || normalized === "-" || normalized === ",") return Number.NaN;
    if (normalized.includes(",")) {
      normalized = normalized.replace(/\./g, "").replace(",", ".");
    } else if (/^-?\d{1,3}(\.\d{3})+$/.test(normalized)) {
      normalized = normalized.replace(/\./g, "");
    }
    return Number(normalized);
  }

  function parseDate(value) {
    const text = String(value ?? "").trim();
    const match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (!match) return null;
    const [, day, month, year, hour = "0", minute = "0"] = match;
    const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function splitCityState(value) {
    const parts = String(value ?? "").trim().split("/");
    if (parts.length < 2) return { city: "Cidade não identificada", uf: "N/D" };
    return {
      city: parts.slice(0, -1).join("/").trim() || "Cidade não identificada",
      uf: parts.at(-1).trim().toLocaleUpperCase("pt-BR") || "N/D",
    };
  }

  function parseTransactionFile(text) {
    const rows = parseDelimitedText(text.replace(/^\uFEFF/, ""));
    const header = locateHeader(rows, [
      "data",
      "cnpj cliente",
      "estabelecimento",
      "litragem",
      "servico",
      "combustivel",
      "valor total",
      "preco litro",
    ]);
    const headers = rows[header.rowIndex].map(normalize);
    const transactionColumn = headers.indexOf("transacao");
    const plateColumn = headers.findIndex((column) => column === "placa" || column.startsWith("placa "));
    const driverColumn = headers.indexOf("motorista");
    const entries = [];

    for (let index = header.rowIndex + 1; index < rows.length; index += 1) {
      const row = rows[index];
      const service = normalize(row[header.columns.servico]);
      const fuel = normalize(row[header.columns.combustivel]);
      const isDiesel = DIESEL_TYPES.has(fuel);
      const isArla = fuel === "arla 32";
      if (service !== "abastecimento" || (!isDiesel && !isArla)) continue;

      const station = String(row[header.columns.estabelecimento] ?? "").trim();
      const quantity = parseBrazilianNumber(row[header.columns.litragem]);
      const value = parseBrazilianNumber(row[header.columns["valor total"]]);
      const rawPrice = parseBrazilianNumber(row[header.columns["preco litro"]]);
      if (!station || !Number.isFinite(quantity) || quantity <= 0 ||
          !Number.isFinite(value) || value < 0) {
        throw new Error(`Dados inválidos em uma linha de abastecimento do CSV de transações (${index + 1}).`);
      }

      const rawDate = String(row[header.columns.data] ?? "").trim();
      entries.push(detailedModel.tagTruckPagEntry({
        id: transactionColumn >= 0 ? String(row[transactionColumn] ?? "").trim() : "",
        plate: plateColumn >= 0 ? String(row[plateColumn] ?? "").trim() : "",
        driver: driverColumn >= 0 ? String(row[driverColumn] ?? "").trim() : "",
        cnpj: String(row[header.columns["cnpj cliente"]] ?? "").trim(),
        station,
        stationKey: normalize(station),
        quantity,
        value,
        price: Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : value / quantity,
        date: parseDate(rawDate),
        fuel: isArla ? "arla" : "diesel",
        fuelName: String(row[header.columns.combustivel] ?? "").trim(),
        line: index + 1,
        city: "Cidade não identificada",
        uf: "N/D",
      }));
    }

    if (!entries.length) {
      throw new Error("O CSV não contém linhas de abastecimento de diesel ou Arla 32.");
    }
    return entries;
  }

  function parseAnalyticFile(text) {
    const rows = parseDelimitedText(text.replace(/^\uFEFF/, ""));
    const header = locateHeader(rows, [
      "transacao",
      "estabelecimento",
      "cidade",
      "litragem",
      "combustivel",
      "preco transacao",
      "valor total",
    ]);
    const headers = rows[header.rowIndex].map(normalize);
    const idColumn = headers.indexOf("transacao");
    const plateColumn = headers.findIndex((column) => column === "placa" || column.startsWith("placa "));
    const driverColumn = headers.indexOf("motorista");
    const dateColumn = headers.indexOf("data");
    const timeColumn = headers.indexOf("hora");
    const byId = new Map();
    const platesById = new Map();
    const stationCities = new Map();
    const internalEntries = new Map();
    const detailedEntries = [];
    const priceEntries = [];
    let currentPlate = "";

    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      const rowHeaders = row.map(normalize);
      const metadataPlateColumn = rowHeaders.indexOf("placa");
      if (rowHeaders.includes("cliente") && metadataPlateColumn >= 0) {
        currentPlate = String(rows[index + 1]?.[metadataPlateColumn] ?? "").trim();
        index += 1;
        continue;
      }
      if (rowHeaders.includes("transacao") &&
          rowHeaders.includes("estabelecimento") &&
          rowHeaders.includes("litragem")) continue;

      const station = String(row[header.columns.estabelecimento] ?? "").trim();
      const cityValue = String(row[header.columns.cidade] ?? "").trim();
      if (!station || normalize(station).startsWith("totais do")) continue;
      const stationKey = normalize(station);
      const id = idColumn >= 0 ? String(row[idColumn] ?? "").trim() : "";
      const plate = (plateColumn >= 0 ? String(row[plateColumn] ?? "").trim() : "") || currentPlate;
      const location = splitCityState(cityValue);
      const rawDate = dateColumn >= 0 ? String(row[dateColumn] ?? "").trim() : "";
      const rawTime = timeColumn >= 0 ? String(row[timeColumn] ?? "").trim() : "";
      const date = parseDate(rawTime ? `${rawDate} ${rawTime}` : rawDate);

      if (cityValue && id) byId.set(id, location);
      if (id && plate) platesById.set(id, plate);
      if (cityValue) {
        const stationLocations = stationCities.get(stationKey) ?? new Map();
        stationLocations.set(`${location.city}|${location.uf}`, location);
        stationCities.set(stationKey, stationLocations);
      }

      const fuel = normalize(row[header.columns.combustivel]);
      const isDiesel = DIESEL_TYPES.has(fuel);
      const isArla = fuel === "arla 32";
      if (!isDiesel && !isArla) continue;
      const quantity = parseBrazilianNumber(row[header.columns.litragem]);
      const value = parseBrazilianNumber(row[header.columns["valor total"]]);
      if (!Number.isFinite(quantity) || quantity <= 0 ||
          !Number.isFinite(value) || value < 0) {
        throw new Error(`Dados inválidos em uma linha do CSV analítico (linha ${index + 1}).`);
      }
      const detailedEntry = {
        source: SOURCES.TRUCKPAG,
        id,
        plate,
        driver: driverColumn >= 0 ? String(row[driverColumn] ?? "").trim() : "",
        station,
        stationKey,
        location,
        date,
        quantity,
        value,
        fuel: isArla ? "arla" : "diesel",
        fuelName: String(row[header.columns.combustivel] ?? "").trim(),
        line: index + 1,
      };
      detailedEntries.push(detailedEntry);

      const price = parseBrazilianNumber(row[header.columns["preco transacao"]]);
      if (Number.isFinite(price) && price > 0 && date) {
        priceEntries.push({
          ...detailedEntry,
          price,
        });
      }

      if (stationKey !== INTERNAL_STATION_KEY || !id) continue;
      if (!Number.isFinite(price) || price <= 0) {
        throw new Error(`Dados inválidos da Bomba Interna no CSV analítico (linha ${index + 1}).`);
      }
      internalEntries.set(id, {
        ...detailedEntry,
        price,
        location,
      });
    }

    if (byId.size === 0 && stationCities.size === 0) {
      throw new Error("Não encontrei linhas com estabelecimento e cidade no CSV analítico.");
    }
    return { byId, platesById, stationCities, internalEntries, detailedEntries, priceEntries };
  }

  async function decodeFile(file) {
    const buffer = await file.arrayBuffer();
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      return new TextDecoder("windows-1252").decode(buffer);
    }
  }

  function readSavedAnalysis() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === null) return { version: 1, files: {} };

    const snapshot = JSON.parse(saved);
    if (snapshot.version !== 1 || !snapshot.files || typeof snapshot.files !== "object") {
      throw new Error("Os dados salvos localmente estão inválidos. Limpe os dados e importe novamente.");
    }
    for (const kind of ["transactions", "analytic", "assinando"]) {
      const file = snapshot.files[kind];
      const validContent = kind === "assinando"
        ? typeof file?.text === "string" || Array.isArray(file?.records)
        : typeof file?.text === "string";
      if (file && (typeof file.fileName !== "string" || !validContent)) {
        throw new Error("Os arquivos salvos localmente estão incompletos. Limpe os dados e importe novamente.");
      }
    }
    return snapshot;
  }

  function saveAnalysisFile(kind, fileName, text) {
    const snapshot = readSavedAnalysis();
    snapshot.files[kind] = { fileName, text };
    delete snapshot.activeSource;
    delete snapshot.previousPrices;
    delete snapshot.previousFileName;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  }

  function createEmptyLocations() {
    return {
      byId: new Map(),
      platesById: new Map(),
      stationCities: new Map(),
      internalEntries: new Map(),
      detailedEntries: [],
      priceEntries: [],
    };
  }

  function restoreAssinandoFile(savedFile) {
    const { createAssinandoDataset, restoreAssinandoDataset } = window.PainelAssinando;
    return Array.isArray(savedFile.records)
      ? restoreAssinandoDataset(savedFile.records, savedFile.stationLocations ?? {})
      : restoreAssinandoDataset(
          createAssinandoDataset(savedFile.text, [], savedFile.stationLocations ?? {}).records,
          savedFile.stationLocations ?? {},
        );
  }

  function saveAssinandoFile(fileName, records, stationLocations) {
    const snapshot = readSavedAnalysis();
    snapshot.files.assinando = {
      fileName,
      records: records.map(({ source, sourceColumns, line, cnpj }) => ({
        source,
        sourceColumns,
        line,
        cnpj,
      })),
      stationLocations,
    };
    delete snapshot.activeSource;
    delete snapshot.previousPrices;
    delete snapshot.previousFileName;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  }

  function resolveLocation(entry, locations) {
    const direct = entry.id ? locations.byId.get(entry.id) : null;
    if (direct) return direct;
    const matches = locations.stationCities.get(entry.stationKey);
    if (!matches || matches.size === 0) {
      return { city: "Cidade não identificada", uf: "N/D" };
    }
    if (matches.size === 1) return matches.values().next().value;
    return { city: "Mais de uma cidade", uf: "N/D" };
  }

  function aggregateEntries(transactions, locations) {
    const enriched = transactions.map((entry) => ({
      ...entry,
      plate: entry.plate || locations.platesById.get(entry.id) || "",
      ...resolveLocation(entry, locations),
    }));
    const keyFor = (entry) => `${entry.stationKey}|${entry.city}|${entry.uf}`;
    const stations = new Map();

    enriched.forEach((entry) => {
      const key = keyFor(entry);
      const station = stations.get(key) ?? {
        key,
        station: entry.station,
        city: entry.city,
        uf: entry.uf,
        quantity: 0,
        value: 0,
        transactions: 0,
        weightedPrice: 0,
        entries: [],
      };
      station.quantity += entry.quantity;
      station.value += entry.value;
      station.transactions += 1;
      station.entries.push(entry);
      stations.set(key, station);
    });

    for (const station of stations.values()) {
      station.weightedPrice = station.quantity > 0 ? station.value / station.quantity : 0;
    }
    return { enriched, stations: Array.from(stations.values()) };
  }

  function filterFuel(entries, selectedFuel) {
    return entries.filter((entry) => entry.fuel === selectedFuel);
  }

  function filterUtilityPlates(entries, includeUtilities) {
    return detailedModel.filterUtilityPlates(entries, includeUtilities);
  }

  function isUtilityPlate(plate) {
    return detailedModel.isUtilityPlate(plate);
  }

  function calculateTotals(entries, additionalEntries) {
    const total = entries.reduce((result, entry) => {
      result.quantity += entry.quantity;
      result.value += entry.value;
      result.transactions += 1;
      return result;
    }, { quantity: 0, value: 0, transactions: 0 });
    const includedIds = new Set(entries.map((entry) => entry.id).filter(Boolean));
    additionalEntries.forEach((entry) => {
      if (entry.id && includedIds.has(entry.id)) return;
      total.quantity += entry.quantity;
      total.value += entry.value;
      total.transactions += 1;
      if (entry.id) includedIds.add(entry.id);
    });
    return total;
  }

  function priceChangesByStation(entries) {
    const histories = new Map();
    entries.forEach((entry) => {
      if (!(entry.date instanceof Date)) return;
      const key = [
        entry.stationKey,
        normalize(entry.location.city),
        normalize(entry.location.uf),
        entry.fuel,
        normalize(entry.fuelName),
      ].join("|");
      const history = histories.get(key) ?? [];
      history.push(entry);
      histories.set(key, history);
    });

    return Array.from(histories.values(), (history) => {
      history.sort((first, second) =>
        first.date.getTime() - second.date.getTime() || first.line - second.line);
      const current = history.at(-1);
      let previous = null;
      for (let index = history.length - 2; index >= 0; index -= 1) {
        if (Math.abs(current.price - history[index].price) > 0.00001) {
          previous = history[index];
          break;
        }
      }
      if (!previous) return null;
      return {
        key: `${current.stationKey}|${current.fuel}|${normalize(current.fuelName)}|${normalize(current.location.city)}|${normalize(current.location.uf)}`,
        station: current.station,
        fuelName: current.fuelName,
        city: current.location.city,
        uf: current.location.uf,
        previousPrice: previous.price,
        currentPrice: current.price,
        previousTransaction: previous.date,
        lastTransaction: current.date,
        delta: current.price - previous.price,
      };
    }).filter(Boolean);
  }

  function recentMonthlyPrices(entries) {
    const dated = entries.filter((entry) => entry.date instanceof Date);
    if (!dated.length) return { windowStart: null, windowEnd: null, byUf: new Map() };
    const latestTime = Math.max(...dated.map((entry) => entry.date.getTime()));
    const windowEnd = new Date(latestTime);
    const windowStart = new Date(windowEnd.getFullYear(), windowEnd.getMonth(), 1);

    const candidates = new Map();
    dated.forEach((entry) => {
      if (entry.date < windowStart) return;
      const key = `${entry.stationKey}|${entry.location.city}|${entry.location.uf}`;
      const previous = candidates.get(key);
      if (!previous || entry.date > previous.date ||
          (entry.date.getTime() === previous.date.getTime() && entry.line > previous.line)) {
        candidates.set(key, entry);
      }
    });

    const byUf = new Map();
    candidates.forEach((entry) => {
      const uf = entry.location.uf;
      const prices = byUf.get(uf) ?? [];
      prices.push({
        key: `${entry.stationKey}|${entry.location.city}|${uf}`,
        station: entry.station,
        city: entry.location.city,
        uf,
        currentPrice: entry.price,
        lastTransaction: entry.date,
      });
      byUf.set(uf, prices);
    });
    for (const prices of byUf.values()) prices.sort((first, second) => first.currentPrice - second.currentPrice);
    return { windowStart, windowEnd, byUf };
  }

  function literalRegionalPrices(entries) {
    const byUf = new Map();
    entries.forEach((entry) => {
      const uf = entry.location.uf;
      if (!BRAZILIAN_UFS.includes(uf)) return;
      const candidates = byUf.get(uf) ?? [];
      candidates.push({
        station: entry.station,
        city: entry.location.city,
        uf,
        price: entry.price,
      });
      byUf.set(uf, candidates);
    });
    return BRAZILIAN_UFS
      .filter((uf) => byUf.has(uf))
      .map((uf) => {
        const candidates = byUf.get(uf);
        const ordered = [...candidates].sort((first, second) =>
          first.price - second.price ||
          first.station.localeCompare(second.station, "pt-BR"));
        return { uf, best: ordered[0], worst: ordered.at(-1) };
      });
  }

  function formatDate(date) {
    return date ? dateFormatter.format(date) : "Data indisponível";
  }

  function exportTopThree(topByRegion, fuel, cnpj, region) {
    const rows = [
      ["UF", "Posição", "Estabelecimento", "Cidade", "Preço por litro", "Data da transação"],
    ];
    topByRegion.forEach(({ uf, stations }) => {
      stations.forEach((station, index) => {
        rows.push([
          uf,
          String(index + 1),
          station.station,
          station.city,
          station.currentPrice.toFixed(2).replace(".", ","),
          station.lastTransaction
            ? `${String(station.lastTransaction.getDate()).padStart(2, "0")}/${String(station.lastTransaction.getMonth() + 1).padStart(2, "0")}/${station.lastTransaction.getFullYear()}`
            : "",
        ]);
      });
    });

    if (rows.length === 1) return false;
    const escapeCsv = (value) => `"${String(value).replace(/"/g, '""')}"`;
    const csv = `\uFEFF${rows.map((row) => row.map(escapeCsv).join(";")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    const today = new Date();
    const dateStamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    link.href = url;
    link.download = `top-3-preco-por-uf-${fuel}-${region === "TODAS" ? "todas-ufs" : region}-${cnpj === "TODOS" ? "todas-filiais" : cnpj.replace(/[^\d]/g, "")}-${dateStamp}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  function UploadCard({ title, description, fileName, inputId, onFile, icon }) {
    return h("label", { className: "upload-card", htmlFor: inputId },
      h("span", { className: "upload-icon", "aria-hidden": true }, icon),
      h("span", { className: "upload-copy" },
        h("strong", null, title),
        h("span", null, fileName || description)),
      h("span", { className: `upload-action${fileName ? " is-loaded" : ""}` }, fileName ? "Substituir" : "Selecionar CSV"),
      h("input", {
        id: inputId,
        type: "file",
        accept: ".csv,text/csv",
        onChange: onFile,
      }),
    );
  }

  function MetricCard({ label, value, note, variant }) {
    return h("article", { className: `metric-card ${variant}` },
      h("span", { className: "metric-card-label" }, label),
      h("strong", { className: "metric-card-value" }, value),
      h("span", { className: "metric-card-note" }, note),
    );
  }

  function CollapseToggle({ expanded, onToggle, contentId, label }) {
    return h("button", {
      className: "button button-outline collapse-toggle",
      type: "button",
      "aria-expanded": String(expanded),
      "aria-controls": contentId,
      "aria-label": `${expanded ? "Recolher" : "Expandir"} ${label}`,
      onClick: onToggle,
    }, expanded ? "Recolher" : "Expandir");
  }

  function ConsolidatedDetailsPanel({ summary, contentId }) {
    const [expanded, setExpanded] = useState(true);
    const columns = Object.values(SOURCES).flatMap((source) => FUELS.map((fuel) => ({
      source,
      fuel,
      label: `${SOURCE_LABELS[source]} · ${FUEL_LABELS[fuel]}`,
    })));
    const renderSourceTotals = (totals, source, fuel) => {
      const metric = totals[source][fuel];
      return h("div", {
        className: "detailed-source-cell",
        "data-source": source,
        "data-fuel": fuel,
        "aria-label": `${SOURCE_LABELS[source]} · ${FUEL_LABELS[fuel]}: ${integer.format(metric.transactions)} abastecimentos, ${liters.format(metric.quantity)} litros, ${currency.format(metric.value)}`,
      },
      h("span", null, `${integer.format(metric.transactions)} abastecimentos`),
      h("span", null, `${liters.format(metric.quantity)} L`),
      h("strong", null, currency.format(metric.value)));
    };
    const rows = summary.groups.map((group) =>
      h("tr", { key: group.plate },
        h("td", null, h("strong", null, group.plate)),
        h("td", null, group.drivers.length ? group.drivers.join(", ") : "Não informado"),
        columns.map(({ source, fuel }) =>
          h("td", { key: `${source}|${fuel}` },
            renderSourceTotals(group.totals, source, fuel)))));
    return h("section", { className: "panel detailed-source" },
      h("div", { className: "panel-heading" },
        h("div", null,
          h("p", { className: "eyebrow" }, "CONSOLIDADO POR PLACA"),
          h("h2", null, "Abastecimentos por origem e combustível")),
        h("div", { className: "detailed-block-actions" },
          h("span", { className: "panel-caption" }, `${integer.format(summary.groups.length)} placas`),
          h("button", {
            className: "button button-outline collapse-toggle",
            type: "button",
            "aria-expanded": String(expanded),
            "aria-controls": contentId,
            onClick: () => setExpanded((value) => !value),
          }, expanded ? "Recolher" : "Expandir"))),
      h("div", { className: "metrics-grid detailed-metrics" },
        columns.map(({ source, fuel, label }, index) => {
          const metric = summary.totals[source][fuel];
          return h("article", {
            key: `${source}|${fuel}`,
            className: `metric-card ${["metric-blue", "metric-green", "metric-violet", "metric-dark"][index]}`,
            "data-source": source,
            "data-fuel": fuel,
          },
          h("span", { className: "metric-card-label" }, label),
          h("strong", { className: "metric-card-value" }, `${liters.format(metric.quantity)} L`),
          h("span", { className: "metric-card-note" },
            `${integer.format(metric.transactions)} abastecimentos · ${currency.format(metric.value)}`));
        })),
      h("div", { id: contentId, className: `detailed-content${expanded ? "" : " is-collapsed"}` },
        summary.groups.length
          ? h("div", { className: "table-scroll" },
              h("table", { className: "detailed-table" },
                h("thead", null, h("tr", null,
                  h("th", { scope: "col" }, "Placa"),
                  h("th", { scope: "col" }, "Motorista(s)"),
                  columns.map(({ source, fuel, label }) =>
                    h("th", {
                      key: `${source}|${fuel}`,
                      scope: "col",
                      "data-source": source,
                      "data-fuel": fuel,
                    }, label)))),
                h("tbody", null, rows)))
          : h("p", { className: "table-empty" }, "Não há abastecimentos de diesel ou Arla para este arquivo.")));
  }

  function priceChangeDirection(delta) {
    if (delta < -0.00001) return "reduction";
    if (delta > 0.00001) return "increase";
    return "same";
  }

  function PriceChangePanel({
    changes,
    hasHistoryFile,
    sourceLabel,
    cnpj,
    rowLimit,
    onRowLimitChange,
    colorOrder,
    onColorOrderChange,
    sortMode,
    dateOrder,
    onDateSort,
  }) {
    const [expanded, setExpanded] = useState(true);
    const [page, setPage] = useState(1);
    useEffect(() => setPage(1), [changes, rowLimit, sortMode, colorOrder, dateOrder]);

    if (!hasHistoryFile) {
      return h("section", { className: "panel price-change-panel", "aria-labelledby": "price-change-title" },
        h("div", { className: "panel-heading change-heading" },
          h("div", null,
            h("p", { className: "eyebrow" }, `HISTÓRICO DO ${sourceLabel}`),
            h("h2", { id: "price-change-title" }, "Variação do preço por posto")),
          h("button", {
            className: "button button-outline collapse-toggle",
            type: "button",
            "aria-expanded": String(expanded),
            "aria-controls": "price-change-content",
            onClick: () => setExpanded((value) => !value),
          }, expanded ? "Recolher" : "Expandir")),
        h("div", { id: "price-change-content", className: `change-content${expanded ? "" : " is-collapsed"}` },
          h("p", { className: "change-empty" },
            `Importe o ${sourceLabel} para comparar o preço mais recente de cada posto com a transação anterior que apresentou outro valor.`)));
    }

    const reductions = changes.filter((change) => change.delta < -0.00001).length;
    const increases = changes.filter((change) => change.delta > 0.00001).length;
    const unchanged = changes.length - reductions - increases;
    const colorRank = colorOrder === "green-red"
      ? { reduction: 0, increase: 1, same: 2 }
      : { increase: 0, reduction: 1, same: 2 };
    const orderedChanges = [...changes].sort((first, second) => {
      if (sortMode === "date") {
        const firstIsUnchanged = priceChangeDirection(first.delta) === "same";
        const secondIsUnchanged = priceChangeDirection(second.delta) === "same";
        if (firstIsUnchanged !== secondIsUnchanged) return firstIsUnchanged ? 1 : -1;
        const dateComparison = first.lastTransaction.getTime() - second.lastTransaction.getTime();
        return (dateOrder === "newest-first" ? -dateComparison : dateComparison) ||
          first.station.localeCompare(second.station, "pt-BR");
      }

      const directionComparison = colorRank[priceChangeDirection(first.delta)] -
        colorRank[priceChangeDirection(second.delta)];
      return directionComparison ||
        Math.abs(second.delta) - Math.abs(first.delta) ||
        first.station.localeCompare(second.station, "pt-BR");
    });
    const pageSize = rowLimit === "all" ? Math.max(orderedChanges.length, 1) : Number(rowLimit);
    const pageCount = Math.max(1, Math.ceil(orderedChanges.length / pageSize));
    const currentPage = Math.min(page, pageCount);
    const firstItem = (currentPage - 1) * pageSize;
    const displayedChanges = orderedChanges.slice(firstItem, firstItem + pageSize);

    return h("section", { className: "panel price-change-panel", "aria-labelledby": "price-change-title" },
      h("div", { className: "panel-heading change-heading" },
        h("div", null,
          h("p", { className: "eyebrow" }, `HISTÓRICO DO ${sourceLabel}`),
          h("h2", { id: "price-change-title" }, "Variação do preço por posto"),
          h("p", { className: "panel-subtitle" },
            `Última transação comparada à ocorrência anterior mais próxima com preço diferente.${cnpj !== "TODOS" ? ` ${sourceLabel} não contém CNPJ; esse filtro não altera a comparação.` : ""}`)),
        h("button", {
          className: "button button-outline collapse-toggle",
          type: "button",
          "aria-expanded": String(expanded),
          "aria-controls": "price-change-content",
          onClick: () => setExpanded((value) => !value),
        }, expanded ? "Recolher" : "Expandir")),
      h("div", { id: "price-change-content", className: `change-content${expanded ? "" : " is-collapsed"}` },
      h("div", { className: "change-summary", "aria-label": "Resumo das variações de preço" },
        h("div", { className: "change-summary-item change-summary-reduction" },
          h("span", { "aria-hidden": true }, "↓"),
          h("strong", null, integer.format(reductions)),
          h("span", null, "reduções")),
        h("div", { className: "change-summary-item change-summary-increase" },
          h("span", { "aria-hidden": true }, "↑"),
          h("strong", null, integer.format(increases)),
          h("span", null, "aumentos")),
        h("div", { className: "change-summary-item change-summary-same" },
          h("span", { "aria-hidden": true }, "—"),
          h("strong", null, integer.format(unchanged)),
          h("span", null, "sem alteração"))),
      changes.length
        ? h(React.Fragment, null,
            h("div", { className: "change-table-controls" },
              h("span", { className: "panel-caption" },
                `Exibindo ${integer.format(Math.min(firstItem + 1, changes.length))}–${integer.format(Math.min(firstItem + displayedChanges.length, changes.length))} de ${integer.format(changes.length)} postos`),
              h("div", { className: "change-limit-control" },
                h("label", { htmlFor: "change-row-limit" }, "Linhas"),
                h("select", {
                  id: "change-row-limit",
                  value: rowLimit,
                  onChange: (event) => onRowLimitChange(event.target.value),
                },
                  h("option", { value: "10" }, "10"),
                  h("option", { value: "20" }, "20"),
                  h("option", { value: "50" }, "50"),
                  h("option", { value: "all" }, "Tudo")))),
            h("div", { className: "table-scroll" },
              h("table", { className: "change-table" },
                h("thead", null, h("tr", null,
                  h("th", null, "Posto"),
                  h("th", null, "Combustível"),
                  h("th", null, "Cidade / UF"),
                  h("th", null, "Anterior"),
                  h("th", null, "Atual"),
                  h("th", {
                    "aria-sort": sortMode !== "variation"
                      ? "none"
                      : colorOrder === "green-red" ? "ascending" : "descending",
                  }, h("button", {
                    className: "change-sort-button",
                    type: "button",
                    onClick: onColorOrderChange,
                    "aria-label": `Ordenar variações ${sortMode === "variation" && colorOrder === "green-red" ? "do vermelho para o verde" : "do verde para o vermelho"}`,
                  },
                    "Variação",
                    h("span", { "aria-hidden": true }, sortMode === "variation" && colorOrder === "green-red" ? " ↓" : " ↑"))),
                  h("th", {
                    "aria-sort": sortMode !== "date"
                      ? "none"
                      : dateOrder === "newest-first" ? "descending" : "ascending",
                  }, h("button", {
                    className: "change-sort-button",
                    type: "button",
                    onClick: onDateSort,
                    "aria-label": `Ordenar por data ${sortMode === "date" && dateOrder === "newest-first" ? "da mais antiga para a mais recente" : "da mais recente para a mais antiga"}`,
                  },
                    "Última transação",
                    h("span", { "aria-hidden": true },
                      sortMode === "date" && dateOrder === "newest-first" ? " ↓" : " ↑"))),
                  h("th", null, "Transação anterior"))),
                h("tbody", null, displayedChanges.map((change) => {
                const direction = priceChangeDirection(change.delta);
                const description = direction === "reduction"
                  ? `Redução de ${currency.format(Math.abs(change.delta))}`
                  : direction === "increase"
                    ? `Aumento de ${currency.format(change.delta)}`
                    : "Sem alteração";
                return h("tr", { key: change.key },
                  h("td", null, h("strong", null, change.station)),
                  h("td", null, change.fuelName || "Diesel"),
                  h("td", null, `${change.city} / ${change.uf}`),
                  h("td", null, currency.format(change.previousPrice)),
                  h("td", null, currency.format(change.currentPrice)),
                  h("td", null, h("span", {
                    className: `change-indicator change-${direction}`,
                    "aria-label": description,
                  },
                    h("span", { "aria-hidden": true }, direction === "reduction" ? "↓" : direction === "increase" ? "↑" : "—"),
                    direction === "same" ? description : `${description} por litro`)),
                  h("td", null, formatDate(change.lastTransaction)),
                  h("td", null, formatDate(change.previousTransaction)));
                })),
              )),
            h("nav", { className: "change-pagination", "aria-label": "Paginação da variação de preço" },
              h("button", {
                className: "button button-outline change-page-button",
                type: "button",
                disabled: currentPage <= 1,
                "aria-label": "Página anterior",
                onClick: () => setPage((value) => Math.max(1, value - 1)),
              }, "‹"),
              h("span", { className: "change-page-count", "aria-live": "polite" },
                `Página ${integer.format(currentPage)} de ${integer.format(pageCount)}`),
              h("button", {
                className: "button button-outline change-page-button",
                type: "button",
                disabled: currentPage >= pageCount,
                "aria-label": "Próxima página",
                onClick: () => setPage((value) => Math.min(pageCount, value + 1)),
              }, "›")),
          )
        : h("p", { className: "change-empty" },
            "Nenhuma variação de preço anterior foi encontrada para os postos e filtros selecionados."),
      ),
    );
  }

  function PriceTable({ stations, type }) {
    if (!stations.length) return h("p", { className: "table-empty" }, "Sem estabelecimentos com preço disponível.");
    return h("div", { className: "table-scroll" },
      h("table", null,
        h("thead", null,
          h("tr", null,
            h("th", null, "Posto"),
            h("th", null, "Cidade / UF"),
            h("th", null, "Preço/L"),
          )),
        h("tbody", null, stations.map((station, index) =>
          h("tr", { key: `${type}-${station.key}` },
            h("td", null,
              type === "top" ? h("span", { className: `rank rank-${index + 1}` }, `0${index + 1}`) : null,
              h("strong", null, station.station)),
            h("td", null, `${station.city} / ${station.uf}`),
            h("td", { className: "price-cell" }, currency.format(type === "top" ? station.currentPrice : station.weightedPrice)),
          ),
        )),
      ),
    );
  }

  function Dashboard() {
    const initialUiState = readUiState();
    const [transactions, setTransactions] = useState(null);
    const [locations, setLocations] = useState(null);
    const [legacyTransactions, setLegacyTransactions] = useState(null);
    const [legacyLocations, setLegacyLocations] = useState(null);
    const [transactionFile, setTransactionFile] = useState("");
    const [analyticFile, setAnalyticFile] = useState("");
    const [assinandoFile, setAssinandoFile] = useState("");
    const [assinandoSummary, setAssinandoSummary] = useState(null);
    const [pendingAssinandoImport, setPendingAssinandoImport] = useState(null);
    const [stationCorrections, setStationCorrections] = useState({});
    const [stationCorrectionError, setStationCorrectionError] = useState("");
    const [changeRowLimit, setChangeRowLimit] = useState("10");
    const [changeColorOrder, setChangeColorOrder] = useState("green-red");
    const [changeSortMode, setChangeSortMode] = useState("variation");
    const [changeDateOrder, setChangeDateOrder] = useState("newest-first");
    const [fuel, setFuel] = useState("diesel");
    const [cnpj, setCnpj] = useState("TODOS");
    const [region, setRegion] = useState("TODAS");
    const [includeUtilities, setIncludeUtilities] = useState(true);
    const [activeTab, setActiveTab] = useState("analysis");
    const [activeStateStationKey, setActiveStateStationKey] = useState(null);
    const [stationLimit, setStationLimit] = useState("10");
    const [stationExpanded, setStationExpanded] = useState(true);
    const [regionalPricesExpanded, setRegionalPricesExpanded] = useState(true);
    const [topPricesExpanded, setTopPricesExpanded] = useState(true);
    const [errors, setErrors] = useState([]);
    const [unregisteredPlates, setUnregisteredPlates] = useState([]);
    const [loading, setLoading] = useState("");
    const [sidebarCollapsed, setSidebarCollapsed] = useState(initialUiState.sidebarCollapsed === true);
    const [sidebarExpanded, setSidebarExpanded] = useState(false);
    const [darkMode, setDarkMode] = useState(() => {
      const savedTheme = window.PainelTheme.getStoredTheme();
      return savedTheme === null ? initialUiState.darkMode === true : savedTheme === "dark";
    });
    const [menuOpen, setMenuOpen] = useState(initialUiState.menuOpen === true);

    useEffect(() => {
      if (!activeStateStationKey) return undefined;

      function closeOnEscape(event) {
        if (event.key === "Escape") setActiveStateStationKey(null);
      }

      function closeOnOutsideClick(event) {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest(".state-volume-segment, .state-station-popover")) return;
        setActiveStateStationKey(null);
      }

      function navigateOnArrow(event) {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        const target = event.target;
        if (
          target instanceof Element &&
          target.closest("input, select, textarea, [contenteditable='true']")
        ) return;

        const targetSegment = target instanceof Element
          ? target.closest(".state-volume-segment")
          : null;
        const isVolumeInteraction = targetSegment ||
          (target instanceof Element && target.closest(".state-station-popover")) ||
          document.activeElement === document.body;
        if (!isVolumeInteraction) return;

        const currentSegment = targetSegment ||
          document.querySelector(".state-volume-segment[aria-expanded='true']");
        const track = currentSegment?.closest(".state-volume-track");
        if (!track) return;

        const segments = Array.from(track.querySelectorAll(".state-volume-segment"));
        const currentIndex = segments.indexOf(currentSegment);
        if (currentIndex < 0 || segments.length === 0) return;

        event.preventDefault();
        const direction = event.key === "ArrowRight" ? 1 : -1;
        const nextIndex = (currentIndex + direction + segments.length) % segments.length;
        const nextSegment = segments[nextIndex];
        nextSegment.focus();
        if (
          nextSegment !== currentSegment ||
          currentSegment.getAttribute("aria-expanded") !== "true"
        ) {
          nextSegment.click();
        }
      }

      document.addEventListener("keydown", closeOnEscape);
      document.addEventListener("keydown", navigateOnArrow);
      document.addEventListener("pointerdown", closeOnOutsideClick);
      return () => {
        document.removeEventListener("keydown", closeOnEscape);
        document.removeEventListener("keydown", navigateOnArrow);
        document.removeEventListener("pointerdown", closeOnOutsideClick);
      };
    }, [activeStateStationKey]);

    function changeActiveTab(tab) {
      setActiveStateStationKey(null);
      setActiveTab(tab);
    }

    function toggleSidebar() {
      if (window.matchMedia("(max-width: 760px)").matches) {
        setSidebarExpanded((expanded) => !expanded);
        return;
      }
      setSidebarCollapsed((collapsed) => {
        const next = !collapsed;
        saveUiState({ sidebarCollapsed: next });
        return next;
      });
    }

    function toggleVariationSort() {
      if (changeSortMode === "variation") {
        setChangeColorOrder((order) => order === "green-red" ? "red-green" : "green-red");
      } else {
        setChangeSortMode("variation");
      }
    }

    function toggleDateSort() {
      if (changeSortMode === "date") {
        setChangeDateOrder((order) => order === "newest-first" ? "oldest-first" : "newest-first");
      } else {
        setChangeSortMode("date");
      }
    }

    useEffect(() => {
      let cancelled = false;
      async function restoreSavedAnalysis() {
        try {
          const snapshot = readSavedAnalysis();
          const restoreErrors = [];
          let restoredTransactions = null;
          let restoredLocations = null;
          let restoredDashboardTransactions = null;
          let restoredDashboardLocations = null;
          let restoredTransactionFile = "";
          let restoredAnalyticFile = "";
          let restoredAssinandoFile = "";
          let restoredAssinandoSummary = null;
          for (const kind of ["transactions", "analytic"]) {
            const savedFile = snapshot.files[kind];
            if (!savedFile) continue;
            if (kind === "transactions") {
              let transactions;
              try {
                transactions = parseTransactionFile(savedFile.text);
                restoredTransactions = transactions;
                restoredTransactionFile = savedFile.fileName;
              } catch (error) {
                restoreErrors.push(
                  `Não foi possível restaurar o CSV de transações: ${error instanceof Error ? error.message : "arquivo inválido."}`,
                );
              }
            } else {
              let locations;
              try {
                locations = parseAnalyticFile(savedFile.text);
                restoredLocations = locations;
                restoredAnalyticFile = savedFile.fileName;
              } catch (error) {
                restoreErrors.push(
                  `Não foi possível restaurar o CSV analítico: ${error instanceof Error ? error.message : "arquivo inválido."}`,
                );
              }
            }
          }
          restoredDashboardTransactions = restoredTransactions;
          restoredDashboardLocations = restoredLocations;
          const savedAssinando = snapshot.files.assinando;
          if (savedAssinando) {
            try {
              const dataset = restoreAssinandoFile(savedAssinando);
              const merged = window.PainelAssinando.mergeAssinandoDataset(
                restoredTransactions ?? [],
                restoredLocations ?? createEmptyLocations(),
                dataset,
              );
              restoredDashboardTransactions = merged.transactions;
              restoredDashboardLocations = merged.locations;
              restoredAssinandoFile = savedAssinando.fileName;
              restoredAssinandoSummary = dataset.summary;
            } catch (error) {
              restoreErrors.push(
                `Não foi possível restaurar o CSV Assinando: ${error instanceof Error ? error.message : "arquivo inválido."}`,
              );
            }
          }
          if (restoreErrors.length) {
            if (!cancelled) setErrors(restoreErrors);
            return;
          }
          setAssinandoSummary(restoredAssinandoSummary);
          setAssinandoFile(restoredAssinandoFile);
          setTransactionFile(restoredTransactionFile);
          setAnalyticFile(restoredAnalyticFile);
          setLegacyTransactions(restoredTransactions);
          setLegacyLocations(restoredLocations);
          setTransactions(restoredDashboardTransactions);
          setLocations(restoredDashboardLocations);
          setUnregisteredPlates(findUnregisteredAnalysisPlates(
            restoredDashboardTransactions,
            restoredDashboardLocations,
          ));
          if (!cancelled) setErrors(restoreErrors);
        } catch (error) {
          if (!cancelled) {
            setErrors([
              error instanceof Error ? error.message : "Não foi possível acessar os dados salvos neste navegador.",
            ]);
          }
        }
      }
      restoreSavedAnalysis();
      return () => { cancelled = true; };
    }, []);

    useEffect(() => {
      const synchronizeTheme = () => setDarkMode(window.PainelTheme.getTheme() === "dark");
      window.addEventListener("themechange", synchronizeTheme);
      if (window.PainelTheme.getStoredTheme() === null && initialUiState.darkMode === true) {
        window.PainelTheme.setTheme("dark");
      }
      return () => window.removeEventListener("themechange", synchronizeTheme);
    }, []);

    useEffect(() => {
      if (pendingAssinandoImport) {
        document.getElementById("station-city-0")?.focus();
      }
    }, [pendingAssinandoImport]);

    const computed = useMemo(() => {
      if (!transactions || !locations) return null;
      const { enriched, stations } = aggregateEntries(transactions, locations);
      const selectedByMarker = filterUtilityPlates(enriched, includeUtilities);
      const cnpjOptions = Array.from(new Set(selectedByMarker.map((entry) => entry.cnpj).filter(Boolean))).sort();
      const selectedEntries = filterFuel(selectedByMarker, fuel)
        .filter((entry) => cnpj === "TODOS" || entry.cnpj === cnpj)
        .filter((entry) => region === "TODAS" || entry.uf === region);
      const priceHistory = locations.priceEntries
        .filter((entry) => entry.fuel === fuel)
        .filter((entry) => includeUtilities || !isUtilityPlate(entry.plate))
        .filter((entry) => region === "TODAS" || entry.location.uf === region);
      const priceChanges = priceChangesByStation(priceHistory).sort((first, second) =>
        Math.abs(second.delta) - Math.abs(first.delta) ||
        first.station.localeCompare(second.station, "pt-BR"));
      const recentPriceEntries = locations.priceEntries
        .filter((entry) => entry.fuel === fuel)
        .filter((entry) => includeUtilities || !isUtilityPlate(entry.plate))
        .filter((entry) => region === "TODAS" || entry.location.uf === region);
      const selectedStations = aggregateEntries(selectedEntries, locations).stations;
      const internalTransactions = Array.from(locations.internalEntries.values())
        .filter((entry) => includeUtilities || !isUtilityPlate(entry.plate))
        .filter((entry) => entry.fuel === fuel)
        .filter((entry) => region === "TODAS" || entry.location.uf === region);
      const internalEntriesForTotal = cnpj === "TODOS" ? internalTransactions : [];
      const internalQuantity = internalTransactions.reduce((sum, entry) => sum + entry.quantity, 0);
      const internalStation = internalTransactions.length
        ? {
            key: "bomba-interna",
            station: INTERNAL_STATION_NAME,
            city: internalTransactions[0].location.city,
            uf: internalTransactions[0].location.uf,
            quantity: internalQuantity,
            value: internalTransactions.reduce((sum, entry) => sum + entry.value, 0),
            transactions: internalTransactions.length,
            weightedPrice: internalTransactions.reduce(
              (sum, entry) => sum + entry.price * entry.quantity,
              0,
            ) / internalQuantity,
          }
        : null;
      const total = calculateTotals(selectedEntries, internalEntriesForTotal);
      const recent = recentMonthlyPrices(recentPriceEntries);
      const regions = BRAZILIAN_UFS;
      const populatedRegions = Array.from(new Set(
        selectedStations
          .filter((station) => station.quantity > 0 && BRAZILIAN_UFS.includes(station.uf))
          .map((station) => station.uf),
      )).sort();
      const visibleStations = selectedStations
        .filter((station) => region === "TODAS" || station.uf === region)
        .sort((first, second) => second.quantity - first.quantity);
      const tableStations = visibleStations.filter(
        (station) => !station.key.startsWith(`${INTERNAL_STATION_KEY}|`),
      );
      const tableVolumeTotal = tableStations.reduce(
        (sum, station) => sum + station.quantity,
        internalStation?.quantity ?? 0,
      );
      const stateVolumes = new Map();
      const addStateVolume = (uf, stationKey, stationName, quantity, value, transactions = 1) => {
        const state = stateVolumes.get(uf) ?? {
          uf,
          quantity: 0,
          value: 0,
          transactions: 0,
          stations: new Map(),
        };
        const station = state.stations.get(stationKey) ?? {
          key: stationKey,
          station: stationName,
          quantity: 0,
          value: 0,
        };
        state.quantity += quantity;
        state.value += value;
        state.transactions += transactions;
        station.quantity += quantity;
        station.value += value;
        state.stations.set(stationKey, station);
        stateVolumes.set(uf, state);
      };
      const includedIds = new Set(selectedEntries.map((entry) => entry.id).filter(Boolean));
      selectedEntries.forEach((entry) => {
        if (!BRAZILIAN_UFS.includes(entry.uf)) return;
        addStateVolume(
          entry.uf,
          `${entry.stationKey || normalize(entry.station)}|${entry.city}|${entry.uf}`,
          entry.station,
          entry.quantity,
          entry.value,
        );
      });
      if (cnpj === "TODOS") {
        internalTransactions.forEach((entry) => {
          if (entry.id && includedIds.has(entry.id)) return;
          if (entry.id) includedIds.add(entry.id);
          if (!BRAZILIAN_UFS.includes(entry.location.uf)) return;
          addStateVolume(
            entry.location.uf,
            `${INTERNAL_STATION_KEY}|${entry.location.city}|${entry.location.uf}`,
            INTERNAL_STATION_NAME,
            entry.quantity,
            entry.value,
          );
        });
      }
      const stateVolumeRows = Array.from(stateVolumes.values())
        .map((state) => ({
          uf: state.uf,
          quantity: state.quantity,
          value: state.value,
          transactions: state.transactions,
          stations: Array.from(state.stations.values())
            .sort((first, second) =>
              second.quantity - first.quantity ||
              first.station.localeCompare(second.station, "pt-BR")),
          weightedPrice: state.quantity > 0 ? state.value / state.quantity : 0,
        }))
        .sort((first, second) =>
          second.quantity - first.quantity ||
          first.uf.localeCompare(second.uf, "pt-BR"));
      const byRegion = literalRegionalPrices(recentPriceEntries);
      const topByRegion = Array.from(recent.byUf.entries())
        .filter(([uf]) => region === "TODAS" || uf === region)
        .map(([uf, ranked]) => ({ uf, stations: ranked.slice(0, 3) }))
        .sort((first, second) => first.uf.localeCompare(second.uf, "pt-BR"));
      const reconciledDetails = detailedModel.reconcileEntries(enriched, locations.detailedEntries);
      const consolidatedDetails = {
        ...detailedModel.aggregateByPlate(reconciledDetails.entries, { includeUtilities }),
        excludedAnalyticCount: reconciledDetails.excludedAnalyticCount,
      };
      return {
        total,
        visibleStations,
        tableStations,
        internalStation,
        tableVolumeTotal,
        stateVolumeRows,
        byRegion,
        topByRegion,
        priceChanges,
        regions,
        cnpjs: cnpjOptions,
        windowStart: recent.windowStart,
        windowEnd: recent.windowEnd,
        availableStations: stations.length,
        details: consolidatedDetails,
      };
    }, [transactions, locations, fuel, cnpj, region, includeUtilities]);

    function completeAssinandoImport(fileName, dataset, stationLocations) {
      const snapshot = readSavedAnalysis();
      const baseTransactions = snapshot.files.transactions
        ? parseTransactionFile(snapshot.files.transactions.text)
        : legacyTransactions ?? [];
      const baseLocations = snapshot.files.analytic
        ? parseAnalyticFile(snapshot.files.analytic.text)
        : legacyLocations ?? createEmptyLocations();
      const merged = window.PainelAssinando.mergeAssinandoDataset(baseTransactions, baseLocations, dataset);
      saveAssinandoFile(fileName, dataset.records, stationLocations);
      setTransactions(merged.transactions);
      setLocations(merged.locations);
      setUnregisteredPlates(findUnregisteredAnalysisPlates(merged.transactions, merged.locations));
      setAssinandoFile(fileName);
      setAssinandoSummary(dataset.summary);
      setTransactionFile(snapshot.files.transactions?.fileName ?? transactionFile);
      setAnalyticFile(snapshot.files.analytic?.fileName ?? analyticFile);
      setActiveTab("analysis");
      setActiveStateStationKey(null);
      setCnpj("TODOS");
      setRegion("TODAS");
    }

    function cancelAssinandoCorrections() {
      setPendingAssinandoImport(null);
      setStationCorrections({});
      setStationCorrectionError("");
    }

    function confirmAssinandoCorrections(event) {
      event.preventDefault();
      if (!pendingAssinandoImport) return;

      const stationLocations = { ...pendingAssinandoImport.stationLocations };
      for (const station of pendingAssinandoImport.unmatchedStations) {
        const correction = stationCorrections[station];
        const city = String(correction?.city ?? "").trim();
        const uf = String(correction?.uf ?? "").trim().toUpperCase();
        if (!city || !BRAZILIAN_UFS.includes(uf)) {
          setStationCorrectionError("Informe uma cidade e selecione uma UF válida para cada posto.");
          return;
        }
        stationLocations[station] = { city, uf };
      }

      try {
        const { createAssinandoDataset } = window.PainelAssinando;
        const dataset = createAssinandoDataset(
          pendingAssinandoImport.text,
          pendingAssinandoImport.previousEntries,
          stationLocations,
        );
        if (dataset.summary.unmatchedStations.length) {
          throw new Error("Ainda há postos sem cidade/UF. Confira as associações informadas.");
        }
        completeAssinandoImport(pendingAssinandoImport.fileName, dataset, stationLocations);
        cancelAssinandoCorrections();
        setErrors([]);
      } catch (error) {
        setStationCorrectionError(
          error instanceof Error ? error.message : "Não foi possível aplicar as conciliações informadas.",
        );
      }
    }

    async function handleUpload(kind, event) {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (!file) return;
      setLoading(kind);
      setErrors([]);
      try {
        const text = await decodeFile(file);
        if (kind === "assinando") {
          const snapshot = readSavedAnalysis();
          const { createAssinandoDataset } = window.PainelAssinando;
          const stationLocations = snapshot.files.assinando?.stationLocations ?? {};
          const previousEntries = snapshot.files.assinando
            ? restoreAssinandoFile(snapshot.files.assinando).records
            : [];
          const dataset = createAssinandoDataset(text, previousEntries, stationLocations);
          if (dataset.summary.unmatchedStations.length) {
            setPendingAssinandoImport({
              fileName: file.name,
              text,
              previousEntries,
              stationLocations,
              unmatchedStations: dataset.summary.unmatchedStations,
            });
            setStationCorrections(Object.fromEntries(
              dataset.summary.unmatchedStations.map((station) => [station, { city: "", uf: "" }]),
            ));
            setStationCorrectionError("");
            return;
          }
          completeAssinandoImport(file.name, dataset, stationLocations);
          return;
        }

        const parsed = kind === "transactions"
          ? parseTransactionFile(text)
          : parseAnalyticFile(text);
        const snapshot = readSavedAnalysis();
        const transactionText = kind === "transactions" ? text : snapshot.files.transactions?.text;
        const analyticText = kind === "analytic" ? text : snapshot.files.analytic?.text;
        const nextLegacyTransactions = transactionText
          ? kind === "transactions" ? parsed : parseTransactionFile(transactionText)
          : legacyTransactions;
        const nextLegacyLocations = analyticText
          ? kind === "analytic" ? parsed : parseAnalyticFile(analyticText)
          : legacyLocations;
        const baseTransactions = nextLegacyTransactions ?? [];
        const baseLocations = nextLegacyLocations ?? createEmptyLocations();
        const savedAssinando = snapshot.files.assinando;
        const assinandoDataset = savedAssinando ? restoreAssinandoFile(savedAssinando) : null;
        const merged = assinandoDataset
          ? window.PainelAssinando.mergeAssinandoDataset(baseTransactions, baseLocations, assinandoDataset)
          : { transactions: baseTransactions, locations: baseLocations };

        try {
          saveAnalysisFile(kind, file.name, text);
        } catch (error) {
          const message = error instanceof Error ? error.message : "Falha ao salvar os dados neste navegador.";
          setErrors([`Arquivo carregado, mas não salvo localmente: ${message}`]);
        }
        setLegacyTransactions(nextLegacyTransactions);
        setLegacyLocations(nextLegacyLocations);
        setTransactions(nextLegacyTransactions || assinandoDataset ? merged.transactions : null);
        setLocations(nextLegacyLocations || assinandoDataset ? merged.locations : null);
        setUnregisteredPlates(findUnregisteredAnalysisPlates(merged.transactions, merged.locations));
        setTransactionFile(kind === "transactions" ? file.name : snapshot.files.transactions?.fileName ?? transactionFile);
        setAnalyticFile(kind === "analytic" ? file.name : snapshot.files.analytic?.fileName ?? analyticFile);
        setAssinandoFile(savedAssinando?.fileName ?? "");
        setAssinandoSummary(assinandoDataset?.summary ?? null);
        setActiveStateStationKey(null);
        setCnpj("TODOS");
        setRegion("TODAS");
      } catch (error) {
        const message = error instanceof Error ? error.message : "Não foi possível processar o CSV.";
        setErrors([`${message} Os dados válidos já carregados foram mantidos.`]);
      } finally {
        setLoading("");
      }
    }

    function reset() {
      setTransactions(null);
      setLocations(null);
      setLegacyTransactions(null);
      setLegacyLocations(null);
      setTransactionFile("");
      setAnalyticFile("");
      setAssinandoFile("");
      setAssinandoSummary(null);
      setUnregisteredPlates([]);
      setActiveStateStationKey(null);
      try {
        localStorage.removeItem(STORAGE_KEY);
        setErrors([]);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Falha ao apagar os dados salvos neste navegador.";
        setErrors([`Painel limpo, mas não foi possível apagar os dados salvos: ${message}`]);
      }
      setCnpj("TODOS");
      setRegion("TODAS");
    }

    const ready = Boolean(transactions && locations && transactionFile && analyticFile);
    const recentDescription = computed?.windowStart && computed?.windowEnd
      ? `${formatDate(computed.windowStart)} a ${formatDate(computed.windowEnd)}`
      : "Sem datas válidas no arquivo";
    const displayedStations = computed
      ? stationLimit === "all"
        ? computed.tableStations
        : computed.tableStations.slice(0, Number(stationLimit))
      : [];
    const isMobileViewport = window.matchMedia("(max-width: 760px)").matches;

    return h("div", {
      className: `app-layout${sidebarCollapsed ? " sidebar-collapsed" : ""}${sidebarExpanded ? " sidebar-expanded" : ""}${darkMode ? " theme-dark" : ""}`,
    },
      h("aside", { className: "app-sidebar", "aria-label": "Menu principal" },
        h("a", { className: "brand sidebar-brand", href: "index.html", "aria-label": "Frota Gestão" },
          h("span", { className: "brand-copy" },
            h("strong", null, "FROTA ", h("span", null, "/"), " GESTÃO"),
            h("small", null, "INTELIGÊNCIA DE ABASTECIMENTO"))),
        h("p", { className: "sidebar-section-label" }, "PAINÉIS"),
        h("nav", { className: "sidebar-nav", "aria-label": "Navegação entre páginas" },
          h("details", {
            className: "sidebar-group",
            open: menuOpen,
            onToggle: (event) => {
              const open = event.currentTarget.open;
              setMenuOpen(open);
              saveUiState({ menuOpen: open });
            },
          },
            h("summary", { className: "sidebar-group-button" },
              h("span", { className: "sidebar-group-icon", "aria-hidden": true },
                h("svg", { viewBox: "0 0 24 24", fill: "none" },
                  h("path", { d: "M6 3h9l3 3v15H6V3Z", stroke: "currentColor", "stroke-width": "1.7", "stroke-linejoin": "round" }),
                  h("path", { d: "M15 3v4h4M9 12h6M9 16h4", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round" }))),
              h("span", null, "Análise de Combustível"),
              h("svg", { className: "sidebar-group-chevron", viewBox: "0 0 20 20", fill: "none", "aria-hidden": true },
                h("path", { d: "m6 8 4 4 4-4", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" }))),
            h("div", { className: "sidebar-subnav" },
              h("a", { className: "sidebar-sublink", href: "index.html" },
                h("span", { className: "sidebar-nav-icon", "aria-hidden": true },
                  h("svg", { viewBox: "0 0 24 24", fill: "none" },
                    h("path", { d: "M4 19V9m5 10V5m5 14v-7m5 7V3M3 19h18", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round" }))),
                h("span", null, "Resumo de abastecimentos")),
              h("a", { className: "sidebar-sublink", href: "page2.html", "aria-current": "page" },
                h("span", { className: "sidebar-nav-icon", "aria-hidden": true },
                  h("svg", { viewBox: "0 0 24 24", fill: "none" },
                    h("path", { d: "M4 14a8 8 0 1 1 16 0v3H4v-3Z", stroke: "currentColor", "stroke-width": "1.7", "stroke-linejoin": "round" }),
                    h("path", { d: "m12 14 4-5M12 14h.01", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round" }))),
                h("span", null, "Análise de Volume e Preço Litro")))))),
      h("div", { className: "app-content" },
        h("header", { className: "topbar" },
          h("button", {
            className: "sidebar-toggle",
            type: "button",
            "aria-label": isMobileViewport
              ? sidebarExpanded ? "Recolher menu lateral" : "Expandir menu lateral"
              : sidebarCollapsed ? "Expandir menu lateral" : "Recolher menu lateral",
            "aria-expanded": String(isMobileViewport ? sidebarExpanded : !sidebarCollapsed),
            onClick: toggleSidebar,
          }, h("span", { "aria-hidden": true }, "☰")),
          h("div", { className: "topbar-tools" },
            h("span", { className: "topbar-tag" }, "ANÁLISE DE VOLUME E PREÇO/LITRO"))),
      h("main", { className: `page-shell${ready && activeTab !== "analysis" ? " is-tabbed" : ""}` },
        h("section", { className: "page-heading" },
          h("div", null,
            h("h1", null, "Análise de Volume e Preço Litro"),
            h("p", { className: "page-description" }, "Compare o volume abastecido, o investimento por posto e os preços por região.")),
          h("button", {
            className: "button button-outline",
            type: "button",
            onClick: reset,
            disabled: !transactionFile && !analyticFile && !assinandoFile && errors.length === 0,
          }, "Limpar dados")),

        h("section", { className: "import-section", "aria-label": "Importar arquivos CSV" },
          h("div", { className: "section-intro" },
            h("div", null,
              h("p", { className: "eyebrow" }, "FONTE DOS DADOS"),
              h("h2", null, "Consolide os arquivos"),
              h("p", null, "Transações e Analítico compõem a base; Assinando é acrescentado ao mesmo painel. Os arquivos são processados localmente.")),
            h("span", { className: `data-status${ready ? " is-ready" : ""}` },
              h("i", { "aria-hidden": true }),
              ready ? "Dados consolidados" : "Aguardando Transações e Analítico")),
          h("div", { className: "upload-grid" },
            h(UploadCard, {
              title: "Transações",
              description: "CSV de transações por abastecimento",
              fileName: transactionFile,
              inputId: "transactions-file",
              onFile: (event) => handleUpload("transactions", event),
              icon: "01",
            }),
            h(UploadCard, {
              title: "Analítico",
              description: "CSV com estabelecimento e cidade/UF",
              fileName: analyticFile,
              inputId: "analytic-file",
              onFile: (event) => handleUpload("analytic", event),
              icon: "02",
            }),
            h(UploadCard, {
              title: "Assinando",
              description: "CSV de abastecimentos com preço calculado por valor ÷ quantidade",
              fileName: assinandoFile,
              inputId: "assinando-file",
              onFile: (event) => handleUpload("assinando", event),
              icon: "03",
            })),
          loading ? h("p", { className: "inline-message" },
            `Lendo arquivo ${loading === "transactions" ? "de transações" : loading === "analytic" ? "analítico" : "Assinando"}...`) : null,
          assinandoSummary
            ? h("p", {
                className: assinandoSummary.ignoredProducts.length || assinandoSummary.unmatchedStations.length
                  ? "warning-message"
                  : "inline-message",
                role: "status",
              },
                assinandoSummary.addedRows === null
                  ? `${integer.format(assinandoSummary.importedRows)} abastecimentos Assinando restaurados e incluídos no consolidado.`
                  : `${integer.format(assinandoSummary.addedRows)} abastecimentos Assinando novos adicionados ao consolidado; ${integer.format(assinandoSummary.duplicateRows)} duplicados ignorados; ${integer.format(assinandoSummary.importedRows)} registros únicos acumulados.`,
                assinandoSummary.ignoredProducts.length
                  ? ` ${integer.format(assinandoSummary.ignoredProducts.length)} linha(s) ignorada(s) por produto fora dos filtros Diesel/Arla 32 (${Array.from(new Set(assinandoSummary.ignoredProducts.map(({ product }) => product))).slice(0, 5).join(", ")}).`
                  : "",
                assinandoSummary.unmatchedStations.length
                  ? ` Postos sem conciliação de cidade/UF: ${assinandoSummary.unmatchedStations.slice(0, 5).join(", ")}${assinandoSummary.unmatchedStations.length > 5 ? ` e mais ${assinandoSummary.unmatchedStations.length - 5}` : ""}.`
                  : "")
            : null,
          unregisteredPlates.length
            ? h("p", { className: "warning-message", role: "status" },
                `Placas fora do cadastro central, mantidas na análise por volume: ${unregisteredPlates.join(", ")}.`)
            : null,
          errors.map((message, index) => h("p", { className: "error-message", role: "alert", key: index }, message))),

        ready
          ? h("nav", { className: "dashboard-tabs", "aria-label": "Abas da análise" },
              h("button", {
                type: "button",
                className: activeTab === "analysis" ? "is-active" : "",
                "aria-pressed": String(activeTab === "analysis"),
                onClick: () => changeActiveTab("analysis"),
              }, "Visão geral"),
              h("button", {
                type: "button",
                className: activeTab === "states" ? "is-active" : "",
                "aria-pressed": String(activeTab === "states"),
                onClick: () => changeActiveTab("states"),
              }, "Volume por estado"),
              h("button", {
                type: "button",
                className: activeTab === "detailed" ? "is-active" : "",
                "aria-pressed": String(activeTab === "detailed"),
                onClick: () => changeActiveTab("detailed"),
              }, "Detalhado"))
          : null,
        ready && activeTab === "detailed"
        ? h("section", { className: "detailed-report", "aria-label": "Detalhamento dos abastecimentos consolidados" },
              h("div", { className: "detailed-toolbar" },
              h("p", { className: "detailed-intro" },
                "Transações e Analítico representam a origem Cartão TruckPag: Transações é canônica quando há correspondência, e registros Analíticos sem par também entram. Assinando corresponde à origem Á Prazo. Cada placa aparece uma vez, com seus motoristas e totais por origem e combustível."),
              computed.details.excludedAnalyticCount
                ? h("p", { className: "detailed-intro", "aria-live": "polite" },
                    `${integer.format(computed.details.excludedAnalyticCount)} registro(s) do Analítico foram excluídos do total Cartão TruckPag por identidade insuficiente ou ambígua.`)
                : null,
                h("label", { className: "marker-option detailed-marker-option" },
                  h("span", { className: "marker-filter-label" }, "Marcador"),
                  h("input", {
                    type: "checkbox",
                    checked: includeUtilities,
                    onChange: (event) => { setActiveStateStationKey(null); setIncludeUtilities(event.target.checked); },
                    "aria-label": "Incluir placas do marcador utilitarios",
                  }),
                  h("span", null, "utilitarios"))),
              h(ConsolidatedDetailsPanel, {
                summary: computed.details,
                contentId: "consolidated-detail-content",
              }))
          : null,
        ready && activeTab === "states"
          ? h("section", { className: "state-volume-report", "aria-label": "Volume por estado" },
              h("section", { className: "panel state-volume-panel" },
                h("div", { className: "panel-heading" },
                  h("div", null,
                    h("p", { className: "eyebrow" }, "VOLUME POR UF"),
                    h("h2", null, "Volume por estado")),
                  h("span", { className: "panel-caption" },
                    `${integer.format(computed.stateVolumeRows.length)} UFs com abastecimentos`)),
                computed.stateVolumeRows.length
                  ? h("div", { className: "table-scroll" },
                      h("table", { className: "state-volume-table" },
                        h("thead", null, h("tr", null,
                          h("th", null, "Posição"),
                          h("th", null, "UF"),
                          h("th", null, "Abastecimentos"),
                          h("th", null, "Volume"),
                          h("th", null, "Participação"),
                          h("th", null, "Valor total"),
                          h("th", null, "Preço médio/L"))),
                        h("tbody", null,
                          computed.stateVolumeRows.map((state, index) =>
                            h("tr", { key: state.uf },
                              h("td", null, h("span", { className: "station-rank" }, String(index + 1).padStart(2, "0"))),
                              h("td", null, h("span", { className: "uf-pill" }, state.uf)),
                              h("td", null, integer.format(state.transactions)),
                              h("td", { className: "volume-cell" },
                                h("div", { className: "volume-summary" },
                                  h("span", null, `${liters.format(state.quantity)} L`)),
                                h("div", {
                                  className: "volume-track state-volume-track",
                                  style: { width: `${state.quantity / computed.stateVolumeRows[0].quantity * 100}%` },
                                  role: "group",
                                  "aria-label": `Postos em ${state.uf}`,
                                },
                                  state.stations.map((station, stationIndex) => {
                                    const selectionKey = `${state.uf}|${station.key}`;
                                    const isExpanded = activeStateStationKey === selectionKey;
                                    const popoverId = `state-station-${state.uf}-${stationIndex}`;
                                    const valueShare = state.value > 0 ? station.value / state.value : 0;
                                    return h("button", {
                                      id: `state-volume-segment-${state.uf}-${stationIndex}`,
                                      key: station.key,
                                      type: "button",
                                      className: "state-volume-segment",
                                      style: {
                                        flexBasis: `${station.quantity / state.quantity * 100}%`,
                                        backgroundColor: stateStationColor(stationIndex),
                                      },
                                      "aria-label": `${station.station}: ${percentage.format(station.quantity / state.quantity)} do volume e ${percentage.format(valueShare)} do valor de ${state.uf}`,
                                      "aria-expanded": String(isExpanded),
                                      "aria-controls": isExpanded ? popoverId : undefined,
                                      "aria-keyshortcuts": "ArrowLeft ArrowRight",
                                      onClick: (event) => {
                                        event.currentTarget.focus();
                                        setActiveStateStationKey(
                                          isExpanded ? null : selectionKey,
                                        );
                                      },
                                    });
                                  })),
                                activeStateStationKey?.startsWith(`${state.uf}|`)
                                  ? (() => {
                                      const station = state.stations.find(
                                        ({ key }) => `${state.uf}|${key}` === activeStateStationKey,
                                      );
                                      if (!station) return null;
                                      const stationIndex = state.stations.indexOf(station);
                                      const valueShare = state.value > 0 ? station.value / state.value : 0;
                                      return h("div", {
                                        id: `state-station-${state.uf}-${stationIndex}`,
                                        className: "state-station-popover",
                                        role: "status",
                                        "aria-live": "polite",
                                      },
                                        h("strong", null, station.station),
                                        h("span", null,
                                          `${percentage.format(station.quantity / state.quantity)} do volume · ${percentage.format(valueShare)} do valor`),
                                        h("span", null,
                                          `${liters.format(station.quantity)} L · ${currency.format(station.value)}`),
                                        h("span", { className: "state-station-total" },
                                          `Total ${state.uf}: ${liters.format(state.quantity)} L · ${currency.format(state.value)}`));
                                    })()
                                  : null),
                              h("td", null, percentage.format(state.quantity / computed.total.quantity)),
                              h("td", { className: "money-cell" }, currency.format(state.value)),
                              h("td", null, currency.format(state.weightedPrice))))
                        ))
                      )
                  : h("p", { className: "table-empty" }, "Não há volume por estado para os filtros selecionados.")))
          : null,
        !ready
          ? h("section", { className: "empty-dashboard" },
              h("span", { className: "empty-mark", "aria-hidden": true }, "↑"),
              h("h2", null, "Seu painel aparece aqui"),
              h("p", null, "Importe Transações e Analítico para abrir o painel; depois, adicione Assinando para incluir seus dados no mesmo consolidado."))
          : h(React.Fragment, null,
              h("section", { className: "filter-row", "aria-label": "Filtros do painel" },
                h("div", { className: "filter-control" },
                  h("label", { htmlFor: "fuel-filter" }, "Combustível"),
                  h("select", { id: "fuel-filter", value: fuel, onChange: (event) => { setActiveStateStationKey(null); setFuel(event.target.value); setRegion("TODAS"); } },
                    h("option", { value: "diesel" }, "Diesel (todos os tipos)"),
                    h("option", { value: "arla" }, "Arla 32"))),
                h("div", { className: "filter-control" },
                  h("label", { htmlFor: "cnpj-filter" }, "CNPJ filial"),
                  h("select", {
                    id: "cnpj-filter",
                    value: cnpj,
                    disabled: computed.cnpjs.length === 0,
                    onChange: (event) => { setActiveStateStationKey(null); setCnpj(event.target.value); setRegion("TODAS"); },
                  },
                    h("option", { value: "TODOS" }, "Todas as filiais"),
                    computed.cnpjs.map((value) => h("option", { value, key: value }, value))),
                  assinandoFile
                    ? h("span", { className: "filter-help" }, "Assinando usa a coluna CNPJ quando disponível; registros sem CNPJ aparecem apenas em Todas as filiais.")
                    : null),
                h("div", { className: "filter-control" },
                  h("label", { htmlFor: "region-filter" }, "UF / região"),
                  h("select", { id: "region-filter", value: region, onChange: (event) => { setActiveStateStationKey(null); setRegion(event.target.value); } },
                    h("option", { value: "TODAS" }, "Todas as UFs"),
                    computed.regions.map((uf) => h("option", { value: uf, key: uf }, uf)))),
                h("div", { className: "filter-control marker-filter" },
                  h("span", { className: "marker-filter-label" }, "Marcadores"),
                  h("label", { className: "marker-option" },
                    h("input", {
                      type: "checkbox",
                      checked: includeUtilities,
                      onChange: (event) => { setActiveStateStationKey(null); setIncludeUtilities(event.target.checked); },
                      "aria-label": "Incluir placas do marcador utilitarios",
                    }),
                    h("span", null, "utilitarios"))),
                h("p", { className: "filter-note" }, `${integer.format(computed.total.transactions)} abastecimentos incluídos`)),

              h("section", { className: "metrics-grid", "aria-label": "Indicadores do período" },
                h(MetricCard, { label: "VOLUME ABASTECIDO", value: `${liters.format(computed.total.quantity)} L`, note: "Total do filtro selecionado", variant: "metric-blue" }),
                h(MetricCard, { label: "VALOR TOTAL", value: currency.format(computed.total.value), note: "Investimento nos postos", variant: "metric-green" }),
                h(MetricCard, { label: "PREÇO MÉDIO / LITRO", value: computed.total.quantity ? currency.format(computed.total.value / computed.total.quantity) : currency.format(0), note: "Valor total dividido pela litragem", variant: "metric-violet" })),

              h(PriceChangePanel, {
                changes: computed.priceChanges,
                hasHistoryFile: Boolean(locations && (analyticFile || assinandoFile)),
                sourceLabel: "arquivos consolidados",
                cnpj,
                rowLimit: changeRowLimit,
                onRowLimitChange: setChangeRowLimit,
                colorOrder: changeColorOrder,
                onColorOrderChange: toggleVariationSort,
                sortMode: changeSortMode,
                dateOrder: changeDateOrder,
                onDateSort: toggleDateSort,
              }),

              h("section", { className: "panel station-panel" },
                h("div", { className: "panel-heading" },
                  h("div", null,
                    h("p", { className: "eyebrow" }, "VOLUME E INVESTIMENTO"),
                    h("h2", null, "Volume por posto")),
                  h("div", { className: "station-table-controls" },
                    h("label", { htmlFor: "station-limit" }, "Linhas"),
                    h("select", {
                      id: "station-limit",
                      value: stationLimit,
                      onChange: (event) => setStationLimit(event.target.value),
                    },
                      h("option", { value: "10" }, "10"),
                      h("option", { value: "20" }, "20"),
                      h("option", { value: "30" }, "30"),
                      h("option", { value: "all" }, "Todos")),
                    h("span", { className: "panel-caption" },
                        `${computed.internalStation ? "Bomba Interna fixa + " : ""}Exibindo ${integer.format(displayedStations.length)} de ${integer.format(computed.tableStations.length)} postos`),
                      h(CollapseToggle, {
                        expanded: stationExpanded,
                        onToggle: () => setStationExpanded((value) => !value),
                        contentId: "station-content",
                        label: "Volume por posto",
                      }))),
                h("div", {
                  id: "station-content",
                  className: `collapsible-panel-content${stationExpanded ? "" : " is-collapsed"}`,
                },
                computed.tableStations.length || computed.internalStation
                  ? h("div", { className: "table-scroll" },
                      h("table", { className: "station-table" },
                        h("thead", null, h("tr", null,
                          h("th", null, "Estabelecimento"),
                          h("th", null, "Cidade / UF"),
                          h("th", null, "Abastecimentos"),
                          h("th", null, "Volume"),
                          h("th", null, "Valor total"),
                          h("th", null, "Preço médio/L"))),
                        h("tbody", null,
                          computed.internalStation
                            ? h("tr", { className: "internal-station-row", key: computed.internalStation.key },
                                h("td", null,
                                  h("span", { className: "station-rank internal-rank" }, "INT"),
                                  h("strong", null, computed.internalStation.station)),
                                h("td", null, `${computed.internalStation.city} / ${computed.internalStation.uf}`),
                                h("td", null, integer.format(computed.internalStation.transactions)),
                                h("td", { className: "volume-cell" },
                                  h("div", { className: "volume-summary" },
                                    h("span", null, `${liters.format(computed.internalStation.quantity)} L`),
                                    h("span", { className: "volume-share" }, percentage.format(computed.internalStation.quantity / computed.tableVolumeTotal))),
                                  h("span", { className: "volume-track" },
                                    h("i", { style: { width: `${Math.max(3, computed.internalStation.quantity / Math.max(1, computed.tableStations[0]?.quantity ?? computed.internalStation.quantity) * 100)}%` } }))),
                                h("td", { className: "money-cell" }, currency.format(computed.internalStation.value)),
                                h("td", null, currency.format(computed.internalStation.weightedPrice)),
                              )
                            : null,
                          displayedStations.map((station, index) =>
                            h("tr", { key: station.key },
                            h("td", null,
                              h("span", { className: "station-rank" }, String(index + 1).padStart(2, "0")),
                              h("strong", null, station.station)),
                            h("td", null, `${station.city} / ${station.uf}`),
                            h("td", null, integer.format(station.transactions)),
                            h("td", { className: "volume-cell" },
                              h("div", { className: "volume-summary" },
                                h("span", null, `${liters.format(station.quantity)} L`),
                                h("span", { className: "volume-share" }, percentage.format(station.quantity / computed.tableVolumeTotal))),
                              h("span", { className: "volume-track" },
                                h("i", { style: { width: `${Math.max(3, station.quantity / Math.max(1, computed.visibleStations[0].quantity) * 100)}%` } }))),
                            h("td", { className: "money-cell" }, currency.format(station.value)),
                            h("td", null, currency.format(station.weightedPrice)),
                          )),
                        )),
                    )
                  : h("p", { className: "table-empty" }, "Não há transações para os filtros selecionados."))),

              h("section", { className: "regional-grid" },
                h("div", { className: "regional-grid-controls" },
                  h(CollapseToggle, {
                    expanded: regionalPricesExpanded,
                    onToggle: () => setRegionalPricesExpanded((value) => !value),
                    contentId: "best-price-content worst-price-content",
                    label: "Melhor e pior preço por UF",
                  })),
                h("article", { className: "panel regional-panel" },
                  h("div", { className: "panel-heading" },
                    h("div", null, h("p", { className: "eyebrow" }, "PREÇO MÉDIO PONDERADO"), h("h2", null, "Melhor preço por UF")),
                    h("span", { className: "region-icon region-icon-good" }, "↓")),
                  h("div", {
                    id: "best-price-content",
                    className: `collapsible-panel-content${regionalPricesExpanded ? "" : " is-collapsed"}`,
                  },
                  computed.byRegion.length
                    ? h("div", { className: "table-scroll" },
                        h("table", null,
                          h("thead", null, h("tr", null, h("th", null, "UF"), h("th", null, "Posto"), h("th", null, "Cidade"), h("th", null, "Preço/L"))),
                          h("tbody", null, computed.byRegion.map(({ uf, best }) => h("tr", { key: `best-${uf}` },
                            h("td", null, h("span", { className: "uf-pill" }, uf)),
                            h("td", null, best?.station ?? "—"),
                            h("td", null, best?.city ?? "—"),
                            h("td", { className: "price-cell price-good" }, best ? currency.format(best.price) : "—"))))))
                    : h("p", { className: "table-empty" }, "Sem dados para esta região."))),
                h("article", { className: "panel regional-panel" },
                  h("div", { className: "panel-heading" },
                    h("div", null, h("p", { className: "eyebrow" }, "PREÇO MÉDIO PONDERADO"), h("h2", null, "Pior preço por UF")),
                    h("span", { className: "region-icon region-icon-warn" }, "↑")),
                  h("div", {
                    id: "worst-price-content",
                    className: `collapsible-panel-content${regionalPricesExpanded ? "" : " is-collapsed"}`,
                  },
                  computed.byRegion.length
                    ? h("div", { className: "table-scroll" },
                        h("table", null,
                          h("thead", null, h("tr", null, h("th", null, "UF"), h("th", null, "Posto"), h("th", null, "Cidade"), h("th", null, "Preço/L"))),
                          h("tbody", null, computed.byRegion.map(({ uf, worst }) => h("tr", { key: `worst-${uf}` },
                            h("td", null, h("span", { className: "uf-pill" }, uf)),
                            h("td", null, worst?.station ?? "—"),
                            h("td", null, worst?.city ?? "—"),
                            h("td", { className: "price-cell price-warn" }, worst ? currency.format(worst.price) : "—"))))))
                    : h("p", { className: "table-empty" }, "Sem dados para esta região.")))),

              h("section", { className: "panel top-panel" },
                h("div", { className: "panel-heading top-heading" },
                  h("div", null,
                    h("p", { className: "eyebrow" }, "PREÇO MAIS RECENTE"),
                    h("h2", null, "TOP 3 por UF"),
                    h("p", { className: "panel-subtitle" }, `Menor preço/litro por posto no mês completo (${recentDescription}).`)),
                  h("div", { className: "top-actions" },
                    h("span", { className: "ranking-tag" }, "1º = menor preço"),
                    h("button", {
                      className: "button button-export",
                      type: "button",
                      disabled: computed.topByRegion.length === 0,
                      onClick: () => exportTopThree(computed.topByRegion, fuel, cnpj, region),
                    }, "Exportar TOP 3"),
                    h(CollapseToggle, {
                      expanded: topPricesExpanded,
                      onToggle: () => setTopPricesExpanded((value) => !value),
                      contentId: "top-prices-content",
                      label: "TOP 3 por UF",
                    }))),
                h("div", {
                  id: "top-prices-content",
                  className: `collapsible-panel-content${topPricesExpanded ? "" : " is-collapsed"}`,
                },
                computed.topByRegion.length
                  ? h("div", { className: "top-region-grid" }, computed.topByRegion.map(({ uf, stations }) =>
                      h("article", { className: "top-region-card", key: uf },
                        h("div", { className: "top-region-title" }, h("strong", null, uf), h("span", null, `${stations.length} posto${stations.length === 1 ? "" : "s"}`)),
                        h(PriceTable, { stations, type: "top" }))))
                  : h("p", { className: "table-empty" }, "Não há transações com data válida no mês completo."))),

              h("p", { className: "method-note" },
                "Melhor preço é o menor preço/litro encontrado por UF e pior preço é o maior preço/litro encontrado por UF. O TOP 3 usa o preço/litro mais recente do consolidado para cada posto no mês completo. ",
                "A cidade/UF é cruzada pelo identificador da transação e, quando necessário, pelo nome do estabelecimento; no Assinando, postos sem correspondência abrem uma etapa de correção antes da importação. ",
                "Assinando usa a coluna CNPJ quando disponível; registros sem CNPJ são considerados apenas em Todas as filiais. A linha Bomba Interna usa os dados do CSV analítico e não é filtrada por CNPJ.")),

        pendingAssinandoImport
          ? h("div", { className: "station-correction-backdrop", role: "presentation" },
              h("section", {
                className: "station-correction-dialog",
                role: "dialog",
                "aria-modal": "true",
                "aria-labelledby": "station-correction-title",
                "aria-describedby": "station-correction-description",
                onKeyDown: (event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    cancelAssinandoCorrections();
                  } else if (event.key === "Tab") {
                    const controls = Array.from(
                      event.currentTarget.querySelectorAll("input, select, button"),
                    ).filter((control) => !control.disabled);
                    const first = controls[0];
                    const last = controls[controls.length - 1];
                    if (event.shiftKey && document.activeElement === first) {
                      event.preventDefault();
                      last?.focus();
                    } else if (!event.shiftKey && document.activeElement === last) {
                      event.preventDefault();
                      first?.focus();
                    }
                  }
                },
              },
                h("div", { className: "station-correction-heading" },
                  h("p", { className: "eyebrow" }, "CONCILIAÇÃO DE POSTOS"),
                  h("h2", { id: "station-correction-title" }, "Informe cidade e UF")),
                h("p", { id: "station-correction-description", className: "station-correction-description" },
                  `Não foi possível identificar a localização de ${pendingAssinandoImport.unmatchedStations.length} posto(s) no arquivo “${pendingAssinandoImport.fileName}”. Associe cada posto a uma cidade e UF para concluir a importação.`),
                h("form", { onSubmit: confirmAssinandoCorrections },
                  h("div", { className: "station-correction-list" },
                    pendingAssinandoImport.unmatchedStations.map((station, index) => {
                      const correction = stationCorrections[station] ?? { city: "", uf: "" };
                      const cityId = `station-city-${index}`;
                      const ufId = `station-uf-${index}`;
                      return h("fieldset", { className: "station-correction-row", key: station },
                        h("legend", null, station),
                        h("div", { className: "station-correction-fields" },
                          h("div", { className: "station-correction-field" },
                            h("label", { htmlFor: cityId }, "Cidade"),
                            h("input", {
                              id: cityId,
                              type: "text",
                              value: correction.city,
                              "aria-required": "true",
                              autoComplete: "address-level2",
                              onChange: (event) => setStationCorrections((current) => ({
                                ...current,
                                [station]: { ...current[station], city: event.target.value },
                              })),
                            })),
                          h("div", { className: "station-correction-field" },
                            h("label", { htmlFor: ufId }, "UF"),
                            h("select", {
                              id: ufId,
                              value: correction.uf,
                              "aria-required": "true",
                              onChange: (event) => setStationCorrections((current) => ({
                                ...current,
                                [station]: { ...current[station], uf: event.target.value },
                              })),
                            },
                              h("option", { value: "" }, "Selecione"),
                              BRAZILIAN_UFS.map((uf) => h("option", { key: uf, value: uf }, uf))))));
                    })),
                  stationCorrectionError
                    ? h("p", { className: "station-correction-error", role: "alert" }, stationCorrectionError)
                    : null,
                  h("div", { className: "station-correction-actions" },
                    h("button", {
                      className: "button",
                      type: "button",
                      onClick: cancelAssinandoCorrections,
                    }, "Cancelar importação"),
                    h("button", {
                      className: "button station-correction-submit",
                      type: "submit",
                    }, "Salvar conciliações e importar")))))
          : null,
        h("footer", { className: "page-footer" },
          h("span", null, "FROTA / GESTÃO"),
          h("span", null, "Dados processados localmente no navegador")))));
  }

  const root = document.getElementById("root");
  if (!root || !ReactDOM.createRoot) {
    throw new Error("Não foi possível iniciar o painel React. Verifique a conexão com a biblioteca React.");
  }
  ReactDOM.createRoot(root).render(h(Dashboard));
})();
