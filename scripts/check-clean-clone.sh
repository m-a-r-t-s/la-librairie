#!/usr/bin/env bash
#
# check-clean-clone.sh - does a fresh clone start and pass every test?
#
# Clones the repository into a temporary folder, starts the stack with Docker Compose using only
# the .env.example defaults (AI_MOCK=true, no keys, no MONGODB_URI), runs every Postman collection
# in tests/ with Newman, prints a summary, and removes everything again.
#
# Usage (from the repo root):
#   scripts/check-clean-clone.sh              # tests GitHub's main branch
#   scripts/check-clean-clone.sh my-branch    # tests another branch (it must be pushed)
#   KEEP=1 scripts/check-clean-clone.sh       # leave the stack running afterwards, to look around
#
# Needs: git, Docker Desktop (running), Node.js (for npx newman). Stop your own stack first
# (docker compose down in code/): the check uses the same container names and ports.

set -uo pipefail

BRANCH="${1:-main}"
REPO_URL="$(git remote get-url origin 2>/dev/null || echo https://github.com/m-a-r-t-s/la-librairie.git)"
WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/librairie-check.XXXXXX")"
PROJECT="librairie-check"

# Collections in run order. History first: it expects the sample data exactly as loaded.
COLLECTIONS=(history shelves catalog graphql admin ai recommendation reading-stats metrics)

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }

cleanup() {
  if [ "${KEEP:-0}" = "1" ]; then
    say "KEEP=1: the stack is still running"
    echo "  App: http://localhost:8081   Gateway: http://localhost:8080"
    echo "  Stop it with: docker compose -p $PROJECT -f $WORK_DIR/code/docker-compose.yml down -v"
    return
  fi
  say "Cleaning up"
  if [ -f "$WORK_DIR/code/docker-compose.yml" ]; then
    (cd "$WORK_DIR/code" && docker compose -p "$PROJECT" down -v --remove-orphans >/dev/null 2>&1)
  fi
  rm -rf "$WORK_DIR"
  echo "  Containers, database volume and the temporary clone are removed."
}
trap cleanup EXIT

# ---------------------------------------------------------------- checks
say "Checking Docker and ports"
if ! docker info >/dev/null 2>&1; then
  echo "Docker is not running. Start Docker Desktop and try again."; exit 1
fi
if docker ps -a --format '{{.Names}}' | grep -qE '^librairie-(db|monolith)$'; then
  echo "Your own stack is still there (librairie-db / librairie-monolith)."
  echo "Run 'docker compose down' in code/ first; your data is kept."
  trap - EXIT; rm -rf "$WORK_DIR"; exit 1
fi

# ---------------------------------------------------------------- clone
say "Cloning $BRANCH from $REPO_URL"
if ! git clone --quiet --depth 1 --branch "$BRANCH" "$REPO_URL" "$WORK_DIR"; then
  echo "Could not clone branch '$BRANCH'. Is it pushed?"; exit 1
fi
cd "$WORK_DIR"
echo "  Commit: $(git log -1 --format='%h %s')"

# Only the committed defaults, exactly what the instructor gets
cp code/.env.example code/.env

# ---------------------------------------------------------------- start
say "Building and starting the stack (a few minutes the first time)"
started=$(date +%s)
if ! (cd code && docker compose -p "$PROJECT" up --build -d --wait); then
  say "The stack did not start healthy"
  (cd code && docker compose -p "$PROJECT" ps)
  echo "Look at a service's logs with: docker compose -p $PROJECT -f $WORK_DIR/code/docker-compose.yml logs <service>"
  KEEP=1
  exit 1
fi
echo "  Healthy after $(( $(date +%s) - started )) s"
(cd code && docker compose -p "$PROJECT" ps --format 'table {{.Service}}\t{{.Status}}')

# ---------------------------------------------------------------- test
results=()
failed=0
for name in "${COLLECTIONS[@]}"; do
  file="tests/$name.postman_collection.json"
  if [ ! -f "$file" ]; then
    results+=("$(printf '%-14s %s' "$name" 'skipped (no collection)')")
    continue
  fi
  say "Newman: $name"
  if npx --yes newman run "$file" --color on; then
    results+=("$(printf '%-14s %s' "$name" 'passed')")
  else
    results+=("$(printf '%-14s %s' "$name" 'FAILED')")
    failed=$((failed + 1))
  fi
done

# ---------------------------------------------------------------- summary
say "Summary ($BRANCH, $(git log -1 --format=%h))"
printf '  %s\n' "${results[@]}"
if [ "$failed" -eq 0 ]; then
  echo "  A clean clone starts and every collection passes."
else
  echo "  $failed collection(s) failed: scroll up for the details."
fi
exit "$failed"
