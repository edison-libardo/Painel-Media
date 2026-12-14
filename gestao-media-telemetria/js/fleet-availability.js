import {
  canAddFleetRecord,
  calculateFleetSummary,
  FLEET_REASONS,
  reconcileFleetRowAfterDeleteFailure,
} from "./services/fleet-availability-model.js";
import {
  createFleetVehicle,
  removeFleetVehicle,
  subscribeToFleetAvailability,
  updateFleetVehicle,
} from "./services/fleet-availability-store.js";
import {
  enqueueSerialWrite,
  mergeWriteChanges,
} from "./services/serial-write-queue.js";

const elements = {
  status: document.querySelector("#fleet-status"),
  rows: document.querySelector("#fleet-rows"),
  empty: document.querySelector("#fleet-empty"),
  add: document.querySelector("#add-vehicle"),
  availableCount: document.querySelector("#available-count"),
  availablePercent: document.querySelector("#available-percent"),
  unavailableCount: document.querySelector("#unavailable-count"),
  unavailablePercent: document.querySelector("#unavailable-percent"),
  categoryToggle: document.querySelector("#category-toggle"),
  categoryPopover: document.querySelector("#category-popover"),
  categoryChart: document.querySelector("#category-chart"),
};
const canEdit = document.body.dataset.userRole === "adm";
const rowsById = new Map();
const confirmedRowsById = new Map();
const pendingSaves = new Map();
const saveTimers = new Map();
const queuedChanges = new Map();
const writeQueues = new Map();
const revisions = new Map();
const deletingIds = new Set();
let sequence = 0;
let writeErrorMessage = "";
let addInProgress = false;
let hasLoadedFleet = false;

const setStatus = (message, isError = false) => {
  elements.status.textContent = message;
  elements.status.dataset.state = isError ? "error" : "ready";
};

const displayPercent = (value) => `${value.toLocaleString("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})}%`;

const updateAddAvailability = () => {
  elements.add.disabled = !canEdit
    || addInProgress
    || !hasLoadedFleet
    || !canAddFleetRecord(rowsById.size);
};

const renderSummary = () => {
  const records = [...rowsById.values()];
  const summary = calculateFleetSummary(records);
  elements.availableCount.textContent = summary.availableCount;
  elements.availablePercent.textContent = `${displayPercent(summary.availablePercent)} da frota`;
  elements.unavailableCount.textContent = summary.unavailableCount;
  elements.unavailablePercent.textContent = `${displayPercent(summary.unavailablePercent)} da frota`;

  elements.categoryChart.replaceChildren();
  summary.categories.forEach(({ reason, count, percent }) => {
    const item = document.createElement("div");
    item.className = "fleet-category";
    const label = document.createElement("div");
    label.className = "fleet-category-label";
    const name = document.createElement("span");
    name.textContent = reason;
    const tally = document.createElement("strong");
    tally.textContent = `${count} · ${displayPercent(percent)}`;
    label.append(name, tally);
    const track = document.createElement("div");
    track.className = "fleet-bar-track";
    track.setAttribute("role", "img");
    track.setAttribute("aria-label", `${reason}: ${count} veículos, ${displayPercent(percent)} dos indisponíveis`);
    const bar = document.createElement("span");
    bar.style.width = `${percent}%`;
    track.append(bar);
    item.append(label, track);
    elements.categoryChart.append(item);
  });
};

const createField = (row, field, label, type = "text") => {
  const input = document.createElement("input");
  input.type = type;
  input.value = row[field] || "";
  input.disabled = !canEdit;
  input.setAttribute("aria-label", `${label} do veículo ${sequence}`);
  if (type === "text") input.maxLength = field === "plate" ? 20 : 120;
  input.addEventListener("input", () => {
    row[field] = field === "plate" ? input.value.toUpperCase() : input.value;
    rowsById.set(row.id, row);
    pendingSaves.set(row.id, row);
    revisions.set(row.id, (revisions.get(row.id) || 0) + 1);
    queueSave(row, field);
    updateDuplicateWarnings();
    renderSummary();
  });
  return input;
};

const updateDuplicateWarnings = () => {
  const counts = new Map();
  rowsById.forEach((row) => {
    const plate = String(row.plate || "").trim().toUpperCase();
    if (plate) counts.set(plate, (counts.get(plate) || 0) + 1);
  });
  elements.rows.querySelectorAll("tr[data-row-id]").forEach((tr) => {
    const row = rowsById.get(tr.dataset.rowId);
    const duplicate = row && String(row.plate || "").trim()
      && counts.get(String(row.plate).trim().toUpperCase()) > 1;
    const warning = tr.querySelector(".fleet-duplicate-warning");
    if (warning) warning.textContent = duplicate ? "Placa duplicada" : "";
    tr.classList.toggle("is-duplicate", Boolean(duplicate));
  });
};

const renderRows = () => {
  elements.rows.replaceChildren();
  [...rowsById.values()].forEach((row) => {
    sequence += 1;
    const tr = document.createElement("tr");
    tr.dataset.rowId = row.id;
    const plateCell = document.createElement("td");
    plateCell.append(createField(row, "plate", "Placa"));
    const duplicate = document.createElement("span");
    duplicate.className = "fleet-duplicate-warning";
    duplicate.setAttribute("aria-live", "polite");
    plateCell.append(duplicate);
    const driverCell = document.createElement("td");
    driverCell.append(createField(row, "driver", "Motorista"));
    const reasonCell = document.createElement("td");
    const select = document.createElement("select");
    select.disabled = !canEdit;
    select.setAttribute("aria-label", `Motivo do veículo ${sequence}`);
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Selecione…";
    select.append(placeholder);
    FLEET_REASONS.forEach((reason) => {
      const option = document.createElement("option");
      option.value = reason;
      option.textContent = reason;
      select.append(option);
    });
    select.value = row.reason || "";
    select.addEventListener("change", () => {
      row.reason = select.value;
      rowsById.set(row.id, row);
      pendingSaves.set(row.id, row);
      revisions.set(row.id, (revisions.get(row.id) || 0) + 1);
      queueSave(row, "reason");
      renderSummary();
    });
    reasonCell.append(select);
    const dateCell = document.createElement("td");
    dateCell.append(createField(row, "releaseDate", "Previsão de liberação", "date"));
    const actionCell = document.createElement("td");
    if (canEdit) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "fleet-remove-button";
      remove.textContent = "Remover";
      remove.setAttribute("aria-label", `Remover veículo ${sequence}`);
      remove.addEventListener("click", () => deleteRow(row.id));
      actionCell.append(remove);
    }
    tr.append(plateCell, driverCell, reasonCell, dateCell, actionCell);
    elements.rows.append(tr);
  });
  elements.empty.hidden = rowsById.size > 0;
  updateAddAvailability();
  updateDuplicateWarnings();
};

const queueSave = (row, field) => {
  const changes = queuedChanges.get(row.id) || {};
  changes[field] = row[field];
  queuedChanges.set(row.id, changes);
  window.clearTimeout(saveTimers.get(row.id));
  saveTimers.set(row.id, window.setTimeout(async () => {
    const operation = enqueueSerialWrite(writeQueues, row.id, async () => {
      const revision = revisions.get(row.id);
      const payload = { ...queuedChanges.get(row.id) };
      queuedChanges.delete(row.id);
      if (!Object.keys(payload).length) return;
      try {
        await updateFleetVehicle(row.id, payload);
        if (revisions.get(row.id) === revision) pendingSaves.delete(row.id);
        writeErrorMessage = "";
        setStatus("Alterações salvas e sincronizadas.");
      } catch (error) {
        queuedChanges.set(row.id, mergeWriteChanges(
          payload,
          queuedChanges.get(row.id),
        ));
        writeErrorMessage = `Erro ao gravar veículo: ${error.message || "falha desconhecida"}`;
        setStatus(writeErrorMessage, true);
        throw error;
      }
    });
    operation.catch(() => {});
  }, 350));
};

const deleteRow = async (id) => {
  if (deletingIds.has(id)) return;
  deletingIds.add(id);
  window.clearTimeout(saveTimers.get(id));
  saveTimers.delete(id);
  rowsById.delete(id);
  renderRows();
  renderSummary();
  try {
    await writeQueues.get(id)?.catch(() => {});
    queuedChanges.delete(id);
    pendingSaves.delete(id);
    revisions.delete(id);
    await removeFleetVehicle(id);
    writeErrorMessage = "";
    setStatus("Veículo removido.");
  } catch (error) {
    const alreadyRemoved = reconcileFleetRowAfterDeleteFailure(
      rowsById,
      confirmedRowsById,
      id,
      error,
    );
    renderRows();
    renderSummary();
    if (alreadyRemoved) {
      writeErrorMessage = "";
      setStatus("Outro administrador já havia removido este veículo.");
    } else {
      writeErrorMessage = `Erro ao remover veículo: ${error.message || "falha desconhecida"}`;
      setStatus(writeErrorMessage, true);
    }
  } finally {
    deletingIds.delete(id);
  }
};

elements.add.addEventListener("click", async () => {
  if (!hasLoadedFleet) {
    setStatus("Aguarde a leitura inicial da frota antes de adicionar registros.", true);
    return;
  }
  if (addInProgress) return;
  if (!canAddFleetRecord(rowsById.size)) {
    setStatus("Limite de 91 registros da frota atingido.", true);
    updateAddAvailability();
    return;
  }
  addInProgress = true;
  updateAddAvailability();
  try {
    const record = { plate: "", driver: "", reason: "", releaseDate: "" };
    const id = await createFleetVehicle(record);
    rowsById.set(id, { id, ...record });
    renderRows();
    renderSummary();
    writeErrorMessage = "";
    setStatus("Linha adicionada.");
  } catch (error) {
    writeErrorMessage = `Erro ao gravar nova linha: ${error.message || "falha desconhecida"}`;
    setStatus(writeErrorMessage, true);
  } finally {
    addInProgress = false;
    updateAddAvailability();
  }
});

elements.categoryToggle.addEventListener("click", () => {
  const open = elements.categoryToggle.getAttribute("aria-expanded") !== "true";
  elements.categoryToggle.setAttribute("aria-expanded", String(open));
  elements.categoryPopover.hidden = !open;
});

document.addEventListener("click", (event) => {
  if (!elements.categoryToggle.contains(event.target) && !elements.categoryPopover.contains(event.target)) {
    elements.categoryToggle.setAttribute("aria-expanded", "false");
    elements.categoryPopover.hidden = true;
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !elements.categoryPopover.hidden) {
    elements.categoryPopover.hidden = true;
    elements.categoryToggle.setAttribute("aria-expanded", "false");
    elements.categoryToggle.focus();
  }
});

elements.add.hidden = !canEdit;
updateAddAvailability();
subscribeToFleetAvailability((records) => {
  const activeElement = document.activeElement;
  const isEditing = activeElement instanceof HTMLElement
    && Boolean(activeElement.closest("#fleet-rows"))
    && pendingSaves.size > 0;
  const incomingIds = new Set(records.map(({ id }) => id));
  confirmedRowsById.clear();
  records.forEach((record) => {
    confirmedRowsById.set(record.id, { ...record });
    if (deletingIds.has(record.id)) return;
    rowsById.set(record.id, pendingSaves.has(record.id)
      ? pendingSaves.get(record.id)
      : { ...record });
  });
  [...rowsById.keys()].forEach((id) => {
    if (!incomingIds.has(id) && !pendingSaves.has(id)) rowsById.delete(id);
  });
  hasLoadedFleet = true;
  if (!isEditing) renderRows();
  renderSummary();
  if (writeErrorMessage) {
    setStatus(writeErrorMessage, true);
  } else {
    setStatus(navigator.onLine ? "Conectado · dados sincronizados ao vivo." : "Sem conexão com a internet.", !navigator.onLine);
  }
}, (error) => {
  setStatus(`Erro de conexão com a frota: ${error.message || "não foi possível ler os dados"}`, true);
});

window.addEventListener("online", () => {
  if (writeErrorMessage) setStatus(writeErrorMessage, true);
  else setStatus("Conexão restabelecida; aguardando sincronização.");
});
window.addEventListener("offline", () => setStatus("Sem conexão com a internet. Alterações podem não ser gravadas.", true));
