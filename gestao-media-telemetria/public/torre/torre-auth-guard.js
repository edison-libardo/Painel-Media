const routes = {
  "/torre/Painel_CNPJ/index.html": "/torre-cnpj.html",
  "/torre/Painel_CNPJ/page2.html": "/torre-cnpj-volume.html",
};

if (window.top === window.self && window.location.protocol !== "file:") {
  window.location.replace(routes[window.location.pathname] || "/");
}

if (window.top !== window.self && "ResizeObserver" in window) {
  const reportHeight = () => {
    const height = Math.max(
      document.documentElement.scrollHeight,
      document.body?.scrollHeight ?? 0,
    );
    window.parent.postMessage({ type: "torre:resize", height }, window.location.origin);
  };

  const observeContent = () => {
    const observer = new ResizeObserver(reportHeight);
    observer.observe(document.documentElement);
    if (document.body) observer.observe(document.body);
    reportHeight();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", observeContent, { once: true });
  } else {
    observeContent();
  }
  window.addEventListener("load", reportHeight);
}
