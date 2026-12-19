# React SPA 模板说明

## 部署文件

- `Dockerfile`
- `docker-compose.yml`
- `nginx.conf`
- `.env.example`
- `deploy.sh`
- GitHub Actions 工作流

## 本地验证

```bash
cd src/react-spa
pnpm install --frozen-lockfile
pnpm run lint
pnpm run build
```

## 部署验证

```bash
cd /opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker
docker compose ps
docker compose logs --tail=100
curl -I http://127.0.0.1:30001/
```
