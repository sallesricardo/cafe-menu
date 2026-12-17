# ADR-001: Isolamento multi-tenant com Row-Level Security no PostgreSQL

- **Status:** aceita
- **Data:** 2026-12-16

## Contexto

O sistema atende várias cafeterias (tenants) na mesma aplicação. O dado de um tenant nunca pode
aparecer para outro, nem por um bug na API. O projeto é um portfólio mantido em poucas horas por
dia, então a solução precisa ser simples de operar (um banco, um conjunto de migrations) e
verificável por testes automatizados.

## Decisão

Um único banco e um único schema, com uma coluna `tenant_id` nas tabelas que pertencem a um tenant e
**Row-Level Security (RLS)** do PostgreSQL como camada que faz o isolamento.

1. **Contexto por transação.** A API executa `set_config('app.tenant_id', <id>, true)` no início de
   cada transação (`app/tenancy.py`). O terceiro argumento `true` faz o valor valer só até o fim da
   transação, então ele não vaza para outra requisição que reaproveite a mesma conexão do pool. Um
   listener `after_begin` reaplica o contexto se a sessão abrir outra transação no meio da requisição.
2. **Policies.** Cada tabela de tenant tem `ENABLE` e `FORCE ROW LEVEL SECURITY` e uma policy
   `tenant_isolation` com `USING` e `WITH CHECK` iguais a `tenant_id = (SELECT app_tenant_id())`.
   `app_tenant_id()` lê a configuração e devolve `NULL` quando ela está vazia, então **sem contexto
   nenhuma linha passa** (falha fechada). O `WITH CHECK` impede inserir ou mover linhas para outro tenant.
3. **Dois papéis no banco.**
   - `DB_USER`: dono do schema, roda as migrations.
   - `DB_CAFE_USER`: usado pela API em runtime, sem `SUPERUSER` e sem `BYPASSRLS`, só com
     `SELECT/INSERT/UPDATE/DELETE`. Superusuários e papéis com `BYPASSRLS` ignoram o RLS; o `FORCE`
     cobre o caso do dono da tabela.
4. **Tabelas globais.** `tenants` e `users` não têm RLS: o login e a busca do tenant pelo slug
   acontecem antes de existir um contexto. `memberships` tem RLS própria: lê-se o que é do usuário
   (`app.user_id`) ou do tenant atual; escreve-se só com contexto de tenant, para que ninguém
   consiga se tornar membro, ou promover o próprio papel, sem passar pela API (ver ADR-002).
5. **Sem `WHERE tenant_id = ...` no código.** Quem filtra é o banco. Repetir o filtro na aplicação
   esconderia a falta de RLS em vez de revelá-la.

## Alternativas consideradas

| Alternativa | Por que não |
| --- | --- |
| Filtro `WHERE tenant_id` na aplicação (inclusive via evento do SQLAlchemy) | Um esquecimento vaza dados, e não há como testar o isolamento de forma independente do código. |
| Schema por tenant | Isolamento forte, mas cada cafeteria nova exige migrations em N schemas, e o número de objetos no catálogo cresce com os tenants. |
| Banco por tenant | Melhor isolamento e restauração por cliente, porém custo operacional alto para o tamanho deste projeto. |

## Consequências

**Positivas**

- Um esquecimento na aplicação (consulta sem filtro) não vaza dados: o banco devolve só as linhas do tenant.
- Um único conjunto de migrations e um único pool de conexões.
- O isolamento é testado no nível do banco, como o papel real da API.

**Negativas e riscos conhecidos**

- **Não protege contra SQL arbitrário executado como papel da API.** Quem conseguir executar SQL
  (por exemplo, uma injeção) pode chamar `set_config` e trocar de tenant. A defesa aqui é usar
  sempre consultas parametrizadas/ORM e o menor privilégio possível.
- **`TRUNCATE` ignora RLS.** O papel da API não recebe esse privilégio, e um teste confere isso.
- **O autogenerate do Alembic não cria policies.** Cada tabela de tenant exige SQL manual na
  migration. Um teste falha se existir tabela com `tenant_id` sem `FORCE` e sem policy.
- **Existência de ids.** Inserir uma linha com o `id` de outra linha de outro tenant falha por chave
  duplicada, o que revela que aquele id existe. Os ids são UUIDs aleatórios e a API não deve aceitar
  ids vindos do cliente na criação.
- **`tenants` e `users` são legíveis pelo papel da API** (o cardápio público precisa do slug; o login
  busca por e-mail). `tenants` não deve receber colunas sensíveis sem revisão, e `password_hash` só
  pode ser selecionado no código de autenticação.
- **Operações entre tenants** (métricas globais, backoffice) vão exigir um caminho próprio com outro
  papel; não existem hoje.
- **Desempenho** não foi medido. Os índices das tabelas de tenant devem começar por `tenant_id`, e a
  policy usa `(SELECT app_tenant_id())` para o Postgres avaliar a função uma vez por consulta.
- Backup e restauração por cliente são mais trabalhosos do que com schema ou banco por tenant.

## Como é verificado

- `tests/test_rls.py`: RLS básico e a verificação de cobertura (toda tabela com `tenant_id` tem RLS forçada e policy).
- `tests/test_isolation.py`: JOIN, subselect, acesso por id, conflito de chave, e o que o papel da API **não** pode fazer (`TRUNCATE`, desligar o RLS, remover a policy, assumir o papel do dono).
- `tests/test_memberships_rls.py`: leitura por usuário e por tenant, e a impossibilidade de entrar em um tenant ou mudar o próprio papel só com contexto de usuário.
- `tests/test_tenant_context.py`: contexto por requisição, concorrência em um pool pequeno e rollback em caso de erro.
