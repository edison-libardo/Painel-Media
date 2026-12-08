const STORAGE_KEY = "painel-romano-location-links";

export const DEFAULT_LOCATION_LINKS = [
  { name: "WEST", url: "https://maps.app.goo.gl/W1ZkC5n9prAkr3KCA", observation: "" },
  { name: "MAGNUM", url: "https://maps.app.goo.gl/zN4LJzRMVKBWRD5H6", observation: "" },
  { name: "SIQUEIRA CAMPOS", url: "https://maps.app.goo.gl/omJCfdRMfyguJmXNA", observation: "" },
  { name: "CANTU PNEUS", url: "https://maps.app.goo.gl/hcQQjHn6HDo6gvKy8", observation: "" },
  { name: "MAXXIS", url: "https://maps.app.goo.gl/btjkdosJbnvd6Syh8", observation: "" },
  { name: "DI VALENTINI", url: "https://maps.app.goo.gl/WyAJKvpoKQgFi53KA", observation: "" },
  { name: "INGA IMPORTS", url: "https://maps.app.goo.gl/vaQjifK4QHBW8ZBH6", observation: "Passar por dentro do pátio do posto" },
  { name: "CLAROBIO", url: "https://maps.app.goo.gl/nks4c9VVputyZDRh6", observation: "" },
  { name: "CONTRANS", url: "https://maps.app.goo.gl/SY8LaLpuY65DyrTRA", observation: "" },
  { name: "DEAL TRADING", url: "https://maps.app.goo.gl/qcjarBTnkrFKy3eS8", observation: "" },
  { name: "SC PNEUS", url: "https://maps.app.goo.gl/CPyyPSpyzwx5Qm4w8", observation: "" },
  { name: "DBORGES / INDAIAL SC", url: "https://maps.app.goo.gl/2641tWPyATY2g33K8", observation: "" },
  { name: "LINK COMERCIAL FILIAL / ILHOTA SC", url: "https://maps.app.goo.gl/PkeMoViabk2RSouh9", observation: "" },
  { name: "BRASIL SUL / SAO JOSE DOS PINHAIS", url: "https://maps.app.goo.gl/jA7Dkks6rCuBugnw8", observation: "" },
  { name: "BRASIL SUL / MARINGA", url: "https://maps.app.goo.gl/cdrkAbX1WyK3XdDV6", observation: "" },
  { name: "YPE / SALTO SP", url: "https://maps.app.goo.gl/mXLDZheVRRZpW5ax8", observation: "" },
  { name: "MOCOCA SP", url: "https://maps.app.goo.gl/s6dARz3w6e4FjT689", observation: "" },
  { name: "XAMEGO BOM / RJ", url: "https://maps.app.goo.gl/XWmKNSGqYNRJeDGLA", observation: "" },
  { name: "GOIAS VERDE / LUZIANIA GO", url: "https://maps.app.goo.gl/n4b1XX3mJqCXX8ok7", observation: "" },
  { name: "ENERGY / FRUTAL MG", url: "https://maps.app.goo.gl/LRtncRh2WMyp7Wcu6", observation: "" },
  { name: "UNILEVER / POUSO ALEGRE MG", url: "https://maps.app.goo.gl/zgBDdSntV592eUrMA", observation: "" },
  { name: "MELITTA / VARGINHA MG", url: "https://maps.app.goo.gl/prDCqRvQuFg5bnM36", observation: "" },
  { name: "GOTA LIMPA / IMIGRANTE RS", url: "https://maps.app.goo.gl/MkT8GGn4R4ky6eyaA", observation: "" },
  { name: "BETTANIN / ESTEIO RS", url: "https://maps.app.goo.gl/keN4oGgj7zcgB8YD8", observation: "" },
];

export function normalizeLocationName(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function loadLocationLinks() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    const customLinks = Array.isArray(stored) ? stored : [];
    const combined = [...customLinks, ...DEFAULT_LOCATION_LINKS].filter((link, index, all) =>
      all.findIndex((item) => normalizeLocationName(item.name) === normalizeLocationName(link.name)) === index,
    );
    return combined.filter((link) => !link.deleted);
  } catch {
    return [...DEFAULT_LOCATION_LINKS];
  }
}

export function saveCustomLocationLinks(links) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(links));
}

export function findLocationLink(clientName, links) {
  const normalizedClient = normalizeLocationName(clientName);
  if (!normalizedClient) return undefined;

  return [...links]
    .sort((a, b) => b.name.length - a.name.length)
    .find((link) => {
      const normalizedName = normalizeLocationName(link.name);
      return normalizedClient === normalizedName
        || normalizedClient.includes(normalizedName)
        || normalizedName.includes(normalizedClient);
    });
}
