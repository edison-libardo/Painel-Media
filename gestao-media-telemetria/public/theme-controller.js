(() => {
  const THEME_STORAGE_KEY = "libardo:theme:v1";
  const root = document.documentElement;
  let theme = readStoredTheme() ?? "light";

  function readStoredTheme() {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === "dark" || saved === "light" ? saved : null;
    } catch (error) {
      console.error("Não foi possível ler o tema salvo:", error);
      return null;
    }
  }

  function applyTheme(nextTheme) {
    theme = nextTheme === "dark" ? "dark" : "light";
    const darkMode = theme === "dark";
    root.dataset.theme = theme;
    root.classList.toggle("dark", darkMode);
    root.classList.toggle("theme-dark", darkMode);
    document.querySelectorAll(".app-layout").forEach((layout) => {
      layout.classList.toggle("theme-dark", darkMode);
    });
    document.querySelectorAll("[data-theme-toggle]").forEach(updateToggle);
    window.dispatchEvent(new CustomEvent("themechange", { detail: { theme } }));
  }

  function setTheme(nextTheme) {
    const normalized = nextTheme === "dark" ? "dark" : "light";
    try {
      localStorage.setItem(THEME_STORAGE_KEY, normalized);
    } catch (error) {
      console.error("Não foi possível salvar a preferência de tema:", error);
    }
    applyTheme(normalized);
    return theme;
  }

  function updateToggle(button) {
    const darkMode = theme === "dark";
    button.setAttribute("role", "switch");
    button.setAttribute("aria-checked", String(darkMode));
    button.setAttribute("aria-label", darkMode ? "Ativar modo claro" : "Ativar modo escuro");
    button.title = darkMode ? "Ativar modo claro" : "Ativar modo escuro";
  }

  function bindToggle(button) {
    if (!button || button.dataset.themeBound === "true") return button;
    button.classList.add("theme-switch");
    button.dataset.themeToggle = "";
    button.dataset.themeBound = "true";
    button.innerHTML = `
      <span class="theme-switch-track" aria-hidden="true">
        <svg class="theme-switch-sun" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="3.5" stroke="currentColor" stroke-width="1.8"/>
          <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        </svg>
        <svg class="theme-switch-moon" viewBox="0 0 24 24" fill="none">
          <path d="M19.2 15.4A8 8 0 0 1 8.6 4.8 8.3 8.3 0 1 0 19.2 15.4Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span class="theme-switch-thumb"></span>
      </span>`;
    button.addEventListener("click", () => setTheme(theme === "dark" ? "light" : "dark"));
    updateToggle(button);
    return button;
  }

  function createToggle() {
    const button = document.createElement("button");
    button.type = "button";
    return bindToggle(button);
  }

  window.addEventListener("storage", (event) => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) {
      applyTheme(event.newValue === "dark" ? "dark" : "light");
    }
  });

  document.querySelectorAll("[data-theme-toggle]").forEach(bindToggle);
  applyTheme(theme);
  window.PainelTheme = {
    createToggle,
    getStoredTheme: readStoredTheme,
    getTheme: () => theme,
    setTheme,
  };
})();
