import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const appSource = readFileSync(
  new URL("../public/torre/Painel_CNPJ/app.js", import.meta.url),
  "utf8",
);
const pageSource = readFileSync(
  new URL("../public/torre/Painel_CNPJ/index.html", import.meta.url),
  "utf8",
);

class FakeClassList {
  constructor() {
    this.values = new Set();
  }

  add(value) {
    this.values.add(value);
  }

  remove(value) {
    this.values.delete(value);
  }

  contains(value) {
    return this.values.has(value);
  }

  toggle(value, enabled) {
    if (enabled === undefined) {
      enabled = !this.values.has(value);
    }
    if (enabled) this.values.add(value);
    else this.values.delete(value);
    return enabled;
  }
}

class FakeElement {
  constructor() {
    this.attributes = new Map();
    this.children = [];
    this.classList = new FakeClassList();
    this.listeners = new Map();
    this.style = {};
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this.textContent = "";
    this.value = "";
  }

  addEventListener(name, callback) {
    this.listeners.set(name, callback);
  }

  append(...children) {
    this.children.push(...children);
    this.lastChild = children.at(-1) ?? this.lastChild;
  }

  replaceChildren(...children) {
    this.children = [];
    this.append(...children);
  }

  setAttribute(name, value) {
    this.attributes.set(name, value);
  }

  setSelectionRange(start, end) {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  contains() {
    return false;
  }

  click() {}
}

function createHarness(initialSnapshot = null) {
  const selectors = [
    "#file-input",
    "#import-button",
    "#reset-button",
    "#drop-zone",
    "#client-grid",
    "#empty-state",
    "#total-value",
    "#total-liters",
    "#total-clients",
    "#projection-value",
    "#projection-daily",
    "#projection-liters",
    "#client-count",
    "#report-status",
    "#import-feedback",
    "#import-progress",
    "#import-progress-text",
    "#import-progress-bar",
    "#internal-form",
    "#internal-cnpj",
    "#internal-liters",
    "#internal-value",
    "#form-feedback",
    ".app-layout",
    ".sidebar-toggle",
    "#fuel-analysis-menu",
  ];
  const elements = new Map(selectors.map((selector) => [selector, new FakeElement()]));
  const internalForm = elements.get("#internal-form");
  const internalLiters = elements.get("#internal-liters");
  const internalValue = elements.get("#internal-value");
  const reportStatus = elements.get("#report-status");
  const statusDot = new FakeElement();
  statusDot.classList.add("status-dot-muted");
  reportStatus.lastChild = new FakeElement();
  reportStatus.querySelector = (selector) => selector === ".status-dot" ? statusDot : null;
  internalForm.reset = () => {
    internalLiters.value = "";
    internalLiters.setSelectionRange(0, 0);
    internalValue.value = "";
    internalValue.setSelectionRange(0, 0);
  };

  const document = {
    createElement: () => new FakeElement(),
    querySelector: (selector) => elements.get(selector) ?? null,
  };
  const storage = new Map();
  if (initialSnapshot) {
    storage.set("painel-cnpj:summary:v1", JSON.stringify(initialSnapshot));
  }
  const window = {
    PainelTheme: {
      getStoredTheme: () => null,
      setTheme() {},
    },
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (callback) => callback(),
  };

  runInNewContext(appSource, {
    document,
    TextDecoder,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    window,
  });

  return { elements };
}

const hgHeader = '"Data";"Placa";"Nota";"Forma de Pagamento";"Produto";"Quantidade";"Unidade";"Valor";"Posto";"Motorista";"KM";"Chave de Acesso";"CNPJ"';

function hgRow({
  product = "OLEO DIESEL B S-10",
  quantity = "10.25",
  value = "100.50",
  cnpj = "27.736.323/0002-85",
  date = "13/12/2026 23:25:18",
} = {}) {
  return [
    `"${date}"`, '"ABC1D23"', '"123"', '"FATURAMENTO"', `"${product}"`,
    `"${quantity}"`, '"L"', `"${value}"`, '"POSTO MOC"', '""', '"12345"',
    '"chave"', `"${cnpj}"`,
  ].join(";");
}

function csvFile(name, text) {
  const buffer = new TextEncoder().encode(text).buffer;
  return {
    name,
    arrayBuffer: async () => buffer,
  };
}

function typeText(input, value) {
  const onInput = input.listeners.get("input");
  for (const character of value) {
    const cursor = input.selectionStart ?? input.value.length;
    const selectionEnd = input.selectionEnd ?? cursor;
    input.value = `${input.value.slice(0, cursor)}${character}${input.value.slice(selectionEnd)}`;
    input.setSelectionRange(cursor + 1, cursor + 1);
    onInput({ data: character, inputType: "insertText" });
  }
}

function readText(element) {
  return [element.textContent, ...element.children.map(readText)].join(" ");
}

test("manual liters stay accurate for every CNPJ and decimal input style", () => {
  const cnpjs = [...pageSource.matchAll(/<option value="([^"]+)"/g)]
    .map(([, cnpj]) => cnpj);
  assert.equal(cnpjs.length, 6);
  assert.ok(cnpjs.includes("27.736.323/0006-09"));

  const { elements } = createHarness();
  const internalCnpj = elements.get("#internal-cnpj");
  const litersInput = elements.get("#internal-liters");
  const valueInput = elements.get("#internal-value");
  const form = elements.get("#internal-form");

  cnpjs.forEach((cnpj, index) => {
    internalCnpj.value = cnpj;
    if (index % 3 === 0) {
      typeText(litersInput, "1250.500");
    } else {
      litersInput.value = index % 3 === 1 ? "1250.500" : "1.250,500";
      litersInput.setSelectionRange(litersInput.value.length, litersInput.value.length);
      litersInput.listeners.get("input")({
        data: null,
        inputType: "insertFromPaste",
      });
    }
    assert.equal(litersInput.value, "1.250,500");

    typeText(valueInput, "10000");
    form.listeners.get("submit")({ preventDefault() {} });
  });

  assert.equal(elements.get("#total-clients").textContent, "6");
  assert.equal(elements.get("#total-liters").textContent, "7.503,00 L");

  const cards = elements.get("#client-grid").children
    .filter((child) => child.className === "client-card");
  assert.equal(cards.length, cnpjs.length);
  for (const cnpj of cnpjs) {
    const card = cards.find((candidate) => readText(candidate).includes(cnpj));
    assert.ok(card);
    assert.match(readText(card), /1\.250,50 L/);
  }
});

test("typing and pasting 1.250 both keep the Brazilian thousands interpretation", () => {
  const cnpjs = [...pageSource.matchAll(/<option value="([^"]+)"/g)]
    .map(([, cnpj]) => cnpj);
  const { elements } = createHarness();
  const internalCnpj = elements.get("#internal-cnpj");
  const litersInput = elements.get("#internal-liters");
  const valueInput = elements.get("#internal-value");
  const form = elements.get("#internal-form");

  for (const [index, inputMode] of ["insertText", "insertFromPaste"].entries()) {
    internalCnpj.value = cnpjs[index];
    if (inputMode === "insertText") {
      typeText(litersInput, "1.250");
    } else {
      litersInput.value = "1.250";
      litersInput.setSelectionRange(litersInput.value.length, litersInput.value.length);
      litersInput.listeners.get("input")({ data: null, inputType: inputMode });
    }

    assert.equal(litersInput.value, "1.250");
    typeText(valueInput, "100");
    form.listeners.get("submit")({ preventDefault() {} });
  }

  assert.equal(elements.get("#total-liters").textContent, "2.500,00 L");
});

test("imports multiple HG CSVs, sums dot-decimal S-10 only, and shows progress", async () => {
  const { elements } = createHarness();
  const fileInput = elements.get("#file-input");
  const files = [
    csvFile("filial-1.csv", [
      hgHeader,
      hgRow(),
      hgRow({ product: "ARLA 32 LT - GRANEL", quantity: "35.58", value: "117.05" }),
      hgRow({ product: "OLEO DIESEL B S-10 ADITIVADO", quantity: "3.00", value: "20.00" }),
    ].join("\n")),
    csvFile("filial-2.csv", [
      hgHeader,
      hgRow({ quantity: "2.75", value: "30.25" }),
    ].join("\n")),
  ];

  await fileInput.listeners.get("change")({
    currentTarget: { ...fileInput, files },
  });

  assert.equal(elements.get("#total-clients").textContent, "1");
  assert.equal(elements.get("#total-liters").textContent, "13,00 L");
  assert.equal(elements.get("#total-value").textContent, "R$ 130,75");
  assert.equal(elements.get("#projection-value").textContent, "R$ 2.484,25");
  assert.match(elements.get("#projection-daily").textContent, /Média em 1 dias/);
  assert.match(
    elements.get("#projection-liters").textContent,
    /247,00 L projetados até 31\/12\/2026 \(18 dias restantes\)/,
  );
  const clientCard = elements.get("#client-grid").children
    .find((child) => child.className === "client-card");
  assert.ok(clientCard);
  assert.match(readText(clientCard), /Projetando R\$ 2\.484,25 e 247,00 L/);
  assert.doesNotMatch(readText(clientCard), /NaN|undefined/);
  assert.match(elements.get("#report-status").lastChild.textContent, /2 arquivos CSV/);
  assert.match(elements.get("#import-feedback").textContent, /2 abastecimentos/);
  assert.equal(elements.get("#import-progress").hidden, true);
});

test("a failed file in a batch leaves the previously imported totals unchanged", async () => {
  const { elements } = createHarness();
  const fileInput = elements.get("#file-input");
  const importFiles = fileInput.listeners.get("change");
  const validFile = csvFile("valido.csv", `${hgHeader}\n${hgRow()}`);

  await importFiles({ currentTarget: { ...fileInput, files: [validFile] } });
  await importFiles({
    currentTarget: {
      ...fileInput,
      files: [
        csvFile("novo.csv", `${hgHeader}\n${hgRow({ quantity: "5.00", value: "50.00" })}`),
        csvFile("invalido.csv", "coluna;sem;cabecalho"),
      ],
    },
  });

  assert.equal(elements.get("#total-liters").textContent, "10,25 L");
  assert.match(elements.get("#import-feedback").textContent, /invalido\.csv/);
  assert.equal(elements.get("#import-feedback").classList.contains("is-error"), true);
});

test("restores the nested projection snapshot produced by the previous buggy import", () => {
  const { elements } = createHarness({
    version: 2,
    fileName: "4 arquivos CSV",
    clients: [{
      cnpj: "27.736.323/0002-85",
      liters: 13,
      value: 130.75,
    }],
    reportPeriod: {
      reportPeriod: {
        recordedDays: 1,
        remainingDays: 18,
        monthEnd: "31/12/2026",
      },
    },
  });

  assert.equal(elements.get("#projection-value").textContent, "R$ 2.484,25");
  const clientCard = elements.get("#client-grid").children
    .find((child) => child.className === "client-card");
  assert.ok(clientCard);
  assert.match(readText(clientCard), /Projetando R\$ 2\.484,25 e 247,00 L/);
});
