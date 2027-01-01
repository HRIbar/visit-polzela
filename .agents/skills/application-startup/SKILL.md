---
name: "Start Visit Polzela Locally"
description: "Use this skill when the user asks to start, autostart, or fix local startup of the Visit Polzela application (e.g. './mvnw quarkus:dev', local dev server, or database connection refused on localhost:5432)."
---

# Start Visit Polzela Locally

This skill captures the exact procedure and troubleshooting steps for starting the **Visit Polzela** Quarkus + PostgreSQL application locally in dev mode (`http://localhost:8080`).

---

## Pre-flight Checks

Before starting Quarkus, check:
1. **Docker & PostgreSQL container** (`visitpolzela-db` from `docker-compose.yml`)
2. **Port `8080`** (whether an existing `quarkus:dev` process is already running or waiting in live-reload recovery mode)

```powershell
# Check if visitpolzela-db container exists/is running
docker ps -a --filter name=visitpolzela-db

# Check if port 8080 is already in use (Windows PowerShell)
Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object { Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue | Select-Object Id, ProcessName, StartTime }
```

---

## Step 1 — Start Local PostgreSQL

The Quarkus `%dev` profile in `src/main/resources/application.properties` connects to `jdbc:postgresql://localhost:5432/visitpolzela` (`postgres`/`postgres`) and runs Flyway migrations (`V1__init_schema.sql`) automatically on startup.

Start the database container from the project root:

```bash
docker compose up -d
```

Verify PostgreSQL is ready to accept connections:

```bash
docker exec visitpolzela-db pg_isready -U postgres -d visitpolzela
```

Expected output: `/run/postgresql:5432 - accepting connections`.

---

## Step 2 — Start (or Recover) Quarkus Dev Mode

- **If port `8080` is already bound by an existing `quarkus:dev` Java process** (e.g. it previously failed with `Connection to localhost:5432 refused` and entered Quarkus live-reload recovery mode):
  - Do **not** launch a second `quarkus:dev` instance (it will fail with `Port 8080 seems to be in use`).
  - Simply send an HTTP request to `http://localhost:8080/` or `http://localhost:8080/api/pois?lang=EN` to trigger automatic recovery.
- **If port `8080` is free**, start Quarkus dev mode from the project root:
  - **Windows PowerShell:**
    ```powershell
    .\mvnw.cmd quarkus:dev
    ```
  - **Git Bash / macOS / Linux:**
    ```bash
    ./mvnw quarkus:dev
    ```

> **Frontend assets:** `pom.xml` (`frontend-maven-plugin`) runs `npm install` and `npm run build` automatically during Maven build phases. For live frontend HMR while developing UI changes, optionally run `npm.cmd run dev` (Windows PowerShell) or `npm run dev` (Git Bash/Unix) in a second terminal and open `http://localhost:5173`.

---

## Step 3 — Verify the Application

Confirm both the SPA and database-backed REST API return `200 OK`:

```powershell
Invoke-WebRequest -Uri http://localhost:8080/ -UseBasicParsing | Select-Object StatusCode
Invoke-WebRequest -Uri http://localhost:8080/api/pois?lang=EN -UseBasicParsing | Select-Object StatusCode, @{n='Length';e={$_.Content.Length}}
```

- **Web UI:** `http://localhost:8080/`
- **REST API:** `http://localhost:8080/api/pois?lang=EN` (returns JSON array of localized POIs seeded by Flyway)

---

## Known Issues & Fixes

| Issue | Cause | Fix |
|-------|-------|-----|
| `FlywaySqlUnableToConnectToDbException: Connection to localhost:5432 refused` | `visitpolzela-db` Docker container is not running | Run `docker compose up -d` and wait for `pg_isready` before starting/reloading Quarkus. |
| `Port 8080 seems to be in use by another process` | An earlier `quarkus:dev` process is still running (often in live-reload recovery mode) | Either use the existing process (hit `http://localhost:8080/` to recover) or stop it (`Stop-Process -Id <PID>`) before starting a new one. |
| `docker` fails with `permission denied` on `docker_engine` pipe (agent sandbox) | Docker daemon requires host access outside the command sandbox | Run Docker commands and the dev server outside the sandbox so the container starts and `http://localhost:8080` is reachable from the user's browser. |
| `npm.ps1 cannot be loaded` in Windows PowerShell | PowerShell execution policy blocks `.ps1` shims | Use `npm.cmd` and `.\mvnw.cmd` in PowerShell, or run commands in Git Bash (`C:\Program Files\Git\git-bash.exe`). |
| Want zero manual `docker compose` next time | Explicit `%dev.quarkus.datasource.jdbc.url` in `application.properties` disables Quarkus Dev Services | Either add `restart: unless-stopped` to `docker-compose.yml`, or remove the `%dev.quarkus.datasource.*` lines from `application.properties` to let Quarkus Dev Services manage PostgreSQL automatically. |
