import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { getHostWrapperRedirect } from "../torre/Painel_Romano/src/host-navigation.js";

const cnpjGuard = readFileSync(new URL("../public/torre/torre-auth-guard.js", import.meta.url), "utf8");

const getRedirects = (guard, { pathname, protocol = "https:", embedded = false }) => {
  const redirects = [];
  const window = {
    location: {
      pathname,
      protocol,
      replace: (target) => redirects.push(target),
    },
  };
  window.self = window;
  window.top = embedded ? {} : window;
  runInNewContext(guard, { window });
  return redirects;
};

test("direct CNPJ URLs open their authenticated host page", () => {
  assert.deepEqual(getRedirects(cnpjGuard, { pathname: "/torre/Painel_CNPJ/index.html" }), ["/torre-cnpj.html"]);
  assert.deepEqual(getRedirects(cnpjGuard, { pathname: "/torre/Painel_CNPJ/page2.html" }), ["/torre-cnpj-volume.html"]);
});

test("direct CNPJ URLs keep the GitHub Pages project prefix", () => {
  assert.deepEqual(getRedirects(cnpjGuard, { pathname: "/Painel-Media/torre/Painel_CNPJ/index.html" }), ["/Painel-Media/torre-cnpj.html"]);
  assert.deepEqual(getRedirects(cnpjGuard, { pathname: "/Painel-Media/torre/Painel_CNPJ/page2.html" }), ["/Painel-Media/torre-cnpj-volume.html"]);
});

test("direct Romano URL opens its authenticated host page", () => {
  assert.equal(getHostWrapperRedirect({
    pathname: "/torre/Painel_Romano/index.html",
    isTopLevel: true,
    protocol: "https:",
  }), "/torre-romano.html");
});

test("direct Romano URL keeps the GitHub Pages project prefix", () => {
  assert.equal(getHostWrapperRedirect({
    pathname: "/Painel-Media/torre/Painel_Romano/index.html",
    isTopLevel: true,
    protocol: "https:",
  }), "/Painel-Media/torre-romano.html");
});

test("embedded and local-file pages remain usable", () => {
  assert.deepEqual(getRedirects(cnpjGuard, { pathname: "/torre/Painel_CNPJ/index.html", embedded: true }), []);
  assert.deepEqual(getRedirects(cnpjGuard, { pathname: "/torre/Painel_CNPJ/index.html", protocol: "file:" }), []);
  assert.equal(getHostWrapperRedirect({
    pathname: "/torre/Painel_Romano/index.html",
    isTopLevel: false,
    protocol: "https:",
  }), null);
  assert.equal(getHostWrapperRedirect({
    pathname: "/torre/Painel_Romano/index.html",
    isTopLevel: true,
    protocol: "file:",
  }), null);
});
