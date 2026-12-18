import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(
  new URL("../public/torre/Painel_CNPJ/detailed-summary.js", import.meta.url),
  "utf8",
);
const module = { exports: {} };
runInNewContext(source, { module, exports: module.exports });
const { aggregateByPlate, reconcileEntries, SOURCES, tagTruckPagEntry } = module.exports;

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

test("tags TruckPag entries with its single business origin", () => {
  const entry = tagTruckPagEntry({ id: "tx-1", fuel: "diesel" });

  assert.equal(entry.source, "cartão-truckpag");
  assert.equal(SOURCES.TRUCKPAG, entry.source);
  assert.equal(entry.id, "tx-1");
});

test("aggregates one row per plate and keeps drivers as useful metadata", () => {
  const summary = aggregateByPlate([
    { source: SOURCES.TRUCKPAG, plate: "ABC1D23", driver: "Ana", fuel: "diesel", quantity: 100, value: 700 },
    { source: SOURCES.TRUCKPAG, plate: "ABC1D23", driver: "Bruno", fuel: "arla", quantity: 10, value: 40 },
    { source: SOURCES.A_PRAZO, plate: "abc1d23", driver: "Ana", fuel: "diesel", quantity: 20, value: 150 },
    { source: SOURCES.A_PRAZO, plate: "ABC1D23", driver: "Ana", fuel: "arla", quantity: 5, value: 25 },
  ]);

  assert.equal(summary.groups.length, 1);
  assert.equal(summary.groups[0].plate, "ABC1D23");
  assert.deepEqual(plain(summary.groups[0].drivers), ["Ana", "Bruno"]);
  assert.deepEqual(plain(summary.groups[0].totals[SOURCES.TRUCKPAG].diesel), {
    transactions: 1,
    quantity: 100,
    value: 700,
  });
  assert.deepEqual(plain(summary.groups[0].totals[SOURCES.TRUCKPAG].arla), {
    transactions: 1,
    quantity: 10,
    value: 40,
  });
  assert.deepEqual(plain(summary.groups[0].totals[SOURCES.A_PRAZO].diesel), {
    transactions: 1,
    quantity: 20,
    value: 150,
  });
  assert.deepEqual(plain(summary.groups[0].totals[SOURCES.A_PRAZO].arla), {
    transactions: 1,
    quantity: 5,
    value: 25,
  });
});

test("groups and reconciles plates with optional separators and mixed case", () => {
  const reconciled = reconcileEntries(
    [transaction({ id: "", plate: "ryy7e22" })],
    [analytic({ id: "", plate: "RYY - 7E22" })],
  );
  const summary = aggregateByPlate([
    { source: SOURCES.TRUCKPAG, plate: "ryy7e22", fuel: "diesel", quantity: 100, value: 700 },
    { source: SOURCES.A_PRAZO, plate: "RYY-7E22", fuel: "diesel", quantity: 20, value: 150 },
  ]);

  assert.equal(reconciled.entries.length, 1);
  assert.equal(reconciled.excludedAnalyticCount, 0);
  assert.equal(summary.groups.length, 1);
  assert.equal(summary.groups[0].plate, "ryy7e22");
  assert.equal(summary.groups[0].totals[SOURCES.TRUCKPAG].diesel.quantity, 100);
  assert.equal(summary.groups[0].totals[SOURCES.A_PRAZO].diesel.quantity, 20);
});

test("counts canonical transactions once when Analítico supplies enrichment only", () => {
  const canonicalEntries = [
    {
      source: SOURCES.TRUCKPAG,
      plate: "ABC1D23",
      fuel: "diesel",
      quantity: 100,
      value: 700,
      location: { city: "Cidade analítica", uf: "MG" },
    },
    { source: SOURCES.A_PRAZO, plate: "ABC1D23", fuel: "diesel", quantity: 20, value: 150 },
  ];
  const summary = aggregateByPlate(canonicalEntries);

  assert.deepEqual(plain(summary.totals[SOURCES.TRUCKPAG].diesel), {
    transactions: 1,
    quantity: 100,
    value: 700,
  });
  assert.deepEqual(plain(summary.totals[SOURCES.A_PRAZO].diesel), {
    transactions: 1,
    quantity: 20,
    value: 150,
  });
  assert.equal(summary.groups[0].totals[SOURCES.TRUCKPAG].diesel.quantity +
    summary.groups[0].totals[SOURCES.A_PRAZO].diesel.quantity, 120);
});

test("applies the utilities marker without splitting or changing other plate totals", () => {
  const entries = [
    { source: SOURCES.TRUCKPAG, plate: " emp-0000 ", fuel: "diesel", quantity: 10, value: 60 },
    { source: SOURCES.A_PRAZO, plate: "ABC1D23", fuel: "arla", quantity: 5, value: 20 },
  ];

  const included = aggregateByPlate(entries, { includeUtilities: true });
  const filtered = aggregateByPlate(entries, { includeUtilities: false });

  assert.equal(included.groups.length, 2);
  assert.equal(included.totals[SOURCES.TRUCKPAG].diesel.quantity, 10);
  assert.equal(filtered.groups.length, 1);
  assert.equal(filtered.groups[0].plate, "ABC1D23");
  assert.equal(filtered.totals[SOURCES.TRUCKPAG].diesel.quantity, 0);
  assert.equal(filtered.totals[SOURCES.A_PRAZO].arla.quantity, 5);
});

// Model rows from the CSV examples documented in Painel_CNPJ/README.md.
// They are representative fixtures, not production CSV records.
const transactionExample = {
  data: "19/11/2026",
  cnpjCliente: "27.736.323/0002-85",
  estabelecimento: "POSTO EXEMPLO",
  litragem: 100,
  servico: "Abastecimento",
  combustivel: "Diesel S10",
  valorTotal: 700,
  precoLitro: 7,
  transacao: "12345",
  placa: "ABC1234",
};
const analyticExample = {
  transacao: "12345",
  estabelecimento: "POSTO EXEMPLO",
  cidade: "CIDADE / SC",
  placa: "ABC1234",
  motorista: "JOAO",
  litragem: 100,
  combustivel: "Diesel S10",
  precoTransacao: 7,
  valorTotal: 700,
  data: "19/11/2026",
};

function transaction(overrides = {}) {
  return {
    source: SOURCES.TRUCKPAG,
    id: transactionExample.transacao,
    date: new Date(2026, 10, 19),
    station: transactionExample.estabelecimento,
    stationKey: "posto exemplo",
    plate: transactionExample.placa,
    fuel: "diesel",
    quantity: transactionExample.litragem,
    value: transactionExample.valorTotal,
    ...overrides,
  };
}

function analytic(overrides = {}) {
  return {
    source: SOURCES.TRUCKPAG,
    id: analyticExample.transacao,
    date: new Date(2026, 10, 19),
    station: analyticExample.estabelecimento,
    stationKey: "posto exemplo",
    location: { city: "CIDADE", uf: "SC" },
    plate: analyticExample.placa,
    driver: analyticExample.motorista,
    fuel: "diesel",
    quantity: analyticExample.litragem,
    value: analyticExample.valorTotal,
    ...overrides,
  };
}

test("keeps the transaction row and its value when IDs match", () => {
  const result = reconcileEntries(
    [transaction({ id: " 00012345 ", value: 700 })],
    [analytic({ id: "00012345", value: 999, quantity: 150 })],
  );
  const summary = aggregateByPlate(result.entries);

  assert.equal(result.entries.length, 1);
  assert.equal(summary.totals[SOURCES.TRUCKPAG].diesel.transactions, 1);
  assert.equal(summary.totals[SOURCES.TRUCKPAG].diesel.quantity, 100);
  assert.equal(summary.totals[SOURCES.TRUCKPAG].diesel.value, 700);
  assert.equal(result.entries[0].driver, "JOAO");
});

test("includes unmatched and new analytic IDs once, preserving opaque IDs", () => {
  const result = reconcileEntries([], [
    analytic({ id: "TX-NEW", value: 500 }),
    analytic({ id: " TX-NEW ", value: 900 }),
    analytic({ id: "0007", value: 300 }),
    analytic({ id: "7", value: 200 }),
  ]);
  const summary = aggregateByPlate(result.entries);

  assert.equal(summary.totals[SOURCES.TRUCKPAG].diesel.transactions, 3);
  assert.equal(summary.totals[SOURCES.TRUCKPAG].diesel.value, 1000);
  assert.deepEqual(plain(result.entries.map(({ id }) => id)), ["TX-NEW", "0007", "7"]);
});

test("does not merge distinct non-empty IDs even when all other values match", () => {
  const result = reconcileEntries([], [
    analytic({ id: "first" }),
    analytic({ id: "second" }),
  ]);

  assert.equal(result.entries.length, 2);
  assert.equal(aggregateByPlate(result.entries).totals[SOURCES.TRUCKPAG].diesel.transactions, 2);
});

test("uses a unique strong signature when either side has a missing ID", () => {
  const result = reconcileEntries(
    [transaction({ id: "", value: 700 })],
    [analytic({ id: "analytic-id", value: 700 })],
  );
  const reverseDirection = reconcileEntries(
    [transaction({ id: "transaction-id" })],
    [analytic({ id: "" })],
  );

  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].value, 700);
  assert.equal(result.excludedAnalyticCount, 0);
  assert.equal(reverseDirection.entries.length, 1);
  assert.equal(reverseDirection.entries[0].id, "transaction-id");
});

test("counts ambiguous and insufficient-identity analytic rows as excluded", () => {
  const collision = reconcileEntries(
    [
      transaction({ id: "first-tx" }),
      transaction({ id: "second-tx" }),
    ],
    [analytic({ id: "" })],
  );
  const insufficient = reconcileEntries([], [
    analytic({ id: "", date: null, plate: "" }),
    analytic({ id: "", date: null, plate: "ABC1234" }),
  ]);

  assert.equal(collision.entries.length, 2);
  assert.equal(collision.excludedAnalyticCount, 1);
  assert.equal(insufficient.entries.length, 0);
  assert.equal(insufficient.excludedAnalyticCount, 2);
});

test("keeps canonical Á Prazo entries and ignores their detailedEntries copies", () => {
  const prazoEntry = {
    source: SOURCES.A_PRAZO,
    id: "prazo-1",
    plate: "ABC1234",
    fuel: "diesel",
    quantity: 20,
    value: 150,
  };
  const result = reconcileEntries(
    [transaction(), prazoEntry],
    [analytic(), { ...prazoEntry }],
  );
  const summary = aggregateByPlate(result.entries);

  assert.equal(summary.totals[SOURCES.TRUCKPAG].diesel.transactions, 1);
  assert.equal(summary.totals[SOURCES.A_PRAZO].diesel.transactions, 1);
  assert.equal(summary.totals[SOURCES.A_PRAZO].diesel.quantity, 20);
});
