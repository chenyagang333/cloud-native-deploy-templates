# React SPA 流水线讲解

本页只回答一个问题：**谁、在什么时间、用什么输入调用哪个文件？**

建议阅读顺序：[模板概览](./)、[部署文件讲解](./deployment-files)、本页、[配置指南](./configuration)。

## 一次发布的全景

```text
推送或手动运行
  -> 检出源码
  -> 安装依赖
  -> lint
  -> build
  -> 用 Dockerfile 构建镜像
  -> 先清理当前分支标签对应的旧镜像
  -> 发布分支名或 SemVer 标签到 GHCR
  -> SSH 准备虚拟机
  -> SCP 同步部署文件
  -> 运行 deploy.sh
  -> Compose 启动 Nginx
```

| 阶段 | 运行位置 | 输入 | 输出 |
|---|---|---|---|
| 校验源码 | GitHub Runner | `src/react-spa` | 锁文件、lint、build结果 |
| 构建镜像 | GitHub Runner | React 构建上下文和 Dockerfile | 以分支名或 SemVer 为标签的 GHCR 镜像 |
| 准备虚拟机 | Runner 通过 SSH | 密钥与 VM 路径变量 | 可写部署目录 |
| 同步文件 | Runner 通过 SCP | Compose、`.env.example`、脚本 | 虚拟机部署目录 |
| 部署 | 虚拟机 Shell | GHCR 凭据、标签、端口 | 重建后的 React 容器 |

## 完整工作流

```yaml
name: Deploy React SPA to VM with Docker

on:
  pull_request:
    paths:
      - "src/react-spa/**"
      - ".github/workflows/react-spa-vm-docker.yml"
  push:
    branches: [main]
    paths:
      - "src/react-spa/**"
      - ".github/workflows/react-spa-vm-docker.yml"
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
      group: ghcr-${{ github.repository }}-react-spa
      cancel-in-progress: false
    outputs:
      image: ${{ steps.deployment-image.outputs.value }}
    defaults:
      run:
        working-directory: src/react-spa
    steps:
      - uses: actions/checkout@v7
      - name: Set lowercase GHCR owner
        run: echo "GHCR_OWNER=$(echo '${{ github.repository_owner }}' | tr '[:upper:]' '[:lower:]')" >> "$GITHUB_ENV"
      - uses: pnpm/action-setup@v6.1.0
        with:
          version: 12.30.1
      - uses: actions/setup-node@v7
        with:
          node-version: "26.15.0"
          cache: pnpm
          cache-dependency-path: src/react-spa/pnpm-lock.yaml
      - run: pnpm install --frozen-lockfile
      - run: pnpm run lint
      - run: pnpm run build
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
          images: ${{ env.GHCR_REGISTRY }}/${{ env.GHCR_OWNER }}/cloud-native-deploy-templates-react-spa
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
          context: ./src/react-spa
          file: ./src/react-spa/deploy/vm-docker/Dockerfile
          push: true
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha
          cache-to: type=gha,mode=max
      - name: Preview GHCR cleanup
        if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
        uses: dataaxiom/ghcr-cleanup-action@v1
        with:
          token: ${{ secrets.GITHUB_TOKEN }}
          package: cloud-native-deploy-templates-react-spa
          delete-untagged: true
          validate: true
          dry-run: true

  deploy:
    needs: test-and-build
    if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - name: Prepare React deployment directory
        uses: appleboy/ssh-action@v1.2.5
        env:
          REACT_SPA_DEPLOY_DIR: ${{ vars.REACT_SPA_DEPLOY_DIR }}
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          envs: REACT_SPA_DEPLOY_DIR
          script: |
            set -euo pipefail
            sudo install -d -m 0755 -o "$USER" -g "$USER" "${REACT_SPA_DEPLOY_DIR}"
      - name: Sync React SPA deployment unit
        uses: appleboy/scp-action@v1
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          source: src/react-spa/deploy/vm-docker/docker-compose.yml,src/react-spa/deploy/vm-docker/.env.example,src/react-spa/deploy/vm-docker/deploy.sh
          target: ${{ vars.REACT_SPA_DEPLOY_DIR }}
          strip_components: 4
      - name: Deploy React SPA
        uses: appleboy/ssh-action@v1.2.5
        env:
          IMAGE: ${{ needs.test-and-build.outputs.image }}
          REACT_SPA_HTTP_PORT: ${{ vars.REACT_SPA_HTTP_PORT || '30001' }}
          REACT_SPA_DEPLOY_DIR: ${{ vars.REACT_SPA_DEPLOY_DIR }}
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          envs: IMAGE,REACT_SPA_HTTP_PORT,REACT_SPA_DEPLOY_DIR
          script: |
            set -euo pipefail
            cd "${REACT_SPA_DEPLOY_DIR}"
            chmod +x deploy.sh
            export IMAGE REACT_SPA_HTTP_PORT
            ./deploy.sh
```

## GitHub Actions 语法基础

YAML 通过缩进表示层级，`key: value`表示配置项，`-`表示列表项。

| 写法 | 含义 |
|---|---|
| `name:` | Actions 页面显示的工作流名称 |
| `on:` | 什么事件会启动工作流 |
| `jobs:` | 工作流中的作业集合 |
| `runs-on:` | 作业运行的机器类型 |
| `defaults:` | 某个作业中后续步骤共享的默认值 |
| `steps:` | 按顺序执行的步骤列表 |
| `uses:` | 调用发布的 Action |
| `run:` | 在 Runner上执行 Shell命令 |
| `with:` | 传给 Action的输入参数 |
| `env:` | 设置环境变量 |
| `secrets.*` / `vars.*` | 读取加密密钥 / 普通配置 |
| `github.*` | 读取事件、提交、仓库等 GitHub上下文 |
| `if:` / `needs:` | 条件执行 / 等待前置作业 |
| `id:` | 让后续步骤读取当前步骤输出 |

双花括号是 GitHub表达式，不是 Bash变量。运行前，GitHub会把表达式替换为分支名、标签名、事件类型、Secret或 Variable。`script: |`里的 `|`表示后续缩进行是一个多行 Shell脚本。

### 1. 工作流名称和触发

- `name: Deploy React SPA to VM with Docker`只控制 Actions页面显示名。
- `on.pull_request.paths`匹配修改 `src/react-spa/**`或 `.github/workflows/react-spa-vm-docker.yml`的 Pull Request。
- `on.push.branches: [main]`会构建并部署日常开发分支 `main`。
- `on.push.tags: ['v*']`会为 `v` 前缀标签构建 SemVer 正式版本。
- Push同样带路径过滤。
- `workflow_dispatch`允许手动运行。

Pull Request只完成校验和镜像构建，是否登录 GHCR、推送和部署由后面的条件控制。

### 2. 权限与全局变量

```yaml
permissions:
  contents: read
  packages: write

env:
  GHCR_REGISTRY: ghcr.io
```

`contents: read`允许读取源码，`packages: write`允许写入 GHCR。`GHCR_REGISTRY`是整个工作流共享变量。

上传新镜像后，VM 工作流使用 `dataaxiom/ghcr-cleanup-action@v1`预览 GHCR 清理。当前配置为 `dry-run: true`，只报告删除计划，不真正删除。正式 Release 工作流不执行清理，因为 SemVer 正式镜像必须保留。

## 构建与测试

### 3. `test-and-build`作业

```yaml
test-and-build:
  runs-on: ubuntu-latest
  defaults:
    run:
      working-directory: src/react-spa
```

- `test-and-build`是作业 ID，部署作业会引用它。
- `runs-on`选择 GitHub托管的 Ubuntu Runner。
- `defaults.run.working-directory`让这个作业的每个 `run`默认从 `src/react-spa`执行。
- `concurrency.group`串行执行 React 的 GHCR 清理和推送操作。
- `cancel-in-progress: false`允许正在运行的任务正常完成。
- `outputs.image`把完整镜像地址传给后面的 `deploy`作业。

```yaml
concurrency:
  group: ghcr-${{ github.repository }}-react-spa
  cancel-in-progress: false
outputs:
  image: ${{ steps.deployment-image.outputs.value }}
```

- `concurrency:`开始并发控制设置。
- `group:`在仓库内创建 React 专用队列名称。
- `cancel-in-progress: false`保留正在运行的任务。
- `outputs:`声明本作业可以提供给其他作业的结果。
- `image:`定义输出名称。
- `steps.deployment-image.outputs.value`读取已命名步骤生成的完整镜像地址。

### 3.1 检出和计算仓库所有者

`actions/checkout@v7`下载当前提交。随后：

```yaml
run: echo "GHCR_OWNER=$(echo '${{ github.repository_owner }}' | tr '[:upper:]' '[:lower:]')" >> "$GITHUB_ENV"
```

表达式先变成仓库所有者；`tr`转小写；`>> "$GITHUB_ENV"`把结果暴露给后续步骤。

### 3.2 安装工具

```yaml
- uses: pnpm/action-setup@v6.1.0
  with:
    version: 12.30.1
- uses: actions/setup-node@v7
  with:
    node-version: "26.15.0"
    cache: pnpm
    cache-dependency-path: src/react-spa/pnpm-lock.yaml
```

- 第一个 Action安装固定 pnpm版本。
- 第二个 Action安装固定 Node版本。
- `cache: pnpm`缓存 pnpm依赖。
- `cache-dependency-path`指定哪个锁文件决定缓存有效性。

### 3.4 安装、检查和构建

```yaml
- run: pnpm install --frozen-lockfile
- run: pnpm run lint
- run: pnpm run build
```

`--frozen-lockfile`禁止依赖安装偷偷改变锁文件。`lint`检查代码规则，`build`确认 Vite能生成生产静态文件。

## 镜像发布

### 3.5 登录、生成标签和推送镜像

`docker/setup-buildx-action@v4.4.1`配置 BuildKit构建器。

```yaml
uses: docker/login-action@v4.2.0
```

`docker/metadata-action@v6.2.0`通过 `id: meta`生成标签输出：

```yaml
tags: |
  type=ref,event=branch
  type=semver,pattern={{version}}
```

- `tags: |`声明名为 `tags`的多行字符串。`|`告诉 YAML把后面每一行缩进文本原样传给 `docker/metadata-action`。
- `type=ref,event=branch`在分支事件中使用当前 Git引用。推送到 `main`时生成镜像标签 `main`；分支名如果包含 `/`，Docker 不允许在 tag 里出现 `/`，会被替换成 `-`。
- <span v-pre>`type=semver,pattern={{version}}`</span>识别语义版本标签，并生成去掉前导 `v`的完整版本。`v1.2.3`会生成 `1.2.3`。
- Pull Request不会发布镜像。这两条规则不会生成提交 SHA或 `latest`标签。
- 一次 `on.push`只针对**当前推送的那个 ref**（`github.ref`）触发一次，不会遍历历史 commit 上的 tag：推送 `main` 时 `steps.meta.outputs.tags` 为 `ghcr.io/<owner>/cloud-native-deploy-templates-react-spa:main`，推送 `v1.2.3` 时为 `ghcr.io/<owner>/cloud-native-deploy-templates-react-spa:1.2.3`。
- `steps.meta.outputs.labels` 是多行 `key=value` 格式的 **OCI**（Open Container Initiative，容器镜像标准）标签，例如 `org.opencontainers.image.revision`、`org.opencontainers.image.source`、`org.opencontainers.image.version`，用于追溯镜像来源。

```yaml
context: ./src/react-spa
file: ./src/react-spa/deploy/vm-docker/Dockerfile
push: true
tags: ${{ steps.meta.outputs.tags }}
labels: ${{ steps.meta.outputs.labels }}
cache-from: type=gha
cache-to: type=gha,mode=max
```

- `context`是 Docker允许复制的应用根目录。
- `file`选择部署目录中的 Dockerfile。
- `push: true`表示构建成功后推送镜像到 GHCR（包括 Pull Request 和 Push 事件）。
- `tags`与 `labels`读取 `id: meta`的输出（`tags` 是多行完整镜像引用；`labels` 是多行 `key=value` 的 OCI 元数据标签）。
- `cache-from: type=gha`与 `cache-to: type=gha,mode=max`使用 **GHA**（GitHub Actions）缓存服务保存 Docker 构建层缓存，`mode=max` 表示尽量缓存所有中间构建阶段，加速后续构建。

#### 设置部署镜像地址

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
- `id: deployment-image`命名步骤，供 `steps.deployment-image.outputs.value`读取。
- `env:`中的 <span v-pre>`META_TAGS: ${{ steps.meta.outputs.tags }}`</span>把 `metadata-action`生成的完整镜像地址列表（可能是一行或多行）安全地传入 Shell环境变量，避免直接把多行表达式拼进命令里。
- `run: |`执行多行 Bash代码块。
- `IMAGE="$(printf '%s\n' "${META_TAGS}" | head -n 1)"`取出第一行作为部署镜像地址：
  - `printf '%s\n' "${META_TAGS}"`按原样逐行输出 `META_TAGS`的内容。
  - `|`把输出送给下一条命令。
  - `head -n 1`只保留第一行（同一次构建生成的多个 tag 指向同一个镜像内容，取哪一行对应的镜像本质上是一样的）。
- `echo "value=${IMAGE}" >> "$GITHUB_OUTPUT"`把这一行完整镜像地址按 `key=value`格式写入输出，供 `deploy`作业直接使用。

#### 预览旧 GHCR 镜像

```yaml
- name: Preview GHCR cleanup
  if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
  uses: dataaxiom/ghcr-cleanup-action@v1
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
    package: cloud-native-deploy-templates-react-spa
    delete-untagged: true
    validate: true
    dry-run: true
```

逐行说明：

- `- name: Preview GHCR cleanup`定义步骤名称。
- `if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'`阻止 Pull Request改动 GHCR。
- `uses: dataaxiom/ghcr-cleanup-action@v1`选择清理 Action。
- `with:`开始提供输入参数。
- <span v-pre>`token: ${{ secrets.GITHUB_TOKEN }}`</span>为包和 Registry API认证。
- `package: cloud-native-deploy-templates-react-spa`限制到 React模板包。
- `delete-untagged: true`选择没有 Docker Tag的 Package 版本。
- `validate: true`检查多架构镜像是否仍有平台子 Manifest；只警告，不自动修复。
- `dry-run: true`记录删除计划而不删除；确认日志后再改为 `false`。

`actions/delete-package-versions@v5`提供基本的 Untagged删除规则；`dataaxiom/ghcr-cleanup-action@v1`可以在删除候选前识别 Docker Tag、OCI Image Index、平台 Manifest和 Referrer。

Docker Tag是 `main`等名称；GHCR Package Version是包中的镜像记录；OCI Image Index指向 `linux/amd64`和 `linux/arm64`平台 Manifest；Attestation和 cosign是关联 Referrer。不能把 GHCR UI中的 Untagged子对象直接当成互不相关的记录。

上传新镜像后，`main`指向新 Index，旧 `main` Index失去唯一 Tag，成为 Untagged候选。清理 Action会保护仍有效的 Tag，并处理选定对象关联的平台 Manifest和 Referrer。`validate: true`不会修复残缺多架构镜像。

| 参数 | 含义 |
| --- | --- |
| `delete-tags` | 删除匹配 Tag；底层镜像仍有其他 Tag时，只解除匹配 Tag。 |
| `exclude-tags` | 高于其他规则保护匹配 Tag及关联完整镜像。 |
| `keep-n-tagged` | 保留最新 N 个带 Tag镜像，可配合标签规则缩小范围。 |
| `keep-n-untagged` | 保留最新 N 个 Untagged镜像，不能与 `delete-untagged`同时使用。 |
| `dry-run` | 模拟删除并记录计划删除数量和 digest，不实际删除。 |

不要为这个模板启用 `delete-ghost-images`、`delete-partial-images`或 `delete-orphaned-images`，除非另有明确需求和评估。现有 concurrency组串行化该包的构建与清理；清理留在 Build and push之后的构建作业中，无需独立作业。VM与 Release使用不同 Package。

工作流授予 `packages: write`。在**Package Settings → Manage Actions access**中把当前仓库设为 **Admin**。同仓库包可由 `GITHUB_TOKEN`使用；跨仓库、通配符和 `expand-packages`需要 Classic PAT，并赋予 `write:packages`和 `delete:packages`。真实删除前，应检查 Action摘要中的 `deleted-count`、`deleted-multi-arch-count`和 digest，确认当前 `main` Index及有效平台 Manifest未被列入，再把 `dry-run: true`改为 `false`。

## 虚拟机部署

### 4. `deploy`作业

```yaml
deploy:
  needs: test-and-build
  if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
```

`needs`是硬门禁，前一个作业失败时不会部署；`if`只允许 Push或手动运行。`||`表示“或”。

### 4.1 SSH 创建目录

```yaml
env:
  REACT_SPA_DEPLOY_DIR: ${{ vars.REACT_SPA_DEPLOY_DIR }}
with:
  host: ${{ secrets.VM_HOST }}
  username: ${{ secrets.VM_USER }}
  key: ${{ secrets.VM_SSH_KEY }}
  port: ${{ secrets.VM_SSH_PORT || 22 }}
  envs: REACT_SPA_DEPLOY_DIR
```

`secrets`提供连接信息；`port`未配置时使用 22。`envs`明确允许部署目录变量进入远端 Shell。

```bash
set -euo pipefail
sudo install -d -m 0755 -o "$USER" -g "$USER" "${REACT_SPA_DEPLOY_DIR}"
```

远程命令各参数含义：

| 参数 | 含义 |
| --- | --- |
| `sudo` | 以管理员权限执行目录创建（因为 `/opt/...` 通常需要 root 权限） |
| `install -d` | 创建目录（类似 `mkdir -p`，如果已存在不会报错） |
| `-m 0755` | 设置目录权限：所有者可读写执行，其他人可读和进入 |
| `-o "$USER"` | 将目录所有者设为当前 SSH 登录用户 |
| `-g "$USER"` | 将目录所属用户组设为当前 SSH 登录用户的组 |

### 4.2 SCP同步部署资源

```yaml
source: src/react-spa/deploy/vm-docker/docker-compose.yml,src/react-spa/deploy/vm-docker/.env.example,src/react-spa/deploy/vm-docker/deploy.sh
target: ${{ vars.REACT_SPA_DEPLOY_DIR }}
strip_components: 4
```

只上传 3 个运行文件；应用源码不会进入虚拟机。`strip_components: 4`去掉前置路径，使文件直接出现在目标目录。

### 4.3 SSH运行部署脚本

```yaml
env:
  IMAGE: ${{ needs.test-and-build.outputs.image }}
  REACT_SPA_HTTP_PORT: ${{ vars.REACT_SPA_HTTP_PORT || '30001' }}
  REACT_SPA_DEPLOY_DIR: ${{ vars.REACT_SPA_DEPLOY_DIR }}
```

完整镜像地址、宿主机端口和目录分别传入远端（镜像设置为公开 Public，无需 `GHCR_USERNAME` 或 `GHCR_TOKEN`）。

```bash
set -euo pipefail
cd "${REACT_SPA_DEPLOY_DIR}"
chmod +x deploy.sh
export IMAGE REACT_SPA_HTTP_PORT
./deploy.sh
```

脚本进入目录、设置可执行权限，导出变量并启动 `deploy.sh`。

## deploy.sh 完整源码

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

按 5 个小阶段阅读脚本：

1. `set -euo pipefail`和必需变量表达式校验执行环境（`-e` 遇错即停，`-u` 未定义变量报错，`-o pipefail` 管道内任一段失败即失败）。
2. `cat > .env`把工作流变量变成 Compose 插值（镜像为公开包，无需 `docker login`）。
3. `docker rm -f cloud-native-deploy-templates-react-spa >/dev/null 2>&1 || true`只删除当前模板固定名称旧容器，保证 Compose 能安全重建同名容器（`-f` 强制删除运行中容器，`>/dev/null 2>&1` 静音输出，`|| true` 允许首次部署容器不存在时继续）。
4. `docker compose pull`拉取镜像，然后执行 `docker compose up -d --remove-orphans --force-recreate`：

| 参数 | 含义 |
| --- | --- |
| `up` | 创建并启动 `docker-compose.yml` 中定义的服务（容器、网络、卷等） |
| `-d` | **detached 模式**，在后台运行，不占用当前终端 |
| `--remove-orphans` | 删除**孤儿容器**——即那些在 compose 文件中已不存在、但之前由旧配置创建的容器 |
| `--force-recreate` | **强制重新创建**容器，即使配置和镜像没有变化也会重建（而不是复用现有容器） |

5. `docker image prune -f`清理悬空镜像（`image prune` 删除未被使用的 `<none>` 镜像，`-f` 免确认直接执行）。

> **正式版本镜像发布（单独流水线）**：推送 `v*` Git Tag 时，由 `.github/workflows/react-spa-release-image.yml` 独立触发，仅使用 <span v-pre>`type=semver,pattern={{version}}`</span> 构建并推送公开镜像到 GHCR，不删除正式版本、不执行 GHCR 清理，也不执行虚拟机部署。

Compose 顶层 `name: cloud-native-deploy-templates-react-spa` 隔离 React 与 .NET 项目。固定 `container_name` 用于稳定运维与清理，不是 Compose 项目隔离的替代方案。

确认镜像、Compose、Nginx 和虚拟机更新的关系后，再继续阅读[配置指南](./configuration)。
