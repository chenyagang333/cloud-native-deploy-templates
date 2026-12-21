# React SPA 部署文件讲解

先看一次发布的完整过程，再学习语法：

```text
发布过程：
React 源码 -> Dockerfile -> 容器镜像 -> GitHub Actions -> GHCR
GHCR -> deploy.sh -> 虚拟机 -> docker-compose.yml -> Nginx 容器

请求过程：
浏览器 -> 虚拟机端口 30001 -> Nginx 容器 -> 静态文件
                                  |
                                  +-> nginx.conf
```

按实际执行顺序学习：

1. `Dockerfile` 把源码变成可运行镜像。
2. `docker-compose.yml` 描述虚拟机如何运行镜像。
3. `nginx.conf` 决定容器里的 Nginx 如何提供文件。
4. `.env.example` 说明运行时需要哪些值。
5. `deploy.sh` 登录、拉取镜像并替换容器。
6. GitHub Actions 自动串起以上步骤。

Docker 构建上下文是 `src/react-spa`，可部署目录是 `src/react-spa/deploy/vm-docker/`。两者用途不同，不要混为一谈。

## 1. Dockerfile：构建镜像

**解决的问题：**虚拟机不能直接运行 React 源码，Dockerfile 会生成同时包含构建产物和 Nginx 的可移植镜像。

```dockerfile
# syntax=docker/dockerfile:1
FROM node:26.15.0-alpine3.24 AS build
WORKDIR /app

RUN npm install --global pnpm@12.30.1

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . ./

RUN pnpm run build

FROM nginx:1.30.9-alpine AS runtime
COPY --from=build /app/dist /usr/share/nginx/html
COPY deploy/vm-docker/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
```

### 准备构建环境

- `# syntax=docker/dockerfile:1`选择 BuildKit Dockerfile 解析器。
- `FROM node:26.15.0-alpine3.24 AS build` 启动一个临时构建阶段，并固定 Node 与 Alpine 版本。
- `WORKDIR /app` 表示后续相对路径都从 `/app`开始。
- `RUN npm install --global pnpm@12.30.1` 安装与 CI 相同的 pnpm 版本。

### 安装依赖，再复制应用文件

- `COPY package.json pnpm-lock.yaml ./` 只先复制依赖清单，修改源码时可复用依赖缓存。
- `RUN pnpm install --frozen-lockfile`要求锁文件作为唯一可信依赖版本。
- `COPY . ./` 在依赖安装后复制 React 源码。
- `RUN pnpm run build`生成浏览器使用的 `dist/`目录。

### 最终镜像只保留运行内容

- `FROM nginx:1.30.9-alpine AS runtime` 创建体积更小的第二阶段；Node 和构建依赖不会进入最终镜像。
- `COPY --from=build /app/dist /usr/share/nginx/html` 只跨阶段复制静态产物。
- `COPY deploy/vm-docker/nginx.conf /etc/nginx/conf.d/default.conf` 安装本模板的 Nginx 配置；这里的路径相对于构建上下文，不是相对于 Dockerfile 所在目录。
- `EXPOSE 80` 声明 Nginx 容器端口，真正映射宿主机端口的是 Compose。

## 2. docker-compose.yml：定义运行容器

**解决的问题：**虚拟机需要知道镜像、容器名、端口、重启方式和临时目录。

```yaml
name: cloud-native-deploy-templates-react-spa

services:
  web:
    image: ${IMAGE}
    container_name: cloud-native-deploy-templates-react-spa
    ports:
      - "${REACT_SPA_HTTP_PORT:-30001}:80"
    restart: unless-stopped
    read_only: true
    tmpfs:
      - /var/cache/nginx
      - /var/run
```

### 使用哪个项目和镜像

- 顶层 `name` 固定 Compose 项目身份，`--remove-orphans` 因此只会处理当前项目。
- `services.web` 创建一个名为 `web` 的服务。
- `image` 从 `.env` 读取完整镜像地址 `${IMAGE}` 并从 GHCR 拉取。
- `container_name` 给容器固定运维名称，但它不能代替 Compose 项目名。

### 如何暴露端口和自动重启

- `${REACT_SPA_HTTP_PORT:-30001}:80` 默认把虚拟机 `30001` 映射到 Nginx 容器端口 `80`。
- `restart: unless-stopped` 在失败或虚拟机重启后重新启动服务。
- `read_only` 保护根文件系统。
- 两个 `tmpfs`只给 Nginx 提供需要写入的临时目录。

**与下一文件的关系：**Compose 启动 Nginx，但由 `nginx.conf`决定 Nginx 怎样响应请求。

## 3. nginx.conf：提供 SPA

**解决的问题：**Nginx 要高效提供带哈希的静态资源，并在浏览器访问客户端路由时回退到 `index.html`。

```nginx
server {
    listen 80;
    server_name _;

    client_max_body_size 32m;

    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml application/xml+rss text/javascript;
    gzip_min_length 1024;

    location /assets/ {
        root /usr/share/nginx/html;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    location / {
        root /usr/share/nginx/html;
        index index.html;
        try_files $uri $uri/ /index.html;
    }
}
```

### 接收并压缩请求

- `listen 80` 接收 Compose 映射进容器的端口。
- `server_name _` 是单用途服务器的兜底主机名规则。
- `client_max_body_size 32m` 限制请求体大小。
- `gzip on` 与 `gzip_types` 压缩指定响应类型。
- `gzip_min_length 1024` 避免为很小的响应增加压缩开销。

### 提供资源与前端路由

- `location /assets/` 从 `/usr/share/nginx/html`读取 Vite 产物。
- `expires 1y` 与 `Cache-Control "public, immutable"` 对哈希文件启用长期缓存。
- `location /` 先查找请求文件或目录。
- `try_files $uri $uri/ /index.html` 在客户端路由没有实体文件时返回 SPA 入口。

## 4. .env.example：认识运行参数

**解决的问题：**Compose 与 `deploy.sh`需要运行值，但仓库不能提交真实密钥。

```dotenv
IMAGE=ghcr.io/your-github-username-or-organization/cloud-native-deploy-templates-react-spa:main
REACT_SPA_HTTP_PORT=30001
```

每行值对应一个输入：

- `IMAGE`：要部署的完整 GHCR 镜像地址（含仓库所有者与分支名或 SemVer 标签）。
- `REACT_SPA_HTTP_PORT`：虚拟机宿主机端口，模板固定为 `30001`。

真实值由工作流在运行时传入；`.env.example`只是安全的说明模板。

## 5. deploy.sh：更新虚拟机

**解决的问题：**虚拟机必须生成真实 `.env`、从公开 GHCR 拉取指定镜像并安全替换容器。

```bash
#!/usr/bin/env bash
set -euo pipefail

IMAGE="${IMAGE:?IMAGE is required}"
REACT_SPA_HTTP_PORT="${REACT_SPA_HTTP_PORT:-30001}"

cat > .env <<EOF
IMAGE=${IMAGE}
REACT_SPA_HTTP_PORT=${REACT_SPA_HTTP_PORT}
EOF

docker rm -f cloud-native-deploy-templates-react-spa >/dev/null 2>&1 || true
docker compose pull
docker compose up -d --remove-orphans --force-recreate
docker image prune -f
```

### 部署前先校验

- `#!/usr/bin/env bash`选择 Bash。
- `set -euo pipefail`开启严格模式，各参数含义：

| 参数 | 含义 |
| --- | --- |
| `-e` | 任意命令返回非零退出码（失败）时，脚本立即停止 |
| `-u` | 引用未定义的变量时立即报错并退出，防止拼写错误导致空值继续执行 |
| `-o pipefail` | 管道命令（如 `a \| b`）中只要有任意一段失败，整个管道就算失败 |

- `${NAME:?message}`要求镜像地址不能为空。
- `${REACT_SPA_HTTP_PORT:-30001}`只在未传入端口时使用默认值。
- 镜像设置为公开（Public），因此不需要执行 `docker login` 或传入 `GHCR_USERNAME`、`GHCR_TOKEN`。

### 生成运行配置

- `cat > .env <<EOF`生成 Compose 使用的真实运行文件，不是修改 `.env.example`。

### 替换应用容器

- `docker rm -f cloud-native-deploy-templates-react-spa >/dev/null 2>&1 || true`只删除本模板固定名称的旧容器，各参数含义：

| 参数/写法 | 含义 |
| --- | --- |
| `rm` | 删除指定容器 |
| `-f` | 强制删除，即使容器正在运行也会先停止再删除 |
| `>/dev/null` | 丢弃正常输出（stdout），避免日志噪音 |
| `2>&1` | 把错误输出（stderr）也重定向到同一位置（`/dev/null`） |
| `\|\| true` | 即使命令失败（例如第一次部署时旧容器不存在），也返回成功状态，让脚本继续往下执行 |

- 为什么不用单独的 `--force-recreate`？旧容器如果来自更早的 Compose 项目标签，它仍会占用固定名称，Compose 无法在同名位置创建新容器。
- `docker compose pull`拉取 `${IMAGE}`对应的精确镜像。
- `docker compose up -d --remove-orphans --force-recreate`创建并启动服务，各参数含义：

| 参数 | 含义 |
| --- | --- |
| `up` | 创建并启动 `docker-compose.yml` 中定义的服务（容器、网络、卷等） |
| `-d` | **detached 模式**，在后台运行，不占用当前终端 |
| `--remove-orphans` | 删除**孤儿容器**——即那些在 compose 文件中已不存在、但之前由旧配置创建的容器 |
| `--force-recreate` | **强制重新创建**容器，即使配置和镜像没有变化也会重建（而不是复用现有容器） |

- `docker image prune -f`在新容器启动后清理悬空镜像，各参数含义：

| 参数 | 含义 |
| --- | --- |
| `image prune` | 删除不再被任何容器使用、且没有标签（`<none>`）的悬空镜像 |
| `-f` | 强制执行，不弹出交互式确认提示（适合自动化脚本） |

## 6. GitHub Actions：把全部步骤串起来

**解决的问题：**开发者不必每次手工执行 lint、构建、发布、文件同步和部署。

`.github/workflows/react-spa-vm-docker.yml` 包含两个作业：

1. `test-and-build`检查源码并构建镜像；Pull Request在验证后停止，推送分支可以继续发布。
2. `deploy`创建虚拟机目录，通过 `strip_components: 4`只同步部署资源，传入运行值并调用 `deploy.sh`。

Pull Request只校验源码，不发布或部署；推送到 `main`、推送 `v*` 标签及手动运行都会执行完整流程。传给虚拟机的 `IMAGE` 是完整镜像地址（包含当前分支名或去掉 `v` 前缀后的 SemVer）。

继续阅读[流水线讲解](./pipeline)，可查看完整工作流源码并按自上而下顺序理解每一步。
