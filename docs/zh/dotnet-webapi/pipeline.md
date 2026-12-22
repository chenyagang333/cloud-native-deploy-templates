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
      image: ${{ steps.deployment-image.outputs.value }}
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
        uses: docker/login-action@v4.2.0
        with:
          registry: ${{ env.GHCR_REGISTRY }}
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - name: Generate image metadata
        id: meta
        uses: docker/metadata-action@v6.2.0
        with:
          images: ${{ env.GHCR_REGISTRY }}/${{ env.GHCR_OWNER }}/cloud-native-deploy-templates-dotnet-webapi
          tags: |
            type=ref,event=branch
      - name: Set deployment image
        id: deployment-image
        env:
          META_TAGS: ${{ steps.meta.outputs.tags }}
        run: |
          IMAGE="$(printf '%s\n' "${META_TAGS}" | head -n 1)"
          echo "value=${IMAGE}" >> "$GITHUB_OUTPUT"
      - name: Build and push
        uses: docker/build-push-action@v7.4.0
        with:
          context: ./src/dotnet-webapi/Api
          file: ./src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile
          push: true
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha
          cache-to: type=gha,mode=max
      - name: Cleanup old GHCR images
        if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
        uses: dataaxiom/ghcr-cleanup-action@v1
        with:
          token: ${{ secrets.GITHUB_TOKEN }}
          package: cloud-native-deploy-templates-dotnet-webapi
          delete-untagged: true
          validate: true
          dry-run: false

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
          IMAGE: ${{ needs.test-and-build.outputs.image }}
          DOTNET_WEBAPI_HTTP_PORT: ${{ vars.DOTNET_WEBAPI_HTTP_PORT || '30000' }}
          DOTNET_WEBAPI_DEPLOY_DIR: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          envs: IMAGE,DOTNET_WEBAPI_HTTP_PORT,DOTNET_WEBAPI_DEPLOY_DIR
          script: |
            set -euo pipefail
            cd "${DOTNET_WEBAPI_DEPLOY_DIR}"
            chmod +x deploy.sh
            export IMAGE DOTNET_WEBAPI_HTTP_PORT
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

上传新镜像后，VM 工作流使用 `dataaxiom/ghcr-cleanup-action@v1`真实执行 GHCR 清理。当前配置为 `dry-run: false`，符合规则的 Untagged镜像会被删除。正式 Release 工作流不执行清理，因为 SemVer 正式镜像必须保留。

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
- `outputs.image`把 `steps.deployment-image.outputs.value`暴露给后面的 `deploy`作业。

```yaml
concurrency:
  group: ghcr-${{ github.repository }}-dotnet-webapi
  cancel-in-progress: false
outputs:
  image: ${{ steps.deployment-image.outputs.value }}
```

- `concurrency:`开始并发控制配置。
- `group:`用仓库名和应用名组成唯一队列名称。
- `cancel-in-progress: false`表示保留正在运行的任务，不会因为新任务到来而中断。
- `outputs:`声明本作业可以提供给其他作业的结果。
- `image:`定义暴露给外部的输出名称。
- `steps.deployment-image.outputs.value`读取 ID为 `deployment-image`的步骤写出的完整镜像地址。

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

### 3.6 登录 GHCR

```yaml
- name: Login to GHCR
  uses: docker/login-action@v4.2.0
  with:
    registry: ${{ env.GHCR_REGISTRY }}
    username: ${{ github.actor }}
    password: ${{ secrets.GITHUB_TOKEN }}
```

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
- `type=ref,event=branch`是第一条规则。`type=ref`使用 GitHub 当前引用，`event=branch`只在分支事件下启用它。推送到 `main`时会生成镜像标签 `main`；分支名如果包含 `/`，Docker 不允许在 tag 里出现 `/`，会被替换成 `-`。
- <span v-pre>`type=semver,pattern={{version}}`</span>是第二条规则。`type=semver`识别语义版本标签，<span v-pre>`pattern={{version}}`</span>生成去掉前导 `v`的完整规范版本。`v1.2.3`标签因此生成 `1.2.3`。
- Pull Request不会发布镜像；分支构建维护 `main`，正式标签构建只维护对应的 SemVer标签。
- 一次 `on.push`只针对**当前推送的那个 ref**（`github.ref`）触发一次，不会遍历历史 commit 上的 tag：推送 `main` 时 `steps.meta.outputs.tags` 为 `ghcr.io/<owner>/cloud-native-deploy-templates-dotnet-webapi:main`，推送 `v1.2.3` 时为 `ghcr.io/<owner>/cloud-native-deploy-templates-dotnet-webapi:1.2.3`。
- `steps.meta.outputs.labels` 是多行 `key=value` 格式的 **OCI**（Open Container Initiative，容器镜像标准）标签，例如 `org.opencontainers.image.revision`、`org.opencontainers.image.source`、`org.opencontainers.image.version`，用于追溯镜像来源。

#### 3.8.1 设置部署镜像地址

```yaml
- name: Set deployment image
  id: deployment-image
  env:
    META_TAGS: ${{ steps.meta.outputs.tags }}
  run: |
    IMAGE="$(printf '%s\n' "${META_TAGS}" | head -n 1)"
    echo "value=${IMAGE}" >> "$GITHUB_OUTPUT"
```

- `name:`给 Shell步骤设置可读名称。
- `id: deployment-image`命名步骤，后续作业可通过 `steps.deployment-image.outputs.value`读取它。
- `env:`中的 <span v-pre>`META_TAGS: ${{ steps.meta.outputs.tags }}`</span>把 `metadata-action`生成的完整镜像地址列表（可能是一行或多行）安全地传入 Shell环境变量，避免直接把多行表达式拼进命令里。
- `run: |`表示执行缩进后的多行 Bash代码块。
- `IMAGE="$(printf '%s\n' "${META_TAGS}" | head -n 1)"`取出第一行作为部署镜像地址：
  - `printf '%s\n' "${META_TAGS}"`按原样逐行输出 `META_TAGS`的内容。
  - `|`把输出送给下一条命令。
  - `head -n 1`只保留第一行（同一次构建生成的多个 tag 指向同一个镜像内容，取哪一行对应的镜像本质上是一样的）。
- `echo "value=${IMAGE}" >> "$GITHUB_OUTPUT"`把这一行完整镜像地址按 `key=value`格式写入步骤输出，供 `deploy`作业直接使用。

### 3.9 构建并发布镜像

```yaml
- name: Build and push
  uses: docker/build-push-action@v7.4.0
  with:
    context: ./src/dotnet-webapi/Api
    file: ./src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile
    push: true
    tags: ${{ steps.meta.outputs.tags }}
    labels: ${{ steps.meta.outputs.labels }}
    cache-from: type=gha
    cache-to: type=gha,mode=max
```

- `context`是 Docker 能复制的项目根目录。
- `file`明确选择项目部署目录里的 Dockerfile。
- `push: true`表示构建成功后推送镜像到 GHCR（包括 Pull Request 和 Push 事件）。
- `tags`与 `labels`读取 `meta`步骤输出（`steps.meta.outputs.tags` 是多行完整镜像引用；`steps.meta.outputs.labels` 是多行 `key=value` 的 OCI 元数据标签）。
- `cache-from: type=gha`与 `cache-to: type=gha,mode=max`使用 **GHA**（GitHub Actions）缓存服务保存 Docker 构建层缓存，`mode=max` 表示尽量缓存所有中间构建阶段，加速后续构建。

### 3.10 删除旧 GHCR 镜像

```yaml
- name: Cleanup old GHCR images
  if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
  uses: dataaxiom/ghcr-cleanup-action@v1
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
    package: cloud-native-deploy-templates-dotnet-webapi
    delete-untagged: true
    validate: true
    dry-run: false
```

逐行说明：

- `- name: Cleanup old GHCR images`定义步骤在 Actions页面中的显示名称。
- `if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'`表示只有 Push或手动运行会执行清理；Pull Request不会改动 GHCR。
- `uses: dataaxiom/ghcr-cleanup-action@v1`选择清理 Action。
- `with:`开始提供 Action输入参数。
- <span v-pre>`token: ${{ secrets.GITHUB_TOKEN }}`</span>把当前工作流的 GitHub Token传给 GHCR和 Package API。
- `package: cloud-native-deploy-templates-dotnet-webapi`把清理范围限制在这个模板的容器包。
- `delete-untagged: true`选择没有 Docker Tag的 Package 版本。
- `validate: true`在清理后检查多架构镜像的平台子 Manifest是否齐全；它只发出警告，不会自动修复缺失内容。
- `dry-run: false`执行真实删除，并在日志和 Job Summary中报告删除数量与 digest。

`actions/delete-package-versions@v5`依靠简单规则删除 Package 版本；`dataaxiom/ghcr-cleanup-action@v1`可以识别 Tag、Image Index、平台 Manifest和 Referrer，并按照规则确定删除候选。

不同对象的含义如下：Docker Tag是 `main`这样的可读名称；GHCR Package Version是包中某个镜像内容对应的包记录；OCI Image Index是多平台 Manifest；平台 Manifest是 `linux/amd64`和 `linux/arm64`等子对象；Attestation和 cosign记录是关联 Referrer。不能把 UI 中不带 Tag的子 Manifest记录与真正的 Docker Tag混为一谈。

上传新镜像后，`main` Tag指向新 Index，旧 `main` Index失去唯一 Tag，成为 Untagged候选。清理 Action会保护仍有效的 Tag，并根据 Index关系处理平台子 Manifest和 Referrer。选择删除旧多架构 Index时，已失去引用的子对象和关联 Referrer会随其处理；仍被其他有效 Index引用的子 Manifest不会作为该次删除对象。`validate: true`不会修复残缺镜像，也不应启用 `delete-ghost-images`、`delete-partial-images`或 `delete-orphaned-images`，除非后续明确需要并已评估影响。

| 参数 | 区别 |
| --- | --- |
| `delete-tags` | 删除匹配的 Docker Tag；如果镜像仍有其他 Tag，只解除该 Tag，不删除底层镜像。 |
| `exclude-tags` | 永远保护匹配 Tag及其关联的完整镜像，优先级高于其他规则。 |
| `keep-n-tagged` | 保留最新 N 个带 Tag镜像，可配合 `delete-tags`或 `exclude-tags`缩小范围。 |
| `keep-n-untagged` | 保留最新 N 个 Untagged镜像；`delete-untagged: true`则删除选中的所有 Untagged镜像。 |
| `dry-run` | 设置为 `false`时删除已选中的版本，并在 Job Summary和日志中报告删除数量与 digest。 |

工作流现有 concurrency组串行化当前包的构建和清理步骤。清理保留在构建作业中的 Build and push步骤之后，使新 `main` Tag已经更新、旧 Index随后变成 Untagged，再执行清理预览，无需新增独立清理作业。Release和 VM工作流使用不同 Package，因此不会争用同一个清理目标。

删除 Package版本需要工作流顶层 `permissions: packages: write`。包所有者还必须在**Package Settings → Manage Actions access**中把当前仓库设为 **Admin**。同仓库清理使用 `GITHUB_TOKEN`通常足够；只有跨仓库清理、通配符或动态匹配 Package时才需要 Classic PAT，并同时赋予 `write:packages`和 `delete:packages`。运行后应检查 Action摘要中的 `deleted-count`、`deleted-multi-arch-count`和被删除 digest，确认当前 `main` Index及有效子 Manifest受到保护。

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

`envs`明确允许哪些环境变量从 Runner传入远程 Shell。`script`里的命令各参数含义：

| 参数 | 含义 |
| --- | --- |
| `sudo` | 以管理员权限执行目录创建（因为 `/opt/...` 通常需要 root 权限） |
| `install -d` | 创建目录（类似 `mkdir -p`，如果已存在不会报错） |
| `-m 0755` | 设置目录权限：所有者可读写执行，其他人可读和进入 |
| `-o "$USER"` | 将目录所有者设为当前 SSH 登录用户 |
| `-g "$USER"` | 将目录所属用户组设为当前 SSH 登录用户的组 |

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
  IMAGE: ${{ needs.test-and-build.outputs.image }}
  DOTNET_WEBAPI_HTTP_PORT: ${{ vars.DOTNET_WEBAPI_HTTP_PORT || '30000' }}
  DOTNET_WEBAPI_DEPLOY_DIR: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
```

- `test-and-build.outputs.image`传入完整的镜像地址（包含仓库地址、小写所有者、应用名和分支名）。
- `|| '30000'`表示变量为空时使用模板固定端口。
- 部署目录来自普通 Variable。
- 镜像设置为公开（Public），拉取镜像不需要传入 `GHCR_USERNAME` 或 `GHCR_TOKEN`。

### 4.4 在虚拟机执行部署

```yaml
envs: IMAGE,DOTNET_WEBAPI_HTTP_PORT,DOTNET_WEBAPI_DEPLOY_DIR
script: |
  set -euo pipefail
  cd "${DOTNET_WEBAPI_DEPLOY_DIR}"
  chmod +x deploy.sh
  export IMAGE DOTNET_WEBAPI_HTTP_PORT
  ./deploy.sh
```

`envs`将选定变量传入远端 Shell。脚本进入部署目录，赋予 `deploy.sh`执行权限，导出变量给子进程，最后运行脚本。

## deploy.sh 完整源码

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

按以下顺序阅读脚本：

1. 用 `set -euo pipefail`和必需变量表达式校验运行环境（`-e` 遇错即停，`-u` 未定义变量报错，`-o pipefail` 管道内任一段失败即失败）。
2. 写入 Compose使用的运行时 `.env`（镜像为公开包，无需 `docker login`）。
3. `docker rm -f cloud-native-deploy-templates-dotnet-webapi-proxy cloud-native-deploy-templates-dotnet-webapi >/dev/null 2>&1 || true`只删除当前模板固定名称的代理和 API旧容器（`-f` 强制删除运行中容器，`>/dev/null 2>&1` 静音输出，`|| true` 允许首次部署容器不存在时继续）。
4. `docker compose pull` 拉取镜像，然后执行 `docker compose up -d --remove-orphans --force-recreate`：

| 参数 | 含义 |
| --- | --- |
| `up` | 创建并启动 `docker-compose.yml` 中定义的服务（容器、网络、卷等） |
| `-d` | **detached 模式**，在后台运行，不占用当前终端 |
| `--remove-orphans` | 删除**孤儿容器**——即那些在 compose 文件中已不存在、但之前由旧配置创建的容器 |
| `--force-recreate` | **强制重新创建**容器，即使配置和镜像没有变化也会重建（而不是复用现有容器） |

5. `docker image prune -f` 清理悬空镜像（`image prune` 删除未被使用的 `<none>` 镜像，`-f` 免确认直接执行）。

> **正式版本镜像发布（单独流水线）**：推送 `v*` Git Tag 时，由 `.github/workflows/dotnet-webapi-release-image.yml` 独立触发，仅使用 <span v-pre>`type=semver,pattern={{version}}`</span> 构建并推送公开镜像到 GHCR，不删除正式版本、不执行 GHCR 清理，也不执行虚拟机部署。

Compose 顶层使用 `name: cloud-native-deploy-templates-dotnet-webapi`；固定容器名与网络名方便虚拟机运维，但不能替代 Compose 项目隔离。
