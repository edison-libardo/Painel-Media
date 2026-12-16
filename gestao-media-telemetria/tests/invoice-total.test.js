import assert from "node:assert/strict";
import test from "node:test";
import { extractInvoiceTotal, extractInvoicesFromPages, parseBrazilianCurrency } from "../js/services/invoice-total.js";

const item = (str, x, y = 100) => ({
  str,
  transform: [1, 0, 0, 1, x, y],
  width: str.length * 5,
});

test("extracts a Brazilian invoice total when the amount follows its label", () => {
  const result = extractInvoiceTotal([[
    item("VALOR TOTAL DA NOTA R$ 1.234,56", 40),
  ]]);

  assert.deepEqual(result, { amountCents: 123456, candidateAmounts: [123456] });
});

test("uses the rightmost amount on the value row after the invoice total label", () => {
  const result = extractInvoiceTotal([[
    item("VALOR TOTAL DOS PRODUTOS", 40),
    item("VALOR TOTAL DA NOTA", 430),
    item("950,00", 40, 80),
    item("1.234,56", 430, 80),
  ]]);

  assert.equal(result.amountCents, 123456);
});

test("uses the Rede HG invoice total field rather than product or receipt totals", () => {
  const result = extractInvoiceTotal([[
    item("REDE HG COMBUSTIVEIS LTDA.", 40, 200),
    item("VALOR TOTAL NF-e 999,99", 300, 150),
    item("VALOR TOTAL", 40, 100),
    item("999,99", 40, 80),
    item("VALOR TOTAL DOS PRODUTOS", 500, 100),
    item("VALOR TOTAL DA NOTA", 700, 100),
    item("2.124,80", 500, 80),
    item("2.279,80", 700, 80),
  ]]);

  assert.deepEqual(result, { amountCents: 227980, candidateAmounts: [227980] });
});

test("finds the Rede HG total when its label wraps across PDF text lines", () => {
  const result = extractInvoiceTotal([[
    item("REDE HG COMBUSTIVEIS LTDA.", 40, 200),
    item("VALOR TOTAL DA", 700, 100),
    item("NOTA", 700, 90),
    item("0,00", 600, 80),
    item("2.279,80", 700, 80),
  ]]);

  assert.deepEqual(result, { amountCents: 227980, candidateAmounts: [227980] });
});

test("extracts all seven Rede HG totals from the provided sample layout", () => {
  const expectedTotals = [227980, 117405, 181535, 258129, 216465, 290405, 16526];
  const pages = expectedTotals.map((amountCents, index) => {
    const formattedAmount = `${Math.floor(amountCents / 100).toLocaleString("pt-BR")},${String(amountCents % 100).padStart(2, "0")}`;
    return [
      item("REDE HG COMBUSTIVEIS LTDA.", 40, 200),
      item("VALOR TOTAL DA", 700, 100),
      item("NOTA", 700, 90),
      item("0,00", 600, 80),
      item(formattedAmount, 700, 80),
      item(`Nº ${269026 + index}`, 40, 180),
    ];
  });

  assert.deepEqual(
    extractInvoicesFromPages(pages).map((invoice) => invoice.amountCents),
    expectedTotals,
  );
});

test("does not mistake the product subtotal for the invoice total", () => {
  const result = extractInvoiceTotal([[
    item("VALOR TOTAL DOS PRODUTOS R$ 1.000,00", 40),
  ]]);

  assert.deepEqual(result, { amountCents: null, candidateAmounts: [] });
});

test("requires review when pages contain different invoice total candidates", () => {
  const result = extractInvoiceTotal([
    [item("VALOR TOTAL DA NOTA 1.234,56", 40)],
    [item("VALOR TOTAL DA NOTA 1.200,00", 40)],
  ]);

  assert.deepEqual(result, { amountCents: null, candidateAmounts: [123456, 120000] });
});

test("creates one extracted invoice for every PDF page", () => {
  const result = extractInvoicesFromPages([
    [
      item("NF-e Nº 269026", 40),
      item("SÉRIE 101", 430),
      item("VALOR TOTAL DA NOTA 2.279,80", 40, 80),
    ],
    [
      item("NF-e Nº 269084", 40),
      item("SÉRIE 101", 430),
      item("VALOR TOTAL DA NOTA 1.174,05", 40, 80),
    ],
  ]);

  assert.equal(result.length, 2);
  assert.equal(result[0].amountCents, 227980);
  assert.equal(result[0].number, "269026");
  assert.equal(result[1].amountCents, 117405);
  assert.equal(result[1].number, "269084");
});

test("parses boleto amounts in Brazilian currency format", () => {
  assert.equal(parseBrazilianCurrency("1.234,56"), 123456);
  assert.equal(parseBrazilianCurrency("R$ 850,5"), 85050);
  assert.equal(parseBrazilianCurrency("1,234.56"), null);
  assert.equal(parseBrazilianCurrency(""), null);
});
