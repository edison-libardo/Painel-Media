import {
  canAddFleetRecord,
  calculateMonthlyFleetAverage,
  calculateFleetSummary,
  daysInFleetMonth,
  formatFleetDate,
  FLEET_REASONS,
  reconcileFleetRowAfterDeleteFailure,
} from "./services/fleet-availability-model.js";
import {
  createFleetVehicle,
  removeFleetVehicle,
  saveFleetSnapshot,
  subscribeToFleetAvailability,
  subscribeToFleetSnapshots,
  updateFleetVehicle,
} from "./services/fleet-availability-store.js";
import {
  enqueueSerialWriteWithRetries,
  takeQueuedWriteChanges,
} from "./services/serial-write-queue.js";
import {
  createDebouncer,
  FLEET_SAVE_DEBOUNCE_MS,
} from "./services/fleet-save-debounce.js";

const elements = {
  status: document.querySelector("#fleet-status"),
  rows: document.querySelector("#fleet-rows"),
  empty: document.querySelector("#fleet-empty"),
  add: document.querySelector("#add-vehicle"),
  availableCount: document.querySelector("#available-count"),
  availablePercent: document.querySelector("#available-percent"),
  unavailableCount: document.querySelector("#unavailable-count"),
  unavailablePercent: document.querySelector("#unavailable-percent"),
  categoryChart: document.querySelector("#category-chart"),
  monthLabel: document.querySelector("#fleet-month-label"),
  previousMonth: document.querySelector("#previous-month"),
  nextMonth: document.querySelector("#next-month"),
  periodTabs: document.querySelector("#fleet-period-tabs"),
  viewPanel: document.querySelector("#fleet-view-panel"),
  viewDescription: document.querySelector("#fleet-view-description"),
  snapshotStatus: document.querySelector("#fleet-snapshot-status"),
  saveSnapshot: document.querySelector("#save-fleet-snapshot"),
  monthlyAverage: document.querySelector("#monthly-average"),
  monthlyCoverage: document.querySelector("#monthly-coverage"),
  listTitle: document.querySelector("#fleet-list-title"),
  listDescription: document.querySelector("#fleet-list-description"),
};
const canEdit = document.body.dataset.userRole === "adm";
const rowsById = new Map();
const confirmedRowsById = new Map();
const pendingSaves = new Map();
const queuedChanges = new Map();
const retryChanges = new Map();
const writeQueues = new Map();
const revisions = new Map();
const deletingIds = new Set();
const saveDebouncer = createDebouncer(window);
let sequence = 0;
let writeErrorMessage = "";
let addInProgress = false;
let hasLoadedFleet = false;
let period = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let selectedMode = "current";
let selectedDay = new Date().getDate();
let monthlySnapshots = [];
let selectedSnapshot = null;
let snapshotsError = "";
let snapshotsLoading = true;
let unsubscribeSnapshots = null;
let snapshotSaveInProgress = false;

const setStatus = (message, isError = false) => {
  elements.status.textContent = message;
  elements.status.dataset.state = isError ? "error" : "ready";
};

const updateSyncStatus = () => {
  if (writeErrorMessage) {
    setStatus(writeErrorMessage, true);
  } else if (!navigator.onLine) {
    setStatus("Sem conexão com a internet. Alterações podem não ser gravadas.", true);
  } else if (writeQueues.size) {
    setStatus("Sincronizando alterações da frota…");
  } else if (pendingSaves.size) {
    setStatus("Alterações pendentes — sincronização em até 10 segundos.");
  } else {
    setStatus("Conectado · dados sincronizados ao vivo.");
  }
  updateSnapshotAvailability();
};

const displayPercent = (value) => `${value.toLocaleString("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})}%`;

const todayISO = () => {
  const today = new Date();
  return formatFleetDate(today.getFullYear(), today.getMonth(), today.getDate());
};

const selectedDateISO = () => formatFleetDate(
  period.getFullYear(),
  period.getMonth(),
  selectedDay,
);

const hasPendingFleetChanges = () => pendingSaves.size
  || queuedChanges.size
  || retryChanges.size
  || writeQueues.size
  || deletingIds.size
  || addInProgress;

const updateSnapshotAvailability = () => {
  elements.saveSnapshot.disabled = !hasLoadedFleet
    || snapshotsLoading
    || Boolean(snapshotsError)
    || selectedMode === "current"
    || selectedDateISO() > todayISO()
    || hasPendingFleetChanges()
    || snapshotSaveInProgress;
};

const showSnapshotStatus = (message, isError = false) => {
  elements.snapshotStatus.textContent = message;
  elements.snapshotStatus.dataset.state = isError ? "error" : "ready";
};

const updateAddAvailability = () => {
  const editingLiveState = selectedMode === "current";
  elements.add.disabled = !canEdit
    || !editingLiveState
    || addInProgress
    || !hasLoadedFleet
    || !canAddFleetRecord(rowsById.size);
};

const renderSummary = (records) => {
  if (!records) {
    elements.availableCount.textContent = "—";
    elements.availablePercent.textContent = "Sem registro";
    elements.unavailableCount.textContent = "—";
    elements.unavailablePercent.textContent = "Sem registro";
    elements.categoryChart.replaceChildren();
    return;
  }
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

const renderMonthlyAverage = () => {
  const endDate = selectedMode === "current" ? todayISO() : selectedDateISO();
  const average = calculateMonthlyFleetAverage(monthlySnapshots, endDate);
  if (average.snapshotCount) {
    elements.monthlyAverage.textContent = displayPercent(average.averagePercent);
    elements.monthlyCoverage.textContent = `${average.snapshotCount} ${
      average.snapshotCount === 1 ? "captura considerada" : "capturas consideradas"
    } · média de ${average.averageAvailableCount.toLocaleString("pt-BR", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} veículos disponíveis`;
  } else {
    elements.monthlyAverage.textContent = "—";
    elements.monthlyCoverage.textContent = snapshotsError
      ? "Não foi possível carregar as capturas deste mês."
      : "Nenhuma captura salva até esta data.";
  }
};

const renderPeriodTabs = () => {
  const year = period.getFullYear();
  const monthIndex = period.getMonth();
  elements.monthLabel.textContent = period.toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
  const now = new Date();
  elements.nextMonth.disabled = year > now.getFullYear()
    || (year === now.getFullYear() && monthIndex >= now.getMonth());
  const restoreTabFocus = elements.periodTabs.contains(document.activeElement);
  elements.periodTabs.replaceChildren();

  const createTab = (label, mode, day = null) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "fleet-day-tab";
    button.setAttribute("role", "tab");
    const selected = selectedMode === mode && (mode === "current" || selectedDay === day);
    button.id = mode === "current" ? "fleet-tab-current" : `fleet-tab-day-${day}`;
    button.setAttribute("aria-controls", "fleet-view-panel");
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
    button.setAttribute("aria-label", mode === "current"
      ? "Estado atual da frota"
      : `Dia ${day} de ${elements.monthLabel.textContent}`);
    button.textContent = label;
    button.addEventListener("click", () => {
      selectedMode = mode;
      if (mode === "current") {
        const today = new Date();
        period = new Date(today.getFullYear(), today.getMonth(), 1);
        selectedDay = today.getDate();
        loadSnapshotsForPeriod();
      } else {
        selectedDay = day;
        renderView();
      }
    });
    button.addEventListener("keydown", (event) => {
      const tabs = [...elements.periodTabs.querySelectorAll('[role="tab"]')];
      const index = tabs.indexOf(button);
      let nextIndex = index;
      if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = tabs.length - 1;
      else return;
      event.preventDefault();
      tabs[nextIndex].focus();
      tabs[nextIndex].click();
    });
    elements.periodTabs.append(button);
  };

  createTab("Atual", "current");
  for (let day = 1; day <= daysInFleetMonth(year, monthIndex); day += 1) {
    createTab(String(day), "day", day);
  }
  const activeTab = selectedMode === "current"
    ? "fleet-tab-current"
    : `fleet-tab-day-${selectedDay}`;
  elements.viewPanel.setAttribute("aria-labelledby", activeTab);
  if (restoreTabFocus) {
    elements.periodTabs.querySelector('[aria-selected="true"]')?.focus();
  }
};

const renderView = () => {
  const isCurrent = selectedMode === "current";
  selectedSnapshot = isCurrent
    ? null
    : monthlySnapshots.find((snapshot) => snapshot.date === selectedDateISO()) || null;
  const displayedRecords = isCurrent
    ? [...rowsById.values()]
    : selectedSnapshot?.vehicles || [];
  renderPeriodTabs();
  renderSummary(isCurrent
    ? [...confirmedRowsById.values()]
    : selectedSnapshot ? displayedRecords : null);
  renderRows(displayedRecords, isCurrent);
  renderMonthlyAverage();
  elements.viewDescription.textContent = isCurrent
    ? "Estado vivo da frota. As alterações são sincronizadas automaticamente."
    : selectedSnapshot
      ? `Captura de ${selectedDateISO()} · histórico somente para leitura.`
      : snapshotsError
        ? `Não foi possível verificar a captura de ${selectedDateISO()}.`
        : `Nenhuma captura registrada para ${selectedDateISO()}.`;
  elements.listTitle.textContent = isCurrent
    ? "Veículos indisponíveis"
    : `Veículos indisponíveis · ${selectedDateISO()}`;
  elements.listDescription.textContent = isCurrent
    ? "Qualquer informação de ocorrência identifica um veículo indisponível. Linhas vazias não entram nos totais."
    : selectedSnapshot
      ? "Esta captura é somente para leitura. Linhas vazias não entram nos totais."
      : snapshotsError
        ? "O histórico está indisponível por erro de leitura."
        : "Sem registro para este dia. Uma captura diária precisa ser criada manualmente.";
  elements.saveSnapshot.hidden = !canEdit || isCurrent;
  elements.saveSnapshot.textContent = selectedSnapshot
    ? "Substituir captura deste dia"
    : "Salvar captura deste dia";
  elements.add.hidden = !canEdit || !isCurrent;
  updateAddAvailability();
  updateSnapshotAvailability();
};

const loadSnapshotsForPeriod = () => {
  unsubscribeSnapshots?.();
  monthlySnapshots = [];
  snapshotsError = "";
  snapshotsLoading = true;
  showSnapshotStatus("Carregando capturas diárias…");
  renderView();
  unsubscribeSnapshots = subscribeToFleetSnapshots(
    period.getFullYear(),
    period.getMonth(),
    (snapshots) => {
      monthlySnapshots = snapshots;
      snapshotsError = "";
      snapshotsLoading = false;
      showSnapshotStatus("");
      renderView();
    },
    (error) => {
      snapshotsError = error.message || "erro desconhecido";
      snapshotsLoading = false;
      showSnapshotStatus(`Erro ao ler capturas diárias: ${snapshotsError}`, true);
      renderView();
    },
  );
};

const createField = (row, field, label, editable, type = "text") => {
  const input = document.createElement("input");
  input.type = type;
  input.value = row[field] || "";
  input.disabled = !editable;
  input.setAttribute("aria-label", `${label} do veículo ${sequence}`);
  if (type === "text") input.maxLength = field === "plate" ? 20 : 120;
  input.addEventListener("input", () => {
    row[field] = field === "plate" ? input.value.toUpperCase() : input.value;
    rowsById.set(row.id, row);
    pendingSaves.set(row.id, row);
    revisions.set(row.id, (revisions.get(row.id) || 0) + 1);
    writeErrorMessage = "";
    queueSave(row, field);
    updateDuplicateWarnings();
    updateSyncStatus();
  });
  return input;
};

const recordFieldChange = (row, changes) => {
  Object.assign(row, changes);
  rowsById.set(row.id, row);
  pendingSaves.set(row.id, row);
  revisions.set(row.id, (revisions.get(row.id) || 0) + 1);
  writeErrorMessage = "";
  Object.keys(changes).forEach((field) => queueSave(row, field));
  updateSyncStatus();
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

const renderRows = (records = [...rowsById.values()], editable = selectedMode === "current") => {
  elements.rows.replaceChildren();
  records.forEach((row) => {
    sequence += 1;
    const tr = document.createElement("tr");
    tr.dataset.rowId = row.id;
    const plateCell = document.createElement("td");
    plateCell.append(createField(row, "plate", "Placa", editable && canEdit));
    const duplicate = document.createElement("span");
    duplicate.className = "fleet-duplicate-warning";
    duplicate.setAttribute("aria-live", "polite");
    plateCell.append(duplicate);
    const driverCell = document.createElement("td");
    driverCell.append(createField(row, "driver", "Motorista", editable && canEdit));
    const reasonCell = document.createElement("td");
    const select = document.createElement("select");
    select.disabled = !editable || !canEdit;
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
      writeErrorMessage = "";
      queueSave(row, "reason");
      updateSyncStatus();
    });
    reasonCell.append(select);
    const occurrenceCell = document.createElement("td");
    occurrenceCell.append(createField(
      row,
      "occurrenceStartDate",
      "Início de Ocorrência",
      editable && canEdit,
      "date",
    ));
    const dateCell = document.createElement("td");
    const releaseDate = createField(
      row,
      "releaseDate",
      "Previsão de liberação",
      editable && canEdit,
      "date",
    );
    releaseDate.disabled = !editable || !canEdit || row.noReleaseDate;
    const forecastControls = document.createElement("div");
    forecastControls.className = "fleet-forecast-controls";
    forecastControls.append(releaseDate);
    const noReleaseLabel = document.createElement("label");
    noReleaseLabel.className = "fleet-no-release";
    const noReleaseCheckbox = document.createElement("input");
    noReleaseCheckbox.type = "checkbox";
    noReleaseCheckbox.checked = row.noReleaseDate;
    noReleaseCheckbox.disabled = !editable || !canEdit;
    noReleaseCheckbox.setAttribute("aria-label", `Sem Previsão do veículo ${sequence}`);
    noReleaseCheckbox.addEventListener("change", () => {
      const noReleaseDate = noReleaseCheckbox.checked;
      if (noReleaseDate) releaseDate.value = "";
      releaseDate.disabled = !editable || !canEdit || noReleaseDate;
      recordFieldChange(row, {
        noReleaseDate,
        ...(noReleaseDate ? { releaseDate: "" } : {}),
      });
    });
    const noReleaseText = document.createElement("span");
    noReleaseText.textContent = "Sem Previsão";
    noReleaseLabel.append(noReleaseCheckbox, noReleaseText);
    forecastControls.append(noReleaseLabel);
    dateCell.append(forecastControls);
    const actionCell = document.createElement("td");
    if (editable && canEdit) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "fleet-remove-button";
      remove.textContent = "Remover";
      remove.setAttribute("aria-label", `Remover veículo ${sequence}`);
      remove.addEventListener("click", () => deleteRow(row.id));
      actionCell.append(remove);
    }
    tr.append(plateCell, driverCell, reasonCell, occurrenceCell, dateCell, actionCell);
    elements.rows.append(tr);
  });
  elements.empty.textContent = editable
    ? "Nenhum veículo indisponível informado."
    : selectedSnapshot
      ? "Nenhum veículo indisponível informado nesta captura."
      : snapshotsError
        ? `Não foi possível carregar os dados de ${selectedDateISO()}.`
        : `Sem registro de disponibilidade para ${selectedDateISO()}.`;
  elements.empty.hidden = records.length > 0;
  updateAddAvailability();
  if (editable) updateDuplicateWarnings();
};

const scheduleQueuedSave = (id) => {
  saveDebouncer.schedule(id, () => {
    const payload = takeQueuedWriteChanges(queuedChanges, id);
    const revision = revisions.get(id);
    if (!Object.keys(payload).length && !retryChanges.has(id)) return;

    setStatus("Sincronizando alterações da frota…");
    const operation = enqueueSerialWriteWithRetries(
      writeQueues,
      id,
      payload,
      retryChanges,
      async (writePayload) => {
        try {
          await updateFleetVehicle(id, writePayload);
          if (revisions.get(id) === revision) pendingSaves.delete(id);
          writeErrorMessage = "";
          setStatus("Alterações salvas e sincronizadas.");
        } catch (error) {
          writeErrorMessage = `Erro ao gravar veículo: ${error.message || "falha desconhecida"}`;
          setStatus(writeErrorMessage, true);
          throw error;
        }
      },
    );
    operation.catch(() => {});
    updateSyncStatus();
    const updateStatusAndRetry = () => {
      updateSyncStatus();
      if (
        retryChanges.has(id)
        && !deletingIds.has(id)
        && !saveDebouncer.has(id)
        && !writeQueues.has(id)
      ) {
        scheduleQueuedSave(id);
      }
    };
    operation.then(updateStatusAndRetry, updateStatusAndRetry);
  }, FLEET_SAVE_DEBOUNCE_MS);
};

const queueSave = (row, field) => {
  const changes = queuedChanges.get(row.id) || {};
  changes[field] = row[field];
  queuedChanges.set(row.id, changes);
  scheduleQueuedSave(row.id);
};

const deleteRow = async (id) => {
  if (deletingIds.has(id)) return;
  deletingIds.add(id);
  updateSnapshotAvailability();
  saveDebouncer.cancel(id);
  rowsById.delete(id);
  renderRows();
  try {
    await writeQueues.get(id)?.catch(() => {});
    queuedChanges.delete(id);
    retryChanges.delete(id);
    pendingSaves.delete(id);
    revisions.delete(id);
    await removeFleetVehicle(id);
    confirmedRowsById.delete(id);
    renderView();
    writeErrorMessage = "";
    setStatus("Veículo removido.");
  } catch (error) {
    const alreadyRemoved = reconcileFleetRowAfterDeleteFailure(
      rowsById,
      confirmedRowsById,
      id,
      error,
    );
    renderView();
    if (alreadyRemoved) {
      writeErrorMessage = "";
      setStatus("Outro administrador já havia removido este veículo.");
    } else {
      writeErrorMessage = `Erro ao remover veículo: ${error.message || "falha desconhecida"}`;
      setStatus(writeErrorMessage, true);
    }
  } finally {
    deletingIds.delete(id);
    updateSnapshotAvailability();
  }
};

elements.add.addEventListener("click", async () => {
  if (!canEdit || selectedMode !== "current") return;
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
  updateSnapshotAvailability();
  try {
    const record = {
      plate: "",
      driver: "",
      reason: "",
      releaseDate: "",
      occurrenceStartDate: "",
      noReleaseDate: false,
    };
    const id = await createFleetVehicle(record);
    rowsById.set(id, { id, ...record });
    renderView();
    writeErrorMessage = "";
    setStatus("Linha adicionada.");
  } catch (error) {
    writeErrorMessage = `Erro ao gravar nova linha: ${error.message || "falha desconhecida"}`;
    setStatus(writeErrorMessage, true);
  } finally {
    addInProgress = false;
    updateAddAvailability();
    updateSnapshotAvailability();
  }
});

const changePeriod = (monthOffset) => {
  period = new Date(period.getFullYear(), period.getMonth() + monthOffset, 1);
  selectedMode = "day";
  selectedDay = 1;
  loadSnapshotsForPeriod();
};

elements.previousMonth.addEventListener("click", () => changePeriod(-1));
elements.nextMonth.addEventListener("click", () => {
  if (!elements.nextMonth.disabled) changePeriod(1);
});

elements.saveSnapshot.addEventListener("click", async () => {
  const date = selectedDateISO();
  if (!canEdit || selectedMode === "current" || date > todayISO()) {
    showSnapshotStatus("Não é possível salvar uma captura para uma data futura.", true);
    return;
  }
  if (hasPendingFleetChanges()) {
    showSnapshotStatus("Aguarde a sincronização das alterações da frota antes de salvar a captura.", true);
    updateSnapshotAvailability();
    return;
  }
  if (snapshotSaveInProgress) return;
  const replacing = monthlySnapshots.some((snapshot) => snapshot.date === date);
  const prompt = replacing
    ? `Já existe uma captura para ${date}. Deseja substituí-la pela versão confirmada atual da frota?`
    : `Salvar uma cópia completa do estado confirmado da frota para ${date}?`;
  if (!window.confirm(prompt)) return;

  snapshotSaveInProgress = true;
  updateSnapshotAvailability();
  showSnapshotStatus("Salvando captura diária…");
  try {
    await saveFleetSnapshot(date, replacing);
    showSnapshotStatus(`Captura de ${date} salva com sucesso.`);
  } catch (error) {
    showSnapshotStatus(`Erro ao salvar captura diária: ${error.message || "falha desconhecida"}`, true);
  } finally {
    snapshotSaveInProgress = false;
    updateSnapshotAvailability();
  }
});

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
  if (!isEditing) renderView();
  else renderSummary([...confirmedRowsById.values()]);
  if (writeErrorMessage) {
    setStatus(writeErrorMessage, true);
  } else {
    updateSyncStatus();
  }
}, (error) => {
  setStatus(`Erro de conexão com a frota: ${error.message || "não foi possível ler os dados"}`, true);
});

renderPeriodTabs();
loadSnapshotsForPeriod();
window.addEventListener("online", () => {
  updateSyncStatus();
});
window.addEventListener("offline", () => setStatus("Sem conexão com a internet. Alterações podem não ser gravadas.", true));
