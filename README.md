# Solar CME Monitor

Projeto prático para estudar consumo de dados científicos, visualização e persistência de eventos de ejeção de massa coronal (CME) da API NASA DONKI.

> Este repositório é a versão pessoal de estudo. O projeto acadêmico colaborativo da organização NASA-CME está em [Nasa-Cme-Dashboard](https://github.com/nasa-cme/Nasa-Cme-Dashboard) e possui arquitetura e documentação próprias.

[![CI](https://github.com/murilotecoteco/cme-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/murilotecoteco/cme-dashboard/actions/workflows/ci.yml)

[Live Demo](https://solar-cme-monitor.vercel.app/) · [Código-fonte](https://github.com/murilotecoteco/cme-dashboard)

## Escopo e arquitetura

- O dashboard consulta CME, CMEAnalysis, tempestades GST e explosões FLR da NASA DONKI.
- Apenas o histórico CME é persistido em `public.cme_events`. GST e FLR são exibidos no dashboard e não fazem parte do histórico persistido.
- O frontend lê o histórico com a chave pública do Supabase. A ingestão usa `donki-sync` e a chave `service_role` exclusivamente no backend; o navegador não grava no banco.
- `donki-proxy` consulta DONKI, mantém cache server-side por intervalo, tenta novamente falhas transitórias e serve cache stale quando todas as fontes falham. Considere `donki_cache` privada somente depois da migration de ACL/RLS ser aplicada e verificada.
- `.github/workflows/sync-cme.yml` oferece execução manual e cron diário às 03:17 UTC. O cron fica ignorado até definir a variável de repositório `CME_SYNC_ENABLED=true`; execução manual continua disponível para validação.
- `supabase/config.toml` configura `verify_jwt = true` para ambas as Edge Functions. O workflow de ingestão usa uma chave pública JWT legada compatível no bearer e um segredo adicional `CME_SYNC_SECRET`; nunca usa `service_role`.

## Onde cada linguagem é usada

- **JavaScript + JSX:** frontend React, componentes, estado e integração com APIs.
- **TypeScript:** Edge Functions Deno em `supabase/functions/`.
- **SQL:** schema, índices e políticas do Supabase/PostgreSQL, versionados em `supabase/migrations/`.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Frontend | React, Vite, JavaScript e JSX |
| Visualização | Recharts |
| Backend/Banco | Supabase e PostgreSQL |
| Funções server-side | Supabase Edge Functions, Deno e TypeScript |
| Testes | Vitest, Testing Library e jsdom |
| Deploy | Vercel e GitHub Actions |

## Desenvolvimento local

Requer Node.js `>=22.18.0` (o CI usa a linha 22), conforme as engines das ferramentas travadas no lockfile.

```bash
git clone https://github.com/murilotecoteco/cme-dashboard.git
cd cme-dashboard
npm ci
cp .env.example .env.local
npm run dev
```

Preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` em `.env.local`. Esses valores são públicos no frontend; a chave anon não substitui RLS nem grants do banco. Como as chamadas do navegador às Edge Functions usam `verify_jwt = true`, use uma chave pública JWT legada compatível para esse fluxo; não presuma que uma chave `sb_publishable_...` seja um JWT bearer. Nunca coloque `service_role`, `NASA_API_KEY` ou `CME_SYNC_SECRET` em variáveis `VITE_*`.

`NASA_API_KEY` é lida server-side por `donki-proxy` e `donki-sync`. Sem ela, ambas usam `DEMO_KEY`, sujeita aos limites divulgados pela NASA (30 requisições por hora e 50 por dia por IP). Para uso contínuo, configure uma chave NASA no ambiente de secrets das Edge Functions.

O CI usa `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` como secrets de build. Se não estiverem configurados, lint/testes/build ainda podem passar, mas o bundle de CI não valida a conexão do histórico ou do proxy. Isso é distinto dos secrets sem prefixo `VITE_` usados pelo workflow agendado.

Comandos de validação:

```bash
npm test
npm run lint
npm run build
git diff --check
deno check --no-lock supabase/functions/donki-proxy/index.ts
deno check --no-lock supabase/functions/donki-sync/index.ts
```

## Checklist seguro de implantação

**Não execute este checklist sem aprovação do mantenedor.** A migration altera policies e privilégios remotos; `supabase db push` pode aplicar todas as migrations pendentes. Revise sempre o alvo e o dry-run. A migration não apaga CME, mas reduz grants antigos de `service_role` nas duas tabelas; confirme antes que nenhuma integração externa dependa desses privilégios mais amplos.

### Preflight comum, somente leitura

```bash
supabase login
supabase link --project-ref "$PROJECT_REF"
supabase migration list --remote="$PROJECT_REF"
supabase db push --dry-run --remote="$PROJECT_REF"
```

O dry-run deve listar somente as migrations esperadas. Pare se houver migration desconhecida, divergência de histórico ou projeto-alvo incorreto. Consulte a [documentação Supabase de migrations](https://supabase.com/docs/guides/deployment/database-migrations).

Antes de uma migration em um banco existente, confira colunas/tipos/nullability/defaults, `cme_events.id uuid PRIMARY KEY`, `activity_id text NOT NULL` com índice único válido e não parcial, `donki_cache.cache_key text NOT NULL` com índice único válido e a existência de `public.donki_cache`:

```sql
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('cme_events', 'donki_cache')
ORDER BY table_name, ordinal_position;

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('cme_events', 'donki_cache')
ORDER BY tablename, indexname;
```

A migration aborta antes de alterar ACLs se as colunas esperadas, defaults, tabelas ou índices únicos de `activity_id`/`cache_key` estiverem ausentes/incompatíveis. Também para diante de policies não auditadas ou privilégios efetivos inesperados em roles que o gateway PostgREST (`authenticator`) pode assumir, incluindo roles customizadas de JWT; papéis internos globais não expostos pelo gateway não bloqueiam a migration. Investigue grants e memberships antes de qualquer retry. Não deduplique dados automaticamente.

### A. Upgrade do projeto existente

1. **Prepare secrets e funções sem ativar cron.** Configure `CME_SYNC_SECRET` no Supabase e no GitHub Actions; configure `NASA_API_KEY` (recomendado) como secret server-side das Edge Functions (é lida por proxy e sync). `DASHBOARD_ORIGIN` é opcional para permitir origens CORS adicionais. `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` permanecem apenas no ambiente Supabase.

   Depois de verificar o projeto vinculado, implante:

   ```bash
   supabase functions deploy donki-proxy --project-ref "$PROJECT_REF"
   supabase functions deploy donki-sync --project-ref "$PROJECT_REF"
   ```

   Não use `--no-verify-jwt`. O sync exige um JWT aceito pelo gateway e o header `x-cme-sync-secret`.

2. **Configure e execute o teste manual.** Nos GitHub Actions secrets use `SUPABASE_URL`, `SUPABASE_ANON_KEY` (JWT público legado compatível com `verify_jwt`) e `CME_SYNC_SECRET`, com o mesmo segredo configurado no Supabase. Nunca configure `SUPABASE_SERVICE_ROLE_KEY` nos Actions. O build do frontend usa separadamente `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.

   ```bash
   gh workflow run sync-cme.yml --ref main
   gh run list --workflow sync-cme.yml --limit 1
   gh run watch <RUN_ID> --exit-status
   ```

   Confirme resposta de sucesso, linhas CME inseridas/atualizadas e ausência de batches falhos. A janela é de 30 dias atrás até hoje (31 datas UTC inclusivas); batches têm até 100 eventos, usam `activity_id` para upsert idempotente e não apagam registros fora da janela. O cron permanece ignorado enquanto `CME_SYNC_ENABLED` não for `true`.

3. **Aplique a migration somente depois de aprovação específica.** Confirme novamente o estado das migrations e revise o dry-run. A migration `20261222211254_cme_events_and_rls.sql` preserva linhas, habilita RLS nas duas tabelas, remove as policies anônimas auditadas, mantém `SELECT` público no histórico e revoga grants de tabela/coluna para `PUBLIC`, `anon`, `authenticated` e `service_role` antes de conceder novamente apenas as operações usadas. O preflight falha diante de policies desconhecidas ou privilégios efetivos inesperados em roles assumíveis pelo `authenticator`; memberships herdadas nessas roles também são verificadas.

   ```bash
   supabase migration list --remote="$PROJECT_REF"
   supabase db push --dry-run --remote="$PROJECT_REF"
   # Pare se o dry-run listar algo além das migrations aprovadas.
   supabase db push --remote="$PROJECT_REF"
   ```

   O último comando pede confirmação interativa. Não teste escrita tentando inserir/atualizar/apagar/truncar; confira privilégios efetivos por SQL.

4. **Faça as verificações pós-migration** indicadas abaixo. Só então habilite o cron:

   ```bash
   gh variable set CME_SYNC_ENABLED --body true
   ```

   O gatilho `workflow_dispatch` funciona mesmo sem essa variável. Acompanhe o primeiro run agendado em Actions.

### B. Bootstrap de um projeto novo

Em um projeto novo ainda sem `donki_cache`/histórico, não é possível testar o sync antes de criar as tabelas. Após revisar alvo e dry-run, aplique as migrations em ordem (a primeira cria o cache e a segunda cria CME e instala ACL/RLS), configure secrets, implante as funções, rode o workflow manual e faça as mesmas verificações pós-migration. O `supabase db push --remote="$PROJECT_REF"` aplica migrations pendentes por timestamp; pare se o dry-run incluir qualquer mudança não aprovada. Habilite `CME_SYNC_ENABLED=true` somente depois do smoke test.

### Verificações pós-migration sem escrita

No SQL Editor do Supabase, ou com um cliente somente leitura autorizado, confira RLS e policies:

```sql
SELECT c.relname, c.relrowsecurity
FROM pg_class AS c
JOIN pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('cme_events', 'donki_cache')
ORDER BY c.relname;

SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('cme_events', 'donki_cache')
ORDER BY tablename, policyname;
```

Esperado: RLS habilitado nas duas tabelas; somente a policy `cme_events_public_read` (`SELECT` para `anon` e `authenticated`) em `cme_events`; nenhuma policy em `donki_cache`.

Confira privilégios **efetivos**, inclusive `TRUNCATE` e direitos que possam vir de memberships de papéis:

```sql
WITH roles(role_name) AS (
  VALUES ('anon'), ('authenticated'), ('service_role')
), tables(table_name) AS (
  VALUES ('cme_events'), ('donki_cache')
)
SELECT role_name, table_name,
       has_table_privilege(role_name, format('public.%I', table_name), 'SELECT') AS can_select,
       has_table_privilege(role_name, format('public.%I', table_name), 'INSERT') AS can_insert,
       has_table_privilege(role_name, format('public.%I', table_name), 'UPDATE') AS can_update,
       has_table_privilege(role_name, format('public.%I', table_name), 'DELETE') AS can_delete,
       has_table_privilege(role_name, format('public.%I', table_name), 'TRUNCATE') AS can_truncate
FROM roles CROSS JOIN tables
ORDER BY role_name, table_name;
```

Esperado: `anon`/`authenticated` têm apenas `SELECT` em `cme_events` e nenhum privilégio em `donki_cache`; `service_role` tem `SELECT/INSERT/UPDATE` em CME e `SELECT/INSERT/UPDATE/DELETE` no cache, sem `TRUNCATE`. Verifique que o frontend continua lendo o histórico e que outra execução manual atualiza CME.

## Limitações e prontidão

- A disponibilidade e cobertura da NASA DONKI são externas. A documentação NASA mostra filtros `startDate`/`endDate` para CME e CMEAnalysis, sem parâmetros de paginação documentados para esses endpoints; por isso o sync limita a janela a 31 datas UTC inclusivas. Consulte [NASA Open APIs](https://api.nasa.gov/) antes de ampliar a janela ou implementar paginação.
- O proxy mantém cache por 15 minutos e remove entradas com mais de 7 dias em uma rotina sob demanda. A seção `pg_cron` da migration histórica é apenas exemplo comentado; não representa um cron ativo.
- `donki-proxy` é uma função de leitura pública: CORS restringe navegadores, não autentica consumidores, e hoje não há rate limit por cliente. O limite de intervalo é 365 datas UTC, mas chamadas com intervalos distintos podem consumir a quota NASA; antes de ampliar exposição/uso, configure rate limiting na plataforma ou reduza o limite.
- Em falha parcial de persistência, batches bem-sucedidos permanecem gravados, o sync retorna HTTP 502 e o workflow falha de forma visível; reexecutar o intervalo é seguro enquanto a constraint única `activity_id` estiver presente.
- Sem secrets e deploy server-side, a ingestão não funciona. Enquanto a migration de ACL/RLS não estiver aplicada e verificada no alvo, **não assuma** que as tabelas estejam protegidas para clientes; o código local não altera o banco remoto.
- O projeto é educacional e de portfólio. Faça backup/export conforme a política do mantenedor e revise o destino e o dry-run antes de qualquer migration de produção.

## Licença

Projeto educacional e de portfólio.
