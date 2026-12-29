# Security and health observability (S-25)

Status date: 2026-12-29. No external monitoring/SaaS account was created or
configured by this workstream; this file is the alert-as-code/operator spec.

## Endpoints and auth

| Endpoint       | Exposure           | Behaviour                                                                                                                                                                                                                                                         |
| -------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /livez`   | public, no secrets | `200 OK` when the process is up.                                                                                                                                                                                                                                  |
| `GET /readyz`  | public, no secrets | `503 NOT_READY` until boot completes; then MongoDB (`ping`, critical) + optional Meilisearch / Redis / LLM gateway checks (`ok`/`down`/`disabled`, 1.5s timeout). Critical down -> `503`; optional down -> `200` with `status: "degraded"` and `degraded: [...]`. |
| `GET /metrics` | bearer auth        | Prometheus text behind `Authorization: Bearer $METRICS_SECRET`. Unset `METRICS_SECRET` returns `401` for every request and logs a startup warning (fail closed).                                                                                                  |

Security headers are applied to all responses ahead of routes, including
`/livez`, `/readyz` and `/metrics`: HSTS, `X-Content-Type-Options: nosniff`,
`X-Frame-Options: SAMEORIGIN` (or `DENY`), `Referrer-Policy: no-referrer`,
`Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`,
`Permissions-Policy` (default `camera=(self), microphone=(self), geolocation=(), payment=(), usb=()`).
CSP is nonce-based for the SPA shell, report-only by default
(`BAANZON_CSP_REPORT_ONLY=false` to enforce), with `frame-ancestors 'self'`
(override `CSP_FRAME_ANCESTORS` only if embedding is intentional).

## Security-relevant metric families

From `packages/api/src/app/metrics.ts`:

- `http_requests_total{method,status,path}` and
  `http_request_duration_seconds` - auth failures (401/403 spikes), 429 rate
  limits, 5xx. Paths are normalized to low-cardinality buckets.
- `upload_requests_total`, `upload_bytes_total` - upload abuse / size spikes.
- `openid_user_lookup_total{result}` - `auth_failed`/`error` spikes.
- `share_link_rejections_total{code}` - share-link probing.
- `rum_proxy_requests_total{endpoint,result}` - RUM proxy `auth_drop`,
  `auth_error`, `collector_*`.
- `redis_operations_total{client,operation,status}` and
  `redis_operation_duration_seconds` - shared security-state store health.
- `generation_jobs_total{store,result}`, `sse_streams_in_flight`,
  `agent_event_actor_*` - job/stream/receipt reconciliation health.

Health signals not exported as Prometheus metrics (scrape `/readyz` instead):
MongoDB, Meilisearch, Redis and LLM gateway reachability, and `db-backup.log`
nightly success line.

## Alert rules (Prometheus-compatible; adapt labels to your scraper)

```yaml
groups:
  - name: baanzon-security-health
    rules:
      - alert: BaanzonReadyzNotOk
        expr: probe_success{job="baanzon-readyz"} == 0
        for: 2m
        labels: { severity: page }
        annotations: { summary: 'Baanzon /readyz failing for 2m' }
      - alert: BaanzonHttp5xx
        expr: |
          sum(rate(http_requests_total{status=~"5.."}[5m]))
            / clamp_min(sum(rate(http_requests_total[5m])), 0.001) > 0.02
        for: 5m
        labels: { severity: ticket }
      - alert: BaanzonAuthFailureSpike
        expr: |
          sum(rate(http_requests_total{status=~"401|403"}[5m]))
            / clamp_min(sum(rate(http_requests_total[5m])), 0.001) > 0.20
        for: 10m
        labels: { severity: ticket }
        annotations:
          { summary: 'Elevated 401/403 ratio - check credential stuffing / admin MFA lockout' }
      - alert: BaanzonRateLimitSpike
        expr: sum(rate(http_requests_total{status="429"}[5m])) > 5
        for: 10m
        labels: { severity: ticket }
      - alert: BaanzonMetricsScrapeFailing
        expr: up{job="baanzon-metrics"} == 0
        for: 10m
        labels: { severity: ticket }
        annotations: { summary: 'Metrics scrape failing - verify METRICS_SECRET and pod health' }
      - alert: BaanzonRedisSecurityStateErrors
        expr: sum(rate(redis_operations_total{status="error"}[5m])) > 1
        for: 5m
        labels: { severity: ticket }
        annotations: { summary: 'Redis errors - shared rate-limit/session/SSE state degraded' }
      - alert: BaanzonUploadFailures
        expr: |
          sum(rate(upload_requests_total{status=~"4..|5.."}[10m]))
            / clamp_min(sum(rate(upload_requests_total[10m])), 0.001) > 0.10
        for: 10m
        labels: { severity: ticket }
```

Also alert on the pod side (existing `scripts/uptime-monitor.sh` covers the
public `/readyz` path): missing nightly `backup ok` line in
`/workspace/logs/db-backup.log`, disk/NFS errors, and supervisor program
restarts.

## Operator setup checklist (no account created here)

1. Set `METRICS_SECRET` (long random value) in the active slot `.env`; confirm
   startup log has no `[metrics] METRICS_SECRET is not set` warning.
2. Configure the external scraper/health checker to probe `/livez`, `/readyz`
   and authenticated `/metrics`; keep `METRICS_SECRET` in the scraper secret
   store only.
3. Load the rules above into the scraper/Alertmanager; route `page` to the
   monitored `ALERT_EMAIL` mailbox and `ticket` to the on-call queue.
4. Publish a status page URL (external account) and record it in
   `docs/reliability-runbook.md`; update manually during incidents.
5. Exercise one synthetic alert (e.g. stop the pod briefly in a maintenance
   window or point a test probe at a 503 endpoint) and record the timestamp.
