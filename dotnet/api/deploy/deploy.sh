#!/usr/bin/env bash
set -euo pipefail

GHCR_OWNER="${GHCR_OWNER:?GHCR_OWNER is required}"
GHCR_USERNAME="${GHCR_USERNAME:?GHCR_USERNAME is required}"
GHCR_TOKEN="${GHCR_TOKEN:?GHCR_TOKEN is required}"
TAG="${TAG:?TAG is required}"
API_HOST_PORT="${API_HOST_PORT:-8080}"

docker network inspect template-deployment >/dev/null 2>&1 ||
  docker network create template-deployment

printf '%s' "${GHCR_TOKEN}" | docker login ghcr.io -u "${GHCR_USERNAME}" --password-stdin

cat > .env <<EOF
GHCR_OWNER=${GHCR_OWNER}
TAG=${TAG}
API_HOST_PORT=${API_HOST_PORT}
ASPNETCORE_ENVIRONMENT=Production
EOF

docker compose pull
docker compose up -d --remove-orphans --force-recreate
docker image prune -f
