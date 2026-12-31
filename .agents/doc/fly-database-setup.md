# Fly.io Managed PostgreSQL Setup (`visit-polzela`)

This document records the Fly.io Managed PostgreSQL cluster provisioned for **`visit-polzela-bwsl9a`** and how `DATABASE_URL` must be formatted for Quarkus + Flyway in production.

---

## 1. Cluster Overview

| Setting | Value |
|---------|-------|
| **Organization** | `klemen-hribar` |
| **Cluster Name** | `visit-polzela-db` |
| **Cluster ID** | `z7y24odmd31ogqd1` |
| **Region** | `fra` (matches `primary_region` in `fly.toml`) |
| **Plan** | `dev-256` (1 shared CPU, 256 MB RAM, 1 GB disk — ~$4/month) |
| **PostgreSQL Version** | `16` |
| **Database** | `fly-db` |
| **User** | `fly-user` (`schema_admin`) |

### Endpoints

- **Primary (direct — recommended for Flyway):** `direct.z7y24odmd31ogqd1.flympg.net:5432`
- **Primary (PgBouncer pooler):** `pgbouncer.z7y24odmd31ogqd1.flympg.net:5432`
- **Read replica (PgBouncer pooler):** `pgbouncer-read.z7y24odmd31ogqd1.flympg.net:5432`

> **Why use the direct endpoint?**
> Quarkus runs Flyway migrations automatically on startup (`quarkus.flyway.migrate-at-start=true`). Flyway uses PostgreSQL advisory locks, which can fail or stall under PgBouncer transaction pooling. Using the direct endpoint avoids this issue.

---

## 2. Configuring `DATABASE_URL` on `visit-polzela-bwsl9a`

In `src/main/resources/application.properties`, the production datasource is configured as:

```properties
%prod.quarkus.datasource.jdbc.url=jdbc:${DATABASE_URL}
quarkus.flyway.migrate-at-start=true
```

### Required Secret Format

PostgreSQL's JDBC driver (`org.postgresql.Driver`) does **not** accept `user:password@host` in the URL authority. Credentials must be passed as query parameters instead:

```text
postgresql://direct.z7y24odmd31ogqd1.flympg.net:5432/fly-db?user=fly-user&password=<YOUR_PASSWORD>&sslmode=require
```

- Do **not** include the `jdbc:` prefix in the `DATABASE_URL` secret — `application.properties` prepends `jdbc:` automatically.
- Retrieve the password for `fly-user` from the Fly.io dashboard under the `visit-polzela-db` cluster.
- If the password contains special URL characters (such as `@`, `#`, `%`, `&`, `+`, `/`, `?`), URL-encode them before placing them in the query string.

### Setting the Secret

- **Via Fly Dashboard:** Open `visit-polzela-bwsl9a` → **Secrets** → add `DATABASE_URL` with the value above.
- **Via Fly CLI:**
  ```bash
  fly secrets set --app visit-polzela-bwsl9a \
    "DATABASE_URL=postgresql://direct.z7y24odmd31ogqd1.flympg.net:5432/fly-db?user=fly-user&password=<YOUR_PASSWORD>&sslmode=require"
  ```
- **Via Fly MCP:** Call `set_app_secret` for `app_name: "visit-polzela-bwsl9a"`, `secret_name: "DATABASE_URL"` and submit the value through the generated Fly dashboard handoff link.

---

## 3. Deployment Notes

- Linked Fly.io app: `visit-polzela-bwsl9a`
- Linked GitHub repository & branch: `HRIbar/visit-polzela` (`android_rest_gradle_build`, `auto_deploy: false`)
- On first startup after `DATABASE_URL` is configured, Flyway automatically executes `src/main/resources/db/migration/V1__init_schema.sql` to create the schema and seed all POIs, translations, images, and UI texts.
