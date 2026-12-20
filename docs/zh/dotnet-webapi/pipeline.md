# .NET WebAPI 流水线讲解

本页只回答：**谁、在什么时间、用什么输入调用哪个文件？**

建议阅读顺序：[模板概览](./)、[部署文件讲解](./deployment-files)、本页、[配置指南](./configuration)。

## 一次发布的全景

```text
推送或手动运行
  -> 还原并构建 API
  -> 构建 API 镜像
  -> 以提交 SHA 标签发布到 GHCR
  -> SSH 准备虚拟机
  -> SCP 同步部署文件
  -> 运行 deploy.sh
  -> Compose 启动 API 和 Nginx

浏览器 -> 虚拟机端口 30000 -> Nginx 代理 -> API 容器端口 8080
```

| 阶段 | 运行位置 | 输入 | 输出 |
|---|---|---|---|
| 校验 | GitHub Runner | `Api.csproj` | 成功的 Release 构建 |
| 发布 | GitHub Runner | API Docker 构建上下文 | GHCR中的提交 SHA镜像 |
| 准备虚拟机 | Runner通过 SSH | VM路径变量 | 部署目录 |
| 同步 | Runner通过 SCP | Compose、Nginx、环境示例、脚本 | 虚拟机运行文件 |
| 部署 | 虚拟机 Shell | GHCR参数、标签、端口 | API 与 Nginx 容器 |

## 完整工作流

```yaml
name: Deploy .NET WebAPI to VM with Docker

on:
  pull_request:
    paths:
      - "src/dotnet-webapi/**"
  push:
    branches: [main]
    paths:
      - "src/dotnet-webapi/**"
  workflow_dispatch:

permissions:
  contents: read
  packages: write

env:
  GHCR_REGISTRY: ghcr.io

jobs:
  test-and-build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - name: Set lowercase GHCR owner
        run: echo "GHCR_OWNER=$(echo '${{ github.repository_owner }}' | tr '[:upper:]' '[:lower:]')" >> "$GITHUB_ENV"
      - uses: actions/setup-dotnet@v6
        with:
          dotnet-version: "10.0.x"
      - run: dotnet restore src/dotnet-webapi/Api/Api.csproj
      - run: dotnet build src/dotnet-webapi/Api/Api.csproj --configuration Release --no-restore
      - uses: docker/setup-buildx-action@v4.4.1
      - name: Login to GHCR
        if: github.event_name != 'pull_request'
        uses: docker/login-action@v4.2.0
        with:
          registry: ${{ env.GHCR_REGISTRY }}
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - name: Generate image metadata
        id: meta
        uses: docker/metadata-action@v6.2.0
        with:
          images: ${{ env.GHCR_REGISTRY }}/${{ env.GHCR_OWNER }}/dotnet-webapi
          tags: |
            type=sha,format=long,prefix=
            type=sha,format=short,prefix=sha-
            type=raw,value=latest,enable={{is_default_branch}}
      - name: Build and push
        uses: docker/build-push-action@v7.4.0
        with:
          context: ./src/dotnet-webapi/Api
          file: ./src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile
          push: ${{ github.event_name != 'pull_request' }}
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha
          cache-to: type=gha,mode=max

  deploy:
    needs: test-and-build
    if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - name: Prepare API deployment directory
        uses: appleboy/ssh-action@v1.2.5
        env:
          DOTNET_WEBAPI_DEPLOY_DIR: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          envs: DOTNET_WEBAPI_DEPLOY_DIR
          script: |
            set -euo pipefail
            sudo install -d -m 0755 -o "$USER" -g "$USER" "${DOTNET_WEBAPI_DEPLOY_DIR}"
      - name: Sync API deployment unit
        uses: appleboy/scp-action@v1
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          source: src/dotnet-webapi/Api/deploy/vm-docker/docker-compose.yml,src/dotnet-webapi/Api/deploy/vm-docker/nginx.conf,src/dotnet-webapi/Api/deploy/vm-docker/.env.example,src/dotnet-webapi/Api/deploy/vm-docker/deploy.sh
          target: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
          strip_components: 5
      - name: Deploy API
        uses: appleboy/ssh-action@v1.2.5
        env:
          GHCR_OWNER: ${{ github.repository_owner }}
          GHCR_USERNAME: ${{ secrets.GHCR_USERNAME }}
          GHCR_TOKEN: ${{ secrets.GHCR_TOKEN }}
          TAG: ${{ github.sha }}
          DOTNET_WEBAPI_HTTP_PORT: ${{ vars.DOTNET_WEBAPI_HTTP_PORT || '30000' }}
          DOTNET_WEBAPI_DEPLOY_DIR: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          envs: GHCR_OWNER,GHCR_USERNAME,GHCR_TOKEN,TAG,DOTNET_WEBAPI_HTTP_PORT,DOTNET_WEBAPI_DEPLOY_DIR
          script: |
            set -euo pipefail
            GHCR_OWNER="$(echo "${GHCR_OWNER}" | tr '[:upper:]' '[:lower:]')"
            cd "${DOTNET_WEBAPI_DEPLOY_DIR}"
            chmod +x deploy.sh
            export GHCR_OWNER GHCR_USERNAME GHCR_TOKEN TAG DOTNET_WEBAPI_HTTP_PORT
            ./deploy.sh
```

## 先认识 GitHub Actions 的语法

这个文件是 YAML。缩进表示层级，`key: value`表示配置项，`-`表示列表的一项。

| 写法 | 含义 |
|---|---|
| `name:` | Actions 页面显示的工作流名称 |
| `on:` | 工作流在什么事件发生时运行 |
| `jobs:` | 工作流要执行的作业集合 |
| `runs-on:` | 作业运行在什么类型的机器上 |
| `steps:` | 一个作业中按顺序执行的步骤列表 |
| `uses:` | 调用别人发布的 Action，例如检出源码或登录 GHCR |
| `run:` | 在 Runner 上执行 Shell 命令 |
| `with:` | 传给 `uses` 对应 Action 的输入参数 |
| `env:` | 给步骤或作业设置环境变量 |
| `secrets.*` | 读取仓库或环境中加密保存的密钥 |
| `vars.*` | 读取仓库或环境中保存的普通配置变量 |
| `github.*` | 读取 GitHub 当前事件、提交、仓库等上下文 |
| `if:` | 条件为真才执行当前作业或步骤 |
| `needs:` | 当前作业必须等待哪些作业成功 |
| `id:` | 给步骤命名，以便其他步骤读取它的输出 |

工作流中的双花括号是 GitHub 表达式。它会在运行前展开，例如 `github.sha`会变成本次提交的完整 SHA，`secrets.VM_HOST`会变成仓库保存的虚拟机地址。不要把它理解成普通 Bash 变量。

`script: |`里的 `|`是 YAML 多行字符串标记。它把后面的每一行作为一个完整 Shell 脚本传给 SSH Action。

## 1. 工作流名称与触发条件

```yaml
name: Deploy .NET WebAPI to VM with Docker
```

这里只设置页面显示名称，不影响执行命令。

```yaml
on:
  pull_request:
    paths:
      - "src/dotnet-webapi/**"
  push:
    branches: [main]
    paths:
      - "src/dotnet-webapi/**"
  workflow_dispatch:
```

- `pull_request`表示 Pull Request事件。
- `paths`是过滤器。只有改动匹配 `src/dotnet-webapi/**`的 Pull Request才运行。
- `push`表示推送事件；`branches: [main]`进一步限制为推送到 `main`。
- Push同样带 `paths`，因此无关源码推送不会触发部署。
- `workflow_dispatch`没有参数，表示可以在 GitHub Actions 页面手动运行。

Pull Request只会执行校验和镜像构建阶段；发布和部署步骤由后面的条件控制。

## 2. 权限与全局变量

```yaml
permissions:
  contents: read
  packages: write
```

- `contents: read`允许工作流读取源码，`actions/checkout`需要它。
- `packages: write`允许工作流向 GitHub Container Registry（GHCR）写入镜像。

```yaml
env:
  GHCR_REGISTRY: ghcr.io
```

顶层 `env`对整个工作流生效。后面的登录和镜像地址都通过 `env.GHCR_REGISTRY`读取 `ghcr.io`。

## 3. `test-and-build` 作业

```yaml
jobs:
  test-and-build:
    runs-on: ubuntu-latest
    steps:
```

- `jobs`是工作流的作业集合。
- `test-and-build`是本项目为这个作业起的 ID，后面的 `needs: test-and-build`会引用它。
- `runs-on: ubuntu-latest`表示这个作业在 GitHub 提供的 Ubuntu Runner上运行。
- `steps`中的步骤按从上到下顺序执行。

### 3.1 检出源码

```yaml
- uses: actions/checkout@v7
```

`uses`表示调用 Action，不运行本地命令。`actions/checkout`把当前仓库提交下载到 Runner；`@v7`固定 Action版本。

### 3.2 统一 GHCR 所有者为小写

```yaml
- name: Set lowercase GHCR owner
  run: echo "GHCR_OWNER=$(echo '${{ github.repository_owner }}' | tr '[:upper:]' '[:lower:]')" >> "$GITHUB_ENV"
```

- `name`只是给步骤起可读名称。
- `run`执行 Bash。
- GitHub 提供的仓库所有者先由表达式展开。
- `tr`把所有者名称转成小写，因为 GHCR 镜像仓库名要求小写。
- `>> "$GITHUB_ENV"`把 `GHCR_OWNER=...`写入当前作业后续步骤可读取的环境。

### 3.3 安装 .NET

```yaml
- uses: actions/setup-dotnet@v6
  with:
    dotnet-version: "10.0.x"
```

`with`把输入传给 `actions/setup-dotnet`。这里要求安装 .NET 10 的最新可用补丁版本。

### 3.4 恢复并编译 API

```yaml
- run: dotnet restore src/dotnet-webapi/Api/Api.csproj
- run: dotnet build src/dotnet-webapi/Api/Api.csproj --configuration Release --no-restore
```

第一行读取 `Api.csproj`并下载 NuGet 依赖。第二行用 Release配置编译；`--no-restore`表示不重复还原依赖，降低时间并保证先执行的 restore 不能被跳过。

### 3.5 准备 Docker Buildx

```yaml
- uses: docker/setup-buildx-action@v4.4.1
```

它在 Runner上配置支持 BuildKit 的 Docker 构建器，后面的镜像构建步骤依赖它。

### 3.6 非 Pull Request 登录 GHCR

```yaml
- name: Login to GHCR
  if: github.event_name != 'pull_request'
  uses: docker/login-action@v4.2.0
  with:
    registry: ${{ env.GHCR_REGISTRY }}
    username: ${{ github.actor }}
    password: ${{ secrets.GITHUB_TOKEN }}
```

- `if`先判断事件；Pull Request不会执行登录。
- `registry`从全局环境变量读取 `ghcr.io`。
- `username`是当前触发用户。
- `password`使用 GitHub 自动提供的临时令牌，不需要把令牌写入仓库。

### 3.7 生成镜像标签

```yaml
- name: Generate image metadata
  id: meta
  uses: docker/metadata-action@v6.2.0
```

`id: meta`使后续步骤能通过 `steps.meta.outputs.tags`读取这个步骤产生的输出。

```yaml
tags: |
  type=sha,format=long,prefix=
  type=sha,format=short,prefix=sha-
  type=raw,value=latest,enable={{is_default_branch}}
```

- 完整 SHA是唯一、不可变的部署标签。
- 短 `sha-`标签方便人工查看。
- `latest`只在默认分支生成。
- 三个标签都属于同一次镜像构建结果。

### 3.8 构建并发布镜像

```yaml
- name: Build and push
  uses: docker/build-push-action@v7.4.0
  with:
    context: ./src/dotnet-webapi/Api
    file: ./src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile
    push: ${{ github.event_name != 'pull_request' }}
    tags: ${{ steps.meta.outputs.tags }}
    labels: ${{ steps.meta.outputs.labels }}
    cache-from: type=gha
    cache-to: type=gha,mode=max
```

- `context`是 Docker 能复制的项目根目录。
- `file`明确选择项目部署目录里的 Dockerfile。
- `push`在 Pull Request上为 `false`，只在其他事件推送。
- `tags`与 `labels`读取 `meta`步骤输出。
- `cache-from`和 `cache-to`使用 GitHub Actions 缓存，减少重复构建。

## 4. `deploy` 作业

```yaml
deploy:
  needs: test-and-build
  if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
  runs-on: ubuntu-latest
```

- `needs`表示 `test-and-build`失败时，`deploy`不会开始。
- `if`只允许 Push或手动运行部署。
- `||`在表达式中是“或”。

### 4.1 在虚拟机创建目录

```yaml
env:
  DOTNET_WEBAPI_DEPLOY_DIR: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
```

这一步先从仓库 Variables读取目标路径，并只传给当前 SSH Action。

```yaml
envs: DOTNET_WEBAPI_DEPLOY_DIR
script: |
  set -euo pipefail
  sudo install -d -m 0755 -o "$USER" -g "$USER" "${DOTNET_WEBAPI_DEPLOY_DIR}"
```

`envs`明确允许哪些环境变量从 Runner传入远程 Shell。`script`里的 `install -d`创建目录；`-m 0755`设置权限，`-o/-g`设置为当前 SSH用户所有。

### 4.2 只同步部署文件

```yaml
source: src/dotnet-webapi/Api/deploy/vm-docker/docker-compose.yml,src/dotnet-webapi/Api/deploy/vm-docker/nginx.conf,src/dotnet-webapi/Api/deploy/vm-docker/.env.example,src/dotnet-webapi/Api/deploy/vm-docker/deploy.sh
target: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
strip_components: 5
```

逗号分隔的是要上传的 4 个文件。`target`是虚拟机目标目录。`strip_components: 5`删除前置的 5 层路径，使文件直接落到目标目录，而不是再次创建 `src/dotnet-webapi/...`。

### 4.3 传入部署参数

```yaml
env:
  GHCR_OWNER: ${{ github.repository_owner }}
  GHCR_USERNAME: ${{ secrets.GHCR_USERNAME }}
  GHCR_TOKEN: ${{ secrets.GHCR_TOKEN }}
  TAG: ${{ github.sha }}
  DOTNET_WEBAPI_HTTP_PORT: ${{ vars.DOTNET_WEBAPI_HTTP_PORT || '30000' }}
  DOTNET_WEBAPI_DEPLOY_DIR: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
```

- `github.repository_owner`决定镜像所有者。
- GHCR用户名和令牌来自加密 Secrets。
- `github.sha`让部署使用当前完整提交。
- `|| '30000'`表示变量为空时使用模板固定端口。
- 部署目录来自普通 Variable。

### 4.4 在虚拟机执行部署

```yaml
envs: GHCR_OWNER,GHCR_USERNAME,GHCR_TOKEN,TAG,DOTNET_WEBAPI_HTTP_PORT,DOTNET_WEBAPI_DEPLOY_DIR
script: |
  set -euo pipefail
  GHCR_OWNER="$(echo "${GHCR_OWNER}" | tr '[:upper:]' '[:lower:]')"
  cd "${DOTNET_WEBAPI_DEPLOY_DIR}"
  chmod +x deploy.sh
  export GHCR_OWNER GHCR_USERNAME GHCR_TOKEN TAG DOTNET_WEBAPI_HTTP_PORT
  ./deploy.sh
```

`envs`将选定变量传入远端 Shell。脚本先再次转小写所有者，进入部署目录，赋予 `deploy.sh`执行权限，导出变量给子进程，最后运行脚本。

## deploy.sh 完整源码

```bash
#!/usr/bin/env bash
set -euo pipefail

GHCR_OWNER="${GHCR_OWNER:?GHCR_OWNER is required}"
GHCR_USERNAME="${GHCR_USERNAME:?GHCR_USERNAME is required}"
GHCR_TOKEN="${GHCR_TOKEN:?GHCR_TOKEN is required}"
TAG="${TAG:?TAG is required}"
DOTNET_WEBAPI_HTTP_PORT="${DOTNET_WEBAPI_HTTP_PORT:-30000}"

printf '%s' "${GHCR_TOKEN}" | docker login ghcr.io -u "${GHCR_USERNAME}" --password-stdin

cat > .env <<EOF
GHCR_OWNER=${GHCR_OWNER}
TAG=${TAG}
DOTNET_WEBAPI_HTTP_PORT=${DOTNET_WEBAPI_HTTP_PORT}
EOF

docker rm -f cloud-native-deploy-templates-dotnet-webapi-proxy cloud-native-deploy-templates-dotnet-webapi >/dev/null 2>&1 || true
docker compose pull
docker compose up -d --remove-orphans --force-recreate
docker image prune -f
```

按以下顺序阅读脚本：

1. 用 `set -euo pipefail`和必需变量表达式校验运行环境。
2. 通过 stdin登录 GHCR。
3. 写入 Compose使用的运行时 `.env`。
4. `docker rm -f cloud-native-deploy-templates-dotnet-webapi-proxy cloud-native-deploy-templates-dotnet-webapi >/dev/null 2>&1 || true`只删除当前模板固定名称的代理和 API旧容器。
5. 拉取精确标签、重建隔离项目并清理悬空镜像。

Compose 顶层使用 `name: cloud-native-deploy-templates-dotnet-webapi`；固定容器名与网络名方便虚拟机运维，但不能替代 Compose 项目隔离。
