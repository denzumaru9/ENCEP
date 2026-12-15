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

- Exact PR head `9355e741d9a8de89775a59448f1734e83c3bd490`: Workspace Validation, ECEP-S5 Quality and Security Gate, and Phase 1 SmartMock shared fixtures workflows completed successfully.
- CI includes code-level tests and an OpenNext Cloudflare Worker bundle build; this does not prove live OAuth, passkey, HTTPS, WebSocket upgrade, production database, or physical-device behavior.
- The current owner bootstrap is configured for one primary GitHub owner identity. Do not describe this implementation as a general multi-account Creator tenancy system.
- Phase 3 remains active until the live gates above are evidenced and the owner accepts the phase.
