import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(
  new URL("../public/theme-controller.js", import.meta.url),
  "utf8",
);

function createHarness(savedTheme = null) {
  const listeners = new Map();
  const storage = new Map();
  if (savedTheme) storage.set("libardo:theme:v1", savedTheme);

  function createClassList() {
    const classes = new Set();
    return {
      add: (value) => classes.add(value),
      contains: (value) => classes.has(value),
      toggle(value, enabled) {
        if (enabled) classes.add(value);
        else classes.delete(value);
      },
    };
  }

  const toggle = {
    classList: createClassList(),
    dataset: {},
    attributes: new Map(),
    listeners: new Map(),
    addEventListener(name, callback) {
      this.listeners.set(name, callback);
    },
    setAttribute(name, value) {
      this.attributes.set(name, value);
    },
  };
  const layout = { classList: createClassList() };
  const document = {
    documentElement: { classList: createClassList(), dataset: {} },
    createElement: () => ({ ...toggle, classList: createClassList(), dataset: {}, listeners: new Map() }),
    querySelectorAll(selector) {
      if (selector === ".app-layout") return [layout];
      if (selector === "[data-theme-toggle]") return [toggle];
      return [];
    },
  };
  const window = {
    addEventListener(name, callback) {
      listeners.set(name, callback);
    },
    dispatchEvent() {},
  };

  runInNewContext(source, {
    CustomEvent: class CustomEvent {
      constructor(type, options) {
        this.type = type;
        this.detail = options.detail;
      }
    },
    document,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    window,
  });

  return { document, layout, listeners, storage, toggle, window };
}

test("loads and toggles the shared preference using the accessible switch state", () => {
  const { document, layout, storage, toggle, window } = createHarness("dark");

  assert.equal(document.documentElement.dataset.theme, "dark");
  assert.equal(document.documentElement.classList.contains("dark"), true);
  assert.equal(layout.classList.contains("theme-dark"), true);
  assert.equal(toggle.attributes.get("role"), "switch");
  assert.equal(toggle.attributes.get("aria-checked"), "true");
  assert.match(toggle.innerHTML, /theme-switch-sun/);
  assert.match(toggle.innerHTML, /theme-switch-moon/);

  toggle.listeners.get("click")();

  assert.equal(window.PainelTheme.getTheme(), "light");
  assert.equal(storage.get("libardo:theme:v1"), "light");
  assert.equal(toggle.attributes.get("aria-checked"), "false");
});

test("applies theme changes made by another page in the same browser", () => {
  const { document, layout, listeners, toggle } = createHarness("light");

  listeners.get("storage")({ key: "libardo:theme:v1", newValue: "dark" });

  assert.equal(document.documentElement.dataset.theme, "dark");
  assert.equal(layout.classList.contains("theme-dark"), true);
  assert.equal(toggle.attributes.get("aria-checked"), "true");
});
