const PDFJS_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
const PDFJS_WORKER_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

let libraryPromise;

export const loadPdfLibrary = () => {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (libraryPromise) return libraryPromise;

  libraryPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-pdfjs-loader="true"]');
    const script = existing || document.createElement("script");
    const handleLoad = () => {
      if (window.pdfjsLib) {
        resolve(window.pdfjsLib);
      } else {
        script.remove();
        reject(new Error("O leitor de PDF não foi disponibilizado."));
      }
    };
    const handleError = () => {
      script.remove();
      reject(new Error("Não foi possível carregar o leitor de PDF. Verifique a conexão e tente novamente."));
    };

    script.addEventListener("load", handleLoad, { once: true });
    script.addEventListener("error", handleError, { once: true });
    if (!existing) {
      script.src = PDFJS_URL;
      script.dataset.pdfjsLoader = "true";
      document.head.append(script);
    }
  }).catch((error) => {
    libraryPromise = null;
    throw error;
  });

  return libraryPromise;
};

export const readPdfPages = async (file) => {
  const library = await loadPdfLibrary();
  library.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
  const pdf = await library.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = [];

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(content.items);
  }

  return pages;
};
