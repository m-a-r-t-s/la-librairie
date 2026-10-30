# La LibrAIrie

Team project for TCSS 559

**Prerequisites:** Node.js 18+ and Docker Desktop.

## Running the backend locally

1. Start Docker Desktop.
2. From the repo root, start PostgreSQL:
   ```
   docker compose up -d
   ```
3. Install packages and create your env file:
   ```
   cd backend
   npm install
   cp .env.example .env
   ```
4. Start the dev server:
   ```
   npm run dev
   ```
5. Check it works: GET http://localhost:3000/api/health should return `"database": "connected"`.

Database schema files go in `backend/db/init/`. To reset the database and re-run them:
`docker compose down -v && docker compose up -d`