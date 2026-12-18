(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.PainelAssinando = api;
  }
})(globalThis, function () {
  "use strict";

const STATION_ROWS = [
  ["ALAGOAS 101", "SAO SEBASTIAO", "AL"],
  ["ANEL VIARIO", "Vitória da Conquista", "BA"],
  ["BALANCA", "São Sebastião da Bela Vista", "MG"],
  ["BARREIRAS", "Catolândia", "BA"],
  ["BENDEGO", "Canudos", "BA"],
  ["CAMPOS ALTOS", "Campos Altos", "MG"],
  ["CANDIDO SALES", "Candido Sales", "BA"],
  ["CARAVELAS", "Caravelas", "BA"],
  ["CASA BRANCA", "Frei Inocêncio", "MG"],
  ["CENTENARIO", "Monte Carmelo", "MG"],
  ["CHEROKEE", "Gov. Valadares", "MG"],
  ["COLONIAL 101", "Laje", "BA"],
  ["EUCALIPTOS", "Delta", "MG"],
  ["FALCAO", "Periquito", "MG"],
  ["FEIRA 101", "São Gonçalo dos Campos", "BA"],
  ["FERRARI", "Gov. Valadares", "MG"],
  ["FLASH", "Curvelo", "MG"],
  ["GRANDE VALE", "Jaguaquara", "BA"],
  ["GRAO DE OURO", "Antônio Cardoso", "BA"],
  ["ILHA BRAVA", "Gov. Valadares", "MG"],
  ["JR", "Engenheiro Caldas", "MG"],
  ["LINHARES", "Linhares", "ES"],
  ["MARACANA", "Rafael Jambeiro", "BA"],
  ["MINAS GERAIS", "Careaçu", "MG"],
  ["MOC", "Montes Claros", "MG"],
  ["MOC 135", "Montes Claros", "MG"],
  ["NORTE DE MINAS", "Montes Claros", "MG"],
  ["NOVO PONTO", "Brejões", "BA"],
  ["PAPA LEGUAS I", "Itaobim", "MG"],
  ["PAPA LEGUAS III", "Itatim", "BA"],
  ["PARCEIRO", "Eunápolis", "BA"],
  ["PARACATU", "Paracatu", "MG"],
  ["PARQUE DOS COQUEIROS", "Itatim", "BA"],
  ["PERIQUITO", "Itambacuri", "MG"],
  ["PINHEIROS", "Gov. Valadares", "MG"],
  ["PISCINA", "Além Paraíba", "MG"],
  ["PLANALTO II", "Gov. Valadares", "MG"],
  ["QUILOMETRAGEM", "Curvelo", "MG"],
  ["RAVENA", "Sabará", "MG"],
  ["SALVADOR", "Salvador", "BA"],
  ["SANTO ANTONIO", "Valença", "BA"],
  ["SAO MARCOS", "Vitória da Conquista", "BA"],
  ["SAO RAFAEL", "Caratinga", "MG"],
  ["TALISMA", "Talismã", "TO"],
  ["TURMALINA III", "Montes Claros", "MG"],
  ["UIRAPURU", "Itatim", "BA"],
  ["ULTRA", "Planalto", "BA"],
];

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u00a0\s]+/g, " ")
    .trim()
    .toLocaleUpperCase("pt-BR")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

function normalizeStationName(value) {
  return normalizeText(value).replace(/^POSTO\s+/, "").trim();
}

function createStationLocations() {
  const locations = new Map();
  const ambiguous = new Set();
  for (const [station, city, uf] of STATION_ROWS) {
    const key = normalizeStationName(station);
    if (locations.has(key)) {
      const current = locations.get(key);
      if (current.city !== city || current.uf !== uf) ambiguous.add(key);
    } else {
      locations.set(key, { city, uf });
    }
  }
  for (const key of ambiguous) locations.delete(key);
  return locations;
}

const stationLocations = createStationLocations();
const SOURCE_COLUMN_COUNT = 11;
const LITER_UNITS = new Set(["L", "LT", "LTS", "LITRO", "LITROS"]);
const BRAZILIAN_UFS = new Set([
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA",
  "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN",
  "RS", "RO", "RR", "SC", "SP", "SE", "TO",
]);

function normalizeLocationOverrides(overrides) {
  if (overrides == null) return new Map();
  if (!(overrides instanceof Map) && (typeof overrides !== "object" || Array.isArray(overrides))) {
    throw new Error("As conciliações salvas dos postos são inválidas.");
  }

  const locations = new Map();
  for (const [station, location] of overrides instanceof Map ? overrides : Object.entries(overrides)) {
    const key = normalizeStationName(station);
    const city = String(location?.city ?? "").trim();
    const uf = String(location?.uf ?? "").trim().toUpperCase();
    if (!key || !city || !BRAZILIAN_UFS.has(uf)) {
      throw new Error(`A cidade/UF salva para o posto "${station}" é inválida.`);
    }
    locations.set(key, { city, uf });
  }
  return locations;
}

function detectDelimiter(text) {
  const firstLine = text.split(/\r\n|\n|\r/).find((line) => line.trim()) ?? "";
  let quoted = false;
  let semicolons = 0;
  let commas = 0;
  for (let index = 0; index < firstLine.length; index += 1) {
    const character = firstLine[index];
    if (character === '"' && firstLine[index + 1] === '"' && quoted) {
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (!quoted && character === ";") {
      semicolons += 1;
    } else if (!quoted && character === ",") {
      commas += 1;
    }
  }
  if (semicolons === commas) {
    throw new Error("Não foi possível identificar o delimitador do CSV Assinando.");
  }
  return semicolons > commas ? ";" : ",";
}

function parseDelimitedText(text, delimiter) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;

  function finishRow() {
    row.push(field);
    if (row.some((cell) => cell.trim())) rows.push({ cells: row, line: rowLine });
    row = [];
    field = "";
    rowLine = line + 1;
  }

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else if (character === "\r" || character === "\n") {
        if (character === "\r" && text[index + 1] === "\n") index += 1;
        field += "\n";
        line += 1;
      } else {
        field += character;
      }
    } else if (character === '"') {
      if (field.length !== 0) {
        throw new Error(`Aspas inesperadas no CSV Assinando (linha ${line}).`);
      }
      quoted = true;
    } else if (character === delimiter) {
      row.push(field);
      field = "";
    } else if (character === "\r" || character === "\n") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      finishRow();
      line += 1;
      rowLine = line;
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error("O CSV Assinando contém um campo entre aspas sem fechamento.");
  row.push(field);
  if (row.some((cell) => cell.trim())) rows.push({ cells: row, line: rowLine });
  return rows;
}

function parseNumber(value) {
  const raw = String(value ?? "").trim();
  if (/^\(.*\)$/.test(raw)) return Number.NaN;
  let normalized = raw.replace(/R\$/gi, "").replace(/[\s\u00a0]/g, "");
  if (!normalized || !/^[+-]?\d[\d.,]*$/.test(normalized)) return Number.NaN;

  const commaIndex = normalized.lastIndexOf(",");
  const dotIndex = normalized.lastIndexOf(".");
  if (commaIndex >= 0 && dotIndex >= 0) {
    const decimalIndex = Math.max(commaIndex, dotIndex);
    const rawIntegerPart = normalized.slice(0, decimalIndex);
    const groupSeparator = normalized[decimalIndex] === "," ? "." : ",";
    const integerIsGrouped = new RegExp(`^[+-]?\\d{1,3}(?:\\${groupSeparator}\\d{3})+$`)
      .test(rawIntegerPart);
    if (!/^[+-]?\d+$/.test(rawIntegerPart) && !integerIsGrouped) return Number.NaN;
    const integerPart = rawIntegerPart.replace(/[.,]/g, "");
    const fractionalPart = normalized.slice(decimalIndex + 1);
    if (!integerPart || !fractionalPart || /[.,]/.test(fractionalPart)) return Number.NaN;
    normalized = `${integerPart}.${fractionalPart}`;
  } else if (commaIndex >= 0) {
    if (normalized.indexOf(",") !== commaIndex || commaIndex === normalized.length - 1) {
      return Number.NaN;
    }
    normalized = normalized.replace(",", ".");
  } else if (dotIndex >= 0 && normalized.indexOf(".") !== dotIndex) {
    if (!/^[+-]?\d{1,3}(?:\.\d{3})+$/.test(normalized)) return Number.NaN;
    normalized = normalized.replace(/\./g, "");
  }
  return Number(normalized);
}

function parseDate(value) {
  const match = String(value ?? "").trim().match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (!match) return null;
  const [, dayText, monthText, yearText, hourText = "0", minuteText = "0", secondText = "0"] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  if (hour > 23 || minute > 59 || second > 59) return null;
  const date = new Date(year, month - 1, day, hour, minute, second);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

const REQUIRED_HEADERS = new Map([
  [0, new Set(["DATA"])],
  [1, new Set(["PLACA"])],
  [4, new Set(["PRODUTO"])],
  [5, new Set(["QUANTIDADE", "QTD"])],
  [6, new Set(["UNIDADE", "UN"])],
  [7, new Set(["VALOR", "VALOR TOTAL"])],
  [8, new Set(["POSTO", "ESTABELECIMENTO"])],
  [9, new Set(["MOTORISTA"])],
]);

function findHeaderRow(rows) {
  return rows.findIndex(({ cells }) =>
    cells.length >= SOURCE_COLUMN_COUNT && [...REQUIRED_HEADERS].every(([column, expected]) =>
      expected.has(normalizeText(cells[column]))));
}

function parseFuel(product) {
  const normalized = normalizeText(product);
  if (normalized.includes("DIESEL")) return "diesel";
  if (normalized.includes("ARLA")) return "arla";
  return "";
}

function normalizeIdentityText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u00a0\s]+/g, " ")
    .trim()
    .toLocaleUpperCase("pt-BR");
}

function createAssinandoEntry(cells, line, locationOverrides = new Map(), cnpj = "") {
  if (cells.length < SOURCE_COLUMN_COUNT) {
    throw new Error(`Linha incompleta no CSV Assinando (${line}); são necessárias as colunas A a K.`);
  }
  const product = String(cells[4] ?? "").trim();
  const fuel = parseFuel(product);
  if (!fuel) return null;

  const unit = normalizeText(cells[6]);
  if (!LITER_UNITS.has(unit)) {
    throw new Error(`Unidade incompatível com preço por litro no CSV Assinando (linha ${line}): "${cells[6] || "vazia"}".`);
  }
  const date = parseDate(cells[0]);
  const quantity = parseNumber(cells[5]);
  const value = parseNumber(cells[7]);
  const station = String(cells[8] ?? "").trim();
  if (!date || !Number.isFinite(quantity) || quantity <= 0 ||
      !Number.isFinite(value) || value <= 0 || !station) {
    throw new Error(`Dados inválidos no CSV Assinando (linha ${line}); confira data, posto, quantidade e valor.`);
  }

  const stationKey = normalizeStationName(station);
  const location = locationOverrides.get(stationKey) ?? stationLocations.get(stationKey) ?? {
    city: "Cidade não identificada",
    uf: "N/D",
  };
  const sourceColumns = cells.slice(0, SOURCE_COLUMN_COUNT).map((cell) => String(cell ?? ""));
  const identityValues = sourceColumns.map(normalizeIdentityText);
  identityValues[0] = date.toISOString();
  identityValues[4] = normalizeIdentityText(product);
  identityValues[5] = String(quantity);
  identityValues[6] = normalizeIdentityText(cells[6]);
  identityValues[7] = String(value);
  identityValues[8] = stationKey;
  if (cnpj) identityValues.push(normalizeIdentityText(cnpj));
  return {
    id: `assinando:${JSON.stringify(identityValues)}`,
    source: "a-prazo",
    sourceColumns,
    plate: String(cells[1] ?? "").trim(),
    driver: String(cells[9] ?? "").trim(),
    cnpj: String(cnpj ?? "").trim(),
    station,
    stationKey,
    quantity,
    value,
    price: value / quantity,
    date,
    fuel,
    fuelName: product,
    line,
    city: location.city,
    uf: location.uf,
    location,
  };
}

function parseAssinandoFile(text, locationOverrides = {}) {
  const normalizedOverrides = normalizeLocationOverrides(locationOverrides);
  const content = String(text ?? "").replace(/^\uFEFF/, "");
  const rows = parseDelimitedText(content, detectDelimiter(content));
  const headerIndex = findHeaderRow(rows);
  if (headerIndex < 0) {
    throw new Error("O CSV Assinando não contém os cabeçalhos esperados nas colunas A, B e E–J.");
  }
  const cnpjColumn = rows[headerIndex].cells.findIndex(
    (cell) => normalizeText(cell) === "CNPJ",
  );

  const entries = [];
  const ignoredProducts = [];
  const seenRows = new Set();
  let duplicateRows = 0;
  let sourceRows = 0;
  for (const { cells, line } of rows.slice(headerIndex + 1)) {
    sourceRows += 1;
    const product = String(cells[4] ?? "").trim();
    if (!parseFuel(product)) {
      ignoredProducts.push({ line, product: product || "(sem produto)" });
      continue;
    }

    const entry = createAssinandoEntry(
      cells,
      line,
      normalizedOverrides,
      cnpjColumn >= 0 ? cells[cnpjColumn] : "",
    );
    if (seenRows.has(entry.id)) {
      duplicateRows += 1;
      continue;
    }
    seenRows.add(entry.id);
    entries.push(entry);
  }

  const unmatchedStations = Array.from(new Map(
    entries
      .filter((entry) => entry.uf === "N/D")
      .map((entry) => [entry.stationKey || entry.station, entry.station]),
  ).values()).sort((first, second) => first.localeCompare(second, "pt-BR"));
  if (!entries.length) {
    const ignoredProductNames = Array.from(new Set(ignoredProducts.map(({ product }) => product)))
      .slice(0, 5)
      .join(", ");
    throw new Error(
      `O CSV Assinando não contém abastecimentos válidos de Diesel ou Arla 32; ${ignoredProducts.length} linha(s) com outros produtos foram ignoradas${ignoredProductNames ? ` (${ignoredProductNames})` : ""}.`,
    );
  }
  return {
    entries,
    summary: {
      sourceRows,
      importedRows: entries.length,
      addedRows: entries.length,
      duplicateRows,
      ignoredProducts,
      unmatchedStations,
    },
  };
}

function createAssinandoDatasetFromEntries(entries, summary) {
  const byId = new Map();
  const platesById = new Map();
  const stationCities = new Map();
  for (const entry of entries) {
    byId.set(entry.id, { city: entry.city, uf: entry.uf });
    if (entry.plate) platesById.set(entry.id, entry.plate);
    if (entry.uf === "N/D") continue;
    const locations = stationCities.get(entry.stationKey) ?? new Map();
    locations.set(`${entry.city}|${entry.uf}`, { city: entry.city, uf: entry.uf });
    stationCities.set(entry.stationKey, locations);
  }
  const unmatchedStations = Array.from(new Map(
    entries
      .filter((entry) => entry.uf === "N/D")
      .map((entry) => [entry.stationKey || entry.station, entry.station]),
  ).values()).sort((first, second) => first.localeCompare(second, "pt-BR"));
  return {
    records: entries,
    transactions: entries.map(({ location, sourceColumns, ...entry }) => entry),
    locations: {
      byId,
      platesById,
      stationCities,
      internalEntries: new Map(),
      detailedEntries: entries,
      priceEntries: entries,
    },
    summary: { ...summary, importedRows: entries.length, unmatchedStations },
  };
}

function createAssinandoDataset(text, previousEntries = [], locationOverrides = {}) {
  const normalizedOverrides = normalizeLocationOverrides(locationOverrides);
  const parsed = parseAssinandoFile(text, normalizedOverrides);
  const entries = [];
  const seenRows = new Set();
  const legacyRows = new Map();
  for (const previous of previousEntries) {
    if (!previous || typeof previous.id !== "string" || !Array.isArray(previous.sourceColumns)) {
      throw new Error("Os registros Assinando salvos estão incompletos; limpe os dados e importe novamente.");
    }
    if (previous.cnpj !== undefined && typeof previous.cnpj !== "string") {
      throw new Error("Os registros Assinando salvos estão incompletos; limpe os dados e importe novamente.");
    }
    const entry = createAssinandoEntry(
      previous.sourceColumns,
      previous.line,
      normalizedOverrides,
      previous.cnpj,
    );
    if (!entry || entry.id !== previous.id) {
      throw new Error("Um registro Assinando salvo não corresponde às colunas de origem.");
    }
    if (seenRows.has(entry.id)) continue;
    seenRows.add(entry.id);
    if (!entry.cnpj) legacyRows.set(entry.id, entries.length);
    entries.push(entry);
  }

  let addedRows = 0;
  let duplicateRows = parsed.summary.duplicateRows;
  for (const entry of parsed.entries) {
    if (seenRows.has(entry.id)) {
      duplicateRows += 1;
      continue;
    }
    const legacyEntry = createAssinandoEntry(
      entry.sourceColumns,
      entry.line,
      normalizedOverrides,
    );
    const legacyIndex = legacyRows.get(legacyEntry.id);
    if (legacyIndex !== undefined && entry.cnpj) {
      entries[legacyIndex] = entry;
      legacyRows.delete(legacyEntry.id);
      seenRows.add(entry.id);
      duplicateRows += 1;
      continue;
    }
    seenRows.add(entry.id);
    entries.push(entry);
    addedRows += 1;
  }
  return createAssinandoDatasetFromEntries(entries, {
    ...parsed.summary,
    addedRows,
    duplicateRows,
  });
}

function mergeAssinandoDataset(transactions, locations, assinandoDataset) {
  const assinandoLocations = assinandoDataset.locations;
  const stationCities = new Map(locations.stationCities);
  for (const [stationKey, additions] of assinandoLocations.stationCities) {
    const merged = new Map(stationCities.get(stationKey) ?? []);
    for (const [key, location] of additions) merged.set(key, location);
    stationCities.set(stationKey, merged);
  }
  return {
    transactions: [...transactions, ...assinandoDataset.transactions],
    locations: {
      byId: new Map([...locations.byId, ...assinandoLocations.byId]),
      platesById: new Map([...locations.platesById, ...assinandoLocations.platesById]),
      stationCities,
      internalEntries: new Map([...locations.internalEntries, ...assinandoLocations.internalEntries]),
      detailedEntries: [...locations.detailedEntries, ...assinandoLocations.detailedEntries],
      priceEntries: [...locations.priceEntries, ...assinandoLocations.priceEntries],
    },
  };
}

function restoreAssinandoDataset(records, locationOverrides = {}) {
  const normalizedOverrides = normalizeLocationOverrides(locationOverrides);
  if (!Array.isArray(records)) {
    throw new Error("Os registros Assinando salvos estão inválidos; limpe os dados e importe novamente.");
  }
  const entries = [];
  const seenRows = new Set();
  let duplicateRows = 0;
  for (const record of records) {
    if (!record ||
        (record.id !== undefined && typeof record.id !== "string") ||
        (record.source !== undefined && record.source !== "a-prazo") ||
        !Array.isArray(record.sourceColumns)) {
      throw new Error("Os registros Assinando salvos estão incompletos; limpe os dados e importe novamente.");
    }
    if (record.cnpj !== undefined && typeof record.cnpj !== "string") {
      throw new Error("Os registros Assinando salvos estão incompletos; limpe os dados e importe novamente.");
    }
    const entry = createAssinandoEntry(
      record.sourceColumns,
      record.line,
      normalizedOverrides,
      record.cnpj,
    );
    if (!entry || (record.id !== undefined && entry.id !== record.id)) {
      throw new Error("Um registro Assinando salvo não corresponde às colunas de origem.");
    }
    if (seenRows.has(entry.id)) {
      duplicateRows += 1;
      continue;
    }
    seenRows.add(entry.id);
    entries.push(entry);
  }
  if (!entries.length) {
    throw new Error("Não há registros Assinando válidos no armazenamento local.");
  }
  return createAssinandoDatasetFromEntries(entries, {
    sourceRows: records.length,
    addedRows: null,
    duplicateRows,
    ignoredProducts: [],
  });
}

return {
  createAssinandoDataset,
  mergeAssinandoDataset,
  parseAssinandoFile,
  parseNumber,
  restoreAssinandoDataset,
  stationLocations,
};
});
