# Admin MFA runbook (S-06 / S-29)

Admin API routes are protected by `requireAdminMfa` (default ON). The middleware
allows a request only when the authenticated admin user has `twoFactorEnabled: true`.
Login, OAuth callbacks, `/api/admin/verify`, and `/api/admin/oauth/exchange|refresh`
remain outside the gate so an admin can sign in and enroll 2FA.

## Enrollment (do before relying on admin routes)

1. Sign in to the admin panel as an admin user.
2. Call `POST /api/auth/2fa/enable`, scan the returned TOTP secret, then confirm
   with `POST /api/auth/2fa/verify` and `POST /api/auth/2fa/confirm`.
3. Verify an admin route returns 200 (not `403 mfa_required`).
4. Confirm at least two admins have 2FA enrolled before enforcing in production.

## Covered routes

- `/api/admin/*` (users, config, roles, groups, grants, skills, providers, audit,
  usage, status, telemetry, langfuse, lucky draw, enterprise, code environments)
- `/api/billing/admin/recent-dodo`, `/api/billing/admin/apply-payment`
- `/api/billing/student/admin/*` (list, image, revoke)
- `/api/agents/marketplace/moderation*`
- `/api/feedback/admin*`

Agent/skill marketplace moderation handlers also check the admin capability; the
route-level MFA gate runs first.

## Lockout recovery / break-glass

If every admin loses 2FA access (lost device, no backup codes):

1. Set `ADMIN_MFA_REQUIRED=false` in the active `.env` (mode 600) and restart the API
   process. Startup logs a warning (`[adminMfa] ADMIN_MFA_REQUIRED is disabled ...`).
2. Sign in as admin and re-enroll 2FA for the affected account(s) (or restore backup
   codes via `POST /api/auth/2fa/backup/regenerate` while signed in).
3. Remove `ADMIN_MFA_REQUIRED=false` (or set `true`) and restart the API process.
4. Confirm `GET /api/admin/status` (or any admin route) returns `403 mfa_required`
   for a non-2FA admin session and 200 for an enrolled admin.

Never leave `ADMIN_MFA_REQUIRED=false` in production: it disables the admin 2FA gate
for every admin route. The startup warning is the operator signal that it is active.
