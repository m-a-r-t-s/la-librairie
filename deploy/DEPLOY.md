# Deploying La LibrAIrie to Render

The API is deployed on [Render](https://render.com), a cloud platform that builds
and runs Docker containers directly from a GitHub repository and offers managed
PostgreSQL. The same `code/backend/monolith/Dockerfile` is used locally and on Render.

**Deployed API:** https://la-librairie-api.onrender.com
(health check: `/api/health`, interactive docs: `/api-docs`)

## 1. Create the database

1. In Render: **New → Postgres**.
2. Name `la-librairie-db`, database `librairie`, user `librairie`, a region
   (for example Oregon), and the **Free** plan.
3. Wait until the status is **Available**.

> **Note:** free Render databases expire after 30 days, and only one free database can be active
> at a time. To recreate one: back up the old data if needed
> (`docker run --rm postgres:18 pg_dump "<old-external-url>" > backup.sql`), delete the old
> database, repeat steps 1 and 2, then update `DATABASE_URL` on the web service. Render runs
> PostgreSQL 18, so use the `postgres:18` image for `pg_dump` and `psql`.

## 2. Load the schema and sample data

Render does not run `data/init/` automatically (Docker Compose does), so load it
once. Copy the database's **External Database URL** (**Connect → External**), then
from the repo root, using the Postgres image so nothing needs installing:

```
read -rs DBURL
for f in data/init/*.sql; do docker run --rm -i postgres:18 psql "$DBURL" < "$f"; done
docker run --rm -i postgres:18 psql "$DBURL" -c "\dt"
unset DBURL
```

`read -rs` waits for you to paste the External Database URL (nothing is shown), so the password
never appears on screen or in your shell history. The last `psql` command lists the tables, to
check that every file in `data/init/` was loaded.

The URL contains the database password: never commit it or include it in screenshots.

## 3. Create the web service

1. **New → Web Service → Git Provider**, and select this repository.
2. Settings:

| Setting | Value |
|---|---|
| Runtime | Docker |
| Branch | `main` |
| Root Directory | *(empty)* |
| Dockerfile Path | `./code/backend/monolith/Dockerfile` |
| Docker Build Context Directory | `./code/backend/monolith` |
| Health Check Path | `/api/health` |
| Instance type | Free |

3. Environment variables:

| Variable | Value |
|---|---|
| `DATABASE_URL` | The database's **Internal** Database URL (set in Render's dashboard only) |

`PORT` is set by Render automatically, and the app reads `process.env.PORT`.
`NODE_ENV=production` is set in the Dockerfile.

4. **Create Web Service.** Render builds the image and starts the container. The
   logs show `La LibrAIrie API listening on port ...`, and the status becomes **Live**.

Render redeploys automatically whenever `main` changes.

## 4. Test the deployment

```
curl https://la-librairie-api.onrender.com/api/health
curl "https://la-librairie-api.onrender.com/api/books/search?q=the%20hobbit&limit=3"
```

The free instance sleeps after a period of inactivity, so the first request after
a quiet period can take up to a minute.

## Troubleshooting

| Problem | Fix |
|---|---|
| `failed to read dockerfile: open Dockerfile` | Set Dockerfile Path to `./code/backend/monolith/Dockerfile` and leave Root Directory empty |
| `COPY package*.json: not found` | Set Docker Build Context Directory to `./code/backend/monolith` |
| Deploy fails the health check | Check that `DATABASE_URL` is set to the **Internal** URL |
| `relation "books" does not exist` | The schema has not been loaded (step 2) |
