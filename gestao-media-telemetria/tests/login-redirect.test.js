import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const loginScript = readFileSync(new URL("../js/login.js", import.meta.url), "utf8")
  .replace(/^import[\s\S]*?;\r?\n/gm, "");

test("successful login opens the entry page instead of the requested return page", async () => {
  const listeners = {};
  const redirects = [];
  const elements = {
    "login-form": {
      addEventListener: (event, handler) => { listeners[event] = handler; },
    },
    "login-error": {},
    "login-notice": {},
    "login-submit": {},
    "login-email": { value: "user@example.com" },
    "login-password": { value: "password" },
    "remember-me": { checked: false },
    "forgot-password": { addEventListener: () => {} },
  };

  runInNewContext(loginScript, {
    URLSearchParams,
    auth: {},
    db: {},
    doc: () => ({}),
    document: { getElementById: (id) => elements[id] },
    getDoc: async () => ({ exists: () => true, data: () => ({ role: "consultor" }) }),
    navigator: {},
    sendPasswordResetEmail: async () => {},
    signInWithEmailAndPassword: async () => ({ user: { uid: "authorized-user" } }),
    signOut: async () => {},
    window: {
      location: {
        search: "?retorno=rankings.html",
        replace: (target) => redirects.push(target),
      },
    },
  });

  await listeners.submit({ preventDefault: () => {} });

  assert.deepEqual(redirects, ["entrada.html"]);
});
