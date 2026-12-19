# .NET WebAPI Template README

## Deployable Files

- `Dockerfile`
- `docker-compose.yml`
- `nginx.conf`
- `.env.example`
- `deploy.sh`
- GitHub Actions workflow

## Local Validation

```bash
dotnet restore src/dotnet-webapi/Api/Api.csproj
dotnet build src/dotnet-webapi/Api/Api.csproj --configuration Release --no-restore
docker build -f src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile -t dotnet-webapi:local src/dotnet-webapi/Api
```

## Deployment Verification

```bash
cd /opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker
docker compose ps
docker compose logs --tail=100
curl -i http://127.0.0.1:30000/health
```

From another computer:

```text
http://<VM_HOST>:30000/health
```
