export const getHostWrapperRedirect = ({ pathname, isTopLevel, protocol }) => {
  if (!isTopLevel || protocol === "file:") return null;
  const route = "/torre/Painel_Romano/index.html";
  if (!pathname.endsWith(route)) return null;

  const appBasePath = pathname.slice(0, -route.length);
  return `${appBasePath}/torre-romano.html`;
};
