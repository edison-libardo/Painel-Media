import { requireUser, logout } from "./services/auth-service.js";
import { initializeSharedStorage } from "./services/shared-storage.js";
import * as plateRegistry from "./services/plate-registry.js";
import {
  ACTIVE_HISTORY_DRAFT_PREFIX,
  ACTIVE_HISTORY_EDIT_KEY,
  ACTIVE_HISTORY_ID_KEY,
} from "./services/history-service.js";

window.PainelPlateRegistry = plateRegistry;

const pageScripts = {
  "entrada.html": () => {},
  "index.html": () => import("./dashboard.js"),
  "rankings.html": () => import("./dashboard.js"),
  "historico.html": () => import("./history.js"),
  "comparativo.html": () => import("./comparison.js"),
  "torre-cnpj.html": () => {},
  "torre-cnpj-volume.html": () => {},
  "torre-notas-fiscais.html": () => import("./invoice-reconciliation.js"),
  "torre-frota.html": () => import("./fleet-availability.js"),
  "torre-romano.html": () => {},
  "admin-users.html": () => import("./admin-users.js"),
  "migrar-dados.html": () => import("./migrate-data.js"),
};

const pagesWithoutSharedStorage = new Set([
  "entrada.html",
  "admin-users.html",
  "torre-cnpj.html",
  "torre-cnpj-volume.html",
  "torre-notas-fiscais.html",
  "torre-frota.html",
  "torre-romano.html",
]);

const COMPLETION_ANIMATION_DURATION_MS = 5000;

const appendTorreNavigation = (pageName) => {
  const navigationMenu = document.querySelector(".navigation-menu");
  const navigation = navigationMenu?.closest("details")?.parentElement;
  if (!navigation || navigation.querySelector("[data-torre-navigation]")) return;

  const pages = [
    ["torre-cnpj.html", "Resumo por CNPJ", "table_view"],
    ["torre-cnpj-volume.html", "Volume e preço por litro", "monitoring"],
    ["torre-notas-fiscais.html", "Notas Fiscais", "receipt_long"],
    ["torre-frota.html", "Frota", "local_shipping"],
    ["torre-romano.html", "Gerador de mensagem", "edit_note"],
  ];
  const menu = document.createElement("details");
  menu.className = "group relative";
  menu.dataset.torreNavigation = "";
  menu.open = pages.some(([href]) => href === pageName);

  const summary = document.createElement("summary");
  summary.className = "flex cursor-pointer list-none items-center gap-2 rounded-md px-3 py-1.5 font-medium text-white hover:bg-secondary/40";
  summary.innerHTML = '<span class="material-symbols-outlined text-base" aria-hidden="true">account_tree</span><span>Torre</span><span class="material-symbols-outlined text-base" aria-hidden="true">expand_more</span>';

  const links = document.createElement("div");
  links.className = "absolute left-0 top-full z-50 mt-2 flex min-w-56 flex-col gap-1 rounded-md border border-gray-700/60 bg-primary p-1 shadow-lg";
  pages.forEach(([href, label, icon]) => {
    const link = document.createElement("a");
    link.href = href;
    link.className = href === pageName
      ? "flex items-center gap-2 rounded-md bg-secondary px-3 py-2 font-medium text-white"
      : "flex items-center gap-2 rounded-md px-3 py-2 text-gray-300 transition-colors hover:bg-secondary/40 hover:text-white";
    if (href === pageName) link.setAttribute("aria-current", "page");
    const symbol = document.createElement("span");
    symbol.className = "material-symbols-outlined text-base";
    symbol.setAttribute("aria-hidden", "true");
    symbol.textContent = icon;
    const text = document.createElement("span");
    text.textContent = label;
    link.append(symbol, text);
    links.append(link);
  });

  menu.append(summary, links);
  navigation.append(menu);
};

const initializeNavigationMenus = () => {
  const navigation = document.querySelector("body > header nav");
  if (!navigation) return;

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Node)) return;

    const clickedSummary = target instanceof Element
      ? target.closest("nav > details > summary")
      : null;
    const clickedMenu = clickedSummary?.parentElement;

    navigation.querySelectorAll(":scope > details[open]").forEach((menu) => {
      if (!menu.contains(target) || (clickedSummary && menu !== clickedMenu)) {
        menu.open = false;
      }
    });
  });
};

try {
  const access = await requireUser();
  if (access) {
    const route = window.location.pathname.split("/").filter(Boolean).pop() || "index";
    const pageName = route.endsWith(".html") ? route : `${route}.html`;
    if (access.role !== "adm" && ["admin-users.html", "migrar-dados.html"].includes(pageName)) {
      window.location.replace("index.html");
    } else {
      const storageScope = {
        dashboard: ["index.html", "rankings.html"].includes(pageName),
        history: ["index.html", "rankings.html", "historico.html", "comparativo.html"].includes(pageName),
      };
      if (pageScripts[pageName] && !pagesWithoutSharedStorage.has(pageName)) {
        await initializeSharedStorage(storageScope);
      }
      document.body.dataset.userRole = access.role;

      const torreFrame = document.querySelector("iframe[data-torre-src]");
      if (torreFrame instanceof HTMLIFrameElement) {
        const completionAnimation = document.getElementById("romano-success-animation");
        let animationRequest = 0;
        let animationHideTimeout;
        const playCompletionAnimation = () => {
          if (!(completionAnimation instanceof HTMLVideoElement)) return;

          const request = ++animationRequest;
          window.clearTimeout(animationHideTimeout);
          completionAnimation.hidden = false;
          const startPlayback = () => {
            if (request !== animationRequest) return;
            try {
              completionAnimation.currentTime = 0;
              completionAnimation.play().then(() => {
                if (request !== animationRequest) return;
                animationHideTimeout = window.setTimeout(() => {
                  if (request === animationRequest) {
                    completionAnimation.pause();
                    completionAnimation.hidden = true;
                  }
                }, COMPLETION_ANIMATION_DURATION_MS);
              }).catch((error) => {
                if (request === animationRequest) {
                  completionAnimation.pause();
                  completionAnimation.hidden = true;
                }
                console.error("Não foi possível reproduzir a animação do gerador:", error);
              });
            } catch (error) {
              completionAnimation.pause();
              completionAnimation.hidden = true;
              console.error("Não foi possível iniciar a animação do gerador:", error);
            }
          };

          if (completionAnimation.readyState >= HTMLMediaElement.HAVE_METADATA) {
            startPlayback();
          } else {
            completionAnimation.addEventListener("loadedmetadata", startPlayback, { once: true });
            completionAnimation.load();
          }
        };

        if (completionAnimation instanceof HTMLVideoElement) {
          completionAnimation.addEventListener("error", () => {
            completionAnimation.pause();
            completionAnimation.hidden = true;
            window.clearTimeout(animationHideTimeout);
            console.error("Não foi possível carregar a animação do gerador:", completionAnimation.error);
          });
        }

        window.addEventListener("message", (event) => {
          if (
            event.origin !== window.location.origin
            || event.source !== torreFrame.contentWindow
          ) return;

          if (event.data?.type === "torre:resize" && Number.isFinite(event.data.height)) {
            torreFrame.style.height = `${Math.max(640, Math.ceil(event.data.height))}px`;
          } else if (event.data?.type === "romano:messages-ready") {
            playCompletionAnimation();
          }
        });

        const source = torreFrame.dataset.torreSrc;
        if (source) torreFrame.src = source;
      }

      if (access.role !== "adm") {
        const currentUrl = new URL(window.location.href);
        if (currentUrl.searchParams.has("editar")) {
          currentUrl.searchParams.delete("editar");
          window.history.replaceState(null, "", currentUrl);
        }
        ["open-import", "reset-dashboard", "save-history", "backup-now", "restore-backup", "restore-backup-file", "export-button"]
          .forEach((id) => {
            const element = document.getElementById(id);
            if (element) element.hidden = true;
          });
      }

      const navigationMenu = document.querySelector(".navigation-menu");
      if (navigationMenu && access.role === "adm") {
        [
          ["admin-users.html", "Usuários"],
          ["migrar-dados.html", "Migrar dados"],
        ].forEach(([href, label]) => {
          const link = document.createElement("a");
          link.href = href;
          link.className = href === pageName
            ? "flex items-center gap-2 rounded-md bg-secondary px-3 py-2 font-medium text-white"
            : "flex items-center gap-2 rounded-md px-3 py-2 text-gray-300 transition-colors hover:bg-secondary/40 hover:text-white";
          link.textContent = label;
          if (href === pageName) link.setAttribute("aria-current", "page");
          navigationMenu.append(link);
        });
      }

      appendTorreNavigation(pageName);
      initializeNavigationMenus();

      const header = document.querySelector("body > header > div");
      if (header) {
        const account = document.createElement("div");
        account.className = "flex flex-wrap items-center justify-end gap-2 text-xs";
        const identity = document.createElement("span");
        identity.className = "text-white";
        identity.textContent = `${access.user.email} (${access.role})`;
        const signOut = document.createElement("button");
        signOut.type = "button";
        signOut.className = "rounded border border-white/30 px-2 py-1 text-white hover:bg-white/10";
        signOut.textContent = "Sair";
        signOut.addEventListener("click", async () => {
          try {
            const activeHistoryId = sessionStorage.getItem(ACTIVE_HISTORY_ID_KEY);
            if (activeHistoryId) {
              sessionStorage.removeItem(`${ACTIVE_HISTORY_DRAFT_PREFIX}${activeHistoryId}`);
            }
            sessionStorage.removeItem(ACTIVE_HISTORY_ID_KEY);
            sessionStorage.removeItem(ACTIVE_HISTORY_EDIT_KEY);
            await logout();
            window.location.replace("login.html");
          } catch (error) {
            window.alert(`N\u00e3o foi poss\u00edvel encerrar a sess\u00e3o: ${error.message}`);
          }
        });
        account.append(identity, window.PainelTheme.createToggle(), signOut);
        header.append(account);
      }

      const loadPage = pageScripts[pageName];
      if (!loadPage) {
        window.location.replace("index.html");
      } else {
        await loadPage();
      }
    }
  }
} catch (error) {
  console.error("Painel authentication/bootstrap failed:", error);
  const main = document.querySelector("main") || document.body;
  const message = document.createElement("p");
  message.className = "m-6 rounded-md border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800";
  message.setAttribute("role", "alert");
  message.textContent = `N\u00e3o foi poss\u00edvel carregar o painel: ${error instanceof Error ? error.message : "erro inesperado"}`;
  main.prepend(message);
}
