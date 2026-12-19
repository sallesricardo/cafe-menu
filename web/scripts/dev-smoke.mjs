// Sobe `next dev`, acessa as rotas e falha se o log tiver erro.
//
// Por que existe: com Cache Components, parte das validações só roda no modo dev (por exemplo, "unstable
// value Date.now() while prerendering"). O `next build` passa e o erro só aparece quando alguém roda
// `npm run dev`. Este script pega isso antes. Não precisa da API no ar (a página trata a API fora do ar).
//
//   npm run smoke:dev            (porta 3199; mude com SMOKE_PORT)
//
// Ao criar uma rota nova, acrescente o caminho em ROUTES.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const ROUTES = ["/"];
const PORT = process.env.SMOKE_PORT ?? "3199";
const BASE = `http://localhost:${PORT}`;

const require = createRequire(import.meta.url);
const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "-p", PORT], {
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});

let log = "";
child.stdout.on("data", (chunk) => (log += chunk));
child.stderr.on("data", (chunk) => (log += chunk));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntilReady() {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error("o next dev terminou antes de ficar pronto");
    try {
      await fetch(BASE, { signal: AbortSignal.timeout(2000) });
      return;
    } catch {
      await sleep(500);
    }
  }
  throw new Error("o next dev não respondeu em 60 s");
}

async function stop() {
  if (child.exitCode !== null) return;
  child.kill("SIGTERM");
  await new Promise((resolve) => child.once("exit", resolve));
}

let failed = false;
try {
  await waitUntilReady();
  for (const route of ROUTES) {
    const response = await fetch(BASE + route);
    await response.text(); // lê até o fim: o trecho dinâmico chega por streaming
    console.log(`GET ${route} -> ${response.status}`);
    if (response.status >= 500) failed = true;
  }
  await sleep(2000); // os erros de validação são escritos no log depois da resposta
} catch (error) {
  console.error(String(error));
  failed = true;
} finally {
  await stop();
}

const clean = log.replace(/\x1b\[[0-9;]*m/g, "");
const problems = clean.split("\n").filter((line) => /^\s*(⨯|Error:|Warning:|TypeError:|ReferenceError:)/.test(line));
if (problems.length > 0) {
  failed = true;
  console.error("\nErros no log do next dev:");
  for (const line of problems) console.error("  " + line.trim().slice(0, 200));
}

if (failed) {
  console.error("\nsmoke:dev FALHOU");
  process.exit(1);
}
console.log("smoke:dev ok: nenhum erro no log do next dev");
