import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(
  new URL("../public/torre/Painel_CNPJ/assinando-import.js", import.meta.url),
  "utf8",
);
const module = { exports: {} };
runInNewContext(source, { module, exports: module.exports });
const {
  createAssinandoDataset,
  mergeAssinandoDataset,
  parseAssinandoFile,
  parseNumber,
  restoreAssinandoDataset,
  stationLocations,
} = module.exports;

const header = "Data;Placa;Ignorar;Ignorar;Produto;Quantidade;Unidade;Valor;Posto;Motorista;Ignorar";

function csvRow({
  date = "09/12/2026 10:11:12",
  plate = "ABC1D23",
  product = "OLEO DIESEL B S-10",
  quantity = "10.00",
  unit = "L",
  value = "65.40",
  station = "POSTO MINAS GERAIS",
  driver = "MOTORISTA",
  ignoredC = "x",
  ignoredD = "y",
  ignoredK = "z",
} = {}) {
  return `${date};${plate};${ignoredC};${ignoredD};${product};${quantity};${unit};${value};${station};${driver};${ignoredK}`;
}

test("exposes the parser as a classic browser script without module imports", () => {
  const browserContext = {};
  runInNewContext(source, browserContext);
  assert.equal(typeof browserContext.PainelAssinando.createAssinandoDataset, "function");
});

test("parses the Assinando columns and calculates price per liter", () => {
  const { entries, summary } = parseAssinandoFile(`\uFEFF${header}\r\n${csvRow()}\r\n`);
  assert.equal(entries.length, 1);
  assert.ok(Math.abs(entries[0].price - 6.54) < 0.000001);
  assert.equal(entries[0].quantity, 10);
  assert.equal(entries[0].value, 65.4);
  assert.equal(entries[0].date.getSeconds(), 12);
  assert.equal(entries[0].fuel, "diesel");
  assert.equal(entries[0].source, "a-prazo");
  assert.equal(entries[0].city, "Careaçu");
  assert.equal(entries[0].uf, "MG");
  assert.equal(summary.importedRows, 1);
});

test("imports and restores the optional CNPJ column", () => {
  const cnpj = "27.736.323/0002-85";
  const extendedHeader = `${header};Chave de Acesso;CNPJ`;
  const extendedRow = `${csvRow()};31261213569064000230551030000285141247099540;${cnpj}`;
  const { entries } = parseAssinandoFile(`${extendedHeader}\n${extendedRow}`);

  assert.equal(entries[0].cnpj, cnpj);
  assert.equal(entries[0].sourceColumns.length, 11);

  const savedRecords = entries.map(({ source, sourceColumns, line, cnpj: entryCnpj }) => ({
    source,
    sourceColumns,
    line,
    cnpj: entryCnpj,
  }));
  const restored = restoreAssinandoDataset(savedRecords);
  assert.equal(restored.records[0].cnpj, cnpj);
  assert.equal(restored.transactions[0].cnpj, cnpj);
});

test("adds CNPJ metadata when reimporting rows saved by the legacy parser", () => {
  const cnpj = "27.736.323/0002-85";
  const legacy = createAssinandoDataset(`${header}\n${csvRow()}`);
  const extendedHeader = `${header};Chave de Acesso;CNPJ`;
  const extendedRow = `${csvRow()};31261213569064000230551030000285141247099540;${cnpj}`;
  const migrated = createAssinandoDataset(
    `${extendedHeader}\n${extendedRow}`,
    legacy.records,
  );

  assert.equal(migrated.records.length, 1);
  assert.equal(migrated.records[0].cnpj, cnpj);
  assert.equal(migrated.summary.addedRows, 0);
  assert.equal(migrated.summary.duplicateRows, 1);
});

test("accepts Brazilian and dot decimal formats without confusing decimal points for thousands", () => {
  assert.equal(parseNumber("8.450,00"), 8450);
  assert.equal(parseNumber("360.00"), 360);
  assert.equal(parseNumber("1.234"), 1.234);
  assert.equal(parseNumber("1,234"), 1.234);
  assert.ok(Number.isNaN(parseNumber("(65,40)")));
  assert.ok(Number.isNaN(parseNumber("65,40 reais")));
  assert.ok(Number.isNaN(parseNumber("1,2.3")));
});

test("parses comma-delimited rows with quoted fields and escaped quotes", () => {
  const commaHeader = "Data,Placa,Ignorar,Ignorar,Produto,Quantidade,Unidade,Valor,Posto,Motorista,Ignorar";
  const row = '09/12/2026 10:11:12,ABC1D23,x,y,"OLEO DIESEL B S-10",10.00,L,65.40,"POSTO MINAS GERAIS","SILVA ""JUNIOR""",z';
  const { entries } = parseAssinandoFile(`${commaHeader}\n${row}`);
  assert.equal(entries[0].driver, 'SILVA "JUNIOR"');
  assert.ok(Math.abs(entries[0].price - 6.54) < 0.000001);
});

test("normalizes station prefixes and accents while preserving unknown stations", () => {
  const { entries, summary } = parseAssinandoFile([
    header,
    csvRow({ station: "POSTO BALANÇA" }),
    csvRow({ station: "POSTO SEM CADASTRO" }),
  ].join("\n"));
  assert.equal(entries[0].city, "São Sebastião da Bela Vista");
  assert.equal(entries[0].uf, "MG");
  assert.equal(entries[1].city, "Cidade não identificada");
  assert.equal(entries[1].uf, "N/D");
  assert.equal(summary.unmatchedStations.join(","), "POSTO SEM CADASTRO");
});

test("deduplicates repeated rows and reports products outside Diesel and Arla", () => {
  const repeated = csvRow();
  const { entries, summary } = parseAssinandoFile([
    header,
    repeated,
    repeated,
    csvRow({ product: "GASOLINA COMUM" }),
  ].join("\n"));
  assert.equal(entries.length, 1);
  assert.equal(summary.duplicateRows, 1);
  assert.equal(summary.ignoredProducts.length, 1);
  assert.equal(summary.ignoredProducts[0].product, "GASOLINA COMUM");
});

test("uses every source column in the row identity", () => {
  const { entries, summary } = parseAssinandoFile([
    header,
    csvRow(),
    csvRow({ date: "09/12/2026 10:11:13" }),
    csvRow({ plate: "ABC1D24" }),
    csvRow({ ignoredC: "different C" }),
    csvRow({ ignoredD: "different D" }),
    csvRow({ product: "ARLA 32" }),
    csvRow({ quantity: "11.00" }),
    csvRow({ unit: "LT" }),
    csvRow({ value: "66.40" }),
    csvRow({ station: "POSTO BALANCA" }),
    csvRow({ driver: "OUTRO MOTORISTA" }),
    csvRow({ ignoredK: "different K" }),
  ].join("\n"));
  assert.equal(entries.length, 12);
  assert.equal(summary.duplicateRows, 0);
  assert.equal(entries.filter(({ fuel }) => fuel === "diesel").length, 11);
  assert.equal(entries.filter(({ fuel }) => fuel === "arla").length, 1);
});

test("converts the source into the dashboard model without duplicating its records", () => {
  const dataset = createAssinandoDataset(`${header}\n${csvRow({ product: "ARLA 32 LT - GRANEL" })}`);
  assert.equal(dataset.transactions.length, 1);
  assert.equal(dataset.locations.detailedEntries.length, 1);
  assert.equal(dataset.locations.priceEntries.length, 1);
  assert.equal(dataset.transactions[0].fuel, "arla");
  assert.equal(dataset.transactions[0].source, "a-prazo");
  assert.equal(dataset.locations.stationCities.get("MINAS GERAIS").size, 1);
});

test("adds Assinando to existing transactions and analytic locations", () => {
  const assinando = createAssinandoDataset(`${header}\n${csvRow()}`);
  const existingTransaction = { id: "legacy-transaction", quantity: 20, value: 140 };
  const existingLocation = { city: "Cidade existente", uf: "SP" };
  const existingLocations = {
    byId: new Map([["legacy-transaction", existingLocation]]),
    platesById: new Map([["legacy-transaction", "LEG1A23"]]),
    stationCities: new Map([["POSTO EXISTENTE", new Map([["Cidade existente|SP", existingLocation]])]]),
    internalEntries: new Map(),
    detailedEntries: [{ id: "legacy-detail" }],
    priceEntries: [{ id: "legacy-price" }],
  };

  const merged = mergeAssinandoDataset([existingTransaction], existingLocations, assinando);

  assert.equal(merged.transactions.length, 2);
  assert.equal(merged.transactions[0], existingTransaction);
  assert.equal(merged.transactions[1].id, assinando.transactions[0].id);
  assert.equal(merged.locations.byId.get("legacy-transaction"), existingLocation);
  assert.equal(merged.locations.byId.get(assinando.transactions[0].id).uf, "MG");
  assert.equal(merged.locations.platesById.get(assinando.transactions[0].id), "ABC1D23");
  assert.equal(merged.locations.stationCities.has("POSTO EXISTENTE"), true);
  assert.equal(merged.locations.priceEntries.length, 2);
  assert.equal(merged.locations.detailedEntries.length, 2);
});

test("accumulates only new rows across imports and restores normalized records", () => {
  const firstRow = csvRow();
  const first = createAssinandoDataset(`${header}\n${firstRow}`);
  const accumulated = createAssinandoDataset([
    header,
    firstRow,
    csvRow({ driver: "OUTRO MOTORISTA" }),
  ].join("\n"), first.records);

  assert.equal(accumulated.records.length, 2);
  assert.equal(accumulated.summary.addedRows, 1);
  assert.equal(accumulated.summary.duplicateRows, 1);
  assert.equal(accumulated.transactions.length, 2);

  const storedRecords = JSON.parse(JSON.stringify(
    accumulated.records.map(({ source, sourceColumns, line }) => ({ source, sourceColumns, line })),
  ));
  const restored = restoreAssinandoDataset(storedRecords);
  assert.equal(restored.records.length, 2);
  assert.equal(restored.summary.addedRows, null);
  assert.deepEqual(restored.records.map(({ id }) => id), accumulated.records.map(({ id }) => id));
  assert.equal(restored.locations.priceEntries.length, 2);
  assert.ok(restored.transactions.every(({ source }) => source === "a-prazo"));
});

test("restores legacy persisted records and re-tags them as Á Prazo", () => {
  const dataset = createAssinandoDataset(`${header}\n${csvRow()}`);
  const legacyRecords = dataset.records.map(({ sourceColumns, line }) => ({ sourceColumns, line }));
  const restored = restoreAssinandoDataset(legacyRecords);

  assert.equal(restored.transactions[0].source, "a-prazo");
});

test("rejects persisted Assinando records with a conflicting source", () => {
  const dataset = createAssinandoDataset(`${header}\n${csvRow()}`);
  const records = dataset.records.map(({ sourceColumns, line }) => ({
    source: "cartão-truckpag",
    sourceColumns,
    line,
  }));

  assert.throws(() => restoreAssinandoDataset(records), /incompletos/);
});

test("rejects stored records whose identity does not match their source columns", () => {
  const dataset = createAssinandoDataset(`${header}\n${csvRow()}`);
  const stored = dataset.records.map(({ id, sourceColumns, line }) => ({
    id: `${id}:tampered`,
    sourceColumns,
    line,
  }));
  assert.throws(() => restoreAssinandoDataset(stored), /corresponde/);
});

test("rejects malformed headers, invalid dates, zero quantity, and non-liter units", () => {
  assert.throws(() => parseAssinandoFile("Data,Placa,Produto\n"), /cabeçalhos esperados/);
  assert.throws(() => parseAssinandoFile(`${header}\n${csvRow({ date: "31/02/2026" })}`), /Dados inválidos.*linha 2/);
  assert.throws(() => parseAssinandoFile(`${header}\n${csvRow({ quantity: "0" })}`), /Dados inválidos.*linha 2/);
  assert.throws(() => parseAssinandoFile(`${header}\n${csvRow({ unit: "UN" })}`), /Unidade incompatível.*linha 2/);
});

test("rejects unclosed quoted fields and files without supported fuel rows", () => {
  assert.throws(() => parseAssinandoFile(`${header}\n${csvRow({ station: '"POSTO MINAS GERAIS' })}`), /aspas sem fechamento/);
  assert.throws(() => parseAssinandoFile(`${header}\n${csvRow({ product: "GASOLINA" })}`), /não contém abastecimentos válidos/);
});

test("contains only location fields from the supplied station workbook", () => {
  assert.equal(stationLocations.size, 47);
  assert.equal(stationLocations.get("MOC 135").city, "Montes Claros");
  assert.equal(stationLocations.get("MOC 135").uf, "MG");
});

test("reconciles POSTO PARACATU with Paracatu/MG", () => {
  const { entries, summary } = parseAssinandoFile(
    `${header}\n${csvRow({ station: "POSTO PARACATU" })}`,
  );

  assert.equal(entries[0].city, "Paracatu");
  assert.equal(entries[0].uf, "MG");
  assert.equal(summary.unmatchedStations.length, 0);
});

test("applies and restores city/UF corrections for unmapped stations", () => {
  const stationLocations = {
    "POSTO NOVO": { city: "Paracatu", uf: "MG" },
  };
  const dataset = createAssinandoDataset(
    `${header}\n${csvRow({ station: "NOVO" })}`,
    [],
    stationLocations,
  );
  const restored = restoreAssinandoDataset(dataset.records, stationLocations);

  assert.equal(dataset.transactions[0].city, "Paracatu");
  assert.equal(dataset.transactions[0].uf, "MG");
  assert.equal(dataset.summary.unmatchedStations.length, 0);
  assert.equal(restored.transactions[0].city, "Paracatu");
  assert.equal(restored.transactions[0].uf, "MG");
});

test("rejects invalid city/UF corrections", () => {
  assert.throws(() => parseAssinandoFile(
    `${header}\n${csvRow({ station: "POSTO NOVO" })}`,
    { "POSTO NOVO": { city: "Paracatu", uf: "XX" } },
  ));
});
