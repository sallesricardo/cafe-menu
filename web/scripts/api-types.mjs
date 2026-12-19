// Gera (ou confere) src/lib/api/schema.d.ts a partir de openapi.json.
//   node scripts/api-types.mjs           -> gera
//   node scripts/api-types.mjs --check   -> falha se o arquivo gerado estiver desatualizado
// Multiplataforma: chama a CLI do openapi-typescript pelo Node, sem depender de shell.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
// O caminho da CLI vem do campo `bin` do pacote (o mapa `exports` não expõe bin/cli.js).
const pkgPath = require.resolve("openapi-typescript/package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
const cli = join(dirname(pkgPath), pkg.bin["openapi-typescript"]);
const input = "openapi.json";
const target = "src/lib/api/schema.d.ts";
const check = process.argv.includes("--check");

const output = check ? join(mkdtempSync(join(tmpdir(), "api-types-")), "schema.d.ts") : target;
execFileSync(process.execPath, [cli, input, "-o", output], { stdio: "inherit" });

if (check) {
  const same = readFileSync(output, "utf8") === readFileSync(target, "utf8");
  rmSync(join(output, ".."), { recursive: true, force: true });
  if (!same) {
    console.error(`\n${target} está desatualizado em relação a ${input}. Rode: npm run api:types`);
    process.exit(1);
  }
  console.log(`${target} está em dia com ${input}.`);
}
