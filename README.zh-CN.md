# .NET WebAPI + React SPA Docker 虚拟机部署模板

[English](README.md) | [中文](README.zh-CN.md)

本仓库将应用源代码与部署目标分离：

```text
.
├── src/
│   ├── dotnet-webapi/
│   │   ├── dotnet-webapi.slnx
│   │   └── Api/
│   │       └── deploy/
│   │           └── vm-docker/
│   └── react-spa/
│       └── deploy/
│           └── vm-docker/
└── .github/
    └── workflows/
        ├── dotnet-webapi-vm-docker.yml
        └── react-spa-vm-docker.yml
```

每个应用只有一份源代码树，部署资源放在对应的具体项目中。后续可在 `src/react-spa/deploy/` 或 `src/dotnet-webapi/Api/deploy/` 下添加 Kubernetes 等部署目标，无需复制应用源代码。

## 架构

- `src/<application>/` 保存应用或解决方案结构。
- `src/<application>/<Project>/` 保存具体项目。
- React 项目位于 `src/react-spa/`。
- .NET 项目的解决方案位于 `src/dotnet-webapi/dotnet-webapi.slnx`，WebAPI 项目位于 `src/dotnet-webapi/Api/`。
- `src/<application>/<Project>/deploy/<target>/` 保存 Dockerfile、Compose、部署脚本、环境变量示例和平台配置。
- `.github/workflows/<application>-<target>.yml` 连接应用构建与部署目标。

Docker 构建上下文是具体项目根目录：

- React：`./src/react-spa`
- .NET：`./src/dotnet-webapi/Api`

Dockerfile 内的相对路径以构建上下文为起点，不以 Dockerfile 所在目录为起点。

工作流和部署目录使用的名称维度不同：

- 工作流：`<应用>-<部署目标>`，例如 `dotnet-webapi-vm-docker.yml`
- 部署目录：应用项目下的 `<target>`，例如 `src/dotnet-webapi/Api/deploy/vm-docker`

## 流水线

- `.github/workflows/dotnet-webapi-vm-docker.yml` 构建并部署 .NET WebAPI。
- `.github/workflows/react-spa-vm-docker.yml` 构建并部署 React SPA。
- Pull Request 只验证构建，不发布镜像或部署。
- 推送到 `main` 或手动运行时，发布不可变的 Git commit SHA 镜像：
  - `ghcr.io/<owner>/dotnet-webapi:<commit-sha>`
  - `ghcr.io/<owner>/react-spa:<commit-sha>`

工作流只同步对应应用的部署资源到虚拟机，然后执行 `deploy.sh`。

## 模板端口

| 模板 | 虚拟机宿主机端口 | 容器名 |
|---|---|---|
| `.NET WebAPI + Nginx` | `30000` | `cloud-native-deploy-templates-dotnet-webapi`、`cloud-native-deploy-templates-dotnet-webapi-proxy` |
| `React SPA` | `30001` | `cloud-native-deploy-templates-react-spa` |

未来新增的 VM/Docker 模板从 `30002` 开始顺序分配未使用的端口。容器名统一使用仓库前缀 `cloud-native-deploy-templates-`。

## GitHub 和虚拟机配置

- [文档站点](https://cloud-native-deploy-templates.zzxwzj.com)
- [.NET WebAPI VM/Docker 模板说明（中文）](src/dotnet-webapi/Api/deploy/vm-docker/README.zh-CN.md)
- [React SPA VM/Docker 模板说明（中文）](src/react-spa/deploy/vm-docker/README.zh-CN.md)
- [React SPA VM/Docker 配置指南（中文）](src/react-spa/deploy/vm-docker/CONFIGURATION.zh-CN.md)
- [.NET WebAPI VM/Docker 配置指南（中文）](src/dotnet-webapi/Api/deploy/vm-docker/CONFIGURATION.zh-CN.md)

对应的英文配置指南：

- [React SPA VM/Docker configuration guide](src/react-spa/deploy/vm-docker/CONFIGURATION.md)
- [.NET WebAPI VM/Docker configuration guide](src/dotnet-webapi/Api/deploy/vm-docker/CONFIGURATION.md)

## 本地开发

运行 .NET WebAPI：

```bash
cd src/dotnet-webapi
dotnet run --urls http://localhost:5100 --environment Development
```

Swagger 地址：`http://localhost:5100/swagger`

运行 React SPA：

```bash
cd src/react-spa
pnpm install --frozen-lockfile
pnpm run dev
```

在仓库根目录构建容器：

```bash
docker build -f src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile -t dotnet-webapi:local src/dotnet-webapi/Api
docker build -f src/react-spa/deploy/vm-docker/Dockerfile -t react-spa:local src/react-spa
```

## 部署后验证

```bash
cd /opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker
docker compose ps
docker compose logs --tail=100
curl -fsS http://localhost:30000/health

cd /opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker
docker compose ps
docker compose logs --tail=100
curl -fsS http://localhost:30001/
```
