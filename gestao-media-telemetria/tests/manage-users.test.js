import assert from "node:assert/strict";
import test from "node:test";
import {
  createManageUsersHandler,
  isValidRole,
  wouldRemoveLastAdmin,
} from "../netlify/functions/manage-users.mjs";

const profile = (data) => ({
  exists: Boolean(data),
  get: (field) => data?.[field],
  data: () => data,
});

const createFirestore = ({ profiles, adminCount = 1, restore, update, remove }) => {
  const reference = (uid) => ({
    uid,
    get: async () => profile(profiles.get(uid)),
    set: async (data) => restore?.(uid, data),
  });
  const users = {
    doc: reference,
    where: () => ({ kind: "admin-query" }),
  };

  return {
    doc: (path) => reference(path.split("/").pop()),
    collection: () => users,
    runTransaction: (operation) => operation({
      get: async (ref) => ref.kind === "admin-query" ? { size: adminCount } : ref.get(),
      update: (ref, data) => update?.(ref.uid, data),
      delete: (ref) => remove?.(ref.uid),
    }),
  };
};

const createHandler = (auth, firestore) => createManageUsersHandler({
  resolveAdminApp: () => ({}),
  authForApp: () => auth,
  firestoreForApp: () => firestore,
});

const send = async (handler, method, body, token = "test-token") => {
  const response = await handler(new Request("https://example.test/manage-users", {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
  }));
  return { response, body: await response.json() };
};

const authenticatedAs = (uid = "admin") => ({
  verifyIdToken: async () => ({ uid }),
});

test("user categories are restricted to the existing roles", () => {
  assert.equal(isValidRole("adm"), true);
  assert.equal(isValidRole("consultor"), true);
  assert.equal(isValidRole("admin"), false);
  assert.equal(isValidRole(""), false);
});

test("the last administrator cannot be demoted or removed", () => {
  assert.equal(wouldRemoveLastAdmin(1, "adm", "consultor"), true);
  assert.equal(wouldRemoveLastAdmin(1, "adm", null), true);
});

test("administrator changes remain possible when another administrator exists", () => {
  assert.equal(wouldRemoveLastAdmin(2, "adm", "consultor"), false);
  assert.equal(wouldRemoveLastAdmin(1, "consultor", null), false);
  assert.equal(wouldRemoveLastAdmin(1, "adm", "adm"), false);
});

test("handler rejects missing bearer token before accessing Firebase", async () => {
  const handler = createManageUsersHandler({
    resolveAdminApp: () => assert.fail("Firebase must not be accessed without a token"),
  });
  const { response, body } = await send(handler, "GET", undefined, "");

  assert.equal(response.status, 401);
  assert.match(body.error, /Sessão administrativa necessária/);
});

test("handler rejects an authenticated non-admin", async () => {
  const auth = {
    ...authenticatedAs("consultor-1"),
    verifyIdToken: async () => ({ uid: "consultor-1" }),
  };
  const firestore = createFirestore({
    profiles: new Map([["consultor-1", { role: "consultor" }]]),
  });

  const { response, body } = await send(createHandler(auth, firestore), "GET");

  assert.equal(response.status, 403);
  assert.match(body.error, /Apenas administradores/);
});

test("handler refuses to demote the last administrator", async () => {
  let updated = false;
  const auth = authenticatedAs("admin");
  const firestore = createFirestore({
    profiles: new Map([["admin", { role: "adm" }]]),
    adminCount: 1,
    update: () => { updated = true; },
  });

  const { response, body } = await send(
    createHandler(auth, firestore),
    "PATCH",
    { uid: "admin", role: "consultor" },
  );

  assert.equal(response.status, 409);
  assert.match(body.error, /último administrador/);
  assert.equal(updated, false);
});

test("handler restores the profile when Auth deletion fails", async () => {
  const targetProfile = { role: "consultor", email: "consultor@example.test" };
  let restoredProfile;
  const auth = {
    ...authenticatedAs(),
    deleteUser: async () => { throw new Error("Auth deletion failed"); },
  };
  const firestore = createFirestore({
    profiles: new Map([
      ["admin", { role: "adm" }],
      ["consultor-1", targetProfile],
    ]),
    restore: (uid, data) => { restoredProfile = { uid, data }; },
  });

  const { response } = await send(
    createHandler(auth, firestore),
    "DELETE",
    { uid: "consultor-1" },
  );

  assert.equal(response.status, 500);
  assert.deepEqual(restoredProfile, { uid: "consultor-1", data: targetProfile });
});

test("handler reports when both Auth deletion and profile rollback fail", async () => {
  const auth = {
    ...authenticatedAs(),
    deleteUser: async () => { throw new Error("Auth deletion failed"); },
  };
  const firestore = createFirestore({
    profiles: new Map([
      ["admin", { role: "adm" }],
      ["consultor-1", { role: "consultor" }],
    ]),
    restore: async () => { throw new Error("Firestore restore failed"); },
  });

  const { response, body } = await send(
    createHandler(auth, firestore),
    "DELETE",
    { uid: "consultor-1" },
  );

  assert.equal(response.status, 500);
  assert.match(body.error, /nem restaurar o perfil/);
});

test("handler reports failed refresh-token invalidation after changing the password", async () => {
  let changedPassword;
  const auth = {
    ...authenticatedAs(),
    updateUser: async (uid, values) => { changedPassword = { uid, ...values }; },
    revokeRefreshTokens: async () => { throw new Error("Revocation failed"); },
  };
  const firestore = createFirestore({
    profiles: new Map([
      ["admin", { role: "adm" }],
      ["consultor-1", { role: "consultor" }],
    ]),
  });

  const { response, body } = await send(
    createHandler(auth, firestore),
    "POST",
    { action: "change-password", uid: "consultor-1", password: "new-password-123" },
  );

  assert.equal(response.status, 503);
  assert.deepEqual(changedPassword, { uid: "consultor-1", password: "new-password-123" });
  assert.match(body.error, /senha foi alterada, mas não foi possível invalidar os tokens de atualização/);
});

test("successful password change reports refresh-token invalidation, not session revocation", async () => {
  const auth = {
    ...authenticatedAs(),
    updateUser: async () => {},
    revokeRefreshTokens: async () => {},
  };
  const firestore = createFirestore({
    profiles: new Map([
      ["admin", { role: "adm" }],
      ["consultor-1", { role: "consultor" }],
    ]),
  });

  const { response, body } = await send(
    createHandler(auth, firestore),
    "POST",
    { action: "change-password", uid: "consultor-1", password: "new-password-123" },
  );

  assert.equal(response.status, 200);
  assert.equal(body.refreshTokensRevoked, true);
  assert.equal("sessionsRevoked" in body, false);
});
