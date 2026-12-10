import assert from "node:assert/strict";
import test from "node:test";
import { loadPdfLibrary, readPdfPages } from "../js/services/pdf-service.js";

test("reads selectable text from every page through the shared PDF.js service", async () => {
  const previousWindow = globalThis.window;
  const buffer = new ArrayBuffer(4);
  const pages = [
    { items: [{ str: "VALOR TOTAL DA NOTA" }] },
    { items: [{ str: "1.234,56" }] },
  ];
  const library = {
    GlobalWorkerOptions: {},
    getDocument: ({ data }) => {
      assert.equal(data, buffer);
      return {
        promise: Promise.resolve({
          numPages: pages.length,
          getPage: async (pageNumber) => ({
            getTextContent: async () => pages[pageNumber - 1],
          }),
        }),
      };
    },
  };
  globalThis.window = { pdfjsLib: library };

  try {
    const result = await readPdfPages({ arrayBuffer: async () => buffer });

    assert.deepEqual(result, pages.map((page) => page.items));
    assert.match(library.GlobalWorkerOptions.workerSrc, /pdf\.worker\.min\.js$/);
  } finally {
    if (previousWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = previousWindow;
    }
  }
});

test("allows retrying PDF.js after the script fails to load", async () => {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const scripts = [];
  const library = { GlobalWorkerOptions: {} };
  globalThis.window = {};
  globalThis.document = {
    querySelector: () => null,
    createElement: () => ({
      dataset: {},
      listeners: new Map(),
      addEventListener(eventName, listener) {
        this.listeners.set(eventName, listener);
      },
      remove() {
        this.removed = true;
      },
    }),
    head: {
      append(script) {
        scripts.push(script);
        queueMicrotask(() => {
          if (scripts.length === 1) {
            script.listeners.get("error")();
          } else {
            globalThis.window.pdfjsLib = library;
            script.listeners.get("load")();
          }
        });
      },
    },
  };

  try {
    await assert.rejects(loadPdfLibrary(), /Não foi possível carregar o leitor de PDF/);
    assert.equal(scripts[0].removed, true);
    assert.equal(await loadPdfLibrary(), library);
    assert.equal(scripts.length, 2);
  } finally {
    if (previousWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = previousWindow;
    }
    if (previousDocument === undefined) {
      delete globalThis.document;
    } else {
      globalThis.document = previousDocument;
    }
  }
});
