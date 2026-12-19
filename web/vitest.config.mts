import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { environment: "node", include: ["src/**/*.test.ts"] },
  // import.meta.url em vez de __dirname: o arquivo é ESM (.mts) e funciona também com
  // `configLoader: "native"`, que vai virar o padrão do Vite.
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
