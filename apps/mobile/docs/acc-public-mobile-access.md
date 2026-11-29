# Opening the mobile API on acc.salvemundi.nl (VPN stays for the website)

acc.salvemundi.nl is reachable only over the NetBird VPN. The iPhone app needs a few
paths to work from the public internet. This page says where the restriction lives,
which paths open, and what an operator has to do on the server. The config files are in
[`../deployment/nginx-proxy-manager/`](../deployment/nginx-proxy-manager/) and were
syntax- and behaviour-tested against nginx 1.24 with an NPM-shaped server block.

## Where the VPN restriction lives

It is not in this repository. The stack's containers have no published ports
(`docker-compose.yml`) and sit on the external `proxy-network`, served by
**Nginx Proxy Manager (NPM)** on the acc server. The VPN rule is therefore one of:

1. an NPM **Access List** (allow the NetBird range, e.g. `100.64.0.0/10`, deny all)
   attached to the `acc.salvemundi.nl` proxy host (most likely);
2. a host firewall rule that only accepts 443 from the VPN interface; or
3. DNS: `acc.salvemundi.nl` resolving only to the server's NetBird IP.

Path-based opening only works for (1). For (2) and (3), first make 443 (and 80 if
Let's Encrypt uses HTTP-01) reachable from the internet for this host and keep the
filtering in NPM, because a network firewall cannot tell paths apart.

## Public paths (everything else keeps the VPN rule)

| Path | Why public | Rate limit per client IP |
| --- | --- | --- |
| `/api/mobile/v1/*` | Native app API, incl. `/auth/*` and `/payment-return` (Mollie return for app payments) | 300/min, burst 60 |
| `/api/mobile/v1/auth/*` | Login start/exchange/complete/logout | 10/min, burst 10 |
| `/api/mobile/v1/activities/{id}/registrations` | Registering | 10/min, burst 5 |
| `/api/mobile/v1/admin/activities/{id}/scan` | Door scanning (several scans per second at busy doors) | 120/min, burst 60 |
| `/api/auth/callback/microsoft` (GET/POST only) | Microsoft redirect target for `/auth/start` (Better Auth, basePath `/api/auth`) | 10/min, burst 10 (shares the auth zone) |
| `/.well-known/apple-app-site-association` | Apple fetches it for app links | 300/min |
| `/api/finance/webhook/mollie` (POST only) | Mollie calls it; was VPN-only before, so acc webhooks could not arrive | 300/min |

Activity images reach the app through `/api/mobile/v1/activities/event:{id}/image`, which only
serves the image of a published activity. `/api/assets/*` stays behind the VPN because it
proxies any Directus file by ID. Admin views of draft or scheduled activities still use
`/api/assets/*`, so those images only load on the VPN until the activity is published.

Website Mollie returns (`/activiteiten/bevestiging`, `/lidmaatschap/bevestiging`, ...)
stay behind the VPN: only VPN users start website payments on acc. Other `/api/auth/*`
paths stay VPN-only; the app's sign-in starts server-side.

These proxy limits come on top of the app's own: 20 login requests per 5 minutes per IP,
10 registrations per 10 minutes per account, and the per-admin scan limit.

The public locations overwrite `X-Forwarded-For` with the real peer address. NPM's
default appends to it, which let a client choose the IP that the app rate-limits on.
If Cloudflare or another proxy ever sits in front of NPM, replace `$remote_addr` with
the real-IP module setup for that proxy.

## Access logs

The public locations log to `/data/logs/acc-public_access.log` with the
`acc_public_redacted` format: status, method, host, **path without query string**,
client IP, size and time. Query strings are dropped because they carry the OAuth `code`,
the payment-return `?t=` token and member search terms. The APNs device token in
`/api/mobile/v1/devices/{token}` is replaced with `[redacted]`. Headers (bearer tokens)
and bodies (QR codes, PKCE verifiers) are not logged by NPM or by this format. The app
itself only logs error names for mobile requests (`server/mobile/http.ts`).

The VPN-only part of the site still uses NPM's default log, which includes query
strings (for example the merch `?token=`). That is unchanged and only reachable for VPN
users.

## Pilot sign-in allowlist

Acceptance uses production member data, so only approved ICT test accounts may use the
app. Set the GitHub **Acceptance** environment variable `MOBILE_PILOT_ALLOWED_USER_IDS`
to their `directus_users.id` UUIDs, comma-separated, and redeploy. The deploy writes it
into `.env.acc`.

- Checked at Microsoft callback (before a grant is issued), at credential exchange, and
  on every authenticated request.
- Empty, `*` or any malformed entry: nobody can sign in (fails closed).
- Removing an ID blocks that account's existing app sessions on the next request.
- Blocked accounts get `403 {"error":{"code":"pilot_not_allowed"}}`.

To find a UUID (on the acc database, VPN):
`SELECT id, email FROM directus_users WHERE email IN ('ict-test1@salvemundi.nl');`

## Operator steps (on the acc server, in order)

1. In NPM, open the `acc.salvemundi.nl` proxy host and confirm the VPN Access List is
   set there (Details or Access tab). Note the forward host/port (`v7-acc-app` : 3000).
2. Copy `http_top.conf` to `/data/nginx/custom/http_top.conf` in the NPM data volume
   (append if it exists) and `acc-public-proxy.conf` to
   `/data/nginx/custom/acc-public-proxy.conf`.
3. Paste `acc-advanced.conf` into the proxy host's Advanced > Custom Nginx Configuration
   and save. NPM runs `nginx -t`; if it reports an error, the host goes offline in NPM:
   remove the snippet and send the error.
4. Make sure 443 is reachable from the internet for this host (see "Where the VPN
   restriction lives").
5. In Entra ID, check that `https://acc.salvemundi.nl/api/auth/callback/microsoft` is a
   registered redirect URI of the website app registration.
6. Set `MOBILE_PILOT_ALLOWED_USER_IDS` (above) and redeploy acceptance.

## Checks from outside the VPN (phone on mobile data, or VPN off)

```sh
# Expect 403 (website stays private)
curl -s -o /dev/null -w '%{http_code}\n' https://acc.salvemundi.nl/
# Expect 401 JSON (public, no token)
curl -s https://acc.salvemundi.nl/api/mobile/v1/me
# Expect 200 JSON when MOBILE_APPLE_TEAM_ID is set
curl -s https://acc.salvemundi.nl/.well-known/apple-app-site-association
# TLS: issuer must be a public CA (e.g. Let's Encrypt), dates current, name matches
openssl s_client -connect acc.salvemundi.nl:443 -servername acc.salvemundi.nl </dev/null 2>/dev/null \
  | openssl x509 -noout -issuer -subject -dates -ext subjectAltName
# Expect 429 after ~11 quick requests
for i in $(seq 15); do curl -s -o /dev/null -w '%{http_code} ' 'https://acc.salvemundi.nl/api/mobile/v1/auth/start'; done
```

iOS rejects internal or self-signed CAs for app links and App Transport Security. If the
issuer is not a public CA, request a Let's Encrypt certificate for the host in NPM (SSL
tab). With the site VPN-only, HTTP-01 needs port 80 public; otherwise use a DNS challenge.

Then on the acc server, `tail /data/logs/acc-public_access.log` and check that no line
contains `?`, a token or a device token.
