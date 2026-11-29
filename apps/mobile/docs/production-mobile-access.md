# Mobile app on production (salvemundi.nl)

Merging to `main` turns the native app backend on for production. Nothing has to be set by
hand: the deploy job in `.github/workflows/v7-stack.yml` writes the mobile settings into
`.env.prod`.

| | Acceptance (`acc.salvemundi.nl`) | Production (`salvemundi.nl`) |
| --- | --- | --- |
| `MOBILE_API_ENABLED` | Acceptance variable, default `false` | `true`; set Production variable `MOBILE_API_ENABLED=false` to switch it off |
| Who can sign in | Only `MOBILE_PILOT_ALLOWED_USER_IDS` (empty = nobody) | Every active account that can sign in on the website |
| Push notifications | Pilot (see `mobile-notifications-*.md`) | Off. Device registration returns `409 APNS_ENVIRONMENT_DISABLED`, preferences read as defaults |
| Apple app links (`/.well-known/apple-app-site-association`) | `MOBILE_APPLE_TEAM_ID` | `MOBILE_APPLE_TEAM_ID`, defaults to the same team as acceptance |
| Links in API responses | `https://acc.salvemundi.nl/...` | `https://salvemundi.nl/...` |

The rules live in `apps/frontend/src/server/mobile/policy.ts`. Only `ENV_NAME=acc` and
`ENV_NAME=prod` can enable the API; any other environment name keeps it off and keeps the pilot gate.

## Once, before the first production merge

1. Nothing in Entra ID: the app signs in through Better Auth, so Microsoft redirects to
   `https://salvemundi.nl/api/auth/callback/microsoft`, which the website already uses.
2. Point the App Store / TestFlight build of the iOS app at `https://salvemundi.nl` and add
   `applinks:salvemundi.nl` to its Associated Domains.

The production site is already public, so no Nginx Proxy Manager change is needed. The app's
own limits apply (20 logins per 5 minutes per IP, 10 registrations per 10 minutes per account,
per-admin scan limit). The acceptance-only NPM snippets in `../deployment/nginx-proxy-manager/`
are not used on production.

## Checks after the deploy

```sh
curl -s https://salvemundi.nl/api/mobile/v1/me                          # 401 JSON
curl -s https://salvemundi.nl/.well-known/apple-app-site-association     # 200 JSON with 66D4U5WW46.nl.salvemundi.ios
```
