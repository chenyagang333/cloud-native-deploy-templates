#!/usr/bin/env bash
set -euo pipefail

IMAGE="${IMAGE:?IMAGE is required}"
DOTNET_WEBAPI_HTTP_PORT="${DOTNET_WEBAPI_HTTP_PORT:-30000}"

cat > .env <<EOF
IMAGE=${IMAGE}
DOTNET_WEBAPI_HTTP_PORT=${DOTNET_WEBAPI_HTTP_PORT}
EOF

docker rm -f cloud-native-deploy-templates-dotnet-webapi-proxy cloud-native-deploy-templates-dotnet-webapi >/dev/null 2>&1 || true
docker compose pull
docker compose up -d --remove-orphans --force-recreate
docker image prune -f
