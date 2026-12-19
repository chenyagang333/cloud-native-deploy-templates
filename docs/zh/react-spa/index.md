# React SPA VM/Docker 模板

本模板使用 Docker 和 Nginx，把独立的 React SPA 部署到 Linux 虚拟机。

## 项目文件

部署模板涉及 4 个主要层次：

1. **应用源码**：位于 `src/react-spa/`，包含 React、Vite、pnpm 和构建配置。
2. **应用 Docker 上下文**：就是 `src/react-spa/`，不是 `deploy/vm-docker/`。
3. **部署资源**：位于 `src/react-spa/deploy/vm-docker/`，包含 Compose、Nginx、环境变量示例和部署脚本。
4. **自动部署入口**：位于 `.github/workflows/react-spa-vm-docker.yml`，负责安装依赖、检查、构建、发布镜像和部署。

这是独立模板，不包含后端服务或前后端组合的共享网络。

## 这个模板解决什么问题

小白第一次部署前端时，通常需要理解 React 构建、静态资源、Nginx、Docker 镜像、GHCR、虚拟机和 GitHub Actions。这个模板把这些步骤固定成可复用结构：

- 源码只保留在 `src/react-spa/`
- Docker 部署资源与项目放在一起
- GitHub Actions 自动执行 lint、构建和部署
- 虚拟机只运行 Docker Compose，不复制第二份源码
- Nginx 提供 SPA 静态文件和前端路由支持

## 项目文件结构

```text
src/react-spa/
├── package.json
├── pnpm-lock.yaml
├── vite.config.ts
├── index.html
├── src/
├── Dockerfile
├── .dockerignore
└── deploy/
    └── vm-docker/
        ├── docker-compose.yml
        ├── nginx.conf
        ├── deploy.sh
        └── .env.example
```

其中：

- `package.json` 和 `pnpm-lock.yaml` 定义依赖与 pnpm 工具版本。
- `src/` 包含 React 源码。
- `Dockerfile` 构建静态资源并复制到 Nginx 镜像。
- `docker-compose.yml` 启动 React 容器并映射宿主机端口。
- `nginx.conf` 配置静态资源缓存和 SPA 路由回退。
- `deploy.sh` 登录 GHCR、拉取提交 SHA 镜像并重建容器。
- `.env.example` 展示运行时环境变量。

## 运行架构

```text
浏览器 / HTTP 客户端
        |
        | 30001
        v
React SPA Nginx 容器
        |
        | 静态文件
        v
/usr/share/nginx/html
```

浏览器访问虚拟机的固定端口 `30001`，Nginx 容器监听容器内 `80` 并提供构建后的静态文件。

**宿主机端口：** `30001`

**容器：** `cloud-native-deploy-templates-react-spa`

## 部署文件

- `Dockerfile`：构建 React 应用并生成运行镜像。
- `docker-compose.yml`：启动 React 容器并映射宿主机端口。
- `nginx.conf`：提供静态文件和 SPA 路由回退。
- `.env.example`：运行时环境变量示例。
- `deploy.sh`：登录 GHCR、拉取镜像并重建容器。
- GitHub Actions：执行 lint、构建、发布和部署。

## 本地验证

```bash
cd src/react-spa
pnpm install --frozen-lockfile
pnpm run lint
pnpm run build
```

## 部署验证

```bash
curl -I http://127.0.0.1:30001/
```

- [配置指南](./configuration)
