# Fly.io Deployment & MCP Setup (`visit-polzela`)

Target Fly.io app configuration (from `fly.toml`):

- **App name:** `visit-polzela-bwsl9a`
- **Primary region:** `fra`
- **Internal port:** `8080`
- **Build:** Multi-stage `Dockerfile`

---

## Option 1: Deploy via `fly-mcp` (MCP Server)

Fly MCP (`https://mcp.fly.io`) supports deploying and managing Fly apps, Machines, volumes, secrets, Managed Postgres, and Sprites through a single OAuth connection.

> **Important:** `fly-mcp` deploys either from a **linked GitHub repository** or a **container image** (`deploy_app`, `launch_app`). It does not upload local uncommitted workspace files directly.

### Setup & Permissions in JetBrains Air

1. Open **JetBrains Air Settings → MCP Servers**.
2. On the **`fly-mcp`** card, click **Sign in** (or reconnect to update permissions).
3. In the browser OAuth consent screen:
   - Select your **organization**.
   - Grant access to the existing app **`visit-polzela-bwsl9a`** (or all apps in the organization).
   - Enable the required **Fly Apps / Deployments** permissions (not just Sprites):
     - `fly:read` / `fly:deployments:read` — inspect app status, releases, and deployments
     - `fly:deployments:write` — trigger, retry, or cancel deployments (`deploy_app`)
     - `fly:deployments:source:write` — link or update the GitHub repository (`launch_app`, `update_deployment_source`)
     - `fly:logs:read` — read deployment and app logs
4. **Start a new chat session** so the updated tool list is loaded.

### Relevant `fly-mcp` Deployment Tools

- `list_apps` / `get_app` — verify app identity and status
- `get_deployment_source` / `update_deployment_source` — inspect or update the linked GitHub repo and branch
- `launch_app` / `get_deployment_plan` / `confirm_deployment` — link a GitHub repo and launch
- `deploy_app` — deploy from the linked GitHub repo (branch/commit ref) or a container image
- `list_deployments` / `get_deployment` / `get_deployment_logs` — monitor deployment progress and logs

---

## Option 2: Deploy via Fly CLI (`fly` / `flyctl`)

Use the Fly CLI to build and deploy directly from the local workspace using `fly.toml` and `Dockerfile`.

### 1. Authenticate

```powershell
fly auth login
```

Verify the active session:

```powershell
fly auth whoami
```

### 2. Deploy

From the repository root:

```powershell
fly deploy
```

### Useful Follow-up Commands

```powershell
fly status
fly logs
fly secrets list
```
