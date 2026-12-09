import { auth } from "./services/firebase-client.js";
import { logout } from "./services/auth-service.js";

const createForm = document.getElementById("create-user-form");
const createStatus = document.getElementById("create-user-status");
const createSubmit = document.getElementById("create-user-submit");
const usersBody = document.getElementById("users-list");
const usersStatus = document.getElementById("users-status");
const reloadButton = document.getElementById("reload-users");

const setStatus = (element, message, isError = false) => {
  element.textContent = message;
  element.className = isError ? "text-sm text-rose-700" : "text-sm text-emerald-700";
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

const renderUsers = (users) => {
  usersBody.replaceChildren();
  if (!users.length) {
    const row = document.createElement("tr");
    const cell = makeElement("td", "px-4 py-5 text-sm text-light-on-surface-variant", "Nenhum usuário cadastrado.");
    cell.colSpan = 4;
    row.append(cell);
    usersBody.append(row);
    return;
  }

  users.forEach((user) => {
    const row = document.createElement("tr");
    row.className = "border-t border-light-outline align-top";
    row.dataset.uid = user.uid;

    const email = makeElement("td", "break-all px-4 py-4 text-sm", user.email || "(sem e-mail)");
    const roleCell = makeElement("td", "px-4 py-4");
    const roleControls = makeElement("div", "flex flex-wrap items-center gap-2");
    const role = document.createElement("select");
    role.className = "rounded-md border border-light-outline px-2 py-1 text-sm";
    role.setAttribute("aria-label", `Categoria de ${user.email}`);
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
    roleControls.append(role, makeButton("Alterar categoria", "rounded-md border border-light-outline px-3 py-1.5 text-sm font-medium hover:bg-slate-50", "role"));
    roleCell.append(roleControls);

    const passwordCell = makeElement("td", "min-w-64 px-4 py-4");
    const passwordControls = makeElement("div", "flex flex-wrap items-center gap-2");
    const password = document.createElement("input");
    password.type = "password";
    password.minLength = 8;
    password.maxLength = 4096;
    password.required = true;
    password.autocomplete = "new-password";
    password.placeholder = "Nova senha (mín. 8)";
    password.className = "min-w-40 rounded-md border border-light-outline px-2 py-1.5 text-sm";
    password.setAttribute("aria-label", `Nova senha para ${user.email}`);
    password.dataset.password = "";
    passwordControls.append(password, makeButton("Alterar senha", "rounded-md border border-light-outline px-3 py-1.5 text-sm font-medium hover:bg-slate-50", "password"));
    passwordCell.append(passwordControls);

    const deleteCell = makeElement("td", "px-4 py-4");
    deleteCell.append(makeButton("Excluir usuário", "rounded-md border border-rose-300 px-3 py-1.5 text-sm font-medium text-rose-700 hover:bg-rose-50", "delete"));
    row.append(email, roleCell, passwordCell, deleteCell);
    usersBody.append(row);
  });
};

const loadUsers = async () => {
  reloadButton.disabled = true;
  usersStatus.hidden = true;
  try {
    const { users } = await request("GET");
    renderUsers(users);
    setStatus(usersStatus, `${users.length} usuário(s) cadastrado(s).`);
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
  const email = row.cells[0].textContent;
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
      setStatus(usersStatus, `Usuário ${email} excluído.`);
      await loadUsers();
    }
  } catch (error) {
    setStatus(usersStatus, error instanceof Error ? error.message : "Não foi possível concluir a operação.", true);
  } finally {
    button.disabled = false;
  }
});

reloadButton.addEventListener("click", loadUsers);
void loadUsers();
