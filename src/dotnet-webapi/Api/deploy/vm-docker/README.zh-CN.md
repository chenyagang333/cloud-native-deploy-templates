# .NET WebAPI VM/Docker 模板

[English](README.md) | [中文](README.zh-CN.md)

本模板把独立的 `.NET WebAPI` 部署到 Linux 虚拟机，使用 Docker Compose 和 Nginx。

## 架构

```text
GitHub Actions
  -> 构建并推送 .NET 镜像到 GHCR
  -> 同步部署文件到虚拟机
  -> 在虚拟机执行 deploy.sh

宿主机端口 30000
  -> Nginx 容器
  -> dotnet-webapi 容器端口 8080
```

API 容器不直接暴露 `8080` 到虚拟机宿主机，Nginx 是公开 HTTP 入口。

| 资源 | 名称 |
|---|---|
| API 容器 | `cloud-native-deploy-templates-dotnet-webapi` |
| Nginx 容器 | `cloud-native-deploy-templates-dotnet-webapi-proxy` |
| Docker 网络 | `cloud-native-deploy-templates-dotnet-webapi-network` |
| 宿主机端口 | `30000` |
| API 容器端口 | `8080` |

## 文件说明

- `Dockerfile`：构建 .NET 应用镜像。
- `docker-compose.yml`：启动 API 和 Nginx 容量。
- `nginx.conf`：把公网 HTTP 请求转发到 API 容器。
- `.env.example`：说明 Compose 环境变量。
- `deploy.sh`：登录 GHCR、写入运行时 `.env`、拉取镜像并重建容器。
- `CONFIGURATION.zh-CN.md`：GitHub、SSH 密钥、虚拟机和防火墙配置。

部署目录由 GitHub Actions 自动创建，不需要手动执行 `mkdir` 或 `chown`。

## 从零到部署

1. 完成 [GitHub 和虚拟机配置](CONFIGURATION.zh-CN.md)。
2. 创建仓库 Variables 和 Secrets。
3. 使用云控制台或本机生成 SSH 密钥。
4. 在云安全组开放端口 `30000`。
5. 推送 `src/dotnet-webapi/**` 下的修改或手动运行工作流。
6. 在 **Actions** 中确认构建和部署成功。
7. 访问 `http://<虚拟机IP>:30000/health`。

本模板与 React 独立，不包含前端路由或共享网络。

## HTTPS

当前模板默认使用 HTTP。启用 HTTPS 时需要：

- 配置域名解析。
- 获取 TLS 证书。
- 在 Nginx 中监听 `443`。
- 挂载证书文件。
- 配置 HTTP 到 HTTPS 的重定向。

前后端组合模板应另外管理共享的 HTTPS 配置。
