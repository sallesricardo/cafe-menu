// Sobe o Next, acessa as rotas e falha se a resposta ou o log tiverem problema.
//
//   npm run smoke:dev     modo dev (`next dev`): pega erros que só o modo dev valida, como a validação
//                         "instant" do Cache Components ("unstable value Date.now()", "segment was dropped").
//   npm run smoke:prod    build de produção (`next build` + `next start`): pega o que só existe no build, como
//                         um formulário que sai VAZIO no HTML do servidor por causa de `useSearchParams()`.
//
// Os dois modos se complementam: um erro de cada tipo passa despercebido no outro (medido). Não precisam
// da API no ar para as rotas públicas (a página trata a API fora do ar).
//
// Rotas públicas: sempre testadas, sem API. Ao criar uma página pública nova, acrescente-a em PUBLIC_ROUTES.
//
// Rotas do painel: testadas quando SMOKE_EMAIL e SMOKE_PASSWORD existem (um usuário já cadastrado, com a
// API no ar). SMOKE_SLUG (opcional) é a cafeteria cujo painel será aberto. Sem essas variáveis o script
// só avisa que pulou essa parte.
//
//   SMOKE_EMAIL=ana@example.com SMOKE_PASSWORD=... SMOKE_SLUG=cafe-central npm run smoke:dev
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

// `contains`: texto que precisa estar no HTML entregue pelo servidor (não só depois que o JavaScript roda).
// Os formulários precisam vir prontos: um `useSearchParams()` mal colocado os deixaria só como placeholder.
const PUBLIC_ROUTES = [
  { path: "/" },
  { path: "/login", contains: ["<form", "E-mail", "Senha"] },
  { path: "/cadastro", contains: ["<form", "E-mail", "Senha"] },
];
const { SMOKE_EMAIL, SMOKE_PASSWORD, SMOKE_SLUG } = process.env;
const PROD = process.argv.includes("--prod");
const PORT = process.env.SMOKE_PORT ?? "3199";
const BASE = `http://localhost:${PORT}`;

const require = createRequire(import.meta.url);
const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), PROD ? "start" : "dev", "-p", PORT], {
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});

let log = "";
child.stdout.on("data", (chunk) => (log += chunk));
child.stderr.on("data", (chunk) => (log += chunk));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntilReady() {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error("o Next terminou antes de ficar pronto");
    try {
      await fetch(BASE, { signal: AbortSignal.timeout(2000) });
      return;
    } catch {
      await sleep(500);
    }
  }
  throw new Error("o Next não respondeu em 60 s");
}

async function stop() {
  if (child.exitCode !== null) return;
  child.kill("SIGTERM");
  await new Promise((resolve) => child.once("exit", resolve));
}

let failed = false;
const fail = (message) => {
  console.error("  FALHA: " + message);
  failed = true;
};

async function visit(path, { cookie, redirect = "follow" } = {}) {
  const response = await fetch(BASE + path, { redirect, headers: cookie ? { cookie } : {} });
  const body = await response.text(); // lê até o fim: o trecho dinâmico chega por streaming
  return { response, body };
}

try {
  await waitUntilReady();

  for (const { path, contains = [] } of PUBLIC_ROUTES) {
    const { response, body } = await visit(path);
    console.log(`GET ${path} -> ${response.status}`);
    if (response.status !== 200) fail(`${path} deveria responder 200`);
    for (const text of contains) {
      if (!body.includes(text)) fail(`${path}: o HTML do servidor não tem "${text}" (conteúdo só no navegador?)`);
    }
  }

  // O painel sem login é barrado pelo proxy, com redirecionamento de verdade
  {
    const { response } = await visit("/painel/qualquer", { redirect: "manual" });
    const location = response.headers.get("location") ?? "";
    console.log(`GET /painel/qualquer (sem login) -> ${response.status} ${location}`);
    if (response.status !== 307 || !location.includes("/login?next=%2Fpainel%2Fqualquer")) {
      fail("sem cookie, /painel deveria redirecionar (307) para /login guardando o destino");
    }
  }

  if (SMOKE_EMAIL && SMOKE_PASSWORD) {
    const login = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: SMOKE_EMAIL, password: SMOKE_PASSWORD }),
    });
    const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
    console.log(`POST /api/auth/login -> ${login.status}`);
    if (login.status !== 200 || !cookie) {
      fail("o login do smoke não funcionou: confira a API no ar, SMOKE_EMAIL e SMOKE_PASSWORD");
    } else {
      const authed = ["/painel"];
      if (SMOKE_SLUG) {
        authed.push(
          `/painel/${SMOKE_SLUG}`,
          `/painel/${SMOKE_SLUG}/categorias`,
          `/painel/${SMOKE_SLUG}/itens`,
          `/painel/${SMOKE_SLUG}/itens/novo`,
          `/painel/${SMOKE_SLUG}/aparencia`,
          `/painel/${SMOKE_SLUG}/qrcode`,
        );
        // a edição de um item só pode ser aberta se houver um: pergunta à API (só leitura, nada é criado)
        const list = await fetch(`${BASE}/api/admin/${SMOKE_SLUG}/items?limit=1`, { headers: { cookie } });
        const first = list.ok ? (await list.json()).data?.[0] : undefined;
        if (first) authed.push(`/painel/${SMOKE_SLUG}/itens/${first.id}`);
        else console.log("(sem itens nesta cafeteria: a página de edição de item não foi testada)");
      }
      for (const route of authed) {
        const { response, body } = await visit(route, { cookie });
        console.log(`GET ${route} (logado) -> ${response.status}`);
        if (response.status !== 200) fail(`${route} logado deveria responder 200`);
        if (body.includes("Não foi possível carregar o painel")) fail(`${route} caiu na tela de erro do painel`);
      }
      // Sessão que a API não aceita (cookie presente, token inválido): o layout avisa e leva ao login.
      // Vale para TODAS as páginas do painel: uma página nova que esquecer `if (!me) return null` aparece aqui.
      for (const route of authed) {
        const stale = await visit(route, { cookie: "access_token=token-invalido" });
        console.log(`GET ${route} (cookie inválido) -> ${stale.response.status}`);
        if (!stale.body.includes("Sua sessão expirou"))
          fail(`${route} com token inválido deveria avisar que a sessão expirou`);
      }
    }
  } else {
    console.log("(rotas autenticadas puladas: defina SMOKE_EMAIL e SMOKE_PASSWORD, com a API no ar)");
  }

  // A validação "instant" do Next roda em segundo plano e escreve no log DEPOIS da resposta: medimos
  // 4 a 5 s (esperar 2 s deixava passar o erro). Em máquina lenta aumente com SMOKE_WAIT_MS.
  // No `next start` não há validação em segundo plano: uma espera curta basta.
  await sleep(Number(process.env.SMOKE_WAIT_MS ?? (PROD ? 1500 : 8000)));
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
  console.error(`\nErros no log do ${PROD ? "next start" : "next dev"}:`);
  for (const line of problems) console.error("  " + line.trim().slice(0, 200));
}

if (failed) {
  console.error(`\nsmoke:${PROD ? "prod" : "dev"} FALHOU`);
  process.exit(1);
}
console.log(`smoke:${PROD ? "prod" : "dev"} ok: nenhum erro no log do Next`);
