# Solar CME Monitor

Projeto prático para estudar consumo de dados científicos, visualização e persistência de eventos de ejeção de massa coronal (CME) da API NASA DONKI.

> Este repositório é a versão pessoal de estudo. O projeto acadêmico colaborativo da organização NASA-CME está em [Nasa-Cme-Dashboard](https://github.com/nasa-cme/Nasa-Cme-Dashboard) e possui arquitetura e documentação próprias.

[![CI](https://github.com/murilotecoteco/cme-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/murilotecoteco/cme-dashboard/actions/workflows/ci.yml)

[Live Demo](https://solar-cme-monitor.vercel.app/) · [Código-fonte](https://github.com/murilotecoteco/cme-dashboard)

## Escopo e arquitetura

- O dashboard consulta os eventos CME, análises CMEAnalysis, tempestades GST e explosões FLR da NASA DONKI.
- Apenas o histórico de eventos CME é persistido em `public.cme_events`. GST e FLR são exibidos no dashboard e não fazem parte do histórico persistido.
- O frontend lê o histórico com a chave pública do Supabase. A ingestão usa a Edge Function `donki-sync` e a chave `service_role` exclusivamente no backend; o navegador não grava no banco.
- A Edge Function `donki-proxy` consulta DONKI, mantém cache privado por intervalo, tenta novamente falhas transitórias e serve cache stale quando todas as fontes estão indisponíveis.
- O workflow `.github/workflows/sync-cme.yml` agenda a ingestão CME diária e permite execução manual.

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

```bash
git clone https://github.com/murilotecoteco/cme-dashboard.git
cd cme-dashboard
npm ci
cp .env.example .env.local
npm run dev
```

Preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` em `.env.local`. Esses valores são públicos no frontend; **não coloque `service_role`, `NASA_API_KEY` ou `CME_SYNC_SECRET` em variáveis `VITE_*`**. A chave da NASA é opcional no backend; sem ela, a função usa `DEMO_KEY`, que possui limites menores.

Comandos de validação:

```bash
npm test
npm run lint
npm run build
git diff --check
```

## Configuração de ingestão e implantação

A configuração dos secrets e a aplicação da migration devem ser feitas somente por um mantenedor com acesso ao projeto Supabase e ao repositório GitHub.

1. Configure `NASA_API_KEY` (opcional) e `DASHBOARD_ORIGIN` (se necessário) na Edge Function `donki-proxy`. Configure `CME_SYNC_SECRET` na função `donki-sync`. `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` devem permanecer disponíveis apenas no ambiente server-side do Supabase.
2. Implante e teste as Edge Functions `donki-proxy` e `donki-sync`. Nunca copie a chave `service_role` para o frontend ou GitHub Actions.
3. Configure nos GitHub Actions secrets `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `CME_SYNC_SECRET`. O valor de `CME_SYNC_SECRET` deve ser idêntico ao configurado na função `donki-sync`. Execute o workflow manualmente e confira o resultado antes de ativar o cron como fonte de ingestão.
4. Revise e aplique a migration versionada `supabase/migrations/20261222162500_cme_events_and_rls.sql`. Ela preserva as linhas existentes, remove as policies anônimas observadas que concedem escrita ampla, mantém leitura pública do histórico CME e habilita RLS no cache interno. A migration deve ser aplicada depois de confirmar que a ingestão server-side funciona, para não interromper a atualização do histórico.
5. Após a migration, confirme no Supabase que `cme_events` mantém leitura pública e não permite escrita por `anon`, que `donki_cache` está protegido por RLS e que a execução agendada continua preenchendo os dados.

A migration é deliberadamente versionada e não deve ser substituída por alterações manuais não rastreadas. Não desabilite RLS nem adicione policies públicas de escrita para contornar falhas.

## Limitações e prontidão

- A disponibilidade, cobertura e limites da API NASA DONKI são externos ao projeto.
- Sem os secrets e a configuração server-side, a ingestão agendada não funciona; sem a migration, o banco continua com as policies atuais até a correção ser aprovada e aplicada.
- O projeto é educacional e de portfólio. Antes de uma release pública, valide CI, audit de dependências, Edge Functions e workflow, aplique a migration aprovada e verifique as policies RLS efetivas no Supabase.

## Licença

Projeto educacional e de portfólio.
