import { findInvoiceCombinations } from "./services/invoice-matching.js";
import { extractInvoicesFromPages, parseBrazilianCurrency } from "./services/invoice-total.js";
import { readPdfPages } from "./services/pdf-service.js";

const elements = {
  fileInput: document.querySelector("#invoice-files"),
  selectButton: document.querySelector("#select-invoices"),
  dropzone: document.querySelector("#invoice-dropzone"),
  list: document.querySelector("#invoice-list"),
  empty: document.querySelector("#invoice-empty"),
  clearButton: document.querySelector("#clear-invoices"),
  processingStatus: document.querySelector("#processing-status"),
  notesTotal: document.querySelector("#notes-total"),
  notesTotalLabel: document.querySelector("#notes-total-label"),
  notesCount: document.querySelector("#notes-count"),
  billList: document.querySelector("#boleto-list"),
  addBillButton: document.querySelector("#add-boleto"),
  billsTotal: document.querySelector("#bills-total"),
  billsTotalLabel: document.querySelector("#bills-total-label"),
  billsCount: document.querySelector("#bills-count"),
  differenceTotal: document.querySelector("#difference-total"),
  differenceLabel: document.querySelector("#difference-label"),
  result: document.querySelector("#reconciliation-result"),
};

const currencyFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const amountFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const state = {
  invoices: [],
  nextInvoiceId: 1,
  nextInvoiceNumber: 1,
  bills: [],
  nextBillId: 1,
  nextBillNumber: 1,
};

const formatCents = (cents) => currencyFormatter.format(cents / 100);

const createElement = (tagName, className, text) => {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

const createBill = () => ({
  id: state.nextBillId++,
  number: state.nextBillNumber++,
  amountInput: "",
  amountCents: null,
  matches: null,
  selectedCombinationKey: null,
});

const combinationKey = (combination) => combination
  .map((invoice) => invoice.id)
  .sort((left, right) => left - right)
  .join(",");

const getSelectedCombination = (bill) => bill.matches?.combinations.find(
  (combination) => combinationKey(combination) === bill.selectedCombinationKey,
) ?? null;

const recomputeMatches = () => {
  const invoicesComplete = state.invoices.length > 0
    && state.invoices.every((invoice) => Number.isSafeInteger(invoice.amountCents));
  const invoices = invoicesComplete
    ? state.invoices.map((invoice, index) => ({
      ...invoice,
      label: invoice.documentNumber ? `NF ${invoice.documentNumber}` : `NF ${index + 1}`,
    }))
    : [];

  for (const bill of state.bills) {
    if (!invoicesComplete || !Number.isSafeInteger(bill.amountCents)) {
      bill.matches = null;
      bill.selectedCombinationKey = null;
      continue;
    }

    const previousSelection = bill.selectedCombinationKey;
    bill.matches = findInvoiceCombinations(invoices, bill.amountCents);
    const selectionStillExists = bill.matches.combinations.some(
      (combination) => combinationKey(combination) === previousSelection,
    );

    if (selectionStillExists) {
      bill.selectedCombinationKey = previousSelection;
    } else if (bill.matches.combinations.length === 1 && !bill.matches.truncated) {
      bill.selectedCombinationKey = combinationKey(bill.matches.combinations[0]);
    } else {
      bill.selectedCombinationKey = null;
    }
  }
};

const statusDetails = (invoice) => {
  if (invoice.status === "reading") return { label: "Lendo PDF", className: "is-pending" };
  if (invoice.status === "success") return { label: "Valor extraído", className: "is-success" };
  if (invoice.status === "manual") return { label: "Valor informado", className: "is-success" };
  if (invoice.status === "error") return { label: "Não foi possível ler", className: "is-error" };
  return { label: "Revisão necessária", className: "is-pending" };
};

const renderInvoice = (invoice, index) => {
  const row = createElement("article", "invoice-row");
  const fileInfo = createElement("div", "invoice-file-info");
  const invoiceLabel = invoice.documentNumber
    ? `NF ${invoice.documentNumber}`
    : `NF ${index + 1}`;
  fileInfo.append(
    createElement("strong", "", `${invoiceLabel} · ${invoice.name}${invoice.pageNumber ? ` · pág. ${invoice.pageNumber}` : ""}`),
    createElement("small", "", invoice.message),
  );
  const amountLabel = createElement("label", "invoice-amount-field", "Valor total da nota");
  const amountInput = createElement("input", "", "");
  amountInput.type = "text";
  amountInput.inputMode = "decimal";
  amountInput.placeholder = "Informe o valor (ex.: 1.234,56)";
  amountInput.autocomplete = "off";
  amountInput.value = invoice.amountInput;
  amountInput.disabled = invoice.status === "reading";
  amountInput.setAttribute("aria-label", `Valor total da nota: ${invoice.name}`);
  amountInput.addEventListener("input", () => {
    invoice.amountInput = amountInput.value;
    invoice.amountCents = parseBrazilianCurrency(amountInput.value);
    if (invoice.amountCents === null) {
      invoice.status = "review";
      invoice.message = amountInput.value.trim()
        ? "Formato inválido. Use o padrão brasileiro, por exemplo 1.234,56."
        : "Informe o valor total da nota para incluí-la na soma.";
    } else {
      invoice.status = "manual";
      invoice.message = "Valor informado ou corrigido manualmente.";
    }
    const status = row.querySelector(".invoice-status");
    const statusMessage = row.querySelector(".invoice-status-message");
    const details = statusDetails(invoice);
    status.className = `invoice-status ${details.className}`;
    status.textContent = details.label;
    statusMessage.textContent = invoice.message;
    recomputeMatches();
    renderBillMatches();
    renderSummary();
  });
  amountLabel.append(amountInput);
  const statusArea = createElement("div", "invoice-row-actions");
  const details = statusDetails(invoice);
  statusArea.append(createElement("span", `invoice-status ${details.className}`, details.label));
  const removeButton = createElement("button", "invoice-button invoice-button-remove");
  removeButton.type = "button";
  removeButton.textContent = "Remover";
  removeButton.setAttribute("aria-label", `Remover ${invoice.name}`);
  removeButton.addEventListener("click", () => {
    state.invoices = state.invoices.filter((candidate) => candidate.id !== invoice.id);
    render();
  });
  statusArea.append(removeButton);
  row.append(fileInfo, amountLabel, statusArea);
  fileInfo.querySelector("small").className = "invoice-status-message";
  return row;
};

const renderInvoices = () => {
  elements.list.replaceChildren(...state.invoices.map(renderInvoice));
  elements.empty.hidden = state.invoices.length > 0;
  elements.clearButton.disabled = state.invoices.length === 0;
};

const getConflictingAssignments = () => {
  const assignments = new Map();
  for (const bill of state.bills) {
    const selected = getSelectedCombination(bill);
    if (!selected) continue;
    for (const invoice of selected) {
      const billNumbers = assignments.get(invoice.id) ?? [];
      billNumbers.push(bill.number);
      assignments.set(invoice.id, billNumbers);
    }
  }
  return new Map(
    [...assignments].filter(([, billNumbers]) => billNumbers.length > 1),
  );
};

const renderBill = (bill) => {
  const row = createElement("article", "invoice-bill-row");
  row.dataset.billId = String(bill.id);

  const header = createElement("div", "invoice-bill-header");
  const amountField = createElement("label", "invoice-amount-field");
  amountField.append(createElement("span", "", `Valor do boleto ${bill.number}`));
  const currencyInput = createElement("div", "invoice-currency-input");
  currencyInput.append(createElement("span", "", "R$"));
  const input = createElement("input", "invoice-bill-input");
  input.type = "text";
  input.inputMode = "decimal";
  input.placeholder = "0,00";
  input.autocomplete = "off";
  input.value = bill.amountInput;
  input.setAttribute("aria-label", `Valor do boleto ${bill.number}`);
  currencyInput.append(input);
  amountField.append(currencyInput);

  const removeButton = createElement("button", "invoice-button invoice-button-remove", "Remover boleto");
  removeButton.type = "button";
  removeButton.setAttribute("aria-label", `Remover boleto ${bill.number}`);
  removeButton.addEventListener("click", () => {
    state.bills = state.bills.filter((candidate) => candidate.id !== bill.id);
    render();
  });
  header.append(amountField, removeButton);

  const help = createElement("small", "invoice-bill-help", "Informe o valor que será pago.");
  const matches = createElement("div", "invoice-bill-matches");
  matches.dataset.billMatches = String(bill.id);
  row.append(header, help, matches);

  input.addEventListener("input", () => {
    bill.amountInput = input.value;
    bill.amountCents = parseBrazilianCurrency(input.value);
    bill.selectedCombinationKey = null;
    input.setAttribute("aria-invalid", String(input.value.trim() !== "" && bill.amountCents === null));
    help.textContent = input.value.trim() !== "" && bill.amountCents === null
      ? "Valor inválido. Use o formato brasileiro, por exemplo 1.234,56."
      : "Informe o valor que será pago.";
    recomputeMatches();
    renderBillMatches();
    renderSummary();
  });

  return row;
};

const renderBills = () => {
  elements.billList.replaceChildren(...state.bills.map(renderBill));
  if (state.bills.length === 0) {
    elements.billList.append(createElement("p", "invoice-empty-bills", "Nenhum boleto adicionado."));
  }
  renderBillMatches();
};

const renderBillMatches = () => {
  const conflicts = getConflictingAssignments();

  for (const bill of state.bills) {
    const container = elements.billList.querySelector(`[data-bill-matches="${bill.id}"]`);
    if (!container) continue;
    container.replaceChildren();

    const incompleteInvoices = state.invoices.some(
      (invoice) => !Number.isSafeInteger(invoice.amountCents),
    );
    if (state.invoices.length === 0) {
      container.append(createElement("p", "invoice-match-message", "Importe notas para encontrar os valores correspondentes."));
      continue;
    }
    if (incompleteInvoices) {
      container.append(createElement("p", "invoice-match-message is-pending", "Informe um valor válido para cada nota antes de buscar combinações."));
      continue;
    }
    if (!Number.isSafeInteger(bill.amountCents)) {
      container.append(createElement("p", "invoice-match-message", "Informe um valor válido para sugerir as notas correspondentes."));
      continue;
    }
    if (!bill.matches || bill.matches.combinations.length === 0) {
      container.append(createElement("p", "invoice-match-message is-error", "Nenhuma combinação exata das notas corresponde a este boleto."));
      continue;
    }

    if (bill.matches.combinations.length > 1 || bill.matches.truncated) {
      const selectionLabel = createElement("label", "invoice-combination-field", "Escolha as notas deste boleto");
      const select = createElement("select", "invoice-combination-select");
      select.setAttribute("aria-label", `Notas correspondentes ao boleto ${bill.number}`);
      const placeholder = createElement("option", "", "Selecione uma combinação");
      placeholder.value = "";
      select.append(placeholder);

      for (const combination of bill.matches.combinations) {
        const option = createElement(
          "option",
          "",
          `${combination.map((invoice) => invoice.label).join(" + ")} — ${formatCents(
            combination.reduce((sum, invoice) => sum + invoice.amountCents, 0),
          )}`,
        );
        option.value = combinationKey(combination);
        option.selected = option.value === bill.selectedCombinationKey;
        select.append(option);
      }

      select.addEventListener("change", () => {
        bill.selectedCombinationKey = select.value || null;
        renderBillMatches();
        renderSummary();
      });
      selectionLabel.append(select);
      container.append(selectionLabel);
      if (bill.matches.truncated) {
        container.append(createElement(
          "p",
          "invoice-match-message is-pending",
          "Há mais combinações possíveis do que as exibidas. Confira a seleção antes de prosseguir.",
        ));
      } else if (bill.matches.combinations.length > 1) {
        container.append(createElement(
          "p",
          "invoice-match-message is-pending",
          "Mais de um grupo soma este valor. Escolha manualmente a combinação correta.",
        ));
      }
    }

    const selected = getSelectedCombination(bill);
    if (selected) {
      const description = selected
        .map((invoice) => `${invoice.label} (${formatCents(invoice.amountCents)})`)
        .join(" + ");
      container.append(createElement(
        "p",
        "invoice-match-selection",
        `${description} = ${formatCents(bill.amountCents)}`,
      ));

      const conflictingInvoices = selected.filter((invoice) => conflicts.has(invoice.id));
      if (conflictingInvoices.length > 0) {
        const details = conflictingInvoices.map((invoice) => {
          const billNumbers = conflicts.get(invoice.id).map((number) => `boleto ${number}`).join(" e ");
          return `${invoice.label} também foi selecionada em ${billNumbers}`;
        });
        container.append(createElement("p", "invoice-match-message is-error", `${details.join("; ")}. Ajuste as combinações.`));
      }
    }
  }
};

const renderSummary = () => {
  const completeInvoices = state.invoices.filter((invoice) => Number.isSafeInteger(invoice.amountCents));
  const completeBills = state.bills.filter((bill) => Number.isSafeInteger(bill.amountCents));
  const totalNotesCents = completeInvoices.reduce((sum, invoice) => sum + invoice.amountCents, 0);
  const totalBillsCents = completeBills.reduce((sum, bill) => sum + bill.amountCents, 0);
  const pendingInvoices = state.invoices.length - completeInvoices.length;
  const pendingBills = state.bills.length - completeBills.length;
  const difference = totalNotesCents - totalBillsCents;
  const conflicts = getConflictingAssignments();

  elements.notesTotalLabel.textContent = pendingInvoices > 0
    ? "SOMA PARCIAL DAS NOTAS"
    : "VALOR TOTAL DAS NOTAS";
  elements.notesTotal.textContent = formatCents(totalNotesCents);
  elements.notesCount.textContent = `${completeInvoices.length} de ${state.invoices.length} notas com valor identificado`;
  elements.billsTotalLabel.textContent = pendingBills > 0
    ? "SOMA PARCIAL DOS BOLETOS"
    : "VALOR TOTAL DOS BOLETOS";
  elements.billsTotal.textContent = formatCents(totalBillsCents);
  elements.billsCount.textContent = `${completeBills.length} de ${state.bills.length} boletos informados`;
  elements.differenceTotal.textContent = formatCents(difference);
  const differencePrefix = pendingInvoices > 0 || pendingBills > 0
    ? "DIFERENÇA PARCIAL"
    : "DIFERENÇA";
  elements.differenceLabel.textContent = difference > 0
    ? `${differencePrefix} (NOTAS − BOLETOS)`
    : difference < 0
      ? `${differencePrefix} (BOLETOS − NOTAS)`
      : `${differencePrefix} (NOTAS − BOLETOS)`;
  elements.result.className = "invoice-result-message";

  if (state.invoices.length === 0) {
    elements.result.textContent = "Importe uma ou mais notas para iniciar a conferência.";
  } else if (pendingInvoices > 0) {
    elements.result.classList.add("is-pending");
    elements.result.textContent = `Há ${pendingInvoices} nota(s) sem valor válido. Revise ou informe o valor de cada uma.`;
  } else if (state.bills.length === 0) {
    elements.result.classList.add("is-pending");
    elements.result.textContent = "Adicione ao menos um boleto para comparar com o total das notas.";
  } else if (pendingBills > 0) {
    elements.result.classList.add("is-pending");
    elements.result.textContent = `Informe um valor válido para ${pendingBills} boleto(s) antes de concluir a conferência.`;
  } else if (difference !== 0) {
    elements.result.classList.add("is-error");
    elements.result.textContent = difference > 0
      ? `Divergência de ${formatCents(difference)}: o total das notas é maior que o total dos boletos.`
      : `Divergência de ${formatCents(Math.abs(difference))}: o total dos boletos é maior que o total das notas.`;
  } else if (conflicts.size > 0) {
    elements.result.classList.add("is-error");
    elements.result.textContent = "Os totais conferem, mas há notas atribuídas a mais de um boleto. Corrija os grupos antes de concluir.";
  } else {
    const unmatched = state.bills.filter(
      (bill) => !bill.matches || bill.matches.combinations.length === 0,
    );
    const unresolved = state.bills.filter(
      (bill) => bill.matches?.combinations.length > 0 && !bill.selectedCombinationKey,
    );
    if (unmatched.length > 0) {
      elements.result.classList.add("is-error");
      elements.result.textContent = "Os totais conferem, mas não foi encontrada uma combinação exata para cada boleto. Confira os valores das notas e boletos.";
    } else if (unresolved.length > 0) {
      elements.result.classList.add("is-pending");
      elements.result.textContent = "Os totais conferem. Escolha a combinação correta para cada boleto que tenha mais de uma sugestão.";
    } else {
      elements.result.classList.add("is-success");
      elements.result.textContent = `Conferência concluída: ${formatCents(totalNotesCents)} em notas e boletos, com as notas direcionadas sem conflitos.`;
    }
  }
};

const render = () => {
  recomputeMatches();
  renderInvoices();
  renderBills();
  renderSummary();
};

const processInvoice = async (invoice, file) => {
  try {
    const pages = await readPdfPages(file);
    const hasSelectableText = pages.some((items) => items.some((item) => item.str?.trim()));
    if (!hasSelectableText) {
      throw new Error("Este PDF não contém texto selecionável. Informe manualmente o valor total da nota.");
    }

    const extractedInvoices = extractInvoicesFromPages(pages);
    const replacements = extractedInvoices.map((extraction) => {
      const extracted = {
        id: state.nextInvoiceId++,
        number: state.nextInvoiceNumber++,
        name: file.name,
        pageNumber: extraction.pageNumber,
        documentNumber: extraction.number,
        series: extraction.series,
        issueDate: extraction.issueDate,
        status: "reading",
        message: "",
        amountInput: "",
        amountCents: null,
      };

      if (extraction.amountCents !== null) {
        extracted.amountCents = extraction.amountCents;
        extracted.amountInput = amountFormatter.format(extraction.amountCents / 100);
        extracted.status = "success";
        extracted.message = "Valor extraído. Confira se corresponde ao campo de total da nota.";
      } else {
        extracted.status = "review";
        extracted.message = extraction.candidateAmounts.length
          ? "Foram encontrados valores diferentes perto do total. Confira a nota e informe o valor correto."
          : "Campo “Valor Total da Nota” não localizado. Informe o total manualmente.";
      }
      return extracted;
    });

    const placeholderIndex = state.invoices.findIndex((candidate) => candidate.id === invoice.id);
    if (placeholderIndex >= 0) {
      state.invoices.splice(placeholderIndex, 1, ...replacements);
    }
  } catch (error) {
    invoice.status = "error";
    invoice.message = error instanceof Error
      ? error.message
      : "Ocorreu um erro inesperado ao ler este PDF.";
  }
};

const addFiles = async (files) => {
  const selectedFiles = Array.from(files);
  if (!selectedFiles.length) return;
  const newInvoices = selectedFiles.map((file) => {
    const invoice = {
      id: state.nextInvoiceId++,
      number: state.nextInvoiceNumber++,
      name: file.name,
      status: "reading",
      message: "",
      amountInput: "",
      amountCents: null,
    };
    if (!file.name.toLocaleLowerCase("pt-BR").endsWith(".pdf")) {
      invoice.status = "error";
      invoice.message = "Formato não suportado. Selecione um arquivo PDF.";
    }
    state.invoices.push(invoice);
    return { invoice, file };
  });

  render();
  for (const [index, { invoice, file }] of newInvoices.entries()) {
    if (invoice.status !== "reading") continue;
    elements.processingStatus.textContent = `Lendo nota ${index + 1} de ${newInvoices.length}: ${invoice.name}`;
    await processInvoice(invoice, file);
    render();
  }
  elements.processingStatus.textContent = `Processamento concluído. ${newInvoices.length} arquivo(s) adicionado(s).`;
};

state.bills.push(createBill());

elements.selectButton.addEventListener("click", () => elements.fileInput.click());
elements.fileInput.addEventListener("change", (event) => {
  addFiles(event.currentTarget.files);
  event.currentTarget.value = "";
});
elements.dropzone.addEventListener("click", (event) => {
  if (event.target.closest("button")) return;
  elements.fileInput.click();
});
elements.dropzone.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    elements.fileInput.click();
  }
});
elements.dropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  elements.dropzone.classList.add("is-dragging");
});
elements.dropzone.addEventListener("dragleave", (event) => {
  if (!elements.dropzone.contains(event.relatedTarget)) {
    elements.dropzone.classList.remove("is-dragging");
  }
});
elements.dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  elements.dropzone.classList.remove("is-dragging");
  addFiles(event.dataTransfer.files);
});
elements.addBillButton.addEventListener("click", () => {
  state.bills.push(createBill());
  render();
});
elements.clearButton.addEventListener("click", () => {
  state.invoices = [];
  elements.processingStatus.textContent = "";
  render();
});

render();
