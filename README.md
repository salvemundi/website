# Salve Mundi V7 Monorepo

Welkom bij de broncode van Salve Mundi V7.
Dit project is een moderne monorepo-architectuur voor studievereniging Salve Mundi, gebouwd met Next.js (App Router), Mantine UI v9, Drizzle ORM, Directus CMS en Fastify microservices.

## Project Structuur

De repository is ingericht als een monorepo (Bun workspaces in de root-`package.json`):

- **`/apps/frontend`**: De hoofdapplicatie gebouwd met Next.js 16 (App Router) en Mantine UI v9.
  Bevat de publieke website, het ledenportaal en het beheerderspaneel (`/beheer`).
- **`/apps/services`**: Diverse Fastify-microservices (draaien op Bun; Mobile Notifications op Node) voor specifieke taken (Finance, Azure Sync, Mail, Azure Management, Monitoring, Mobile Notifications).
- **`/infrastructure`**: Docker Compose configuraties voor de core infrastructuur (PostgreSQL, Redis, Directus).
- **`/packages`**: Gedeelde packages zoals `@salvemundi/db` (Drizzle schema & client) en `@salvemundi/validations` (Zod v4 schema's).

## Technologie Stack

- **Runtime & Build**: Bun 1.5.0 (package manager, frontend- en service-runtime, `bun check`), Node.js 26 (`next dev` en `next build`), TypeScript 6.0 / 7.0.
- **Frontend**: Next.js 16.4 (Turbopack), React 19, Mantine UI v9 (`@mantine/core`, `@mantine/dates`, `@mantine/notifications`), Tailwind CSS 4, MapLibre GL JS v6, Better Auth.
- **Design System**: Centrale Salve Mundi Brandguide-configuratie in `apps/frontend/src/lib/config/theme.ts` (`BRAND_COLORS`, `salveMundiTheme`, `salveMundiCssResolver`) en `apps/frontend/src/app/globals.css`.
- **Backend/CMS**: Directus 11, Fastify 5.
- **Database**: PostgreSQL via Drizzle ORM (`@salvemundi/db`).
- **Caching & Sessies**: Redis.
- **Monitoring**: Uptime Kuma (geautomatiseerde socket provisioning & Discord webhooks).
- **Infrastructuur & CI/CD**: Docker, Nginx Proxy Manager, GitHub Actions.

## Package Management & Security (Bun)

Deze monorepo hanteert strikte regels via `package.json` en `bunfig.toml` om compatibiliteit, snelheid en veiligheid te garanderen:

- **`packageManager`**: Legt de Bun-versie vast (`bun@1.5.0`), zodat iedereen met dezelfde versie installeert.
- **`catalog:`** (`workspaces.catalog`): Centraliseert gedeelde versies (`drizzle-orm`, `zod`, `fastify`, `ioredis`, `eslint`, `typescript`, enz.) over alle workspaces heen.
- **`minimumReleaseAge` & `trustLockfile`**: Nieuwe of bijgewerkte packages worden pas na 24 uur (`86400` s in `bunfig.toml`) geaccepteerd ter bescherming tegen supply-chain aanvallen.
- **`overrides`**: Dwingt specifieke, veilige versies af van transitieve dependencies over de gehele monorepo.
- **`trustedDependencies`**: Bun draait standaard geen post-install scripts; alleen packages in deze lijst (nu `sharp`) mogen dat.

## Lokale Ontwikkeling

### Vereisten

- Bun 1.5.0
- Node.js ≥ 26 (voor `next dev` en `next build`)
- Docker met Docker Compose

### Eerste keer opzetten

1.  **Clone de repository**:

    ```bash
    git clone https://github.com/salvemundi/website.git
    cd website
    ```

2.  **Installeer dependencies**:

    ```bash
    bun install
    ```

3.  **Configureer de frontend**.
    De standaardwaarden passen bij de lokale Docker-omgeving:

    ```bash
    cp apps/frontend/.env.example apps/frontend/.env.local
    ```

4.  **Start Postgres, Redis en Directus** (`infrastructure/dev/docker-compose.yml`).
    Het commando wacht tot alles gezond is:

    ```bash
    bun dev:infra
    ```

5.  **Maak de tabellen van de website aan**.
    Directus maakt bij de eerste start zijn eigen systeemtabellen aan.
    Dit script genereert de overige tabellen uit `packages/db/drizzle/schema.ts` en voegt de profielvelden toe aan `directus_users`.
    Het is veilig om het opnieuw te draaien:

    ```bash
    bun dev:db:init
    ```

6.  **Vul de database met voorbeelddata**.
    Het script laadt commissies, activiteiten, clubs, sponsors en meer, deels overgenomen van salvemundi.nl en deels verzonnen.
    Leden en (oud-)bestuursleden zijn fictief en hebben geen foto.
    De afbeeldingen worden via Directus geïmporteerd van salvemundi.nl.
    Elke run wist de geseede tabellen en vult ze opnieuw. Herstart `bun dev` als die al draait, anders toont de cache nog de oude data:

    ```bash
    bun dev:db:seed
    ```

7.  **Start de development server**.
    Dankzij directe `.ts`-exports op `@salvemundi/db` en `@salvemundi/validations` hoef je packages niet eerst apart te builden om Next.js of de services te starten (zie #374).
    Draai Next.js op http://localhost:3000 (en optioneel alle TypeScript-microservices via `bun dev:services`):

    ```bash
    bun dev
    # optioneel in een tweede terminal voor de microservices:
    bun dev:services
    ```

    _(Het `predev`/`prebuild` script `sync:maplibre-worker` kopieert automatisch de MapLibre v6 worker-bestanden naar `apps/frontend/public/map/worker/`.)_

### Lokale omgeving

| Dienst   | Adres                 | Inlog                                                                         |
| -------- | --------------------- | ----------------------------------------------------------------------------- |
| Website  | http://localhost:3000 | Microsoft-login werkt lokaal niet zonder echte Entra-gegevens in `.env.local` |
| Directus | http://localhost:8055 | `admin@example.com` / `admin`                                                 |
| Postgres | `127.0.0.1:5432`      | `salvemundi` / `salvemundi`, database `salvemundi`                            |
| Redis    | `127.0.0.1:6379`      | wachtwoord `salvemundi`                                                       |

Zonder `bun dev:db:seed` is de database leeg en laden pagina's zonder inhoud.

De microservices in `apps/services` zijn optioneel.
Zet hun URL's in `.env.local` (zie `apps/frontend/.env.example`) als je aan betalingen, mail of Azure-synchronisatie werkt.

### Stoppen en opnieuw beginnen

```bash
bun dev:infra:down                                                # containers stoppen, data blijft bewaard
docker compose -f infrastructure/dev/docker-compose.yml down -v   # alles wissen, daarna weer vanaf stap 3
```

## Deployment

Het project maakt gebruik van GitHub Actions voor geautomatiseerde deployment:

- **`v7-core.yml`**: Kern-infrastructuur (PostgreSQL, Redis, Directus).
- **`v7-stack.yml`**: Applicatielaag (Frontend & Microservices).
- **`monitoring.yml`**: Uptime Kuma monitoring service.

## Beveiliging & Bijdragen

- Geen hardcoded fallback-secrets in broncode; alle geheimen worden via environment-variabelen / GitHub Secrets beheerd.
- Werk via een feature branch vanaf `acceptance` en dien een Pull Request in naar `acceptance` voor review door andere developers. Daarna gaat `acceptance` via een Pull Request naar `main`. De `dev` branch is optioneel, om op een server met testdata te testen.

_Copyright © Salve Mundi_
