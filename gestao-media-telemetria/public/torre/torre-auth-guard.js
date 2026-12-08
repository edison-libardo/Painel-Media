const routes = {
  "/torre/Painel_CNPJ/index.html": "/torre-cnpj.html",
  "/torre/Painel_CNPJ/page2.html": "/torre-cnpj-volume.html",
};

if (window.top === window.self && window.location.protocol !== "file:") {
  window.location.replace(routes[window.location.pathname] || "/");
}
