import {
  canAddFleetRecord,
  calculateMonthlyFleetAverage,
  calculateMonthlyUnavailableReasons,
  calculateFleetSummary,
  calculateCapturedPlateReasonSummary,
  daysInFleetMonth,
  FLEET_TOTAL,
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
import { searchRegisteredPlates } from "./services/plate-registry.js";

const plateOptionsId = "registered-plate-options";
const plateOptionsPopup = document.createElement("div");
const plateOptionsList = document.createElement("ul");
const plateOptionsEmpty = document.createElement("p");
plateOptionsPopup.className = "fleet-plate-popup";
plateOptionsPopup.hidden = true;
plateOptionsList.id = plateOptionsId;
plateOptionsList.className = "fleet-plate-options";
plateOptionsList.setAttribute("role", "listbox");
plateOptionsEmpty.className = "fleet-plate-empty";
plateOptionsEmpty.setAttribute("role", "status");
plateOptionsEmpty.textContent = "Nenhuma placa cadastrada encontrada.";
plateOptionsEmpty.hidden = true;
plateOptionsPopup.append(plateOptionsList, plateOptionsEmpty);
document.body.append(plateOptionsPopup);

let activePlateInput = null;
let matchingPlates = [];
let activePlateIndex = -1;

const positionPlateOptions = () => {
  if (!activePlateInput || plateOptionsPopup.hidden) return;
  const bounds = activePlateInput.getBoundingClientRect();
  const width = Math.min(Math.max(bounds.width, 180), window.innerWidth - 16);
  const left = Math.max(8, Math.min(bounds.left, window.innerWidth - width - 8));
  const availableBelow = window.innerHeight - bounds.bottom - 8;
  const availableAbove = bounds.top - 8;
  const expectedHeight = Math.min(
    Math.max(plateOptionsList.scrollHeight + 8, plateOptionsEmpty.hidden ? 0 : 44),
    248,
  );
  const openAbove = availableBelow < expectedHeight && availableAbove > availableBelow;
  const availableSpace = openAbove ? availableAbove : availableBelow;
  const popupHeight = Math.max(40, Math.min(expectedHeight, Math.max(40, availableSpace)));
  const top = openAbove
    ? bounds.top - popupHeight - 4
    : bounds.bottom + 4;

  plateOptionsPopup.style.width = `${width}px`;
  plateOptionsPopup.style.left = `${left}px`;
  plateOptionsPopup.style.top = `${Math.max(8, Math.min(top, window.innerHeight - popupHeight - 8))}px`;
  plateOptionsPopup.style.maxHeight = `${popupHeight}px`;
  plateOptionsList.style.maxHeight = `${Math.max(0, popupHeight - 8)}px`;
};

const hidePlateOptions = () => {
  if (activePlateInput) {
    activePlateInput.setAttribute("aria-expanded", "false");
    activePlateInput.removeAttribute("aria-activedescendant");
  }
  activePlateInput = null;
  matchingPlates = [];
  activePlateIndex = -1;
  plateOptionsPopup.hidden = true;
};

const setActivePlateOption = (index) => {
  activePlateIndex = index;
  [...plateOptionsList.children].forEach((option, optionIndex) => {
    const isActive = optionIndex === activePlateIndex;
    option.setAttribute("aria-selected", String(isActive));
    if (isActive) activePlateInput.setAttribute("aria-activedescendant", option.id);
  });
  if (activePlateIndex < 0) activePlateInput.removeAttribute("aria-activedescendant");
  plateOptionsList.children[activePlateIndex]?.scrollIntoView({ block: "nearest" });
};

const selectPlateOption = (input, plate) => {
  input.value = plate;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.focus({ preventScroll: true });
  hidePlateOptions();
};

const showPlateOptions = (input) => {
  if (input.disabled) return;
  activePlateInput = input;
  input.removeAttribute("aria-activedescendant");
  matchingPlates = searchRegisteredPlates(input.value);
  activePlateIndex = -1;
  plateOptionsList.replaceChildren();
  matchingPlates.forEach((plate, index) => {
    const option = document.createElement("li");
    option.id = `${plateOptionsId}-${index}`;
    option.className = "fleet-plate-option";
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", "false");
    option.textContent = plate;
    option.addEventListener("mousedown", (event) => event.preventDefault());
    option.addEventListener("mousemove", () => setActivePlateOption(index));
    option.addEventListener("click", () => selectPlateOption(input, plate));
    plateOptionsList.append(option);
  });
  plateOptionsList.hidden = matchingPlates.length === 0;
  plateOptionsEmpty.hidden = matchingPlates.length > 0;
  plateOptionsPopup.hidden = false;
  input.setAttribute("aria-expanded", "true");
  positionPlateOptions();
};

const movePlateOption = (input, direction) => {
  if (plateOptionsPopup.hidden) showPlateOptions(input);
  if (!matchingPlates.length) return;
  const nextIndex = activePlateIndex < 0
    ? direction > 0 ? 0 : matchingPlates.length - 1
    : activePlateIndex + direction;
  setActivePlateOption((nextIndex + matchingPlates.length) % matchingPlates.length);
};

window.addEventListener("resize", positionPlateOptions);
window.addEventListener("scroll", positionPlateOptions, true);
document.addEventListener("pointerdown", (event) => {
  if (event.target !== activePlateInput && !plateOptionsPopup.contains(event.target)) {
    hidePlateOptions();
  }
});

const elements = {
  status: document.querySelector("#fleet-status"),
  rows: document.querySelector("#fleet-rows"),
  empty: document.querySelector("#fleet-empty"),
  categoryDescription: document.querySelector("#category-description"),
  liveListPanel: document.querySelector("#fleet-live-list"),
  plateSummaryPanel: document.querySelector("#fleet-plate-summary"),
  plateSummaryDescription: document.querySelector("#fleet-plate-summary-description"),
  plateSummaryHead: document.querySelector("#fleet-plate-summary-head"),
  plateSummaryRows: document.querySelector("#fleet-plate-summary-rows"),
  plateSummaryEmpty: document.querySelector("#fleet-plate-summary-empty"),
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
const canEditSnapshots = ["adm", "consultor"].includes(document.body.dataset.userRole);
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
const snapshotDrafts = new Map();
let selectedSnapshot = null;
let snapshotsError = "";
let snapshotsLoading = true;
let unsubscribeSnapshots = null;
let snapshotSaveInProgress = false;
const plateSummaryTooltip = document.createElement("div");
plateSummaryTooltip.id = "fleet-plate-summary-tooltip";
plateSummaryTooltip.className = "fleet-plate-summary-tooltip";
plateSummaryTooltip.setAttribute("role", "tooltip");
plateSummaryTooltip.hidden = true;
document.body.append(plateSummaryTooltip);
let plateSummaryTooltipTimer = null;

const hidePlateSummaryTooltip = () => {
  if (plateSummaryTooltipTimer !== null) {
    window.clearTimeout(plateSummaryTooltipTimer);
    plateSummaryTooltipTimer = null;
  }
  plateSummaryTooltip.hidden = true;
};

const scheduleHidePlateSummaryTooltip = () => {
  if (plateSummaryTooltipTimer !== null) window.clearTimeout(plateSummaryTooltipTimer);
  plateSummaryTooltipTimer = window.setTimeout(hidePlateSummaryTooltip, 160);
};

const formatCapturedDate = (date) => {
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
};

const showPlateSummaryTooltip = (button, reason, dates) => {
  if (plateSummaryTooltipTimer !== null) {
    window.clearTimeout(plateSummaryTooltipTimer);
    plateSummaryTooltipTimer = null;
  }
  plateSummaryTooltip.textContent = `Dias com ${reason}: ${dates.map(formatCapturedDate).join(", ")}`;
  plateSummaryTooltip.hidden = false;
  const buttonBounds = button.getBoundingClientRect();
  const tooltipBounds = plateSummaryTooltip.getBoundingClientRect();
  const left = Math.max(
    8,
    Math.min(
      buttonBounds.left + (buttonBounds.width - tooltipBounds.width) / 2,
      window.innerWidth - tooltipBounds.width - 8,
    ),
  );
  const above = buttonBounds.top - tooltipBounds.height - 8;
  const top = above >= 8 ? above : buttonBounds.bottom + 8;
  plateSummaryTooltip.style.left = `${left}px`;
  plateSummaryTooltip.style.top = `${Math.max(8, Math.min(top, window.innerHeight - tooltipBounds.height - 8))}px`;
};

plateSummaryTooltip.addEventListener("mouseenter", () => {
  if (plateSummaryTooltipTimer !== null) {
    window.clearTimeout(plateSummaryTooltipTimer);
    plateSummaryTooltipTimer = null;
  }
});
plateSummaryTooltip.addEventListener("mouseleave", hidePlateSummaryTooltip);
window.addEventListener("scroll", hidePlateSummaryTooltip, true);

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
    || !canEditSnapshots
    || !snapshotDrafts.has(selectedDateISO())
    || !snapshotDrafts.get(selectedDateISO()).dirty
    || snapshotSaveInProgress;
};

const showSnapshotStatus = (message, isError = false) => {
  elements.snapshotStatus.textContent = message;
  elements.snapshotStatus.dataset.state = isError ? "error" : "ready";
};

const updateAddAvailability = () => {
  const editingLiveState = selectedMode === "current";
  const canEditSelectedRecords = editingLiveState ? canEdit : canEditSnapshots;
  elements.add.disabled = !canEditSelectedRecords
    || addInProgress
    || !hasLoadedFleet
    || (!editingLiveState && selectedDateISO() > todayISO())
    || !canAddFleetRecord(editingLiveState
      ? rowsById.size
      : (snapshotDrafts.get(selectedDateISO())?.vehicles.length ?? FLEET_TOTAL));
};

const renderSummary = (records) => {
  const accumulatedReasons = selectedMode === "current"
    ? calculateMonthlyUnavailableReasons(monthlySnapshots, todayISO())
    : null;
  elements.categoryDescription.textContent = accumulatedReasons
    ? snapshotsError
      ? "Não foi possível carregar as capturas deste mês."
      : snapshotsLoading
        ? "Carregando as capturas para calcular o acumulado do mês…"
        : accumulatedReasons.snapshotCount
          ? `Acumulado nas ${accumulatedReasons.snapshotCount} capturas do mês: ${accumulatedReasons.unavailableCount} registros de indisponibilidade (veículo-dia).`
          : "Nenhuma captura registrada neste mês."
    : records
      ? `Resumo dos veículos indisponíveis de ${selectedDateISO()}.`
      : `Nenhuma captura registrada em ${selectedDateISO()}.`;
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
  (accumulatedReasons?.categories ?? summary.categories).forEach(({ reason, count, percent }) => {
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
    const categoryUnit = accumulatedReasons
      ? "registros de indisponibilidade acumulados"
      : "veículos indisponíveis";
    track.setAttribute("aria-label", `${reason}: ${count} ${categoryUnit}, ${displayPercent(percent)} do total`);
    const bar = document.createElement("span");
    bar.style.width = `${percent}%`;
    track.append(bar);
    item.append(label, track);
    elements.categoryChart.append(item);
  });
};

const renderPlateSummary = () => {
  hidePlateSummaryTooltip();
  const summary = calculateCapturedPlateReasonSummary(monthlySnapshots, todayISO());
  const reasons = [...FLEET_REASONS, "Motivo não informado"];
  const headings = ["Placa", ...reasons, "Total"];
  elements.plateSummaryHead.replaceChildren();
  headings.forEach((heading) => {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = heading;
    elements.plateSummaryHead.append(cell);
  });

  elements.plateSummaryRows.replaceChildren();
  summary.rows.forEach((row) => {
    const tableRow = document.createElement("tr");
    const plateCell = document.createElement("td");
    plateCell.textContent = row.plate;
    tableRow.append(plateCell);

    reasons.forEach((reason) => {
      const { count, dates } = row.reasons[reason];
      const cell = document.createElement("td");
      if (count) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "fleet-plate-summary-count";
        button.textContent = String(count);
        button.setAttribute(
          "aria-label",
          `${row.plate}, ${reason}: ${count} dias. ${dates.map(formatCapturedDate).join(", ")}`,
        );
        button.setAttribute("aria-describedby", plateSummaryTooltip.id);
        button.addEventListener("mouseenter", () =>
          showPlateSummaryTooltip(button, reason, dates));
        button.addEventListener("mouseleave", scheduleHidePlateSummaryTooltip);
        button.addEventListener("focus", () =>
          showPlateSummaryTooltip(button, reason, dates));
        button.addEventListener("blur", scheduleHidePlateSummaryTooltip);
        cell.append(button);
      } else {
        const countLabel = document.createElement("span");
        countLabel.className = "fleet-plate-summary-zero";
        countLabel.textContent = "0";
        cell.append(countLabel);
      }
      tableRow.append(cell);
    });

    const totalCell = document.createElement("td");
    totalCell.className = "fleet-plate-summary-total";
    totalCell.textContent = String(row.total);
    tableRow.append(totalCell);
    elements.plateSummaryRows.append(tableRow);
  });

  if (snapshotsError) {
    elements.plateSummaryDescription.textContent = "Não foi possível carregar as capturas deste mês.";
    elements.plateSummaryEmpty.textContent = "O resumo não está disponível por erro de leitura.";
  } else if (snapshotsLoading) {
    elements.plateSummaryDescription.textContent = "Carregando as capturas do mês...";
    elements.plateSummaryEmpty.textContent = "Carregando o resumo de placas...";
  } else if (!summary.snapshotCount) {
    elements.plateSummaryDescription.textContent = "Nenhuma captura registrada neste mês.";
    elements.plateSummaryEmpty.textContent = "Salve uma captura diária para gerar o resumo.";
  } else {
    elements.plateSummaryDescription.textContent = `${summary.rows.length} placas únicas em ${
      summary.snapshotCount
    } capturas de ${elements.monthLabel.textContent}. Cada contagem representa um dia em que a placa apareceu com o motivo.`;
    elements.plateSummaryEmpty.textContent = "Nenhuma placa indisponível encontrada nas capturas deste mês.";
  }
  elements.plateSummaryEmpty.hidden = summary.rows.length > 0;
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

const createSnapshotDraft = (date, snapshot) => ({
  date,
  vehicles: (snapshot?.vehicles || [...confirmedRowsById.values()])
    .map((vehicle) => ({ ...vehicle })),
  baseUpdatedAt: snapshot?.updatedAt || null,
  dirty: false,
});

const getSnapshotDraft = (date) => {
  if (!snapshotDrafts.has(date) && hasLoadedFleet && !snapshotsLoading && !snapshotsError) {
    const snapshot = monthlySnapshots.find((item) => item.date === date) || null;
    if (!snapshot && date > todayISO()) return null;
    snapshotDrafts.set(date, createSnapshotDraft(date, snapshot));
  }
  return snapshotDrafts.get(date) || null;
};

const markSnapshotDraftChanged = (draft) => {
  draft.dirty = true;
  renderSummary(draft.vehicles);
  updateSnapshotAvailability();
  updateAddAvailability();
};

const renderView = () => {
  const isCurrent = selectedMode === "current";
  selectedSnapshot = isCurrent
    ? null
    : monthlySnapshots.find((snapshot) => snapshot.date === selectedDateISO()) || null;
  const draft = isCurrent ? null : getSnapshotDraft(selectedDateISO());
  const displayedRecords = isCurrent
    ? [...rowsById.values()]
    : draft?.vehicles || [];
  renderPeriodTabs();
  elements.liveListPanel.hidden = isCurrent;
  elements.plateSummaryPanel.hidden = !isCurrent;
  if (isCurrent) renderPlateSummary();
  renderSummary(isCurrent
    ? [...confirmedRowsById.values()]
    : draft ? displayedRecords : null);
  renderRows(displayedRecords, isCurrent, isCurrent ? null : draft);
  renderMonthlyAverage();
  elements.viewDescription.textContent = isCurrent
    ? "Estado vivo da frota. As alterações são sincronizadas automaticamente."
    : selectedDateISO() > todayISO()
      ? "Datas futuras são somente visualização e não podem ser editadas ou salvas."
    : draft
      ? selectedSnapshot
        ? `Rascunho de ${selectedDateISO()} · alterações só serão gravadas ao salvar.`
        : `Rascunho de ${selectedDateISO()} iniciado com a versão confirmada atual da frota.`
      : snapshotsError
        ? `Não foi possível verificar a captura de ${selectedDateISO()}.`
        : "Carregando os dados confirmados para iniciar o rascunho.";
  elements.listTitle.textContent = isCurrent
    ? "Veículos indisponíveis"
    : `Veículos indisponíveis · ${selectedDateISO()}`;
  elements.listDescription.textContent = isCurrent
    ? "Qualquer informação de ocorrência identifica um veículo indisponível. Linhas vazias não entram nos totais."
    : selectedDateISO() > todayISO() && !selectedSnapshot
      ? "Não é possível iniciar ou salvar rascunhos em datas futuras."
    : draft
      ? "Edite este dia independentemente do estado Atual; use Salvar para confirmar. Linhas vazias não entram nos totais."
      : snapshotsError
        ? "O histórico está indisponível por erro de leitura."
        : "Aguardando a leitura do histórico.";
  elements.saveSnapshot.hidden = !canEditSnapshots || isCurrent;
  elements.saveSnapshot.textContent = selectedSnapshot
    ? "Salvar alterações deste dia"
    : "Salvar captura deste dia";
  elements.add.hidden = isCurrent ? !canEdit : !canEditSnapshots;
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
      [...snapshotDrafts.entries()].forEach(([date, draft]) => {
        if (!draft.dirty) snapshotDrafts.delete(date);
      });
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

const createField = (row, field, label, editable, type = "text", draft = null) => {
  const input = document.createElement("input");
  input.type = type;
  input.value = row[field] || "";
  input.disabled = !editable;
  input.setAttribute("aria-label", `${label} do veículo ${sequence}`);
  if (field === "plate") {
    input.type = "search";
    input.classList.add("fleet-plate-filter");
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", plateOptionsId);
    input.setAttribute("aria-expanded", "false");
    input.autocomplete = "off";
    input.placeholder = "Buscar placa...";
    input.spellcheck = false;
    input.addEventListener("focus", () => showPlateOptions(input));
    input.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        movePlateOption(input, event.key === "ArrowDown" ? 1 : -1);
      } else if (event.key === "Enter" && activePlateIndex >= 0) {
        event.preventDefault();
        selectPlateOption(input, matchingPlates[activePlateIndex]);
      } else if (event.key === "Escape") {
        hidePlateOptions();
      }
    });
    input.addEventListener("blur", () => {
      window.setTimeout(() => {
        if (document.activeElement !== input && !plateOptionsPopup.contains(document.activeElement)) {
          hidePlateOptions();
        }
      }, 120);
    });
  }
  if (type === "text") input.maxLength = field === "plate" ? 20 : 120;
  input.addEventListener("input", () => {
    if (field === "plate") showPlateOptions(input);
    row[field] = field === "plate" ? input.value.toUpperCase() : input.value;
    if (draft) {
      markSnapshotDraftChanged(draft);
      return;
    }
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

const recordFieldChange = (row, changes, draft = null) => {
  Object.assign(row, changes);
  if (draft) {
    markSnapshotDraftChanged(draft);
    return;
  }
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

const renderRows = (
  records = [...rowsById.values()],
  editable = selectedMode === "current",
  draft = null,
) => {
  const canEditRows = editable
    ? canEdit
    : Boolean(draft) && canEditSnapshots && draft.date <= todayISO();
  hidePlateOptions();
  elements.rows.replaceChildren();
  records.forEach((row) => {
    sequence += 1;
    const tr = document.createElement("tr");
    tr.dataset.rowId = row.id;
    const plateCell = document.createElement("td");
    plateCell.append(createField(row, "plate", "Placa", canEditRows, "text", draft));
    const duplicate = document.createElement("span");
    duplicate.className = "fleet-duplicate-warning";
    duplicate.setAttribute("aria-live", "polite");
    plateCell.append(duplicate);
    const driverCell = document.createElement("td");
    driverCell.append(createField(row, "driver", "Motorista", canEditRows, "text", draft));
    const reasonCell = document.createElement("td");
    const select = document.createElement("select");
    select.disabled = !canEditRows;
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
      if (draft) {
        recordFieldChange(row, { reason: select.value }, draft);
        return;
      }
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
      canEditRows,
      "date",
      draft,
    ));
    const dateCell = document.createElement("td");
    const releaseDate = createField(
      row,
      "releaseDate",
      "Previsão de liberação",
      canEditRows,
      "date",
      draft,
    );
    releaseDate.disabled = !canEditRows || row.noReleaseDate;
    const forecastControls = document.createElement("div");
    forecastControls.className = "fleet-forecast-controls";
    forecastControls.append(releaseDate);
    const noReleaseLabel = document.createElement("label");
    noReleaseLabel.className = "fleet-no-release";
    const noReleaseCheckbox = document.createElement("input");
    noReleaseCheckbox.type = "checkbox";
    noReleaseCheckbox.checked = row.noReleaseDate;
    noReleaseCheckbox.disabled = !canEditRows;
    noReleaseCheckbox.setAttribute("aria-label", `Sem Previsão do veículo ${sequence}`);
    noReleaseCheckbox.addEventListener("change", () => {
      const noReleaseDate = noReleaseCheckbox.checked;
      if (noReleaseDate) releaseDate.value = "";
      releaseDate.disabled = !canEditRows || noReleaseDate;
      recordFieldChange(row, {
        noReleaseDate,
        ...(noReleaseDate ? { releaseDate: "" } : {}),
      }, draft);
    });
    const noReleaseText = document.createElement("span");
    noReleaseText.textContent = "Sem Previsão";
    noReleaseLabel.append(noReleaseCheckbox, noReleaseText);
    forecastControls.append(noReleaseLabel);
    dateCell.append(forecastControls);
    const actionCell = document.createElement("td");
    if (canEditRows) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "fleet-remove-button";
      remove.textContent = "Remover";
      remove.setAttribute("aria-label", `Remover veículo ${sequence}`);
      remove.addEventListener("click", () => draft
        ? deleteSnapshotDraftRow(draft, row.id)
        : deleteRow(row.id));
      actionCell.append(remove);
    }
    tr.append(plateCell, driverCell, reasonCell, occurrenceCell, dateCell, actionCell);
    elements.rows.append(tr);
  });
  elements.empty.textContent = canEditRows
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

const deleteSnapshotDraftRow = (draft, id) => {
  draft.vehicles = draft.vehicles.filter((vehicle) => vehicle.id !== id);
  markSnapshotDraftChanged(draft);
  renderView();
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
  if (selectedMode !== "current") {
    if (!canEditSnapshots) return;
    const draft = getSnapshotDraft(selectedDateISO());
    if (!draft || !canAddFleetRecord(draft.vehicles.length)) {
      setStatus("Limite de 91 registros da frota atingido.", true);
      updateAddAvailability();
      return;
    }
    draft.vehicles.push({
      id: crypto.randomUUID(),
      plate: "",
      driver: "",
      reason: "",
      releaseDate: "",
      occurrenceStartDate: "",
      noReleaseDate: false,
    });
    markSnapshotDraftChanged(draft);
    renderView();
    showSnapshotStatus("Linha adicionada ao rascunho. Salve o dia para confirmar.");
    return;
  }
  if (!canEdit) return;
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
  const draft = snapshotDrafts.get(date);
  if (!canEditSnapshots || selectedMode === "current" || date > todayISO()) {
    showSnapshotStatus("Não é possível salvar este dia; datas futuras são bloqueadas.", true);
    return;
  }
  if (!draft || !draft.dirty) {
    showSnapshotStatus("Não há alterações neste rascunho para salvar.");
    return;
  }
  if (snapshotSaveInProgress) return;
  snapshotSaveInProgress = true;
  updateSnapshotAvailability();
  showSnapshotStatus(`Salvando alterações de ${date}…`);
  try {
    const savedSnapshot = await saveFleetSnapshot(
      date,
      draft.vehicles,
      draft.baseUpdatedAt,
    );
    monthlySnapshots = [
      ...monthlySnapshots.filter((snapshot) => snapshot.date !== date),
      savedSnapshot,
    ].sort((left, right) => left.date.localeCompare(right.date));
    snapshotDrafts.delete(date);
    showSnapshotStatus(`Alterações de ${date} salvas por você.`);
    renderView();
  } catch (error) {
    const message = error.code === "fleet/snapshot-conflict"
      ? error.message
      : `Erro ao salvar alterações do dia: ${error.message || "falha desconhecida"}`;
    showSnapshotStatus(message, true);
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
