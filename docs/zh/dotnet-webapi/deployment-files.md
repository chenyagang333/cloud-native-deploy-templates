# .NET WebAPI 部署文件讲解

先看一次请求与一次发布的完整过程：

```text
发布过程：
.NET 源码 -> Dockerfile -> API 镜像 -> GitHub Actions -> GHCR
GHCR -> deploy.sh -> 虚拟机 -> docker-compose.yml -> API 容器 + Nginx 代理

请求过程：
浏览器 -> 虚拟机端口 30000 -> Nginx 代理 -> 容器端口 8080 -> API 容器
```

按真实执行顺序学习：

1. `Dockerfile` 编译并发布 API 镜像。
2. `docker-compose.yml` 同时启动 API 与 Nginx 代理。
3. `nginx.conf` 把公开请求转发到私有 API 端口。
4. `.env.example` 说明运行时输入。
5. `deploy.sh` 拉取指定镜像并安全替换两个容器。
6. GitHub Actions 自动完成整次发布。

Docker 构建上下文是 `src/dotnet-webapi/Api`，可部署目录是 `src/dotnet-webapi/Api/deploy/vm-docker/`。

## 1. Dockerfile：构建 API 镜像

**解决的问题：**生产虚拟机只需要运行镜像，不应收到 SDK、NuGet 工具链和完整源码。

```dockerfile
# See https://aka.ms/customizecontainer to learn how to customize your debug container and how Visual Studio uses this Dockerfile to build your images for faster debugging.

# This stage is used when running from VS in fast mode (Default for Debug configuration)
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS base
USER $APP_UID
WORKDIR /app
EXPOSE 8080

# This stage is used to build the service project
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
ARG BUILD_CONFIGURATION=Release
WORKDIR /src
COPY ["Api.csproj", "./"]
RUN dotnet restore "./Api.csproj"
COPY . .
RUN dotnet build "./Api.csproj" -c $BUILD_CONFIGURATION -o /app/build

# This stage is used to publish the service project to be copied to the final stage
FROM build AS publish
ARG BUILD_CONFIGURATION=Release
RUN dotnet publish "./Api.csproj" -c $BUILD_CONFIGURATION -o /app/publish /p:UseAppHost=false

# This stage is used in production or when running from VS in regular mode (Default when not using the Debug configuration)
FROM base AS final
WORKDIR /app
COPY --from=publish /app/publish .
ENTRYPOINT ["dotnet", "Api.dll"]
```

### 准备运行镜像

- `FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS base`选择更小的 ASP.NET 运行时镜像。
- `USER $APP_UID`使用配置的非 root 用户运行进程。
- `WORKDIR /app`设置运行目录。
- `EXPOSE 8080`声明内部 API 端口；这个端口不会直接映射到虚拟机。

### 还原与编译

- `FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build`只在构建阶段加入编译器和 SDK。
- `ARG BUILD_CONFIGURATION=Release`允许覆盖构建配置，同时默认使用 Release。
- `COPY ["Api.csproj", "./"]`先复制项目定义，以复用 NuGet 还原缓存。
- `RUN dotnet restore "./Api.csproj"`下载依赖。
- `COPY . .`再从 Docker 构建上下文复制源码。
- `RUN dotnet build "./Api.csproj" -c $BUILD_CONFIGURATION -o /app/build`编译具体的 `Api.csproj`。

### 发布并只保留产物

- `FROM build AS publish`复用 SDK 阶段执行发布。
- `RUN dotnet publish "./Api.csproj" -c $BUILD_CONFIGURATION -o /app/publish /p:UseAppHost=false`生成可部署的框架依赖文件。
- `/p:UseAppHost=false`不生成平台专用启动程序，因为最终使用 `dotnet Api.dll`启动。
- `FROM base AS final`回到只含运行时的基础镜像。
- `COPY --from=publish /app/publish .`只复制发布产物。
- `ENTRYPOINT ["dotnet", "Api.dll"]`启动 ASP.NET 程序集。

## 2. docker-compose.yml：定义两个容器

**解决的问题：**虚拟机需要同时启动 API 和 Nginx，并只把代理端口暴露给宿主机。

```yaml
name: cloud-native-deploy-templates-dotnet-webapi

services:
  api:
    image: ${IMAGE}
    container_name: cloud-native-deploy-templates-dotnet-webapi
    restart: unless-stopped
    networks:
      - api

  proxy:
    image: nginx:1.30.9-alpine
    container_name: cloud-native-deploy-templates-dotnet-webapi-proxy
    ports:
      - "${DOTNET_WEBAPI_HTTP_PORT:-30000}:80"
    volumes:
      - ./nginx.conf:/etc/nginx/conf.d/default.conf:ro
    depends_on:
      - api
    restart: unless-stopped
    networks:
      - api

networks:
  api:
    name: cloud-native-deploy-templates-dotnet-webapi-network
```

### API 服务

- 顶层 `name`隔离 Compose 项目，避免跨模板清理孤儿容器。
- `api.image`从 `.env`取得 GHCR 所有者和精确提交镜像。
- `container_name`提供稳定的虚拟机运维名称。
- API 没有 `ports`，所以 `8080`只在 Compose 网络内部可访问。

### 代理服务与网络

- `proxy.image`使用固定版本的 Nginx 镜像。
- `${DOTNET_WEBAPI_HTTP_PORT:-30000}:80`默认把虚拟机 `30000`映射到代理端口 `80`。
- `./nginx.conf`以只读方式挂载，容器不能修改配置。
- `depends_on`控制启动顺序，但不代表 API 已经通过 HTTP 就绪检查。
- 两个服务加入同一个 `api`网络。
- 固定网络名方便运维与排障。

**与下一文件的关系：**Nginx 通过这个共享网络访问 API，具体转发规则写在 `nginx.conf`。

## 3. nginx.conf：转发公开请求

**解决的问题：**用户只访问一个虚拟机端口，而 API 的 `8080`保留在内部网络。

```nginx
upstream dotnet_webapi {
    server cloud-native-deploy-templates-dotnet-webapi:8080;
}

server {
    listen 80;
    server_name _;

    location /health {
        proxy_pass http://dotnet_webapi;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location / {
        proxy_pass http://dotnet_webapi;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### 找到 API 容器

- `upstream dotnet_webapi`创建命名上游组。
- `server cloud-native-deploy-templates-dotnet-webapi:8080`通过 Docker 内部 DNS 访问 API。

### 接收并转发 HTTP

- `listen 80`接收 Compose 映射进代理容器的请求。
- `location /health`把健康检查原样转发给 API。
- `location /`转发其余应用路由。
- `Host`保留请求主机。
- `X-Forwarded-For`保留客户端地址链。
- `X-Forwarded-Proto`告诉 API 原始请求协议。

## 4. .env.example：认识运行参数

```dotenv
IMAGE=ghcr.io/your-github-username-or-organization/cloud-native-deploy-templates-dotnet-webapi:main
DOTNET_WEBAPI_HTTP_PORT=30000
```

每个值只负责一件事：

- `IMAGE`：要部署的完整 API 镜像地址（含仓库所有者与分支名或 SemVer 标签）。
- `DOTNET_WEBAPI_HTTP_PORT`：公开虚拟机端口，模板固定为 `30000`。

真实值由工作流传入；这个文件只是安全的说明模板。

## 5. deploy.sh：安全替换两个容器

**解决的问题：**虚拟机需要生成真实 `.env`、从公开 GHCR 拉取指定镜像，并在不影响其他模板的前提下替换旧容器。

```bash
#!/usr/bin/env bash
set -euo pipefail

IMAGE="${IMAGE:?IMAGE is required}"
DOTNET_WEBAPI_HTTP_PORT="${DOTNET_WEBAPI_HTTP_PORT:-30000}"

cat > .env <<EOF
IMAGE=${IMAGE}
DOTNET_WEBAPI_HTTP_PORT=${DOTNET_WEBAPI_HTTP_PORT}
EOF

docker rm -f cloud-native-deploy-templates-dotnet-webapi-proxy cloud-native-deploy-templates-dotnet-webapi >/dev/null 2>&1 || true
docker compose pull
docker compose up -d --remove-orphans --force-recreate
docker image prune -f
```

### 校验参数

- `#!/usr/bin/env bash`选择 Bash。
- `set -euo pipefail`开启严格模式，各参数含义：

| 参数 | 含义 |
| --- | --- |
| `-e` | 任意命令返回非零退出码（失败）时，脚本立即停止 |
| `-u` | 引用未定义的变量时立即报错并退出，防止拼写错误导致空值继续执行 |
| `-o pipefail` | 管道命令（如 `a \| b`）中只要有任意一段失败，整个管道就算失败 |

- `${NAME:?message}`拒绝缺失的镜像地址。
- `${DOTNET_WEBAPI_HTTP_PORT:-30000}`提供模板默认端口。
- 镜像设置为公开（Public），因此不需要执行 `docker login` 或传入 `GHCR_USERNAME`、`GHCR_TOKEN`。

### 准备运行配置

- `cat > .env <<EOF`生成 Compose 使用的真实运行文件。
- `.env.example`仍是已提交说明，生成的 `.env`才是运行状态。

### 替换服务

- `docker rm -f cloud-native-deploy-templates-dotnet-webapi-proxy cloud-native-deploy-templates-dotnet-webapi >/dev/null 2>&1 || true`只删除本模板固定名称的两个旧容器，各参数含义：

| 参数/写法 | 含义 |
| --- | --- |
| `rm` | 删除指定容器 |
| `-f` | 强制删除，即使容器正在运行也会先停止再删除 |
| `>/dev/null` | 丢弃正常输出（stdout），避免日志噪音 |
| `2>&1` | 把错误输出（stderr）也重定向到同一位置（`/dev/null`） |
| `\|\| true` | 即使命令失败（例如第一次部署时旧容器不存在），也返回成功状态，让脚本继续往下执行 |

- 这个清理用于从旧 Compose 项目标签迁移；旧容器仍占用固定名称时，仅有 `--force-recreate`无法创建新容器。
- `docker compose pull`拉取 `${IMAGE}`对应的精确镜像。
- `docker compose up -d --remove-orphans --force-recreate`创建并启动服务，各参数含义：

| 参数 | 含义 |
| --- | --- |
| `up` | 创建并启动 `docker-compose.yml` 中定义的服务（容器、网络、卷等） |
| `-d` | **detached 模式**，在后台运行，不占用当前终端 |
| `--remove-orphans` | 删除**孤儿容器**——即那些在 compose 文件中已不存在、但之前由旧配置创建的容器 |
| `--force-recreate` | **强制重新创建**容器，即使配置和镜像没有变化也会重建（而不是复用现有容器） |

- `docker image prune -f`清理悬空镜像，各参数含义：

| 参数 | 含义 |
| --- | --- |
| `image prune` | 删除不再被任何容器使用、且没有标签（`<none>`）的悬空镜像 |
| `-f` | 强制执行，不弹出交互式确认提示（适合自动化脚本） |

## 6. GitHub Actions：把全部步骤串起来

**解决的问题：**每次符合条件的变更都应使用完全相同的构建、发布、同步与部署顺序。

`.github/workflows/dotnet-webapi-vm-docker.yml`包含 `test-and-build`和 `deploy`两个作业：恢复并构建 `Api.csproj`，发布分支或 SemVer 镜像前只清理当前分支标签，准备虚拟机，通过 `strip_components: 5`只同步部署资源，并运行 `deploy.sh`。

继续阅读[流水线讲解](./pipeline)，可查看完整工作流源码并按自上而下顺序理解执行过程。
