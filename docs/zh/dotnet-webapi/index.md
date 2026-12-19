# .NET WebAPI VM/Docker 模板

本模板使用 Docker Compose 和 Nginx，把一个独立的 ASP.NET Core WebAPI 部署到 Linux 虚拟机。

## 项目文件

部署模板涉及 4 个主要层次：

1. **应用源码**：位于 `src/dotnet-webapi/Api/`，包含 `.NET` 项目、控制器和 `Program.cs`。
2. **应用 Docker 上下文**：就是 `src/dotnet-webapi/Api/`，不是 `deploy/vm-docker/`。
3. **部署资源**：位于 `src/dotnet-webapi/Api/deploy/vm-docker/`，包含 Compose、Nginx、环境变量示例和部署脚本。
4. **自动部署入口**：位于 `.github/workflows/dotnet-webapi-vm-docker.yml`，负责构建、发布镜像和通过 SSH 部署。

这是独立模板，不包含 React，也不把其他应用的部署代码复制到这里。

## 这个模板解决什么问题

小白第一次部署后端时，通常需要同时理解源码构建、容器镜像、GHCR、虚拟机、反向代理和自动部署。这个模板把这些步骤拆成固定可复用的结构：

- 源码只保留在 `src/dotnet-webapi/Api/`
- Docker 部署资源与项目放在一起
- GitHub Actions 自动构建、测试、推送镜像和部署
- 虚拟机只运行 Docker Compose，不复制第二份源码
- Nginx 作为宿主机入口，把请求转发到内部 WebAPI

## 项目文件结构

```text
src/dotnet-webapi/
├── dotnet-webapi.slnx
└── Api/
    ├── Api.csproj
    ├── Program.cs
    ├── Controllers/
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

- `Api.csproj` 和 `Program.cs` 是应用源代码。
- `Dockerfile` 把应用编译、发布并放入运行镜像。
- `docker-compose.yml` 启动 API 和 Nginx 两个容器。
- `nginx.conf` 配置反向代理和转发请求头。
- `deploy.sh` 登录 GHCR、拉取提交 SHA 镜像并重建容器。
- `.env.example` 展示运行时需要的环境变量。

## 运行架构

```text
浏览器 / HTTP 客户端
        |
        | 30000
        v
Nginx 容器
        |
        | dotnet-webapi:8080
        v
.NET API 容器
```

浏览器访问虚拟机的固定端口 `30000`，Nginx 接收请求后转发到容器网络中的 `dotnet-webapi:8080`。API 容器不直接暴露 `8080` 给虚拟机宿主机。

**宿主机端口：** `30000`

**容器：**

- `cloud-native-deploy-templates-dotnet-webapi`
- `cloud-native-deploy-templates-dotnet-webapi-proxy`

**Docker 网络：** `cloud-native-deploy-templates-dotnet-webapi-network`

- [配置指南](./configuration)

## 部署文件

- `Dockerfile`：构建应用镜像。
- `docker-compose.yml`：启动 API 和 Nginx。
- `nginx.conf`：公开 HTTP 入口并转发到 API。
- `.env.example`：运行时环境变量示例。
- `deploy.sh`：登录 GHCR、拉取镜像并重建容器。
- GitHub Actions：构建、测试、发布和部署。

## 本地验证

```bash
dotnet restore src/dotnet-webapi/Api/Api.csproj
dotnet build src/dotnet-webapi/Api/Api.csproj --configuration Release --no-restore
docker build -f src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile -t dotnet-webapi:local src/dotnet-webapi/Api
```

## 部署验证

```bash
curl -i http://127.0.0.1:30000/health
```
