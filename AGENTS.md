# Salve Mundi website: agent notes

Shared instructions for every AI agent and editor. `CLAUDE.md` only imports this file: edit `AGENTS.md`.
README.md (Dutch) = setup, stack and local environment. This file = where and how to change things.
Changes go through a normal PR. Keep it short: only what an agent can't guess, no summaries of code. Moved or renamed something listed here → update it in the same PR.

## Commands

```bash
bun install --frozen-lockfile
bun run type-check:frontend            # types, only apps/frontend
bun run type-check:backend             # types, only services and packages
bun run type-check                     # types, both
bun run lint:frontend                  # lint, only apps/frontend
bun run lint:backend                   # lint, only services and packages
bun run lint                           # lint, both
bun test --isolate ./tests/<x>.test.ts # one test file
bun run test                           # all tests
bun run knip                           # unused files, exports, dependencies; CI fails on it
bun run build:frontend                 # takes minutes; needs apps/frontend/.env.local (copy .env.example)
bun run build                          # frontend and services
bun dev:infra                          # local Postgres, Redis, Directus
bun dev:db:init
bun dev:db:seed                        # pages are empty without it
bun dev                                # local site
```

Before opening a PR: run only the checks and tests that fit what you touched: `:frontend` or `:backend` when you changed one side, both when you changed `packages/`. CI runs everything.
`build:frontend` only for changes that types and lint can't judge: new pages or routes, `"use client"`/`"use server"` boundaries, `next.config`, dependencies.

## Map

- `apps/frontend/src/`
  - `app/`: `(public)`, `(secure)` (members), `beheer` (board and committee management), `api`.
  - `components/islands/<domain>/`: interactive client parts. `components/ui/`, `shared/ui/` (`PageHeader`, `MarkdownEditor`, ...): shared building blocks, look here before writing a new one.
  - `server/actions/`: server actions, wrapped by `action-wrapper.ts`: `withAction` (public), `withMemberAction`, `withBeheerAction`, reads `withQueryAction`, `withBeheerQueryAction`. `server/queries/<domain>/`: database reads.
  - `server/auth/auth-utils.ts`: `requireBeheerFeature(feature)`, `resolveBeheerAccess()`, `getEnrichedSession()`. `server/security/`: `SessionService`, headers.
  - `shared/lib/permissions-config.ts`: `COMMITTEES`, `FEATURE_ACCESS` = the only source of beheer access.
  - `lib/config/`: `routes.ts` (`ROUTES`, `SITE_ROUTES`, `PUBLIC_ROUTES`), `feature-flags.ts`, `theme/` (colors, Mantine theme).
  - `proxy.ts`: login redirect, CSP nonce, CDN cache for `CACHEABLE_PUBLIC_EXACT_PATHS`.
- `apps/services/`: `finance-service` (Mollie), `mail-service` (templates in `src/templates/`), `azure-sync-service`, `azure-management-service`, `mobile-notification-service`, `mcp-service`, `monitoring-service`.
- `apps/mobile/`: deployment, docs and tests of the mobile API; the API itself is `apps/frontend/src/server/mobile/`.
- `packages/db`: `drizzle/schema.ts` = source, `src/schema.ts` re-exports it, migrations `drizzle/000X_*.sql`. `packages/validations/src/schema/*.zod.ts`: shared zod schemas. `packages/logging`: audit events (`src/registry.ts`), sanitizing.
- `infrastructure/`: core compose files (`dev/` = local; `dev-server/`, only on the `dev` branch = dev.salvemundi.nl). `.github/workflows/v7-stack.yml`: checks, images, deploy.

## Data flow

- Form or button → server action (wrapper: session, permission, rate limit, zod, audit log) → `@salvemundi/db` → revalidate.
- Payment: Mollie → `app/api/finance/webhook/mollie` → `finance-service` → Redis stream `v7:events` → `src/services/event-listener.ts` in `mail-service` and `azure-sync-service`.

## Recipes

- **Beheer page**: route in `app/beheer/<x>/` → feature + committees in `permissions-config.ts` → actions through `withBeheerAction`/`withBeheerQueryAction` with that `feature`. Start the page with `await guardBeheerPage(feature)` (`server/auth/beheer-page-guard.ts`): the layout only checks for any beheer access.
- **Public page**: route in `app/(public)/` → `routes.ts`, else visitors get the login redirect. CDN cache only if the HTML has no user data: `proxy.ts`.
- **Column or table**: `packages/db/drizzle/schema.ts` → `bun run --filter @salvemundi/db generate` → commit the generated SQL and `meta/` → zod schema → queries and actions. Deploys run the migrations, and `acceptance` shares the production database: a migration reaches production at the merge to `acceptance`, so it must work with the code still on `main`. Run it locally or on `dev` first.
- **Audit event**: `packages/logging/src/registry.ts` + the count in `packages/logging/test/registry.test.ts` → `audit` option of `withBeheerAction`.
- **Mail**: template in `mail-service/src/templates/` → route or event that sends it.
- **Dependency**: version shared by workspaces → `catalog` in the root `package.json`. Versions younger than a day are refused (`minimumReleaseAge`).

## Rules

- One central place per concern: extend the existing wrapper, component, config or schema instead of adding a second one.
- Hard cutover: replace old code and remove it in the same change, no fallbacks or compatibility layers.
- UI: Mantine components and theme colors. ESLint rejects raw HTML tags in JSX, `className` and manual `radius` on Mantine components, hex colors and `<Suspense>`.
- Every server action and API route checks access on the server; hiding a button is not a check. Validate input with zod.
- Type-safe: no `any`, no `@ts-ignore`, no non-null `!`. Fix errors and warnings in files you touch, never `eslint-disable`.
- No `console.*`: `safeConsoleError` or the logger. Never log personal data.
- No secrets or fallback secrets in code, never commit `.env*` (only the `.env.example` files).
- User-facing text in Dutch.
- Naming: `beheer` or the exact committee/permission name in new code, never `admin`, `staff` or `moderator`. Exception: the mobile API (`server/mobile/`, `api/mobile/v1/admin/`) already uses `admin`; don't rename it.
- Tests: `node:test` + `node:assert/strict` in `apps/frontend/src/` and `mobile-notification-service`; elsewhere follow the neighbouring tests (mostly `bun:test`). Changed `packages/`, `server/security/` or `action-wrapper.ts` → `bun run test`.
- PRs small and about one subject.
- Commits: conventional with scope, Dutch or English: `fix(camera): ...`.

## Roles

- Guest, member (`isActiveMember()` from `@salvemundi/validations`, checks status and expiry date), committee member, committee leader, board (`BESTUUR`), candidate board (`KANDI`, same permissions as the board), `ICT` (access to everything).
- Teams (`TEAM_GROUP_IDS`: `WEBSHOP`, `COBO`, `CAMERA`) give access like a committee but don't count as one.
- `/beheer`: only `ICT` and users with at least one feature in `FEATURE_ACCESS`. Leader-only actions: `isLeader` from `requireBeheerFeature`.

## Branches

- Branch from `acceptance` → test locally (`infrastructure/dev/`) → PR to `acceptance` → PR `acceptance` to `main` (release). Never push directly to `dev`, `acceptance` or `main`.
- `dev` is optional: for testing on a server or together with others.
- Each branch deploys on push, when paths listed in `v7-stack.yml` change:
  - `dev` (dev.salvemundi.nl): own database, Redis and Directus on the server with test data. Create test activities, members etc. here or locally. Public.
  - `acceptance`: production database and Directus, Mollie in test mode. Final check with real data; what you change here is live. Not public.
  - `main`: production.
- CI checks and builds PRs to all three, when paths listed in the workflow change; docs or `infrastructure/` alone don't trigger it.

## Pitfalls

- Everything runs on Bun, Node is not needed. CLIs with a Node shebang (`next`, `knip`, `drizzle-kit`) need `bun --bun <cli>`, otherwise they start Node when it is installed. In a script with the same name as the CLI: `bunx --bun`, else it calls itself.
- `apps/frontend/Dockerfile` only packages the output of `next build` and smoke-tests `sharp` from it. The Bun version is in `packageManager` and in every Dockerfile.
- `bun run db:sync` is broken: it calls `packages/db/scripts/normalize-schema.mjs`, which was never committed (`scripts/` is in `.gitignore`).
- Microsoft login doesn't work locally without real Entra credentials in `.env.local`.
