# .NET WebAPI 模板说明

## 部署文件

- `Dockerfile`
- `docker-compose.yml`
- `nginx.conf`
- `.env.example`
- `deploy.sh`
- GitHub Actions 工作流

## 本地验证

```bash
dotnet restore src/dotnet-webapi/Api/Api.csproj
dotnet build src/dotnet-webapi/Api/Api.csproj --configuration Release --no-restore
docker build -f src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile -t dotnet-webapi:local src/dotnet-webapi/Api
```

## 部署验证

```bash
cd /opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker
docker compose ps
docker compose logs --tail=100
curl -i http://127.0.0.1:30000/health
```

从其他电脑访问：

```text
http://<虚拟机IP>:30000/health
```
