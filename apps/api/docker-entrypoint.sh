#!/bin/sh
set -e
# Only the API container syncs the schema and seeds; the worker just starts.
if [ "$2" = "dist/server.js" ]; then
  echo "[api] syncing database schema..."
  npx prisma db push --skip-generate --accept-data-loss
  if [ "${SEED_DEMO:-true}" = "true" ]; then
    echo "[api] seeding demo data (idempotent)..."
    node dist/seed.js || echo "[api] seed skipped"
  fi
fi
exec "$@"
