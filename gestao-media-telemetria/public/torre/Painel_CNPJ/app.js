"use strict";

(() => {
  const INTERNAL_CNPJS = Object.freeze([
    "27.736.323/0001-02",
    "27.736.323/0002-85",
    "27.736.323/0005-28",
    "27.736.323/0004-47",
    "27.736.323/0003-66",
    "27.736.323/0006-09",
  ]);
  const INTERNAL_CNPJ_SET = new Set(INTERNAL_CNPJS);
  const STORAGE_KEY = "painel-cnpj:summary:v1";
  const UI_STORAGE_KEY = "painel-cnpj:ui:v1";
  const ALLOWED_FUELS = new Set([
    "diesel comum",
    "diesel s10",
    "diesel s10 aditivado",
  ]);
  const state = {
    clients: new Map(),
    fileName: "",
    reportPeriod: null,
    importing: false,
  };

  const elements = {
    fileInput: document.querySelector("#file-input"),
    importButton: document.querySelector("#import-button"),
    resetButton: document.querySelector("#reset-button"),
    dropZone: document.querySelector("#drop-zone"),
    clientGrid: document.querySelector("#client-grid"),
    emptyState: document.querySelector("#empty-state"),
    totalValue: document.querySelector("#total-value"),
    totalLiters: document.querySelector("#total-liters"),
    totalClients: document.querySelector("#total-clients"),
    projectionValue: document.querySelector("#projection-value"),
    projectionDaily: document.querySelector("#projection-daily"),
    projectionLiters: document.querySelector("#projection-liters"),
    clientCount: document.querySelector("#client-count"),
    reportStatus: document.querySelector("#report-status"),
    importFeedback: document.querySelector("#import-feedback"),
    importProgress: document.querySelector("#import-progress"),
    importProgressText: document.querySelector("#import-progress-text"),
    importProgressBar: document.querySelector("#import-progress-bar"),
    internalForm: document.querySelector("#internal-form"),
    internalCnpj: document.querySelector("#internal-cnpj"),
    internalLiters: document.querySelector("#internal-liters"),
    internalValue: document.querySelector("#internal-value"),
    formFeedback: document.querySelector("#form-feedback"),
  };

  const pageHasDashboard = Object.values(elements).every(Boolean);
  if (!pageHasDashboard) {
    return;
  }

  const currencyFormatter = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
  const litersFormatter = new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  });
  const integerFormatter = new Intl.NumberFormat("pt-BR");

  function normalizeText(value) {
    return String(value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLocaleLowerCase("pt-BR");
  }

  function parseBrazilianNumber(value) {
    let normalized = String(value ?? "")
      .trim()
      .replace(/[^\d,.-]/g, "");
    if (!normalized || normalized === "-" || normalized === ",") {
      return Number.NaN;
    }

    if (normalized.includes(",")) {
      normalized = normalized.replace(/\./g, "").replace(",", ".");
    }
    return Number(normalized);
  }

  function parseManualNumber(value) {
    const normalized = String(value ?? "")
      .trim()
      .replace(/\./g, "")
      .replace(",", ".");
    if (!normalized || !/^\d+(\.\d+)?$/.test(normalized)) {
      return Number.NaN;
    }
    return Number(normalized);
  }

  function formatThousandsInput(input, maxDecimals, inputEvent) {
    let cursor = input.selectionStart ?? input.value.length;
    const hasDecimalComma =
      input.value.slice(0, cursor - 1).includes(",") ||
      input.value.slice(cursor).includes(",");
    if (inputEvent?.inputType === "insertText" &&
        inputEvent.data === "." &&
        !hasDecimalComma) {
      const integerPart = input.value.slice(0, cursor - 1).replace(/\D/g, "");
      if (integerPart.length > 3) {
        const fractionPart = input.value.slice(cursor).replace(/\D/g, "").slice(0, maxDecimals);
        input.value = `${integerPart},${fractionPart}`;
        input.setSelectionRange(integerPart.length + 1, integerPart.length + 1);
      }
    } else if (inputEvent?.inputType === "insertFromPaste" && !input.value.includes(",")) {
      const decimalDotNumber = /^(\d+)\.(\d{1,3})$/.exec(input.value.trim());
      if (decimalDotNumber &&
          (decimalDotNumber[1].length > 3 || decimalDotNumber[2].length !== 3)) {
        input.value = `${decimalDotNumber[1]},${decimalDotNumber[2]}`;
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }

    cursor = input.selectionStart ?? input.value.length;
    const significantCharsBeforeCursor = input.value
      .slice(0, cursor)
      .replace(/[^\d,]/g, "").length;
    const sanitized = input.value.replace(/[^\d,]/g, "");
    const separatorIndex = sanitized.indexOf(",");
    const integerPart =
      separatorIndex < 0 ? sanitized : sanitized.slice(0, separatorIndex);
    const fractionPart =
      separatorIndex < 0
        ? ""
        : sanitized.slice(separatorIndex + 1).replace(/,/g, "").slice(0, maxDecimals);
    const groupedInteger =
      integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".") || "";
    const formatted =
      separatorIndex < 0 ? groupedInteger : `${groupedInteger},${fractionPart}`;

    input.value = formatted;
    let nextCursor = 0;
    let countedChars = 0;
    while (nextCursor < formatted.length && countedChars < significantCharsBeforeCursor) {
      if (/[\d,]/.test(formatted[nextCursor])) {
        countedChars += 1;
      }
      nextCursor += 1;
    }
    input.setSelectionRange(nextCursor, nextCursor);
  }

  function formatCurrencyInput(input) {
    const cursor = input.selectionStart ?? input.value.length;
    const digitsBeforeCursor = input.value.slice(0, cursor).replace(/\D/g, "").length;
    const digits = input.value.replace(/\D/g, "");
    if (!digits) {
      input.value = "";
      return;
    }

    const cents = digits.padStart(3, "0");
    const integerPart = cents.slice(0, -2).replace(/^0+(?=\d)/, "");
    const fractionPart = cents.slice(-2);
    const formatted = `${integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${fractionPart}`;
    input.value = formatted;

    if (digitsBeforeCursor === digits.length) {
      input.setSelectionRange(formatted.length, formatted.length);
      return;
    }

    let nextCursor = 0;
    let countedDigits = 0;
    while (nextCursor < formatted.length && countedDigits < digitsBeforeCursor) {
      if (/\d/.test(formatted[nextCursor])) {
        countedDigits += 1;
      }
      nextCursor += 1;
    }
    input.setSelectionRange(nextCursor, nextCursor);
  }

  function formatCnpj(value) {
    const text = String(value ?? "").trim();
    const digits = text.replace(/\D/g, "");
    if (digits.length !== 14) {
      return text;
    }
    return digits.replace(
      /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
      "$1.$2.$3/$4-$5",
    );
  }

  function parseDelimitedText(text) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;

    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];

      if (quoted) {
        if (character === '"' && text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else if (character === '"') {
          quoted = false;
        } else {
          field += character;
        }
      } else if (character === '"' && field.length === 0) {
        quoted = true;
      } else if (character === ";") {
        row.push(field);
        field = "";
      } else if (character === "\n" || character === "\r") {
        if (character === "\r" && text[index + 1] === "\n") {
          index += 1;
        }
        row.push(field);
        if (row.some((cell) => cell.trim() !== "")) {
          rows.push(row);
        }
        row = [];
        field = "";
      } else {
        field += character;
      }
    }

    row.push(field);
    if (row.some((cell) => cell.trim() !== "")) {
      rows.push(row);
    }
    if (quoted) {
      throw new Error("O arquivo contém um campo entre aspas que não foi fechado.");
    }
    return rows;
  }

  function getCsvHeader(rows) {
    const requiredColumns = [
      "cnpj cliente",
      "litragem",
      "combustivel",
      "valor total",
    ];
    const hgHeaderIndex = rows.findIndex((row) => {
      const columns = row.map(normalizeText);
      return columns[4] === "produto" &&
        columns[5] === "quantidade" &&
        ["valor", "valor total"].includes(columns[7]) &&
        columns[12]?.startsWith("cnpj");
    });
    if (hgHeaderIndex >= 0) {
      const headers = rows[hgHeaderIndex].map(normalizeText);
      return {
        headerIndex: hgHeaderIndex,
        cnpjIndex: 12,
        litersIndex: 5,
        fuelIndex: 4,
        valueIndex: 7,
        dateIndex: headers.findIndex((column) =>
          column === "data" || column.startsWith("data ") || column.startsWith("data/"),
        ),
        exactDieselProduct: true,
      };
    }

    const headerIndex = rows.findIndex((row) => {
      const columns = row.map(normalizeText);
      const hasDateColumn = columns.some((column) =>
        column === "data" || column.startsWith("data ") || column.startsWith("data/"),
      );
      return hasDateColumn && requiredColumns.every((column) => columns.includes(column));
    });

    if (headerIndex < 0) {
      throw new Error(
        "Não encontrei as colunas CNPJ Cliente, Litragem, Combustível, Valor Total e Data no CSV.",
      );
    }

    const headers = rows[headerIndex].map(normalizeText);
    return {
      headerIndex,
      cnpjIndex: headers.indexOf("cnpj cliente"),
      litersIndex: headers.indexOf("litragem"),
      fuelIndex: headers.indexOf("combustivel"),
      valueIndex: headers.indexOf("valor total"),
      dateIndex: headers.findIndex((column) =>
        column === "data" || column.startsWith("data ") || column.startsWith("data/"),
      ),
      exactDieselProduct: false,
    };
  }

  function parseReportDate(value) {
    const text = String(value ?? "").trim();
    const brazilianDate = text.match(
      /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?$/,
    );
    const isoDate = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
    let year;
    let month;
    let day;

    if (brazilianDate) {
      [, day, month, year] = brazilianDate;
    } else if (isoDate) {
      [, year, month, day] = isoDate;
    } else {
      return null;
    }

    const date = new Date(Number(year), Number(month) - 1, Number(day));
    if (date.getFullYear() !== Number(year) ||
        date.getMonth() !== Number(month) - 1 ||
        date.getDate() !== Number(day)) {
      return null;
    }
    return date;
  }

  function parseCsvReport(text) {
    const rows = parseDelimitedText(text.replace(/^\uFEFF/, ""));
    const header = getCsvHeader(rows);
    const clients = new Map();
    const recordedDays = new Set();
    let latestDate = null;
    let importedRows = 0;

    for (let index = header.headerIndex + 1; index < rows.length; index += 1) {
      const row = rows[index];
      const fuel = normalizeText(row[header.fuelIndex]);
      if (header.exactDieselProduct
        ? fuel !== "oleo diesel b s-10"
        : !ALLOWED_FUELS.has(fuel)) {
        continue;
      }

      const cnpj = formatCnpj(row[header.cnpjIndex]);
      const liters = parseBrazilianNumber(row[header.litersIndex]);
      const value = parseBrazilianNumber(row[header.valueIndex]);
      const date = parseReportDate(row[header.dateIndex]);
      if (!cnpj || !Number.isFinite(liters) || !Number.isFinite(value)) {
        throw new Error(
          `Há dados inválidos em uma linha de diesel do CSV (linha ${index + 1}). Confira CNPJ, litragem e valor.`,
        );
      }
      if (!date) {
        throw new Error(
          `Há uma data inválida em uma linha de diesel do CSV (linha ${index + 1}). Use o formato DD/MM/AAAA.`,
        );
      }
      if (liters < 0 || value < 0) {
        throw new Error(
          `Há uma litragem ou um valor negativo em uma linha de diesel do CSV (linha ${index + 1}).`,
        );
      }

      const client = clients.get(cnpj) ?? {
        cnpj,
        liters: 0,
        value: 0,
      };
      client.liters += liters;
      client.value += value;
      clients.set(cnpj, client);
      recordedDays.add(`${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`);
      if (!latestDate || date > latestDate) {
        latestDate = date;
      }
      importedRows += 1;
    }

    return { clients, importedRows, recordedDays, latestDate };
  }

  function createReportPeriod(reports) {
    const recordedDays = new Set(
      reports.flatMap((report) => Array.from(report.recordedDays)),
    );
    const latestDate = reports.reduce(
      (latest, report) => !latest || report.latestDate > latest ? report.latestDate : latest,
      null,
    );
    const months = new Set(Array.from(recordedDays, (day) => day.slice(0, 7)));
    if (months.size > 1) {
      throw new Error("O relatório deve conter abastecimentos de apenas um mês para calcular a projeção.");
    }
    const monthEndDay = new Date(
      latestDate.getFullYear(),
      latestDate.getMonth() + 1,
      0,
    ).getDate();
    return {
      recordedDays: recordedDays.size,
      remainingDays: monthEndDay - latestDate.getDate(),
      monthEnd: new Intl.DateTimeFormat("pt-BR").format(
        new Date(latestDate.getFullYear(), latestDate.getMonth(), monthEndDay),
      ),
    };
  }

  function combineReports(reports) {
    const clients = new Map();
    let importedRows = 0;
    reports.forEach((report) => {
      importedRows += report.importedRows;
      report.clients.forEach((client) => {
        const total = clients.get(client.cnpj) ?? {
          cnpj: client.cnpj,
          liters: 0,
          value: 0,
        };
        total.liters += client.liters;
        total.value += client.value;
        clients.set(client.cnpj, total);
      });
    });
    if (importedRows === 0) {
      throw new Error("Os arquivos não contêm o produto OLEO DIESEL B S-10.");
    }
    return {
      clients,
      importedRows,
      reportPeriod: createReportPeriod(reports),
    };
  }

  function getTotals() {
    return Array.from(state.clients.values()).reduce(
      (totals, client) => {
        totals.value += client.value;
        totals.liters += client.liters;
        return totals;
      },
      { value: 0, liters: 0 },
    );
  }

  function createMetric(label, value, valueClass = "") {
    const metric = document.createElement("div");
    metric.className = "client-metric";

    const caption = document.createElement("span");
    caption.textContent = label;
    const number = document.createElement("strong");
    number.className = valueClass;
    number.textContent = value;

    metric.append(caption, number);
    return metric;
  }

  function createClientCard(client) {
    const card = document.createElement("article");
    card.className = "client-card";

    const header = document.createElement("div");
    header.className = "client-card-header";
    const cnpj = document.createElement("strong");
    cnpj.className = "client-cnpj";
    cnpj.textContent = client.cnpj;
    header.append(cnpj);

    const metrics = document.createElement("div");
    metrics.className = "client-metrics";
    metrics.append(
      createMetric(
        "VALOR TOTAL",
        currencyFormatter.format(client.value),
        "client-value",
      ),
      createMetric("LITRAGEM TOTAL", `${litersFormatter.format(client.liters)} L`),
    );

    card.append(header, metrics);
    if (state.reportPeriod) {
      const dailyValue = client.value / state.reportPeriod.recordedDays;
      const dailyLiters = client.liters / state.reportPeriod.recordedDays;
      const projectedValue = client.value + dailyValue * state.reportPeriod.remainingDays;
      const projectedLiters = client.liters + dailyLiters * state.reportPeriod.remainingDays;
      const projection = document.createElement("div");
      projection.className = "client-projection";

      const daily = document.createElement("strong");
      daily.textContent =
        `${currencyFormatter.format(dailyValue)}/dia · ${litersFormatter.format(dailyLiters)} L/dia`;
      const monthEnd = document.createElement("span");
      monthEnd.textContent =
        `Projetando ${currencyFormatter.format(projectedValue)} e ${litersFormatter.format(projectedLiters)} L`;
      projection.append(daily, monthEnd);
      card.append(projection);
    }
    return card;
  }

  function render() {
    const totals = getTotals();
    const clients = Array.from(state.clients.values()).sort((first, second) => {
      const firstInternalIndex = INTERNAL_CNPJS.indexOf(first.cnpj);
      const secondInternalIndex = INTERNAL_CNPJS.indexOf(second.cnpj);
      if (firstInternalIndex !== -1 || secondInternalIndex !== -1) {
        if (firstInternalIndex === -1) return 1;
        if (secondInternalIndex === -1) return -1;
        return firstInternalIndex - secondInternalIndex;
      }
      return first.cnpj.localeCompare(second.cnpj, "pt-BR");
    });
    const clientCount = clients.length;

    elements.totalValue.textContent = currencyFormatter.format(totals.value);
    elements.totalLiters.textContent = `${litersFormatter.format(totals.liters)} L`;
    elements.totalClients.textContent = integerFormatter.format(clientCount);
    if (state.reportPeriod) {
      const dailyValue = totals.value / state.reportPeriod.recordedDays;
      const dailyLiters = totals.liters / state.reportPeriod.recordedDays;
      const projectedValue = totals.value + dailyValue * state.reportPeriod.remainingDays;
      const projectedLiters = totals.liters + dailyLiters * state.reportPeriod.remainingDays;
      elements.projectionValue.textContent = currencyFormatter.format(projectedValue);
      elements.projectionDaily.textContent =
        `Média em ${integerFormatter.format(state.reportPeriod.recordedDays)} dias: ${currencyFormatter.format(dailyValue)}/dia · ${litersFormatter.format(dailyLiters)} L/dia`;
      elements.projectionLiters.textContent =
        `${litersFormatter.format(projectedLiters)} L projetados até ${state.reportPeriod.monthEnd} (${integerFormatter.format(state.reportPeriod.remainingDays)} dias restantes)`;
    } else {
      elements.projectionValue.textContent = "—";
      elements.projectionDaily.textContent = "Importe um relatório com datas para calcular.";
      elements.projectionLiters.textContent = "";
    }
    elements.clientCount.textContent =
      `${integerFormatter.format(clientCount)} ${clientCount === 1 ? "cliente" : "clientes"}`;
    elements.emptyState.hidden = clientCount > 0;
    elements.resetButton.disabled = state.importing || (clientCount === 0 && !state.fileName);

    elements.clientGrid.replaceChildren(elements.emptyState);
    clients.forEach((client) => {
      elements.clientGrid.append(createClientCard(client));
    });

    const reportText = state.fileName
      ? state.fileName
      : clientCount > 0
        ? "Lançamento manual"
        : "Aguardando planilha";
    elements.reportStatus.lastChild.textContent = ` ${reportText}`;
  }

  function showImportFeedback(message, isError = false) {
    elements.importFeedback.textContent = message;
    elements.importFeedback.classList.toggle("is-error", isError);
    elements.importFeedback.hidden = false;
  }

  function showFormFeedback(message, isError = false) {
    elements.formFeedback.textContent = message;
    elements.formFeedback.classList.toggle("is-error", isError);
  }

  function savePanelState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 2,
      fileName: state.fileName,
      clients: Array.from(state.clients.values()),
      reportPeriod: state.reportPeriod,
    }));
  }

  function restorePanelState() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === null) {
      return;
    }

    const snapshot = JSON.parse(saved);
    if (![1, 2].includes(snapshot.version) || typeof snapshot.fileName !== "string" ||
        !Array.isArray(snapshot.clients)) {
      throw new Error("Os dados salvos localmente estão inválidos. Limpe os dados e importe novamente.");
    }
    const reportPeriod = snapshot.version === 2 &&
      snapshot.reportPeriod &&
      typeof snapshot.reportPeriod === "object" &&
      "reportPeriod" in snapshot.reportPeriod
      ? snapshot.reportPeriod.reportPeriod
      : snapshot.reportPeriod;
    if (snapshot.version === 2 &&
        reportPeriod !== null &&
        (!reportPeriod ||
         !Number.isInteger(reportPeriod.recordedDays) ||
         reportPeriod.recordedDays < 1 ||
         !Number.isInteger(reportPeriod.remainingDays) ||
         reportPeriod.remainingDays < 0 ||
         typeof reportPeriod.monthEnd !== "string")) {
      throw new Error("O período salvo localmente está inválido. Limpe os dados e importe novamente.");
    }

    const clients = new Map();
    snapshot.clients.forEach((client) => {
      if (!client || typeof client.cnpj !== "string" ||
          !Number.isFinite(client.liters) || !Number.isFinite(client.value)) {
        throw new Error("Os dados salvos localmente estão incompletos. Limpe os dados e importe novamente.");
      }
      clients.set(client.cnpj, {
        cnpj: client.cnpj,
        liters: client.liters,
        value: client.value,
      });
    });
    state.clients = clients;
    state.fileName = snapshot.fileName;
    state.reportPeriod = snapshot.version === 2 ? reportPeriod : null;
    if (state.fileName || clients.size > 0) {
      elements.reportStatus.querySelector(".status-dot").classList.remove("status-dot-muted");
    }
  }

  async function readFile(file) {
    const buffer = await file.arrayBuffer();
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      return new TextDecoder("windows-1252").decode(buffer);
    }
  }

  function setImporting(isImporting, progressText = "", progress = 0) {
    state.importing = isImporting;
    elements.importProgress.hidden = !isImporting;
    elements.importProgressText.textContent = progressText;
    elements.importProgressBar.style.width = `${progress}%`;
    elements.importProgressBar.setAttribute("aria-valuenow", String(progress));
    elements.dropZone.setAttribute("aria-busy", String(isImporting));
    elements.importButton.disabled = isImporting;
    elements.fileInput.disabled = isImporting;
    elements.resetButton.disabled = isImporting || (state.clients.size === 0 && !state.fileName);
  }

  function waitForPaint() {
    return new Promise((resolve) => {
      window.requestAnimationFrame(() => window.requestAnimationFrame(resolve));
    });
  }

  async function importFiles(fileList) {
    const files = Array.from(fileList ?? []);
    if (files.length === 0 || state.importing) {
      return;
    }
    elements.fileInput.value = "";
    if (files.some((file) => !file.name.toLocaleLowerCase("pt-BR").endsWith(".csv"))) {
      showImportFeedback("Formato não suportado. Selecione somente arquivos .csv.", true);
      return;
    }

    setImporting(true, `Preparando ${files.length} arquivo(s) CSV...`);
    try {
      await waitForPaint();
      const reports = [];
      for (const [index, file] of files.entries()) {
        setImporting(
          true,
          `Analisando arquivo ${index + 1} de ${files.length}: ${file.name}`,
          Math.round((index / files.length) * 100),
        );
        await waitForPaint();
        try {
          reports.push(parseCsvReport(await readFile(file)));
        } catch (error) {
          const message = error instanceof Error ? error.message : "Não foi possível ler o arquivo.";
          throw new Error(`Erro em “${file.name}”: ${message}`);
        }
      }

      const report = combineReports(reports);
      const reportName = files.length === 1 ? files[0].name : `${files.length} arquivos CSV`;
      setImporting(true, "Consolidando os totais por CNPJ...", 100);
      await waitForPaint();
      state.clients = report.clients;
      state.fileName = reportName;
      state.reportPeriod = report.reportPeriod;
      let saveError = "";
      try {
        savePanelState();
      } catch (error) {
        saveError = error instanceof Error ? error.message : "Falha ao salvar os dados neste navegador.";
      }
      elements.internalForm.reset();
      showFormFeedback("");
      elements.reportStatus.querySelector(".status-dot").classList.remove("status-dot-muted");
      showImportFeedback(saveError
        ? `Dados importados, mas não foi possível salvá-los neste navegador: ${saveError}`
        : `${integerFormatter.format(report.importedRows)} abastecimentos de OLEO DIESEL B S-10 importados de ${files.length} arquivo(s) CSV. Uma nova importação substitui os dados atuais.`,
      Boolean(saveError));
      setImporting(false);
      render();
    } catch (error) {
      setImporting(false);
      showImportFeedback(
        error instanceof Error ? error.message : "Não foi possível ler o arquivo selecionado.",
        true,
      );
    }
  }

  function handleManualEntry(event) {
    event.preventDefault();
    if (state.importing) {
      showFormFeedback("Aguarde a conclusão da importação antes de lançar valores manualmente.", true);
      return;
    }
    const cnpj = elements.internalCnpj.value;
    const liters = parseManualNumber(elements.internalLiters.value);
    const value = parseManualNumber(elements.internalValue.value);

    if (!INTERNAL_CNPJ_SET.has(cnpj)) {
      showFormFeedback("Selecione um CNPJ válido para o lançamento.", true);
      return;
    }
    if (!Number.isFinite(liters) || !Number.isFinite(value) || liters <= 0 || value <= 0) {
      showFormFeedback("Informe uma litragem e um valor válidos, maiores que zero.", true);
      return;
    }

    const client = state.clients.get(cnpj) ?? {
      cnpj,
      liters: 0,
      value: 0,
    };
    client.liters += liters;
    client.value += value;
    state.clients.set(cnpj, client);
    state.fileName = state.fileName || "";
    elements.internalForm.reset();
    try {
      savePanelState();
      showFormFeedback(
        `${litersFormatter.format(liters)} L e ${currencyFormatter.format(value)} somados ao CNPJ ${cnpj}.`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha ao salvar os dados neste navegador.";
      showFormFeedback(`Lançamento adicionado, mas não salvo localmente: ${message}`, true);
    }
    if (!elements.reportStatus.querySelector(".status-dot").classList.contains("status-dot-muted")) {
      elements.reportStatus.lastChild.textContent = ` ${state.fileName}`;
    }
    render();
  }

  function resetPanel() {
    state.clients.clear();
    state.fileName = "";
    state.reportPeriod = null;
    elements.internalForm.reset();
    let clearError = "";
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      clearError = error instanceof Error ? error.message : "Falha ao apagar os dados salvos neste navegador.";
    }
    if (clearError) {
      showImportFeedback(`Painel limpo, mas não foi possível apagar os dados salvos: ${clearError}`, true);
    } else {
      elements.importFeedback.hidden = true;
      elements.importFeedback.textContent = "";
    }
    showFormFeedback("");
    elements.reportStatus.querySelector(".status-dot").classList.add("status-dot-muted");
    render();
  }

  elements.importButton.addEventListener("click", () => elements.fileInput.click());
  elements.fileInput.addEventListener("change", (event) => {
    return importFiles(event.currentTarget.files);
  });
  elements.resetButton.addEventListener("click", resetPanel);
  elements.internalForm.addEventListener("submit", handleManualEntry);
  elements.internalLiters.addEventListener("input", (event) => {
    formatThousandsInput(elements.internalLiters, 3, event);
  });
  elements.internalValue.addEventListener("input", () => {
    formatCurrencyInput(elements.internalValue);
  });

  elements.dropZone.addEventListener("dragover", (event) => {
    event.preventDefault();
    elements.dropZone.classList.add("is-dragging");
  });
  elements.dropZone.addEventListener("dragleave", (event) => {
    if (!elements.dropZone.contains(event.relatedTarget)) {
      elements.dropZone.classList.remove("is-dragging");
    }
  });
  elements.dropZone.addEventListener("drop", (event) => {
    event.preventDefault();
    elements.dropZone.classList.remove("is-dragging");
    return importFiles(event.dataTransfer.files);
  });

  const appLayout = document.querySelector(".app-layout");
  const sidebarToggle = document.querySelector(".sidebar-toggle");
  const fuelMenu = document.querySelector("#fuel-analysis-menu");

  function readUiState() {
    try {
      return JSON.parse(localStorage.getItem(UI_STORAGE_KEY) || "{}");
    } catch (error) {
      return {};
    }
  }

  function saveUiState(patch) {
    const ui = { ...readUiState(), ...patch };
    localStorage.setItem(UI_STORAGE_KEY, JSON.stringify(ui));
  }

  const uiState = readUiState();
  if (window.PainelTheme.getStoredTheme() === null && uiState.darkMode === true) {
    window.PainelTheme.setTheme("dark");
  }
  if (uiState.menuOpen) {
    fuelMenu.open = true;
  }
  if (uiState.sidebarCollapsed) {
    appLayout.classList.add("sidebar-collapsed");
  }
  sidebarToggle.setAttribute(
    "aria-expanded",
    String(!appLayout.classList.contains("sidebar-collapsed")),
  );

  fuelMenu.addEventListener("toggle", () => {
    saveUiState({ menuOpen: fuelMenu.open });
  });

  sidebarToggle.addEventListener("click", () => {
    const isMobile = window.matchMedia("(max-width: 760px)").matches;
    const stateClass = isMobile ? "sidebar-expanded" : "sidebar-collapsed";
    appLayout.classList.toggle(stateClass);
    sidebarToggle.setAttribute(
      "aria-expanded",
      String(isMobile
        ? appLayout.classList.contains("sidebar-expanded")
        : !appLayout.classList.contains("sidebar-collapsed")),
    );
    sidebarToggle.setAttribute(
      "aria-label",
      appLayout.classList.contains(stateClass) ? "Expandir menu lateral" : "Recolher menu lateral",
    );
    saveUiState({
      sidebarCollapsed: !isMobile && appLayout.classList.contains("sidebar-collapsed"),
    });
  });

  try {
    restorePanelState();
  } catch (error) {
    showImportFeedback(
      error instanceof Error ? error.message : "Não foi possível restaurar os dados salvos neste navegador.",
      true,
    );
  }
  render();
})();
