import { auth } from "./services/firebase-client.js";
import { logout } from "./services/auth-service.js";

const createForm = document.getElementById("create-user-form");
const createStatus = document.getElementById("create-user-status");
const createSubmit = document.getElementById("create-user-submit");
const usersBody = document.getElementById("users-list");
const usersStatus = document.getElementById("users-status");
const usersCount = document.getElementById("users-count");
const usersSearch = document.getElementById("users-search");
const usersNoResults = document.getElementById("users-no-results");
const reloadButton = document.getElementById("reload-users");

const setStatus = (element, message, isError = false) => {
  element.textContent = message;
  element.classList.remove("text-rose-700", "text-emerald-700");
  element.classList.add(isError ? "text-rose-700" : "text-emerald-700");
  element.hidden = false;
};

const request = async (method, body) => {
  const user = auth.currentUser;
  if (!user) throw new Error("Sua sessão expirou. Entre novamente.");
  const token = await user.getIdToken();
  const response = await fetch("/.netlify/functions/manage-users", {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Não foi possível concluir a operação.");
  return result;
};

const makeElement = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

const makeButton = (text, className, action) => {
  const button = makeElement("button", className, text);
  button.type = "button";
  button.dataset.action = action;
  return button;
};

const makeIcon = (pathData) => {
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", pathData);
  icon.append(path);
  return icon;
};

const getAvatarInitials = (email) => {
  const localPart = (email || "").split("@", 1)[0].toLowerCase().replace(/\d+$/, "");
  const knownInitials = {
    andre: "AD",
    frota: "FL",
    leandro: "LT",
    masterdriver: "MD",
  };
  if (knownInitials[localPart]) return knownInitials[localPart];
  if (localPart.startsWith("operacional")) return "OP";
  return localPart.replace(/[^a-z]/g, "").slice(0, 2).toUpperCase() || "US";
};

const updateVisibleUsers = () => {
  const query = usersSearch.value.trim().toLocaleLowerCase("pt-BR");
  const rows = [...usersBody.querySelectorAll("tr[data-uid]")];
  let visibleCount = 0;

  rows.forEach((row) => {
    row.hidden = query !== "" && !row.dataset.email.toLocaleLowerCase("pt-BR").includes(query);
    if (!row.hidden) visibleCount += 1;
  });

  usersCount.textContent = query
    ? `${visibleCount} de ${rows.length} usuários`
    : `${rows.length} ${rows.length === 1 ? "usuário" : "usuários"}`;
  usersNoResults.hidden = !query || visibleCount > 0 || rows.length === 0;
};

const renderUsers = (users) => {
  usersBody.replaceChildren();
  if (!users.length) {
    const row = document.createElement("tr");
    const cell = makeElement("td", "px-4 py-5 text-sm text-light-on-surface-variant", "Nenhum usuário cadastrado.");
    cell.colSpan = 3;
    row.append(cell);
    usersBody.append(row);
    updateVisibleUsers();
    return;
  }

  users.forEach((user, index) => {
    const row = document.createElement("tr");
    row.dataset.uid = user.uid;
    row.dataset.email = user.email || "";

    const email = document.createElement("td");
    const identity = makeElement("div", "admin-user-email-cell");
    const avatar = makeElement("span", "admin-user-avatar", getAvatarInitials(user.email));
    avatar.setAttribute("aria-hidden", "true");
    const emailLabel = makeElement("span", "admin-user-email", user.email || "(sem e-mail)");
    const deleteButton = makeButton("", "admin-user-delete", "delete");
    deleteButton.setAttribute("aria-label", `Excluir usuário ${user.email}`);
    deleteButton.append(makeIcon("M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"));
    identity.append(avatar, emailLabel, deleteButton);
    email.append(identity);

    const roleCell = document.createElement("td");
    const roleControls = makeElement("div", "admin-user-role-controls");
    const role = document.createElement("select");
    role.className = "admin-user-role";
    role.setAttribute("aria-label", `Categoria de ${user.email}`);
    role.dataset.roleValue = user.role;
    [
      ["consultor", "Consultor"],
      ["adm", "Administrador"],
    ].forEach(([value, label]) => {
      const option = makeElement("option", "", label);
      option.value = value;
      option.selected = user.role === value;
      role.append(option);
    });
    role.dataset.role = "";
    role.addEventListener("change", () => {
      role.dataset.roleValue = role.value;
    });
    const roleSelect = makeElement("span", "admin-user-select-wrap");
    roleSelect.append(role, makeIcon("m7 10 5 5 5-5"));
    roleControls.append(
      roleSelect,
      makeButton(index === 0 ? "Alterar categoria" : "Alterar", "admin-user-action", "role"),
    );
    roleCell.append(roleControls);

    const passwordCell = document.createElement("td");
    const passwordControls = makeElement("div", "admin-user-password-controls");
    const password = document.createElement("input");
    password.type = "password";
    password.minLength = 8;
    password.maxLength = 4096;
    password.required = true;
    password.autocomplete = "new-password";
    password.placeholder = "Nova senha (mín. 8)";
    password.className = "admin-user-password";
    password.setAttribute("aria-label", `Nova senha para ${user.email}`);
    password.dataset.password = "";
    const passwordWrap = makeElement("span", "admin-user-password-wrap");
    passwordWrap.append(password, makeIcon("M6 10V7a6 6 0 0 1 12 0v3m-13 0h14v11H5z"));
    passwordWrap.querySelector("svg").classList.add("admin-user-lock");
    const passwordButton = makeButton("Alterar senha", "admin-user-action admin-user-password-submit", "password");
    passwordControls.append(passwordWrap, passwordButton);
    passwordCell.append(passwordControls);

    row.append(email, roleCell, passwordCell);
    usersBody.append(row);
  });
  updateVisibleUsers();
};

const loadUsers = async ({ announceSuccess = false } = {}) => {
  reloadButton.disabled = true;
  usersStatus.hidden = true;
  try {
    const { users } = await request("GET");
    renderUsers(users);
    if (announceSuccess) setStatus(usersStatus, "Lista atualizada.");
  } catch (error) {
    setStatus(usersStatus, error.message, true);
  } finally {
    reloadButton.disabled = false;
  }
};

createForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  createStatus.hidden = true;
  createSubmit.disabled = true;
  createSubmit.textContent = "Criando...";

  try {
    const token = await auth.currentUser.getIdToken();
    const response = await fetch("/.netlify/functions/create-user", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: document.getElementById("new-user-email").value,
        password: document.getElementById("new-user-password").value,
        role: document.getElementById("new-user-role").value,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Não foi possível criar a conta.");
    createForm.reset();
    setStatus(createStatus, `Acesso criado para ${result.email} (${result.role}).`);
    await loadUsers();
  } catch (error) {
    setStatus(createStatus, error instanceof Error ? error.message : "Não foi possível criar o acesso.", true);
  } finally {
    createSubmit.disabled = false;
    createSubmit.textContent = "Criar acesso";
  }
});

usersBody.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  const row = button?.closest("tr[data-uid]");
  if (!button || !row) return;

  const uid = row.dataset.uid;
  const email = row.dataset.email;
  button.disabled = true;
  try {
    if (button.dataset.action === "role") {
      const role = row.querySelector("[data-role]").value;
      const result = await request("PATCH", { uid, role });
      setStatus(usersStatus, `Categoria de ${email} alterada para ${result.role === "adm" ? "Administrador" : "Consultor"}.`);
    } else if (button.dataset.action === "password") {
      const password = row.querySelector("[data-password]");
      if (!password.reportValidity()) return;
      const result = await request("POST", { action: "change-password", uid, password: password.value });
      password.value = "";
      setStatus(usersStatus, `Senha de ${email} alterada. Tokens de atualização invalidados: ${result.refreshTokensRevoked ? "sim" : "não"}. Tokens de acesso já emitidos ainda podem permitir acesso ao Firestore por até 1 hora.`);
      if (auth.currentUser?.uid === uid) {
        await logout();
        window.location.replace("login.html?senha-alterada=1");
        return;
      }
    } else if (button.dataset.action === "delete") {
      if (!window.confirm(`Excluir o usuário ${email}? Esta ação remove a conta e não pode ser desfeita.`)) return;
      await request("DELETE", { uid });
      await loadUsers();
      setStatus(usersStatus, `Usuário ${email} excluído.`);
    }
  } catch (error) {
    setStatus(usersStatus, error instanceof Error ? error.message : "Não foi possível concluir a operação.", true);
  } finally {
    button.disabled = false;
  }
});

usersSearch.addEventListener("input", updateVisibleUsers);
reloadButton.addEventListener("click", () => {
  void loadUsers({ announceSuccess: true });
});
void loadUsers();
