import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { environment: "node", include: ["src/**/*.test.{ts,tsx}"] },
  // import.meta.url em vez de __dirname: o arquivo é ESM (.mts) e funciona também com
  // `configLoader: "native"`, que vai virar o padrão do Vite.
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // `server-only` falha de propósito fora do servidor do Next; nos testes basta um módulo vazio
      "server-only": fileURLToPath(new URL("./src/test/empty.ts", import.meta.url)),
    },
  },
});
