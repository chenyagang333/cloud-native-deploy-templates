#!/usr/bin/env bash
set -euo pipefail

IMAGE="${IMAGE:?IMAGE is required}"
REACT_SPA_HTTP_PORT="${REACT_SPA_HTTP_PORT:-30001}"

cat > .env <<EOF
IMAGE=${IMAGE}
REACT_SPA_HTTP_PORT=${REACT_SPA_HTTP_PORT}
EOF

docker rm -f cloud-native-deploy-templates-react-spa >/dev/null 2>&1 || true
docker compose pull
docker compose up -d --remove-orphans --force-recreate
docker image prune -f
