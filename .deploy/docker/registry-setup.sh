#!/usr/bin/env bash
set -euo pipefail

# 在 Ubuntu VM 上一键启动带 TLS + htpasswd 基础认证的 Docker Registry 2.0
# 用法：
#   sudo -E REGISTRY_IP=<VM_IP> REGISTRY_USER=regadmin REGISTRY_PASS='<强密码>' ./registry-setup.sh
# 若有域名则改传 REGISTRY_DOMAIN=<你的域名>

REGISTRY_DIR="${REGISTRY_DIR:-/opt/docker-registry}"
REGISTRY_PORT="${REGISTRY_PORT:-5000}"
REGISTRY_USER="${REGISTRY_USER:-regadmin}"
REGISTRY_PASS="${REGISTRY_PASS:?请设置 REGISTRY_PASS 环境变量}"
REGISTRY_DOMAIN="${REGISTRY_DOMAIN:-}"
REGISTRY_IP="${REGISTRY_IP:-}"

if [ -z "$REGISTRY_DOMAIN" ] && [ -z "$REGISTRY_IP" ]; then
  echo "请至少提供 REGISTRY_DOMAIN 或 REGISTRY_IP" >&2
  exit 1
fi

mkdir -p "$REGISTRY_DIR"/{auth,certs,data}

echo "[1/4] 生成 htpasswd (bcrypt) 凭据..."
printf '%s\n' "$REGISTRY_PASS" | docker run --rm -i --entrypoint htpasswd httpd:2 \
  -niB "$REGISTRY_USER" > "$REGISTRY_DIR/auth/htpasswd"

echo "[2/4] 生成自签名 TLS 证书（若已有正式证书请替换 certs/domain.crt 与 domain.key）..."
CN_VALUE="${REGISTRY_DOMAIN:-$REGISTRY_IP}"
if [ -n "$REGISTRY_DOMAIN" ] && [ -n "$REGISTRY_IP" ]; then
  SAN_LIST="DNS:${REGISTRY_DOMAIN},IP:${REGISTRY_IP}"
elif [ -n "$REGISTRY_DOMAIN" ]; then
  SAN_LIST="DNS:${REGISTRY_DOMAIN}"
else
  SAN_LIST="IP:${REGISTRY_IP}"
fi

openssl req -newkey rsa:4096 -nodes -sha256 \
  -keyout "$REGISTRY_DIR/certs/domain.key" \
  -x509 -days 3650 \
  -out "$REGISTRY_DIR/certs/domain.crt" \
  -subj "/CN=${CN_VALUE}" \
  -addext "subjectAltName=${SAN_LIST}"

echo "[3/4] 启动 Registry 2.0 容器..."
docker rm -f private-registry >/dev/null 2>&1 || true
docker run -d \
  --name private-registry \
  --restart=always \
  -p "${REGISTRY_PORT}:5000" \
  -v "$REGISTRY_DIR/data:/var/lib/registry" \
  -v "$REGISTRY_DIR/certs:/certs:ro" \
  -v "$REGISTRY_DIR/auth:/auth:ro" \
  -e REGISTRY_HTTP_TLS_CERTIFICATE=/certs/domain.crt \
  -e REGISTRY_HTTP_TLS_KEY=/certs/domain.key \
  -e REGISTRY_AUTH=htpasswd \
  -e REGISTRY_AUTH_HTPASSWD_REALM="Private Docker Registry" \
  -e REGISTRY_AUTH_HTPASSWD_PATH=/auth/htpasswd \
  -e REGISTRY_STORAGE_DELETE_ENABLED=true \
  registry:2

echo "[4/4] 完成！如果使用自签证书，请执行："
echo "  1) 本机 Docker 信任："
echo "     sudo mkdir -p /etc/docker/certs.d/${CN_VALUE}:${REGISTRY_PORT} && sudo cp $REGISTRY_DIR/certs/domain.crt /etc/docker/certs.d/${CN_VALUE}:${REGISTRY_PORT}/ca.crt"
echo "  2) 复制 $REGISTRY_DIR/certs/domain.crt 全文到 GitHub Secrets 的 REGISTRY_CA_CERT"
