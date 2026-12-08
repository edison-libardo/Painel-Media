const FIELD_ALIASES = {
  driver: ["motorista", "motorsta"],
  origin: ["origem"],
  client: ["cliente", "lcuenee o", "cuente o"],
  destination: ["destino", "desmino"],
  schedule: ["entrega", "agenda", "agendamento"],
  freight: ["valor ff", "valorff", "ficha frete", "ficha frente"],
};

const HEADER_TOKENS = Object.entries(FIELD_ALIASES).flatMap(([field, aliases]) =>
  aliases.map((alias) => ({ field, alias: normalize(alias) })),
);

const REQUIRED_COLUMNS = [
  "driver",
  "origin",
  "client",
  "destination",
  "schedule",
  "freight",
];

export function normalize(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function lineText(line) {
  return line.text ?? (line.words ?? []).map((word) => word.text).join(" ");
}

function getColumnIndex(x, boundaries) {
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    if (x >= boundaries[index] && x < boundaries[index + 1]) return index;
  }
  return -1;
}

function findHeaderMatch(candidate) {
  const exact = HEADER_TOKENS.find(({ alias }) => alias === candidate);
  if (exact) return exact;

  const phraseMatch = HEADER_TOKENS.find(({ alias }) =>
    alias.includes(" ")
    && (candidate.startsWith(`${alias} `)
      || candidate.endsWith(` ${alias}`)
      || candidate.includes(` ${alias} `)),
  );
  if (phraseMatch) return phraseMatch;

  const matchedFields = HEADER_TOKENS.filter(({ alias }) =>
    !alias.includes(" ") && candidate.split(" ").includes(alias),
  );
  const fields = new Set(matchedFields.map(({ field }) => field));
  return fields.size === 1 ? matchedFields[0] : undefined;
}

function findHeaderColumns(line, boundaries) {
  const words = (line.words ?? []).filter((word) => word.text?.trim());
  const columns = {};

  for (let start = 0; start < words.length; start += 1) {
    for (let size = Math.min(3, words.length - start); size > 0; size -= 1) {
      const segment = words.slice(start, start + size);
      const maxWordHeight = Math.max(
        ...segment.map((word) => word.bbox.y1 - word.bbox.y0),
      );
      const spansColumns = segment.slice(1).some((word, index) => {
        const previous = segment[index];
        const previousCenter = (previous.bbox.x0 + previous.bbox.x1) / 2;
        const center = (word.bbox.x0 + word.bbox.x1) / 2;
        return boundaries.length >= 2
          ? getColumnIndex(previousCenter, boundaries) !== getColumnIndex(center, boundaries)
          : word.bbox.x0 - previous.bbox.x1 > maxWordHeight * 1.5;
      });
      if (spansColumns) continue;

      const candidate = normalize(segment.map((word) => word.text).join(" "));
      const match = findHeaderMatch(candidate);
      if (!match) continue;

      const center = (segment[0].bbox.x0 + segment[segment.length - 1].bbox.x1) / 2;
      columns[match.field] = {
        x: center,
        columnIndex: getColumnIndex(center, boundaries),
      };
      start += size - 1;
      break;
    }
  }

  return columns;
}

function detectHeader(lines, boundaries) {
  const headerLines = lines.slice(0, 15).map((line, index) => ({
    line,
    index,
    columns: findHeaderColumns(line, boundaries),
  }));
  const columns = {};
  const matchedLines = [];

  for (const entry of headerLines) {
    if (!Object.keys(entry.columns).length) continue;
    Object.assign(columns, entry.columns);
    matchedLines.push(entry);
    if (REQUIRED_COLUMNS.every((field) => columns[field])) break;
  }

  if (!REQUIRED_COLUMNS.every((field) => columns[field])) return undefined;
  const lastMatchedLine = matchedLines[matchedLines.length - 1];
  return {
    line: {
      bbox: {
        y1: Math.max(...matchedLines.map(({ line }) => line.bbox.y1)),
      },
    },
    index: lastMatchedLine.index,
    columns,
  };
}

function assignWordsToColumns(line, columns, boundaries) {
  const fields = Object.keys(columns);
  const values = Object.fromEntries(fields.map((field) => [field, []]));
  const hasGrid = boundaries.length >= 2;

  for (const word of line.words ?? []) {
    if (!word.text?.trim()) continue;
    const center = (word.bbox.x0 + word.bbox.x1) / 2;
    let field;

    if (hasGrid) {
      const columnIndex = getColumnIndex(center, boundaries);
      field = fields.find((key) => columns[key].columnIndex === columnIndex);
    } else {
      field = fields.reduce((closest, key) =>
        Math.abs(columns[key].x - center) < Math.abs(columns[closest].x - center)
          ? key
          : closest,
      );
    }

    if (field) values[field].push({ x: center, text: word.text });
  }

  const row = Object.fromEntries(
    Object.entries(values).map(([field, words]) => [
      field,
      words
        .sort((a, b) => a.x - b.x)
        .map(({ text }) => cleanOcrToken(text))
        .filter(Boolean)
        .join(" ")
        .trim(),
    ]),
  );
  if (row.destination) row.destination = extractDestination(row.destination);
  return row;
}

function cleanOcrToken(value) {
  const cleaned = String(value ?? "")
    .trim()
    .replace(/^[|=]+|[|=]+$/g, "")
    .replace(/^\[+|\]+$/g, "");
  return /^[—–-]+$/.test(cleaned) ? "" : cleaned;
}

function extractDestination(value) {
  const destination = String(value ?? "").trim();
  const separatedX = destination.match(/(^|\s)X(?=\s|$)/i);
  const attachedX = destination.match(/\b[A-Z]{2}X(?=\s|$)/i);
  const separatorIndex = separatedX
    ? separatedX.index + separatedX[1].length
    : attachedX
      ? attachedX.index + attachedX[0].length - 1
      : -1;
  if (separatorIndex < 0) return destination;

  return destination
    .slice(separatorIndex + 1)
    .trim()
    .replace(/^[\s+–—-]+/u, "");
}

function getCollectionReference(lines, headerIndex, referenceText = "") {
  const beforeHeader = [
    referenceText,
    ...lines.slice(0, headerIndex).map(lineText),
  ].filter(Boolean);
  for (const line of beforeHeader) {
    const reference = line.match(
      /(?:segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo)[\s-]*(?:feira)?\s+\d{1,2}\/\d{1,2}/i,
    );
    if (reference) return reference[0].toLocaleUpperCase("pt-BR");
  }
  return "";
}

function detectDelimiter(line) {
  if (line.includes("\t")) return "\t";
  if (line.includes("|")) return "|";
  if (line.includes(";")) return ";";
  return /\s{2,}/;
}

function parseDelimitedText(text) {
  const lines = String(text ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const headerIndex = lines.findIndex((line) => {
    const normalized = normalize(line);
    return normalized.includes("origem")
      && normalized.includes("destino")
      && normalized.includes("cliente")
      && normalized.includes("valor ff");
  });
  if (headerIndex < 0) return [];

  const delimiter = detectDelimiter(lines[headerIndex]);
  const fields = lines[headerIndex]
    .split(delimiter)
    .map((header) => HEADER_TOKENS.find(({ alias }) => alias === normalize(header))?.field ?? null);
  const pickup = getCollectionReference(
    lines.map((text) => ({ text })),
    headerIndex,
  );

  return lines.slice(headerIndex + 1).map((line) => {
    const cells = line.split(delimiter).map((cell) => cell.trim());
    const row = Object.fromEntries(
      fields
        .map((field, index) => [field, cells[index] ?? ""])
        .filter(([field]) => field),
    );
    if (row.destination) row.destination = extractDestination(row.destination);
    return { ...row, pickup };
  });
}

export function extractRows(ocrResult) {
  const lines = ocrResult?.lines ?? [];
  if (!lines.length) return parseDelimitedText(ocrResult?.text ?? "");

  const boundaries = ocrResult.columnBoundaries ?? [];
  const headerLines = ocrResult?.headerLines ?? lines;
  const header = detectHeader(headerLines, boundaries);
  if (!header) return [];

  const pickup = getCollectionReference(
    headerLines,
    header.index,
    ocrResult?.referenceText,
  );
  const rowBoundaries = ocrResult.rowBoundaries ?? [];
  if (rowBoundaries.length >= 2) {
    const words = lines.flatMap((line) => line.words ?? []);
    return rowBoundaries
      .slice(0, -1)
      .map((top, index) => {
        const bottom = rowBoundaries[index + 1];
        const center = (top + bottom) / 2;
        if (center <= header.line.bbox.y1) return undefined;
        const rowWords = words.filter((word) => {
          const wordCenter = (word.bbox.y0 + word.bbox.y1) / 2;
          return wordCenter >= top && wordCenter < bottom;
        });
        if (!rowWords.length) return undefined;
        return {
          ...assignWordsToColumns({ words: rowWords }, header.columns, boundaries),
          pickup,
        };
      })
      .filter((row) =>
        row && REQUIRED_COLUMNS.some((field) => String(row[field] ?? "").trim()),
      );
  }

  return lines
    .filter((line) => line.bbox.y0 > header.line.bbox.y1)
    .map((line) => ({
      ...assignWordsToColumns(line, header.columns, boundaries),
      pickup,
    }))
    .filter((row) =>
      REQUIRED_COLUMNS.some((field) => String(row[field] ?? "").trim()),
    );
}

export function formatFreight(value) {
  const freight = String(value ?? "").trim();
  if (!freight) return freight;

  const currencyValues = [...freight.matchAll(/R\$\s*[-\d.,]+/gi)];
  if (currencyValues.length) {
    return currencyValues[currencyValues.length - 1][0].replace(/\s+/g, " ");
  }

  const amounts = [...freight.matchAll(/(?:^|\D)(\d{1,3}(?:\.\d{3})*,\d{2})(?!\d)/g)];
  if (amounts.length) return `R$ ${amounts[amounts.length - 1][1]}`;
  return freight;
}

export function formatMessage(row) {
  const driver = String(row.driver ?? "").trim() || "⟨informar motorista⟩";
  const origin = [row.origin, row.client]
    .map((value) => String(value ?? "").trim())
    .filter(Boolean)
    .join(" ") || "⟨informar origem e cliente⟩";
  const destination = String(row.destination ?? "").trim() || "⟨informar destino⟩";
  const pickup = String(row.pickup ?? "").trim() || "⟨informar coleta⟩";
  const schedule = String(row.schedule ?? "").trim() || "⟨informar entrega⟩";
  const freight = formatFreight(row.freight) || "⟨informar Valor FF⟩";

  return [
    driver,
    "",
    "PROGRAMAÇÃO CARREGAMENTO:",
    "",
    `🏗️ Origem: ${origin}`,
    `🏗️ Destino: ${destination}`,
    `📅 Coleta: ${pickup}`,
    `📅 Agenda: ${schedule}`,
    `FRETE: ${freight}`,
    "",
    "LIBARDO TRANSPORTES",
  ].join("\n");
}
