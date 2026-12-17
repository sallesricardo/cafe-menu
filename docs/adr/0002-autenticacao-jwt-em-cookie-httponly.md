# ADR-002: Autenticação com JWT em cookie httpOnly e senhas em argon2id

- **Status:** aceita
- **Data:** 2026-12-16

## Contexto

O painel (Next.js) precisa de login para donos e equipes das cafeterias. A mesma pessoa pode
participar de mais de uma cafeteria (`memberships`). A API é o único emissor e verificador das
credenciais, e o cardápio público não exige login.

## Decisão

1. **Senhas:** argon2id (`argon2-cffi`, parâmetros padrão da biblioteca), executado em thread para
   não bloquear o event loop. Se os parâmetros mudarem, o hash é refeito no próximo login.
2. **Token:** JWT HS256 com `sub` (id do usuário), `typ=access`, `iat` e `exp` obrigatórios. A
   verificação fixa o algoritmo e exige essas claims. O segredo vem de `JWT_SECRET`; em
   `ENVIRONMENT=prod` a API não sobe com o segredo padrão nem com `COOKIE_SECURE=false`.
3. **Transporte:** cookie `access_token` com `HttpOnly` (o JavaScript do navegador não lê o token),
   `SameSite=Lax`, `Secure` em produção e validade de 8 horas. Não há refresh token.
4. **O token identifica só o usuário, não o tenant.** O tenant ativo vem da URL e é validado pelos
   vínculos em `memberships`. Assim trocar de cafeteria não exige novo token, e remover um vínculo
   vale na hora, porque ele é consultado a cada requisição.
   Implementado em `app/access.py` (`Member`, `Manager`, `require_role`): quem não tem vínculo recebe
   404 (igual a um slug inexistente) e quem tem vínculo sem o papel necessário recebe 403.
5. **Contexto no banco:** depois de autenticar, a API define `app.user_id` na transação. A policy de
   `memberships` deixa o usuário ler os próprios vínculos e a equipe do tenant atual, mas só permite
   **escrever** com contexto de tenant (ver ADR-001).
6. **Login sem enumeração de contas:** e-mail inexistente e senha errada têm a mesma resposta (401) e
   o mesmo trabalho de CPU (verificação contra um hash descartável).

## Alternativas consideradas

| Alternativa | Por que não |
| --- | --- |
| Token no `localStorage` / header `Authorization` | Qualquer XSS lê o token. |
| Sessão no servidor (id opaco no cookie) | Revogação melhor, mas exige armazenamento de sessões; o ganho não compensa neste tamanho. |
| Tenant dentro do JWT | Trocar de cafeteria exigiria reemitir o token, e um vínculo removido continuaria valendo até o token expirar. |
| Provedor externo de identidade | Mais recursos, mas esconde justamente o que este projeto quer demonstrar. |

## Consequências e limites conhecidos

- **Sem revogação antes do vencimento.** Desativar o usuário (`is_active = false`) vale na hora, pois é
  checado a cada requisição; trocar a senha ainda não invalida tokens já emitidos.
- **Sem limite de tentativas** (rate limit / bloqueio) por enquanto. É uma pendência antes do deploy.
- **O cadastro revela se um e-mail já existe** (409). Aceito para manter a experiência de cadastro simples.
- **CSRF:** `SameSite=Lax` bloqueia envios cross-site de POST/PUT/DELETE. Se o frontend ficar em outro
  site (não apenas outro subdomínio), será preciso revisar isso junto com o CORS, que ainda não foi configurado.
- **Segredo único (HS256):** trocar `JWT_SECRET` encerra todas as sessões.
- **`users` é legível pelo papel da API** (o login busca por e-mail). Fora do código de autenticação,
  nenhuma consulta deve selecionar `password_hash`.
