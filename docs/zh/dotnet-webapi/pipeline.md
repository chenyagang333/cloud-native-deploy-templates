# .NET WebAPI 流水线讲解

本页只回答：**谁、在什么时间、用什么输入调用哪个文件？**

建议阅读顺序：[模板概览](./)、[部署文件讲解](./deployment-files)、本页、[配置指南](./configuration)。

## 一次发布的全景

```text
推送或手动运行
  -> 还原并构建 API
  -> 构建 API 镜像
  -> 先清理当前分支标签对应的旧镜像
  -> 发布分支名或 SemVer 标签到 GHCR
  -> SSH 准备虚拟机
  -> SCP 同步部署文件
  -> 运行 deploy.sh
  -> Compose 启动 API 和 Nginx

浏览器 -> 虚拟机端口 30000 -> Nginx 代理 -> API 容器端口 8080
```

| 阶段 | 运行位置 | 输入 | 输出 |
|---|---|---|---|
| 校验 | GitHub Runner | `Api.csproj` | 成功的 Release 构建 |
| 发布 | GitHub Runner | API Docker 构建上下文 | 当前分支或 SemVer 镜像 |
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
      - ".github/workflows/dotnet-webapi-vm-docker.yml"
  push:
    branches: [main]
    tags:
      - "v*"
    paths:
      - "src/dotnet-webapi/**"
      - ".github/workflows/dotnet-webapi-vm-docker.yml"
  workflow_dispatch:

permissions:
  contents: read
  packages: write

env:
  GHCR_REGISTRY: ghcr.io

jobs:
  test-and-build:
    runs-on: ubuntu-latest
    concurrency:
      group: ghcr-${{ github.repository }}-dotnet-webapi
      cancel-in-progress: false
    outputs:
      tag: ${{ steps.deployment-tag.outputs.value }}
    steps:
      - uses: actions/checkout@v7
      - name: Set lowercase GHCR owner
        run: echo "GHCR_OWNER=$(echo '${{ github.repository_owner }}' | tr '[:upper:]' '[:lower:]')" >> "$GITHUB_ENV"
      - name: Cleanup current branch image
        if: github.event_name == 'push' && github.ref_type == 'branch'
        continue-on-error: true
        uses: dataaxiom/ghcr-cleanup-action@v1
        with:
          package: dotnet-webapi
          delete-tags: ${{ github.ref_name }}
          dry-run: false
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
            type=ref,event=branch
            type=semver,pattern={{version}}
      - name: Set deployment tag
        id: deployment-tag
        run: |
          if [[ "${GITHUB_REF_TYPE}" == "tag" ]]; then
            echo "value=${GITHUB_REF_NAME#v}" >> "$GITHUB_OUTPUT"
          else
            echo "value=${GITHUB_REF_NAME}" >> "$GITHUB_OUTPUT"
          fi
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
          TAG: ${{ needs.test-and-build.outputs.tag }}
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

工作流中的双花括号是 GitHub 表达式。它会在运行前展开，例如 `github.ref_name`会变成当前分支名或标签名，`secrets.VM_HOST`会变成仓库保存的虚拟机地址。不要把它理解成普通 Bash 变量。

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
    tags:
      - "v*"
    paths:
      - "src/dotnet-webapi/**"
  workflow_dispatch:
```

- `pull_request`表示 Pull Request事件。
- `paths`是过滤器。改动匹配 `src/dotnet-webapi/**`或 `.github/workflows/dotnet-webapi-vm-docker.yml`的事件才运行。
- `push`表示推送事件；`branches: [main]`允许日常开发分支 `main` 构建。
- `push.tags: ['v*']`允许推送 `v` 前缀的 SemVer 标签触发正式版本构建。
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

分支构建开始前，`dataaxiom/ghcr-cleanup-action`只删除 `github.ref_name`对应的标签，即 `main`，不会匹配 SemVer 标签；如果底层镜像版本仍被其他标签引用，清理操作不会删除该版本。需要在 GHCR Package Settings 中授予当前仓库包的 Admin 权限。正式的 `v*` 标签推送不会执行清理步骤。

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
- `concurrency.group`给这个应用分配一个单独的 GHCR 构建队列，避免多个运行同时清理和推送同一组标签。
- `cancel-in-progress: false`表示新运行到来时不取消正在执行的运行，而是等待它完成。
- `outputs.tag`把 `steps.deployment-tag.outputs.value`暴露给后面的 `deploy`作业。

```yaml
concurrency:
  group: ghcr-${{ github.repository }}-dotnet-webapi
  cancel-in-progress: false
outputs:
  tag: ${{ steps.deployment-tag.outputs.value }}
```

- `concurrency:`开始并发控制配置。
- `group:`用仓库名和应用名组成唯一队列名称。
- `cancel-in-progress: false`表示保留正在运行的任务，不会因为新任务到来而中断。
- `outputs:`声明本作业可以提供给其他作业的结果。
- `tag:`定义暴露给外部的输出名称。
- `steps.deployment-tag.outputs.value`读取 ID为 `deployment-tag`的步骤写出的值。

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

### 3.3 清理当前分支镜像

```yaml
- name: Cleanup current branch image
  if: github.event_name == 'push' && github.ref_type == 'branch'
  continue-on-error: true
  uses: dataaxiom/ghcr-cleanup-action@v1
  with:
    package: dotnet-webapi
    delete-tags: ${{ github.ref_name }}
    dry-run: false
```

- `name:`给清理步骤设置可读名称。
- `if:`只有分支推送时才运行。
- `continue-on-error: true`允许首次包不存在等清理错误只显示警告，不阻断后续构建和部署。
- `github.event_name == 'push'`确认工作流由推送事件启动。
- `github.ref_type == 'branch'`排除 `v1.2.3`等标签推送。
- `uses:`调用已发布的 GHCR 清理 Action，`@v1`固定主版本。
- `with:`向清理 Action传入输入参数。
- `package: dotnet-webapi`明确指定要清理的 GHCR包名，避免 Action把仓库名误猜成包名。
- `delete-tags:`把 `github.ref_name`作为要删除的标签名；本工作流中它是 `main`。
- `dry-run: false`执行真实删除，而不是只预览匹配结果。
- 正式 SemVer 标签不会进入匹配范围；仍被其他标签引用的包版本不会被删除。

### 3.4 安装 .NET

```yaml
- uses: actions/setup-dotnet@v6
  with:
    dotnet-version: "10.0.x"
```

`with`把输入传给 `actions/setup-dotnet`。这里要求安装 .NET 10 的最新可用补丁版本。

### 3.5 恢复并编译 API

```yaml
- run: dotnet restore src/dotnet-webapi/Api/Api.csproj
- run: dotnet build src/dotnet-webapi/Api/Api.csproj --configuration Release --no-restore
```

第一行读取 `Api.csproj`并下载 NuGet 依赖。第二行用 Release配置编译；`--no-restore`表示不重复还原依赖，降低时间并保证先执行的 restore 不能被跳过。

### 3.6 准备 Docker Buildx

```yaml
- uses: docker/setup-buildx-action@v4.4.1
```

它在 Runner上配置支持 BuildKit 的 Docker 构建器，后面的镜像构建步骤依赖它。

### 3.7 非 Pull Request 登录 GHCR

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

### 3.8 生成镜像标签

```yaml
- name: Generate image metadata
  id: meta
  uses: docker/metadata-action@v6.2.0
```

`id: meta`使后续步骤能通过 `steps.meta.outputs.tags`读取这个步骤产生的输出。

```yaml
tags: |
  type=ref,event=branch
  type=semver,pattern={{version}}
```

- `tags: |`声明名为 `tags`的多行字符串。`|`告诉 YAML把下面缩进的每一行按原文保留；每一行都会作为一个标签生成规则传给 `docker/metadata-action`。
- `type=ref,event=branch`是第一条规则。`type=ref`使用 GitHub 当前引用，`event=branch`只在分支事件下启用它。推送到 `main`时会生成镜像标签 `main`。
- `type=semver,pattern={{version}}`是第二条规则。`type=semver`识别语义版本标签，`pattern={{version}}`生成去掉前导 `v`的完整规范版本。`v1.2.3`标签因此生成 `1.2.3`。
- Pull Request不会发布镜像；分支构建维护 `main`，正式标签构建只维护对应的 SemVer标签。

#### 3.8.1 设置部署标签

```yaml
- name: Set deployment tag
  id: deployment-tag
  run: |
    if [[ "${GITHUB_REF_TYPE}" == "tag" ]]; then
      echo "value=${GITHUB_REF_NAME#v}" >> "$GITHUB_OUTPUT"
    else
      echo "value=${GITHUB_REF_NAME}" >> "$GITHUB_OUTPUT"
    fi
```

- `name:`给 Shell步骤设置可读名称。
- `id: deployment-tag`命名步骤，后续作业可读取 `steps.deployment-tag.outputs.value`。
- `run: |`表示执行缩进后的多行 Bash代码块。
- `GITHUB_REF_TYPE`在 `v*`推送时为 `tag`，在分支推送时为 `branch`。
- `[[ "${GITHUB_REF_TYPE}" == "tag" ]]`判断当前是否由标签触发。
- `${GITHUB_REF_NAME#v}`删除 `v1.2.3`中开头的 `v`。
- `echo "value=..." >> "$GITHUB_OUTPUT"`按 key/value格式写入步骤输出。
- `else`分支会原样写入分支名，例如 `main`。
- `fi`结束 Bash `if`块。

### 3.9 构建并发布镜像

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
  TAG: ${{ needs.test-and-build.outputs.tag }}
  DOTNET_WEBAPI_HTTP_PORT: ${{ vars.DOTNET_WEBAPI_HTTP_PORT || '30000' }}
  DOTNET_WEBAPI_DEPLOY_DIR: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
```

- `github.repository_owner`决定镜像所有者。
- GHCR用户名和令牌来自加密 Secrets。
- `test-and-build.outputs.tag`让部署使用当前分支名或正式 SemVer。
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
