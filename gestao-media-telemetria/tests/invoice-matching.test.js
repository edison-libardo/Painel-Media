import assert from "node:assert/strict";
import test from "node:test";
import { findInvoiceCombinations } from "../js/services/invoice-matching.js";

test("finds the invoice subset that totals a boleto", () => {
  const result = findInvoiceCombinations([
    { id: 1, amountCents: 12000 },
    { id: 2, amountCents: 8000 },
    { id: 3, amountCents: 14000 },
    { id: 4, amountCents: 16000 },
  ], 20000);

  assert.deepEqual(result, {
    combinations: [[
      { id: 1, amountCents: 12000 },
      { id: 2, amountCents: 8000 },
    ]],
    truncated: false,
  });
});

test("directs the example notes to their two boleto totals", () => {
  const invoices = [
    { id: 1, amountCents: 12000 },
    { id: 2, amountCents: 8000 },
    { id: 3, amountCents: 14000 },
    { id: 4, amountCents: 16000 },
  ];

  const firstBill = findInvoiceCombinations(invoices, 20000);
  const secondBill = findInvoiceCombinations(invoices, 30000);

  assert.deepEqual(firstBill.combinations.map((group) => group.map((invoice) => invoice.id)), [[1, 2]]);
  assert.deepEqual(secondBill.combinations.map((group) => group.map((invoice) => invoice.id)), [[3, 4]]);
});

test("returns alternative invoice groups for user review", () => {
  const result = findInvoiceCombinations([
    { id: 1, amountCents: 10000 },
    { id: 2, amountCents: 20000 },
    { id: 3, amountCents: 30000 },
  ], 30000);

  assert.deepEqual(result.combinations.map((group) => group.map((invoice) => invoice.id)), [
    [3],
    [1, 2],
  ]);
  assert.equal(result.truncated, false);
});

test("limits the number of combinations without claiming a unique match", () => {
  const result = findInvoiceCombinations(
    Array.from({ length: 8 }, (_, index) => ({ id: index + 1, amountCents: 100 })),
    400,
    { maxCombinations: 3 },
  );

  assert.equal(result.combinations.length, 3);
  assert.equal(result.truncated, true);
});

test("ignores incomplete invoices and rejects invalid boleto totals", () => {
  assert.deepEqual(findInvoiceCombinations([
    { id: 1, amountCents: 1000 },
    { id: 2, amountCents: null },
  ], 1000).combinations, [[{ id: 1, amountCents: 1000 }]]);
  assert.deepEqual(findInvoiceCombinations([{ id: 1, amountCents: 1000 }], 0), {
    combinations: [],
    truncated: false,
  });
});
