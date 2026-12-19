# React SPA Template README

## Deployable Files

- `Dockerfile`
- `docker-compose.yml`
- `nginx.conf`
- `.env.example`
- `deploy.sh`
- GitHub Actions workflow

## Local Validation

```bash
cd src/react-spa
pnpm install --frozen-lockfile
pnpm run lint
pnpm run build
```

## Deployment Verification

```bash
cd /opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker
docker compose ps
docker compose logs --tail=100
curl -I http://127.0.0.1:30001/
```
