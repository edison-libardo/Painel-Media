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

function createHarness() {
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
  const window = {
    PainelTheme: {
      getStoredTheme: () => null,
      setTheme() {},
    },
    matchMedia: () => ({ matches: false }),
  };

  runInNewContext(appSource, {
    document,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    window,
  });

  return { elements };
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
