---
name: "Deploy Visit Polzela to Fly.io"
description: "Use this skill when the user asks to deploy Visit Polzela to Fly.io, check if commits are pushed before deploying, monitor a Fly.io deployment, or verify the live Fly.io app and Managed Postgres connection using the fly-mcp server."
version: "1.0.0"
---

# Instructions

Follow this procedure when deploying **Visit Polzela** to Fly.io via the `fly-mcp` MCP server.

## Project Fly.io Reference

| Resource | Value |
|----------|-------|
| **Organization** | `klemen-hribar` |
| **Fly App** | `visit-polzela-bwsl9a` (`https://visit-polzela-bwsl9a.fly.dev`, custom domain `https://visit-polzela.com`) |
| **Config** | `fly.toml` (`primary_region = 'fra'`, `internal_port = 8080`, `min_machines_running = 0`, `auto_start_machines = true`) |
| **Linked Repo / Branch** | `HRIbar/visit-polzela`, branch `android_rest_gradle_build` (`auto_deploy: false`) |
| **Managed Postgres** | `visit-polzela-db` (ID `z7y24odmd31ogqd1`, PG 16, `fra`, DB `fly-db`, user `fly-user`) |
| **Direct DB Endpoint** | `direct.z7y24odmd31ogqd1.flympg.net:5432` |
| **Database Setup Doc** | `.agents/doc/fly-database-setup.md` |

---

## Step-by-Step Deployment Workflow

### 1. Pre-flight Git & GitHub Check
Verify that local changes are committed and pushed to the branch Fly.io deploys from:
```powershell
git fetch; git status -sb; git log -n 5 --oneline --decorate
```
- Confirm the active branch matches the Fly.io linked branch (`android_rest_gradle_build`) and has no unpushed commits (`ahead`) or relevant uncommitted changes.
- If commits are not pushed yet, report the status and ask before pushing or deploying.

### 2. Optional Local Docker Build Verification
When `Dockerfile`, `pom.xml`, `package.json`, or Java/Quarkus versions changed since the last deployment, verify the multi-stage Docker build locally before deploying:
```powershell
docker build -t visit-polzela .
```
Expect ~1–2 minutes on a cold cache. Fix any build errors and push before proceeding.

### 3. Fly.io Pre-flight Checks (`fly-mcp`)
Before calling `fly-mcp` tools for the first time in a session, read `https://mcp.fly.io/guide.md` via `read_resource` if not already loaded.

Run these read-only checks in parallel:
1. `get_deployment_source` (`app_name: "visit-polzela-bwsl9a"`) — confirm linked repository and branch.
2. `list_app_secrets` (`app_name: "visit-polzela-bwsl9a"`) — verify `DATABASE_URL` is present.
3. `list_deployments` (`app_name: "visit-polzela-bwsl9a"`, `limit: 5`) — verify no deployment is currently `running`.

> **If `DATABASE_URL` is missing or needs rotation:**
> - Never ask the user to paste credentials in chat.
> - Call `set_app_secret(app_name: "visit-polzela-bwsl9a", secret_name: "DATABASE_URL")` to generate a Fly dashboard handoff link.
> - Instruct the user to use the **JDBC-compatible query-parameter format** (because `application.properties` prepends `jdbc:` and PostgreSQL JDBC rejects `user:password@host`, while the direct host avoids PgBouncer issues with Flyway advisory locks):
>   ```text
>   postgresql://direct.z7y24odmd31ogqd1.flympg.net:5432/fly-db?user=fly-user&password=<YOUR_PASSWORD>&sslmode=require
>   ```
> - After the user submits the secret, re-call `set_app_secret` with the returned `handoff_id` to confirm it is staged.

### 4. Get Explicit Approval
`deploy_app` requires explicit user approval of the app name (`visit-polzela-bwsl9a`) and source (`HRIbar/visit-polzela` @ branch / commit SHA) before calling with `confirm: true`. Do not skip this step unless the user has already explicitly confirmed both in the current conversation.

### 5. Trigger & Monitor Deployment
1. Call `deploy_app`:
   ```json
   {
     "app_name": "visit-polzela-bwsl9a",
     "ref": "android_rest_gradle_build",
     "confirm": true
   }
   ```
2. Monitor the returned `deployment_id` using `get_deployment` on a 30–45s timer (`schedule` tool, not busy-looping). Typical remote build + deploy takes ~2.5–3 minutes (`git_pull` → `build` → `deploy`).
3. If `status` becomes `failed`, immediately call `get_deployment_diagnosis` (and `get_deployment_logs` if needed) to inspect the exact failure.

### 6. Live Post-Deploy Verification
Because `fly.toml` sets `min_machines_running = 0` and `auto_start_machines = true`, the Fly Machine often remains `stopped` immediately after the new image is prepared.

Wake the Machine and verify Quarkus, Flyway, and PostgreSQL in one request:
```powershell
$r = Invoke-WebRequest -Uri 'https://visit-polzela-bwsl9a.fly.dev/api/pois?lang=EN' -UseBasicParsing -TimeoutSec 30
Write-Output "Status: $($r.StatusCode)"
Write-Output ($r.Content.Substring(0, [Math]::Min(400, $r.Content.Length)))
```
- **Success:** HTTP `200` returning a JSON array of POIs (e.g., `"name":"castle"`).
- **Failure / timeout:** Call `get_app_logs(app_name: "visit-polzela-bwsl9a")` to inspect Quarkus/Flyway startup errors.

---

## Common Failure Modes & Recovery

| Symptom | Cause | Fix |
|---------|-------|-----|
| `failure.category: "github_auth_error"` in `setup` step | Fly.io's GitHub OAuth token for the user expired or was revoked. | Ask the user to sign in to Fly.io with GitHub again (or reconnect GitHub in Fly.io account settings), then retry the deployment (`retry_deployment` or dashboard retry) and monitor the new `deployment_id`. |
| Machine starts then crashes on JDBC / Flyway error | `DATABASE_URL` missing, includes `jdbc:` prefix, uses `user:password@host`, or uses PgBouncer pooler during Flyway lock acquisition. | Re-stage `DATABASE_URL` via `set_app_secret` using `postgresql://direct.z7y24odmd31ogqd1.flympg.net:5432/fly-db?user=fly-user&password=<PW>&sslmode=require` (URL-encode special characters in password). |
| `list_machines` shows `state: "stopped"` right after deploy | Expected with `min_machines_running = 0`; the image was updated while stopped. | Send a request to `https://visit-polzela-bwsl9a.fly.dev/api/pois?lang=EN` to trigger auto-start and verify HTTP `200`. |
| `set_app_secret` handoff link expired | Handoff links are short-lived. | Call `set_app_secret` again without `handoff_id` to generate a fresh link. |
