export const getHostWrapperRedirect = ({ pathname, isTopLevel, protocol }) => {
  if (!isTopLevel || protocol === "file:") return null;
  if (pathname === "/torre/Painel_Romano/index.html") return "/torre-romano.html";
  return null;
};
