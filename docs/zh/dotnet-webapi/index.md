# .NET WebAPI VM/Docker 模板

本模板使用 Docker Compose 和 Nginx 部署独立的 `.NET WebAPI`。

**宿主机端口：** `30000`

**容器：**

- `cloud-native-deploy-templates-dotnet-webapi`
- `cloud-native-deploy-templates-dotnet-webapi-proxy`

**Docker 网络：** `cloud-native-deploy-templates-dotnet-webapi-network`

## 架构

GitHub Actions 构建应用镜像并推送到 GHCR，把部署资源同步到 `/opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker`，然后在虚拟机执行 `deploy.sh`。

Nginx 监听虚拟机宿主机端口，并把 HTTP 请求转发到容器内部的 API `8080`。API 容器不直接映射 `8080`。

- [模板说明](./readme)
- [配置指南](./configuration)
