import { defineConfig } from "vite";

export default defineConfig({
  base: process.env.VITE_BASE_PATH || "/",
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: [
        "entrada.html",
        "index.html",
        "rankings.html",
        "historico.html",
        "comparativo.html",
        "torre-cnpj.html",
        "torre-cnpj-volume.html",
        "torre-notas-fiscais.html",
        "torre-frota.html",
        "torre-romano.html",
        "login.html",
        "admin-users.html",
        "migrar-dados.html",
      ],
      external: [/^https:\/\//],
    },
  },
});
