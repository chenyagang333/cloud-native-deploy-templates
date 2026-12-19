# React SPA VM/Docker 模板

[English](README.md) | [中文](README.zh-CN.md)

本模板把独立的 React SPA 部署到 Linux 虚拟机，使用 Docker Compose 和 Nginx。

## 架构

```text
GitHub Actions
  -> lint 和构建 React
  -> 推送 React 镜像到 GHCR
  -> 同步部署文件到虚拟机
  -> 在虚拟机执行 deploy.sh

宿主机端口 30001
  -> react-spa Nginx 容器端口 80
```

| 资源 | 名称 |
|---|---|
| React 容器 | `cloud-native-deploy-templates-react-spa` |
| 容器端口 | `80` |
| 宿主机端口 | `30001` |

## 文件说明

- `Dockerfile`：构建 React 应用和运行时 Nginx 镜像。
- `docker-compose.yml`：发布 React 容器端口。
- `nginx.conf`：处理 SPA 路由和静态资源。
- `.env.example`：说明 Compose 环境变量。
- `deploy.sh`：登录 GHCR、写入运行时 `.env`、拉取镜像并重建容器。
- `CONFIGURATION.zh-CN.md`：GitHub、SSH 密钥、虚拟机和防火墙配置。

部署目录由 GitHub Actions 自动创建。

## 从零到部署

1. 完成 [GitHub 和虚拟机配置](CONFIGURATION.zh-CN.md)。
2. 创建仓库 Variables 和 Secrets。
3. 使用云控制台或本机生成 SSH 密钥。
4. 在云安全组开放端口 `30001`。
5. 推送 `src/react-spa/**` 下的修改或手动运行工作流。
6. 在 **Actions** 中确认构建和部署成功。
7. 访问 `http://<虚拟机IP>:30001/`。

本模板是独立部署，不包含 `.NET API`、共享网络或组合反向代理。
