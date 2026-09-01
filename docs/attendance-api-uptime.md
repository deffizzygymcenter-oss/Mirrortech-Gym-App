# Attendance API uptime monitoring

The repository includes an external GitHub Actions monitor at
`.github/workflows/attendance-api-uptime.yml`. It runs outside the persistent
API host every five minutes and checks:

- `GET /api/healthz` for an HTTP success response and `{ "status": "ok" }`
- `GET /api/healthz/db` for an HTTP success response and `{ "db": "ok" }`
- `GET /api/attendance/stream` for an HTTP success response, the
  `text/event-stream` content type, and the initial `connected` event

Non-success responses, malformed health payloads, timeouts, missing SSE data,
and common provider suspended/sleeping responses fail the workflow. A failed
run opens or updates the GitHub issue titled
`[Uptime] Attendance API is unhealthy`; the next successful run comments on and
closes it. Repository users who need notifications should subscribe to
workflow failures and/or GitHub issues for the repository.

## Configure the API host

The workflow uses the repository variable `ATTENDANCE_API_URL` when present.
Set it to the public base URL of the persistent API, without a trailing slash,
for example:

```text
https://api.example.com
```

If the variable is not set, it checks the current Railway API URL stored in the
workflow. Update the repository variable before changing hosting providers so
the monitor follows the live service.

The workflow can also be run manually from the Actions tab. The manual check
selector supports `all`, `health`, `db`, and `sse`.

## Alert delivery

This implementation uses GitHub Actions failure notifications and a
deduplicated GitHub issue, with the built-in `GITHUB_TOKEN`; no application
secret is required. For SMS, phone, Slack, or on-call escalation, connect a
dedicated monitoring provider and point it at the same public endpoints rather
than putting provider credentials in this repository.
