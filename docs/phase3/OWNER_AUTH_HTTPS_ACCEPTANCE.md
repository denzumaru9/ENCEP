# Phase 3 — HTTPS Owner Authentication Acceptance Checklist

Status: prepared for deployment validation; **not evidence of a live deployment**.

This checklist covers the external configuration and live acceptance gates that cannot be proven by repository CI alone. Do not put credential values in this file, Git, issue comments, browser-visible configuration, APKs, or chat.

## 1. Runtime configuration

### Orchestrator (server-side secrets / environment)

Configure these values only in the hosting provider's protected runtime settings:

| Variable | Required value |
|---|---|
| `ENCEP_AUTH_ORIGIN` | Exact public HTTPS origin of the web app, e.g. `https://app.example.com` |
| `ENCEP_WEBAUTHN_RP_ID` | Hostname only, e.g. `app.example.com`; must match the origin host or a parent domain |
| `GITHUB_CLIENT_ID` | OAuth App client ID |
| `GITHUB_CLIENT_SECRET` | OAuth App client secret; secret storage only |
| `GITHUB_OWNER_ID` | Numeric GitHub user ID allowed to own this ENCEP instance |
| `GITHUB_CALLBACK_URL` | Exact callback URL: `<ENCEP_AUTH_ORIGIN>/auth/github/callback` |
| `DATABASE_URL` | Protected PostgreSQL connection string |
| `REDIS_URL` | Protected Redis connection string, if required by the selected runtime |

The GitHub OAuth App's Authorization callback URL must exactly equal `GITHUB_CALLBACK_URL`. The configured GitHub owner ID is a numeric account ID, not a login name.

### Cloudflare Worker (non-secret runtime binding)

Configure `ENCEP_ORCHESTRATOR_URL` as the HTTPS origin of the Orchestrator, with no path, query, credentials, or trailing route. The Worker uses this server-side binding for both the same-origin `/auth/*` proxy and `/socket.io/*` upgrade proxy.

Do not add OAuth secrets to `wrangler.jsonc`, `[vars]`, `NEXT_PUBLIC_*`, or any browser bundle. Keep the binding and Orchestrator credentials in their respective provider runtime controls.

## 2. Configuration consistency checks

- [ ] Web app is served from the intended HTTPS origin.
- [ ] `ENCEP_AUTH_ORIGIN` equals that exact origin.
- [ ] `ENCEP_WEBAUTHN_RP_ID` is the intended hostname and matches the origin.
- [ ] OAuth callback URL, GitHub OAuth App callback, and application route match exactly.
- [ ] `ENCEP_ORCHESTRATOR_URL` points to the reachable HTTPS Orchestrator origin.
- [ ] PostgreSQL and Redis connectivity are verified from the Orchestrator runtime.
- [ ] Required Prisma migrations are reviewed and applied to a non-production test database first. Production migration requires separate explicit approval.
- [ ] No credential values appear in repository files, build artifacts, browser configuration, logs, or APK.

## 3. Live HTTPS acceptance matrix

Run only against a designated test/staging environment first. Record timestamp, deployment revision, sanitized result, and evidence reference; never record tokens, cookies, authorization codes, or secret values.

| Test | Expected result |
|---|---|
| `GET /auth/me` without a session | `401`, unauthenticated |
| `GET /auth/github/start` | Redirect to GitHub with state and PKCE S256; short-lived state/verifier cookies are Secure and HttpOnly |
| OAuth callback with invalid, missing, expired, or replayed state | Rejected; no owner session issued |
| OAuth login from a non-allowlisted GitHub account | `403`; no owner session issued |
| OAuth login from the configured numeric GitHub owner ID | Redirects to app and issues Secure, HttpOnly session cookie plus CSRF cookie |
| Passkey registration with trusted origin and required user verification | Credential stored for the configured owner |
| Passkey registration with wrong origin, invalid challenge, or replay | Rejected |
| Passkey authentication with valid credential | Session issued; challenge consumed once |
| Passkey authentication with wrong RP ID/origin or replayed challenge | Rejected |
| Authenticated same-origin WebSocket upgrade | Connects and receives only owner-scoped session/event/status data |
| WebSocket upgrade without session, with expired/revoked session, or untrusted origin | Rejected |
| Owner session requests another owner's session ID in a test fixture | No data returned or mutation performed |
| Logout without valid CSRF token | Rejected |
| Logout with valid CSRF token | Session revoked, cookies cleared, subsequent HTTP and WebSocket authentication rejected |
| Worker auth proxy and WebSocket proxy | Preserve required cookies, Origin, and individual Set-Cookie headers; no cross-origin browser API dependency |

## 4. Evidence and sign-off

- [ ] Exact deployed web and Orchestrator revisions recorded.
- [ ] OAuth callback and owner allowlist tests passed over HTTPS.
- [ ] Passkey registration and authentication passed on a real supported authenticator/browser.
- [ ] Same-origin WebSocket upgrade and owner scoping passed.
- [ ] Logout/revocation verified for both HTTP and WebSocket.
- [ ] Negative tests (invalid origin, CSRF, challenge replay, expired/revoked session, unauthorized owner) passed.
- [ ] Independent security review completed.
- [ ] Owner reviewed the evidence and explicitly accepted Phase 3.

## 5. Current repository evidence and limitations

- Historical code head `9355e741d9a8de89775a59448f1734e83c3bd490` passed its Workspace Validation, ECEP-S5 Quality and Security Gate, and Phase 1 SmartMock shared fixtures workflows; these results apply only to that SHA.
- Latest verified PR head `b39c280bc33410baa15df16a9754e1b63884b1a1` (2026-12-16): Orchestrator Container Build run `49643954028`, ENCEP Workspace Validation run `49643953985`, ECEP-S5 Quality and Security Gate run `49643954053`, and Phase 1 SmartMock shared fixtures run `49643954039` all completed successfully. The container workflow built without pushing, migrated ephemeral CI PostgreSQL, connected to ephemeral Redis/PostgreSQL, and passed `/health`; Workspace Validation also built the OpenNext Worker bundle and Android debug APK. ECEP-S5 passed dependency audit, full-history secret scan, isolated container checks, and exact-branch lockfile re-verification. These results do not prove live HTTPS OAuth/WebAuthn, deployed WebSocket forwarding, production database connectivity, or physical-device testing.
- CI includes code-level tests and an OpenNext Cloudflare Worker bundle build; this does not prove live OAuth, passkey, HTTPS, WebSocket upgrade, production database, or physical-device behavior.
- The current owner bootstrap is configured for one primary GitHub owner identity. Do not describe this implementation as a general multi-account Creator tenancy system.
- Phase 3 remains active until the live gates above are evidenced and the owner accepts the phase.


## 6. Read-only Cloudflare deployment inventory — 2026-12-16

Observed through the connected Cloudflare account API; this section records names/status only and contains no secret values.

- Worker `encep` exists and has an active `workers.dev` hostname: `encep.denzumaru.workers.dev`.
- The deployed Worker has 100% traffic on the inspected version and has the `ASSETS` static-assets binding only.
- The deployed Worker settings report no `ENCEP_ORCHESTRATOR_URL` binding and no Worker secret bindings.
- The Worker architecture scan found no configured custom domain, route, D1, KV, Durable Object, queue, or incoming service binding for this Worker.
- The account inventory returned no Pages projects, zones, or D1 databases.
- Repository `apps/web/wrangler.jsonc` also declares only the static `ASSETS` binding. The auth proxy reads `ENCEP_ORCHESTRATOR_URL` from Cloudflare runtime context, so the missing deployed binding is a concrete blocker for live auth proxying and WebSocket forwarding.
- No Cloudflare setting was changed during this inspection. Do not interpret the existing workers.dev static deployment as an operational authenticated ENCEP backend.

## 7. Free-tier runtime constraints (planning evidence, 2026-12-16)

- Cloudflare Workers Free currently documents 100,000 requests/day, 10 ms CPU time per invocation, and 128 MB memory. This is suitable for the web edge/static asset layer but is not a drop-in host for the repository's long-running Node.js Orchestrator, PostgreSQL client, Redis clients, and Socket.IO server.
- Neon Free documents 1 GB Postgres storage per project, 100 CU-hours/month, 5 GB public egress/month, and mandatory scale-to-zero after five minutes idle. It may be considered for development/staging only after connection/reconnect behavior is tested.
- Upstash Redis Free documents 250 MB storage and 500,000 commands/month. It may be considered for low-volume development/staging only after command and bandwidth usage are measured.
- Koyeb's Free Web Service instance documents 512 MB RAM, 0.1 vCPU, 2 GB SSD, one free instance per organization, and scale-to-zero after one hour without traffic; its documentation says free instances are for testing/hobby projects, not production. The Orchestrator's actual memory/CPU needs and long-lived WebSocket behavior have not been proven within these limits.
- Northflank's Developer Sandbox advertises a free allowance but requires a payment method for resource creation. It therefore does not satisfy a strict no-payment-method requirement.
- These free allowances are provider-controlled and can change. They are not a promise of production reliability, and no provider account/resource has been created or configured by this checklist.

Reference documentation:
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Neon Free quotas: https://neon.com/docs/introduction/plans
- Upstash Redis pricing: https://upstash.com/pricing/redis
- Koyeb Free instances: https://www.koyeb.com/docs/reference/instances
- Northflank billing requirements: https://northflank.com/docs/v1/application/billing/pricing-on-northflank


## 8. Exact current PR-head validation — 2026-12-16

Verified PR head: `c527e53385e47304ff008cfd59e6880f694a5238`.
The four workflows below were triggered for this exact pull-request head and all completed successfully:
- Orchestrator Container Build run `49644923722`: SUCCESS.
- ENCEP Workspace Validation run `49644923802`: SUCCESS.
- ECEP-S5 Quality and Security Gate run `49644923733`: SUCCESS.
- Phase 1 SmartMock shared fixtures run `49644923829`: SUCCESS.

These results validate the current PR head at repository/CI level. They do not satisfy live HTTPS OAuth/WebAuthn, deployed same-origin WebSocket forwarding, production database connectivity, independent security review, or owner acceptance. No production resources, secrets, migrations, or deployment were changed by these workflow runs.


## 9. No-card staging runtime candidate — 2026-12-16

A fresh review of provider documentation found a feasible no-card **staging** combination. This supersedes the earlier statement that no no-card runtime candidate had been identified, but does not establish production suitability.

### Railway Free — Orchestrator container candidate
- Official Free plan: $0 subscription, $5 of monthly resource usage, no credit card, one project with up to three services, up to 1 vCPU / 0.5 GB RAM per service, and 0.5 GB volume.
- Services sleep after 5–10 minutes without outbound traffic and wake on the next request. A service that keeps an outbound WebSocket or database connection active stays awake and consumes the monthly usage allowance. If the $5 allowance is exhausted, services stop until the next cycle or an upgrade.
- This fits a limited staging trial of the existing Dockerized Node.js Orchestrator, but cannot be represented as free always-on production hosting. The actual memory/CPU/egress profile has not been measured.
- Railway's current docs say legacy `railway.toml/json` Config-as-Code is deprecated for new services; new IaC uses `.railway/railway.ts`. No Railway configuration or account resource was created.

### Aiven Free — external data services candidate
- PostgreSQL Free: no payment method, 1 CPU, 1 GB RAM, 1 GB storage, single node, 20 maximum connections, no connection pooling or SLA; services may be powered off after inactivity and are not recommended for high-traffic production.
- Valkey Free: Redis-protocol-compatible managed service, 1 GB RAM, no payment method; may be powered off after inactivity. ENCEP uses ioredis, so TLS/protocol compatibility and reconnect behavior must be tested before adoption.
- Both services are intended for learning, prototypes, and small workloads; they are not a high-availability production data tier.

### Proposed validation sequence (not executed)
1. If the owner chooses this route and explicitly authorizes account/resource creation, create only Railway Free staging Orchestrator and Aiven Free PostgreSQL/Valkey services.
2. Keep all credentials in the providers' protected variable/secret stores; never commit or paste them into chat.
3. Use a disposable staging database first. Run Prisma migrations only after explicit approval for that staging database.
4. Verify container startup, DB/Valkey TLS connectivity, Prisma migration, health endpoint, OAuth/passkey HTTPS flow, and same-origin WebSocket proxy. Measure memory, CPU, egress, and monthly credit burn.
5. Stop if provider terms, resource limits, or payment prompts differ from the documented no-card Free plans. Do not add a payment method or upgrade.

This combination is a **candidate for low-volume staging only**, not production. No accounts, services, databases, credentials, migrations, Cloudflare bindings, or deployments were created or changed during this research.

Official references:
- Railway Free plan: https://docs.railway.com/pricing/free-plan
- Railway Infrastructure as Code: https://docs.railway.com/infrastructure-as-code/reference
- Railway monorepo deployment: https://docs.railway.com/deployments/monorepo
- Aiven PostgreSQL Free: https://aiven.io/docs/products/postgresql/concepts/pg-free-tier
- Aiven Free tier overview: https://aiven.io/free-tier
- Aiven Valkey Free: https://aiven.io/free-valkey-database
- Cloudflare WebSockets: https://developers.cloudflare.com/network/websockets/



## Live same-origin WebSocket staging evidence — 2026-12-16

Read-only verification against the active staging deployments:
- Web service deployment `adad4df7-3749-445b-9974-f0b7d79846d9` on Railway and Orchestrator deployment `d39a12c0-65cc-4748-8318-7fe02a1d5899` were both live with one running replica at inspection time.
- Railway web runtime logs show `[ENCEP Web] Ready ... same-origin Socket.IO proxy enabled`.
- Railway HTTP request records for `GET /socket.io/` on the active web deployment include `connection upgraded to WebSocket` (status code 0 is Railway's representation for an upgraded connection, not an HTTP 200 response).
- At matching timestamps, the active Orchestrator deployment logged `[WS] Client connected` and later `[WS] Client disconnected`. The WebSocket server emits the connected event only after its authentication middleware resolves a valid owner session, so these records demonstrate successful same-origin proxying and authenticated WebSocket session establishment.
- The web service's runtime configuration lists both `ENCEP_AUTH_ORIGIN` and `ENCEP_ORCHESTRATOR_URL`; the Orchestrator lists its expected auth origin and WebAuthn/OAuth configuration names. Secret values were not read or recorded.
- Earlier 404 observations came from ordinary HTTP polling requests, whereas this Socket.IO client is configured for WebSocket transport only. Those 404s are not evidence of a failed WebSocket upgrade.
- A separate read-only browser automation attempt could not execute JavaScript/WebSocket APIs; no credentials were entered and no login action was performed.
- This evidence proves a live authenticated WebSocket connection for the observed staging session. It does not yet prove anonymous/expired-session rejection, cookie revocation closing an already-established socket, cross-owner data isolation under two independently authenticated owners, or complete negative HTTPS acceptance.
- No source code, runtime variables, secrets, database, or deployment were changed during this verification. PR #65 remains draft and unmerged.
