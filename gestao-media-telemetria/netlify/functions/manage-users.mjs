import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const VALID_ROLES = new Set(["adm", "consultor"]);

const json = (body, statusCode = 200) => new Response(JSON.stringify(body), {
  status: statusCode,
  headers: {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
  },
});

const adminApp = () => {
  if (!getApps().length) {
    const rawCredential = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!rawCredential) throw new Error("FIREBASE_SERVICE_ACCOUNT não está configurada no Netlify.");
    initializeApp({ credential: cert(JSON.parse(rawCredential)) });
  }
  return getApps()[0];
};

export const isValidRole = (role) => VALID_ROLES.has(role);

export const wouldRemoveLastAdmin = (adminCount, currentRole, nextRole) =>
  currentRole === "adm" && nextRole !== "adm" && adminCount <= 1;

const parseBody = async (request) => {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
};

const listManagedUsers = async (auth, firestore) => {
  const [profiles, authUsers] = await Promise.all([
    firestore.collection("users").get(),
    (async () => {
      const users = [];
      let pageToken;
      do {
        const page = await auth.listUsers(1000, pageToken);
        users.push(...page.users);
        pageToken = page.pageToken;
      } while (pageToken);
      return users;
    })(),
  ]);
  const usersById = new Map(authUsers.map((user) => [user.uid, user]));

  return profiles.docs.flatMap((profile) => {
    const role = profile.get("role");
    const authUser = usersById.get(profile.id);
    if (!authUser || !isValidRole(role)) return [];
    return [{ uid: profile.id, email: authUser.email || profile.get("email") || "", role }];
  }).sort((left, right) => left.email.localeCompare(right.email));
};

const changeRole = async (firestore, uid, role) => {
  const users = firestore.collection("users");
  const target = users.doc(uid);
  return firestore.runTransaction(async (transaction) => {
    const profile = await transaction.get(target);
    if (!profile.exists || !isValidRole(profile.get("role"))) {
      return { error: "O usuário selecionado não existe ou não possui uma categoria válida.", status: 404 };
    }

    const currentRole = profile.get("role");
    if (wouldRemoveLastAdmin(0, currentRole, role)) {
      const administrators = await transaction.get(users.where("role", "==", "adm"));
      if (wouldRemoveLastAdmin(administrators.size, currentRole, role)) {
        return { error: "Não é possível rebaixar o último administrador.", status: 409 };
      }
    }

    transaction.update(target, { role, updatedAt: new Date().toISOString() });
    return { uid, role };
  });
};

const deleteManagedUser = async (auth, firestore, uid) => {
  const users = firestore.collection("users");
  const target = users.doc(uid);
  const deletedProfile = await firestore.runTransaction(async (transaction) => {
    const profile = await transaction.get(target);
    if (!profile.exists || !isValidRole(profile.get("role"))) {
      return { error: "O usuário selecionado não existe ou não possui uma categoria válida.", status: 404 };
    }

    const data = profile.data();
    if (data.role === "adm") {
      const administrators = await transaction.get(users.where("role", "==", "adm"));
      if (wouldRemoveLastAdmin(administrators.size, "adm", null)) {
        return { error: "Não é possível excluir o último administrador.", status: 409 };
      }
    }

    transaction.delete(target);
    return { data };
  });
  if (deletedProfile.error) return deletedProfile;

  try {
    await auth.deleteUser(uid);
  } catch (error) {
    try {
      await target.set(deletedProfile.data);
    } catch (restoreError) {
      console.error("manage-users profile restore failed:", restoreError);
      return { error: "Não foi possível concluir a exclusão nem restaurar o perfil. Contate o suporte.", status: 500 };
    }
    throw error;
  }

  return { uid };
};

const publicError = (error) => {
  if (error?.code === "auth/email-already-exists") return "Já existe uma conta com este e-mail.";
  if (error?.code === "auth/user-not-found") return "O usuário selecionado não existe.";
  if (error?.code === "auth/invalid-password" || error?.code === "auth/weak-password") {
    return "A senha deve ter pelo menos 8 caracteres.";
  }
  return "Não foi possível concluir a operação. Tente novamente.";
};

export const createManageUsersHandler = ({
  resolveAdminApp = adminApp,
  authForApp = getAuth,
  firestoreForApp = getFirestore,
} = {}) => async (request) => {
  if (!["GET", "PATCH", "POST", "DELETE"].includes(request.method)) {
    return json({ error: "Método não permitido." }, 405);
  }

  try {
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) return json({ error: "Sessão administrativa necessária." }, 401);

    const app = resolveAdminApp();
    const auth = authForApp(app);
    const firestore = firestoreForApp(app);
    let identity;
    try {
      identity = await auth.verifyIdToken(token, true);
    } catch {
      return json({ error: "Sessão inválida ou expirada. Entre novamente." }, 401);
    }

    const adminProfile = await firestore.doc(`users/${identity.uid}`).get();
    if (adminProfile.get("role") !== "adm") {
      return json({ error: "Apenas administradores podem gerenciar usuários." }, 403);
    }

    if (request.method === "GET") {
      return json({ users: await listManagedUsers(auth, firestore) });
    }

    const body = await parseBody(request);
    if (!body) return json({ error: "Envie uma solicitação válida." }, 400);
    const uid = typeof body.uid === "string" ? body.uid.trim() : "";
    if (!uid || uid.length > 128 || /[/\s]/.test(uid)) {
      return json({ error: "Identificador de usuário inválido." }, 400);
    }
    if (request.method === "DELETE" && uid === identity.uid) {
      return json({ error: "Você não pode excluir sua própria conta." }, 400);
    }

    if (request.method === "PATCH") {
      if (!isValidRole(body.role)) return json({ error: "Categoria de acesso inválida." }, 400);
      const result = await changeRole(firestore, uid, body.role);
      return result.error ? json({ error: result.error }, result.status) : json(result);
    }

    if (request.method === "POST") {
      if (body.action !== "change-password") return json({ error: "Ação inválida." }, 400);
      if (typeof body.password !== "string" || body.password.length < 8 || body.password.length > 4096) {
        return json({ error: "A senha deve ter entre 8 e 4096 caracteres." }, 400);
      }
      const targetProfile = await firestore.doc(`users/${uid}`).get();
      if (!targetProfile.exists || !isValidRole(targetProfile.get("role"))) {
        return json({ error: "O usuário selecionado não existe ou não possui uma categoria válida." }, 404);
      }
      await auth.updateUser(uid, { password: body.password });
      try {
        await auth.revokeRefreshTokens(uid);
      } catch (error) {
        console.error("manage-users token revocation failed:", error);
        return json({
          error: "A senha foi alterada, mas não foi possível invalidar os tokens de atualização. Solicite uma nova redefinição ou contate o suporte.",
        }, 503);
      }
      return json({ uid, refreshTokensRevoked: true, currentUser: uid === identity.uid });
    }

    const result = await deleteManagedUser(auth, firestore, uid);
    return result.error ? json({ error: result.error }, result.status) : json(result);
  } catch (error) {
    console.error("manage-users failed:", error);
    return json({ error: publicError(error) }, 500);
  }
};

export default createManageUsersHandler();
