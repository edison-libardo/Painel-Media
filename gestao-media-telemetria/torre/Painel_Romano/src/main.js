import { createWorker } from "tesseract.js";
import workerScript from "tesseract.js/dist/worker.min.js?raw";
import coreScript from "tesseract.js-core/tesseract-core-lstm.wasm.js?raw";
import portugueseModel from "@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz?url";
import { extractRows, formatMessage } from "./parser.js";
import {
  DEFAULT_LOCATION_LINKS,
  findLocationLink,
  loadLocationLinks,
  normalizeLocationName,
  saveCustomLocationLinks,
} from "./location-links.js";
import { getHostWrapperRedirect } from "./host-navigation.js";
import "./style.css";

const hostWrapperRedirect = getHostWrapperRedirect({
  pathname: window.location.pathname,
  isTopLevel: window.top === window.self,
  protocol: window.location.protocol,
});
if (hostWrapperRedirect) {
  document.documentElement.hidden = true;
  window.location.replace(hostWrapperRedirect);
}

const fields = [
  ["driver", "Motorista"],
  ["origin", "Origem"],
  ["client", "Cliente"],
  ["destination", "Destino"],
  ["pickup", "Coleta"],
  ["schedule", "Entrega"],
  ["freight", "Valor FF"],
];

const app = document.querySelector("#app");
app.innerHTML = `
  <main class="shell">
    <header class="masthead">
      <div class="brand-mark" aria-hidden="true">SPQR</div>
      <div>
        <p class="eyebrow">LIBARDO TRANSPORTES · CENTRAL DE OPERAÇÕES</p>
        <h1>Gerador de Mensagem</h1>
        <p class="subtitle">Da programação ao compartilhamento, sem perder tempo.</p>
      </div>
      <span class="laurel" aria-hidden="true">✦</span>
    </header>

    <nav class="tabs" aria-label="Abas do painel">
      <button class="tab active" type="button" data-tab="programacao" aria-selected="true">Programação</button>
      <button class="tab" type="button" data-tab="cadastro-links" aria-selected="false">Cadastro de link</button>
    </nav>

    <section class="tab-panel active" id="panel-programacao" data-panel="programacao">
    <section class="workspace" aria-labelledby="input-title">
      <div class="section-heading">
        <span class="step">I</span>
        <div>
          <h2 id="input-title">Traga sua programação</h2>
          <p>Envie uma imagem, cole um print ou informe uma tabela.</p>
        </div>
      </div>

      <label class="dropzone" id="dropzone" for="image-input">
        <span class="upload-icon" aria-hidden="true">⇧</span>
        <strong>Arraste a imagem para cá</strong>
        <span>ou clique para escolher · JPG, PNG ou WEBP</span>
        <input id="image-input" type="file" accept="image/*" />
      </label>
      <div class="image-preview" id="image-preview" hidden>
        <img id="preview-image" alt="Imagem selecionada para leitura" />
        <span id="image-name"></span>
        <button class="text-button" id="remove-image" type="button">Remover imagem</button>
      </div>

      <div class="or-divider"><span>OU COLE UMA TABELA</span></div>
      <label class="sr-only" for="manual-text">Texto da tabela</label>
      <textarea id="manual-text" rows="4" placeholder="Cole uma tabela com os cabeçalhos Motorista, Origem, Cliente, Destino, Entrega e Valor FF."></textarea>
      <div class="input-actions">
        <p class="hint">A coleta vem da primeira linha de referência (ex.: SEXTA-FEIRA 04/12). O frete vem exclusivamente da coluna Valor FF.</p>
        <button class="button button-outline" id="read-text" type="button">Ler tabela colada</button>
      </div>
      <div class="status" id="status" role="status" aria-live="polite"></div>
      <div class="progress-track" id="progress-track" hidden>
        <div class="progress-bar" id="progress-bar"></div>
      </div>
    </section>

    <section class="results" aria-labelledby="results-title">
      <div class="results-heading">
        <div class="section-heading">
          <span class="step">II</span>
          <div>
            <h2 id="results-title">Mensagens prontas</h2>
            <p id="result-count">Revise os dados antes de compartilhar.</p>
          </div>
        </div>
        <div class="result-actions">
          <button class="button button-quiet" id="add-row" type="button">＋ Adicionar linha</button>
          <button class="button button-primary" id="copy-all" type="button" disabled>Copiar todas</button>
        </div>
      </div>
      <div class="empty-state" id="empty-state">
        <span aria-hidden="true">♜</span>
        <p>Suas programações aparecerão aqui, uma mensagem por linha.</p>
      </div>
      <div class="cards" id="cards"></div>
    </section>
    </section>

    <section class="tab-panel" id="panel-cadastro-links" data-panel="cadastro-links" hidden>
      <div class="link-management">
        <div class="link-heading">
          <div class="section-heading">
            <span class="step">III</span>
            <div>
              <h2>Cadastro de link</h2>
              <p>Associe o nome da coluna Cliente à localização no Google Maps.</p>
            </div>
          </div>
          <button class="button button-primary" id="new-link" type="button">＋ Novo link</button>
        </div>

        <form class="link-form" id="link-form" hidden>
          <input type="hidden" id="link-index" value="-1" />
          <label class="link-field">
            <span>Nome do cliente</span>
            <input id="link-name" type="text" required placeholder="Ex.: WEST" />
          </label>
          <label class="link-field">
            <span>Link de localização</span>
            <input id="link-url" type="url" required placeholder="https://maps.app.goo.gl/..." />
          </label>
          <label class="link-field link-observation">
            <span>Observação (opcional)</span>
            <input id="link-observation" type="text" placeholder="Ex.: passar por dentro do pátio" />
          </label>
          <div class="link-form-actions">
            <button class="button button-outline" id="cancel-link" type="button">Cancelar</button>
            <button class="button button-primary" type="submit">Salvar</button>
          </div>
        </form>

        <label class="link-search">
          <span class="sr-only">Buscar cliente</span>
          <input id="link-search" type="search" placeholder="Buscar cliente..." />
        </label>
        <div class="link-list" id="link-list"></div>
      </div>
    </section>

    <footer><span>✦</span> ORGANIZAÇÃO, PRECISÃO E HONRA <span>✦</span></footer>
  </main>
`;

const imageInput = document.querySelector("#image-input");
const dropzone = document.querySelector("#dropzone");
const manualText = document.querySelector("#manual-text");
const status = document.querySelector("#status");
const progressTrack = document.querySelector("#progress-track");
const progressBar = document.querySelector("#progress-bar");
const cards = document.querySelector("#cards");
const emptyState = document.querySelector("#empty-state");
const copyAllButton = document.querySelector("#copy-all");
const count = document.querySelector("#result-count");
const imagePreview = document.querySelector("#image-preview");
const previewImage = document.querySelector("#preview-image");
const imageName = document.querySelector("#image-name");

let records = [];
let currentImageUrl;
let worker;
let workerAssetUrls = [];
let busy = false;
let locationLinks = loadLocationLinks();

function formatRecordMessage(record) {
  const message = formatMessage(record);
  const location = findLocationLink(record.client, locationLinks);
  if (!location) return message;

  const locationLines = [
    "",
    `📍 Localização: ${location.url}`,
  ];
  if (location.observation) locationLines.push(`ℹ️ ${location.observation}`);
  return `${message}${locationLines.join("\n")}`;
}

const LINK_STORAGE_KEY = "painel-romano-location-links";

function getCustomLocationLinks() {
  try {
    const stored = JSON.parse(localStorage.getItem(LINK_STORAGE_KEY) ?? "[]");
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

function upsertCustomLocationLink(link) {
  const normalizedName = normalizeLocationName(link.name);
  const customLinks = getCustomLocationLinks().filter((item) =>
    normalizeLocationName(item.name) !== normalizedName,
  );
  customLinks.push(link);
  saveCustomLocationLinks(customLinks);
  locationLinks = loadLocationLinks();
}

function removeLocationLink(link) {
  upsertCustomLocationLink({
    name: link.name,
    url: link.url,
    observation: link.observation ?? "",
    deleted: true,
  });
  locationLinks = loadLocationLinks();
  renderLocationLinks();
  records.forEach((_, index) => updateMessage(index));
}

function openLinkForm(link, index = -1) {
  document.querySelector("#link-index").value = String(index);
  document.querySelector("#link-name").value = link?.name ?? "";
  document.querySelector("#link-url").value = link?.url ?? "";
  document.querySelector("#link-observation").value = link?.observation ?? "";
  document.querySelector("#link-form").hidden = false;
  document.querySelector("#link-name").focus();
}

function closeLinkForm() {
  document.querySelector("#link-form").hidden = true;
  document.querySelector("#link-index").value = "-1";
  document.querySelector("#link-form").reset();
}

function renderLocationLinks() {
  const list = document.querySelector("#link-list");
  const search = document.querySelector("#link-search").value;
  const normalizedSearch = normalizeLocationName(search);
  const visibleLinks = locationLinks.filter((link) =>
    !normalizedSearch
      || normalizeLocationName(link.name).includes(normalizedSearch)
      || normalizeLocationName(link.observation).includes(normalizedSearch),
  );

  list.replaceChildren();
  if (!visibleLinks.length) {
    const empty = document.createElement("p");
    empty.className = "link-empty";
    empty.textContent = "Nenhum cliente encontrado.";
    list.append(empty);
    return;
  }

  visibleLinks.forEach((link) => {
    const item = document.createElement("article");
    item.className = "link-item";

    const info = document.createElement("div");
    info.className = "link-info";
    const name = document.createElement("strong");
    name.textContent = link.name;
    const url = document.createElement("a");
    url.href = link.url;
    url.target = "_blank";
    url.rel = "noopener noreferrer";
    url.textContent = link.url;
    info.append(name, url);
    if (link.observation) {
      const observation = document.createElement("small");
      observation.textContent = link.observation;
      info.append(observation);
    }

    const actions = document.createElement("div");
    actions.className = "link-actions";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "button button-outline";
    edit.textContent = "Editar";
    edit.addEventListener("click", () => openLinkForm(link, locationLinks.indexOf(link)));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "button button-danger";
    remove.textContent = "Excluir";
    remove.addEventListener("click", () => {
      if (window.confirm(`Excluir o cadastro de "${link.name}"?`)) removeLocationLink(link);
    });
    actions.append(edit, remove);
    item.append(info, actions);
    list.append(item);
  });
}

function setStatus(message, kind = "") {
  status.textContent = message;
  status.className = `status${kind ? ` ${kind}` : ""}`;
}

function addRows(rows) {
  const usableRows = rows.filter((row) =>
    Object.values(row).some((value) => String(value ?? "").trim()),
  );
  if (!usableRows.length) {
    setStatus(
      "Não encontrei linhas com cabeçalhos reconhecíveis. Revise o texto ou preencha uma linha manualmente.",
      "error",
    );
    return false;
  }

  records = [
    ...records,
    ...usableRows.map((row) =>
      Object.fromEntries(fields.map(([key]) => [key, String(row[key] ?? "").trim()])),
    ),
  ];
  renderRecords();
  const incompleteCount = usableRows.filter((row) =>
    fields.some(([key]) => !String(row[key] ?? "").trim()),
  ).length;
  const completeness = incompleteCount
    ? ` ${incompleteCount} ${incompleteCount === 1 ? "linha tem" : "linhas têm"} campos para conferir.`
    : " Confira os dados antes de compartilhar.";
  setStatus(
    `${usableRows.length} ${usableRows.length === 1 ? "linha adicionada." : "linhas adicionadas."}${completeness}`,
    incompleteCount ? "error" : "success",
  );
  return true;
}

function makeInput(record, index, key, label) {
  const wrapper = document.createElement("label");
  wrapper.className = "field";
  wrapper.innerHTML = `<span>${label}</span>`;
  const input = document.createElement("input");
  input.type = "text";
  input.value = record[key] ?? "";
  input.placeholder = label;
  input.setAttribute("aria-label", `${label}, mensagem ${index + 1}`);
  input.addEventListener("input", () => {
    records[index][key] = input.value;
    updateMessage(index);
  });
  wrapper.append(input);
  return wrapper;
}

function updateMessage(index) {
  const message = cards.querySelector(`[data-message="${index}"]`);
  if (message) message.value = formatRecordMessage(records[index]);
}

function renderRecords() {
  cards.replaceChildren();
  records.forEach((record, index) => {
    const card = document.createElement("article");
    card.className = "message-card";
    const top = document.createElement("div");
    top.className = "card-top";
    top.innerHTML = `<div><span class="card-number">TABULA ${String(index + 1).padStart(2, "0")}</span><h3>Programação ${index + 1}</h3></div>`;
    const removeButton = document.createElement("button");
    removeButton.className = "icon-button";
    removeButton.type = "button";
    removeButton.textContent = "Remover";
    removeButton.setAttribute("aria-label", `Remover programação ${index + 1}`);
    removeButton.addEventListener("click", () => {
      records.splice(index, 1);
      renderRecords();
    });
    top.append(removeButton);

    const fieldsGrid = document.createElement("div");
    fieldsGrid.className = "fields-grid";
    fields.forEach(([key, label]) => fieldsGrid.append(makeInput(record, index, key, label)));

    const messageLabel = document.createElement("label");
    messageLabel.className = "message-label";
    messageLabel.innerHTML = "<span>Prévia da mensagem · você também pode editar o texto final</span>";
    const message = document.createElement("textarea");
    message.dataset.message = index;
    message.rows = 13;
    message.value = formatRecordMessage(record);
    message.setAttribute("aria-label", `Mensagem final ${index + 1}`);
    messageLabel.append(message);

    const cardFooter = document.createElement("div");
    cardFooter.className = "card-footer";
    const freightHint = document.createElement("span");
    freightHint.textContent = "Frete extraído da coluna Valor FF";
    const copyButton = document.createElement("button");
    copyButton.className = "button button-outline";
    copyButton.type = "button";
    copyButton.textContent = "Copiar mensagem";
    copyButton.addEventListener("click", () => copyText(message.value, copyButton));
    cardFooter.append(freightHint, copyButton);

    card.append(top, fieldsGrid, messageLabel, cardFooter);
    cards.append(card);
  });

  emptyState.hidden = records.length > 0;
  copyAllButton.disabled = records.length === 0;
  count.textContent = records.length
    ? `${records.length} ${records.length === 1 ? "mensagem pronta" : "mensagens prontas"} · revise antes de compartilhar.`
    : "Revise os dados antes de compartilhar.";
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    const previousLabel = button.textContent;
    button.textContent = "Copiado ✓";
    window.setTimeout(() => {
      button.textContent = previousLabel;
    }, 1800);
  } catch (error) {
    setStatus(`Não foi possível copiar automaticamente: ${error.message}`, "error");
  }
}

function useImage(file) {
  if (!file || !file.type.startsWith("image/")) {
    setStatus("Selecione um arquivo de imagem válido.", "error");
    return;
  }
  if (currentImageUrl) URL.revokeObjectURL(currentImageUrl);
  currentImageUrl = URL.createObjectURL(file);
  previewImage.src = currentImageUrl;
  imageName.textContent = file.name || "Imagem colada";
  imagePreview.hidden = false;
  runOcr(file);
}

async function prepareForOcr(file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(3, 2400 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    image.close();
    throw new Error("Não foi possível preparar a imagem para leitura.");
  }

  context.filter = "grayscale(1) contrast(1.25)";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const columnBoundaries = findVerticalGridBoundaries(context, canvas.width, canvas.height);
  const rowBoundaries = findHorizontalGridBoundaries(context, canvas.width, canvas.height);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Não foi possível converter a imagem para leitura."));
    }, "image/png");
  }).then((blob) => ({
    blob,
    columnBoundaries,
    rowBoundaries,
  }));
}

function findVerticalGridBoundaries(context, width, height) {
  const pixels = context.getImageData(0, 0, width, height).data;
  const darkPixelsByColumn = new Uint32Array(width);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      if (pixels[offset] < 100) darkPixelsByColumn[x] += 1;
    }
  }

  const minimumLineLength = height * 0.4;
  const boundaries = [];
  let start = -1;
  for (let x = 0; x <= width; x += 1) {
    const isBoundary = x < width && darkPixelsByColumn[x] >= minimumLineLength;
    if (isBoundary && start < 0) start = x;
    if (!isBoundary && start >= 0) {
      boundaries.push(Math.round((start + x - 1) / 2));
      start = -1;
    }
  }
  return [0, ...boundaries.filter((boundary) => boundary > 0 && boundary < width), width];
}

function findHorizontalGridBoundaries(context, width, height) {
  const pixels = context.getImageData(0, 0, width, height).data;
  const darkPixelsByRow = new Uint32Array(height);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      if (pixels[offset] < 100) darkPixelsByRow[y] += 1;
    }
  }

  const minimumLineLength = width * 0.4;
  const boundaries = [];
  let start = -1;
  for (let y = 0; y <= height; y += 1) {
    const isBoundary = y < height && darkPixelsByRow[y] >= minimumLineLength;
    if (isBoundary && start < 0) start = y;
    if (!isBoundary && start >= 0) {
      boundaries.push(Math.round((start + y - 1) / 2));
      start = -1;
    }
  }
  if (boundaries.length < 3) return [];
  return [0, ...boundaries.filter((boundary) => boundary > 0 && boundary < height), height];
}

async function runOcr(file) {
  if (busy) {
    setStatus("Aguarde a leitura da imagem atual terminar.", "error");
    return;
  }
  busy = true;
  progressTrack.hidden = false;
  progressBar.style.width = "4%";
  setStatus("Preparando leitura em português…");

  let timedOut = false;
  try {
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      setStatus("A leitura está demorando mais que o esperado. Tente uma imagem menor ou mais nítida.", "error");
      progressTrack.hidden = true;
      busy = false;
      if (worker) {
        worker.terminate();
        worker = undefined;
      }
      workerAssetUrls.forEach((url) => URL.revokeObjectURL(url));
      workerAssetUrls = [];
    }, 180000);

    try {
      if (!worker) {
        setStatus("Carregando modelo português offline…");
        const modelResponse = await fetch(portugueseModel);
        if (!modelResponse.ok) {
          throw new Error(`Não foi possível carregar o modelo de idioma (HTTP ${modelResponse.status}).`);
        }
        const modelBytes = new Uint8Array(await modelResponse.arrayBuffer());
        let modelBase64 = "";
        const chunkSize = 0x8000;
        for (let offset = 0; offset < modelBytes.length; offset += chunkSize) {
          modelBase64 += String.fromCharCode(...modelBytes.subarray(offset, offset + chunkSize));
        }
        modelBase64 = btoa(modelBase64);
        const offlineWorkerScript = `
        const encodedModel = "${modelBase64}";
        self.fetch = async (input, init) => {
          const url = typeof input === "string" ? input : input.url;
          if (url.includes("por.traineddata.gz")) {
            const binary = atob(encodedModel);
            const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
            return new Response(bytes, {
              status: 200,
              headers: { "Content-Type": "application/gzip" },
            });
          }
          throw new Error("Requisições de rede estão desativadas neste arquivo offline.");
        };
        ${coreScript}
        ${workerScript}
      `;
        const workerUrl = URL.createObjectURL(
          new Blob([offlineWorkerScript], { type: "application/javascript" }),
        );
        workerAssetUrls = [workerUrl];

        worker = await createWorker("por", 1, {
          workerPath: workerUrl,
          workerBlobURL: false,
          langPath: "file:///romano-offline",
          cacheMethod: "none",
          logger: (event) => {
            if (timedOut) return;
            if (event.status === "recognizing text") {
              progressBar.style.width = `${Math.max(4, Math.round(event.progress * 100))}%`;
              setStatus(`Lendo imagem… ${Math.round(event.progress * 100)}%`);
            } else if (event.status) {
              setStatus(`Preparando OCR: ${event.status}`);
            }
          },
        });
      }

      const {
        blob,
        columnBoundaries,
        rowBoundaries,
      } = await prepareForOcr(file);
      await worker.setParameters({ tessedit_pageseg_mode: "11" });
      const { data } = await worker.recognize(blob);
      manualText.value = data.text;
      const foundRows = extractRows({
        ...data,
        columnBoundaries,
        rowBoundaries,
        headerLines: data.lines,
        referenceText: data.text,
      });
      if (foundRows.length) {
        if (addRows(foundRows) && window.top !== window.self) {
          window.parent.postMessage({ type: "romano:messages-ready" }, window.location.origin);
        }
      } else {
        setStatus("A imagem foi lida, mas os cabeçalhos não foram associados às colunas. Confira o texto reconhecido e cole uma tabela com cabeçalhos.", "error");
      }
    } finally {
      window.clearTimeout(timeoutId);
    }
  } catch (error) {
    if (!timedOut) {
      setStatus(`Falha ao ler a imagem: ${String(error)}. Você ainda pode colar o texto da tabela abaixo.`, "error");
    }
  } finally {
    busy = false;
    progressTrack.hidden = true;
    progressBar.style.width = "0%";
  }
}

imageInput.addEventListener("change", (event) => {
  useImage(event.target.files?.[0]);
  imageInput.value = "";
});

document.querySelector("#remove-image").addEventListener("click", () => {
  if (currentImageUrl) URL.revokeObjectURL(currentImageUrl);
  currentImageUrl = undefined;
  previewImage.removeAttribute("src");
  imagePreview.hidden = true;
});

document.querySelector("#read-text").addEventListener("click", () => {
  addRows(extractRows({ text: manualText.value }));
});

document.querySelector("#add-row").addEventListener("click", () => {
  records.push(Object.fromEntries(fields.map(([key]) => [key, ""])));
  renderRecords();
  setStatus("Linha manual adicionada. Preencha os campos antes de compartilhar.", "error");
});

copyAllButton.addEventListener("click", () => {
  const messages = [...cards.querySelectorAll("[data-message]")].map((item) => item.value);
  copyText(messages.join("\n\n────────────────────\n\n"), copyAllButton);
});

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((item) => {
      const active = item === tab;
      item.classList.toggle("active", active);
      item.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      const active = panel.dataset.panel === tab.dataset.tab;
      panel.classList.toggle("active", active);
      panel.hidden = !active;
    });
  });
});

document.querySelector("#new-link").addEventListener("click", () => openLinkForm());
document.querySelector("#cancel-link").addEventListener("click", closeLinkForm);
document.querySelector("#link-search").addEventListener("input", renderLocationLinks);
document.querySelector("#link-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const index = Number(document.querySelector("#link-index").value);
  const oldLink = index >= 0 ? locationLinks[index] : undefined;
  const newLink = {
    name: document.querySelector("#link-name").value.trim(),
    url: document.querySelector("#link-url").value.trim(),
    observation: document.querySelector("#link-observation").value.trim(),
  };
  if (!newLink.name || !newLink.url) return;

  if (oldLink && normalizeLocationName(oldLink.name) !== normalizeLocationName(newLink.name)) {
    upsertCustomLocationLink({
      name: oldLink.name,
      url: oldLink.url,
      observation: oldLink.observation ?? "",
      deleted: true,
    });
  }
  upsertCustomLocationLink(newLink);
  closeLinkForm();
  renderLocationLinks();
  records.forEach((_, recordIndex) => updateMessage(recordIndex));
  setStatus(`Cadastro de "${newLink.name}" salvo.`, "success");
});

for (const eventName of ["dragenter", "dragover"]) {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.add("is-dragging");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.remove("is-dragging");
  });
}
dropzone.addEventListener("drop", (event) => useImage(event.dataTransfer.files?.[0]));

document.addEventListener("paste", (event) => {
  const image = [...(event.clipboardData?.items ?? [])].find((item) =>
    item.type.startsWith("image/"),
  );
  if (image) {
    event.preventDefault();
    useImage(image.getAsFile());
    return;
  }
  if (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
});

window.addEventListener("beforeunload", () => {
  if (currentImageUrl) URL.revokeObjectURL(currentImageUrl);
  if (worker) worker.terminate();
  workerAssetUrls.forEach((url) => URL.revokeObjectURL(url));
});

renderLocationLinks();
renderRecords();

if (window.top !== window.self && "ResizeObserver" in window) {
  const reportHostHeight = () => {
    const height = Math.max(
      document.documentElement.scrollHeight,
      document.body.scrollHeight,
    );
    window.parent.postMessage({ type: "torre:resize", height }, window.location.origin);
  };
  const resizeObserver = new ResizeObserver(reportHostHeight);
  resizeObserver.observe(document.documentElement);
  resizeObserver.observe(document.body);
  window.addEventListener("load", reportHostHeight);
}
