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
    tags:
      - "v*"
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
      tag: ${{ steps.deployment-tag.outputs.value }}
    defaults:
      run:
        working-directory: src/react-spa
    steps:
      - uses: actions/checkout@v7
      - name: Set lowercase GHCR owner
        run: echo "GHCR_OWNER=$(echo '${{ github.repository_owner }}' | tr '[:upper:]' '[:lower:]')" >> "$GITHUB_ENV"
      - name: Cleanup current branch image
        if: github.event_name == 'push' && github.ref_type == 'branch'
        continue-on-error: true
        uses: dataaxiom/ghcr-cleanup-action@v1
        with:
          package: react-spa
          delete-tags: ${{ github.ref_name }}
          dry-run: false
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
          images: ${{ env.GHCR_REGISTRY }}/${{ env.GHCR_OWNER }}/react-spa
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
          context: ./src/react-spa
          file: ./src/react-spa/deploy/vm-docker/Dockerfile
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
          GHCR_OWNER: ${{ github.repository_owner }}
          GHCR_USERNAME: ${{ secrets.GHCR_USERNAME }}
          GHCR_TOKEN: ${{ secrets.GHCR_TOKEN }}
          TAG: ${{ needs.test-and-build.outputs.tag }}
          REACT_SPA_HTTP_PORT: ${{ vars.REACT_SPA_HTTP_PORT || '30001' }}
          REACT_SPA_DEPLOY_DIR: ${{ vars.REACT_SPA_DEPLOY_DIR }}
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          envs: GHCR_OWNER,GHCR_USERNAME,GHCR_TOKEN,TAG,REACT_SPA_HTTP_PORT,REACT_SPA_DEPLOY_DIR
          script: |
            set -euo pipefail
            GHCR_OWNER="$(echo "${GHCR_OWNER}" | tr '[:upper:]' '[:lower:]')"
            cd "${REACT_SPA_DEPLOY_DIR}"
            chmod +x deploy.sh
            export REACT_SPA_HTTP_PORT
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

分支构建开始前，`dataaxiom/ghcr-cleanup-action`只删除 `github.ref_name`对应的标签，即 `main`；它不会匹配 SemVer 标签，也不会删除仍被其他标签引用的底层包版本。需要在 GHCR Package Settings 中授予当前仓库包的 Admin 权限。正式的 `v*` 标签推送不会执行清理步骤。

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
- `outputs.tag`把部署标签传给后面的 `deploy`作业。

```yaml
concurrency:
  group: ghcr-${{ github.repository }}-react-spa
  cancel-in-progress: false
outputs:
  tag: ${{ steps.deployment-tag.outputs.value }}
```

- `concurrency:`开始并发控制设置。
- `group:`在仓库内创建 React 专用队列名称。
- `cancel-in-progress: false`保留正在运行的任务。
- `outputs:`声明本作业可以提供给其他作业的结果。
- `tag:`定义输出名称。
- `steps.deployment-tag.outputs.value`读取已命名步骤生成的部署标签。

### 3.1 检出和计算仓库所有者

`actions/checkout@v7`下载当前提交。随后：

```yaml
run: echo "GHCR_OWNER=$(echo '${{ github.repository_owner }}' | tr '[:upper:]' '[:lower:]')" >> "$GITHUB_ENV"
```

表达式先变成仓库所有者；`tr`转小写；`>> "$GITHUB_ENV"`把结果暴露给后续步骤。

### 3.2 清理当前分支镜像

```yaml
- name: Cleanup current branch image
  if: github.event_name == 'push' && github.ref_type == 'branch'
  continue-on-error: true
  uses: dataaxiom/ghcr-cleanup-action@v1
  with:
    package: react-spa
    delete-tags: ${{ github.ref_name }}
    dry-run: false
```

- `name:`给清理步骤设置可读名称。
- `if:`只有分支推送时才运行。
- `continue-on-error: true`允许首次包不存在等清理错误不中断后续构建；错误会显示但不会使整条工作流失败。
- `github.event_name == 'push'`确认触发事件是推送。
- `github.ref_type == 'branch'`排除正式 `v*`标签推送。
- `uses:`调用 `dataaxiom/ghcr-cleanup-action@v1`。
- `with:`传入清理 Action需要的参数。
- `package: react-spa`明确指定 GHCR包名，不再猜测仓库名。
- `delete-tags:`读取 `github.ref_name`；本工作流中是 `main`。
- `dry-run: false`执行真实删除。
- SemVer标签不会被匹配；仍被其他标签引用的包版本不会删除。

### 3.3 安装工具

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
if: github.event_name != 'pull_request'
uses: docker/login-action@v4.2.0
```

`if`使 Pull Request只构建，不登录或发布。

`docker/metadata-action@v6.2.0`通过 `id: meta`生成标签输出：

```yaml
tags: |
  type=ref,event=branch
  type=semver,pattern={{version}}
```

- `tags: |`声明名为 `tags`的多行字符串。`|`告诉 YAML把后面每一行缩进文本原样传给 `docker/metadata-action`。
- `type=ref,event=branch`在分支事件中使用当前 Git引用。推送到 `main`时生成镜像标签 `main`。
- `type=semver,pattern={{version}}`识别语义版本标签，并生成去掉前导 `v`的完整版本。`v1.2.3`会生成 `1.2.3`。
- Pull Request不会发布镜像。这两条规则不会生成提交 SHA或 `latest`标签。

```yaml
context: ./src/react-spa
file: ./src/react-spa/deploy/vm-docker/Dockerfile
push: ${{ github.event_name != 'pull_request' }}
tags: ${{ steps.meta.outputs.tags }}
labels: ${{ steps.meta.outputs.labels }}
cache-from: type=gha
cache-to: type=gha,mode=max
```

- `context`是 Docker允许复制的应用根目录。
- `file`选择部署目录中的 Dockerfile。
- `push`在 Pull Request上为 `false`。
- `tags`与 `labels`读取 `id: meta`的输出。
- `cache-from`与 `cache-to`复用 GitHub Actions构建缓存。

#### 设置部署标签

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
- `id: deployment-tag`命名步骤，供 `steps.deployment-tag.outputs.value`读取。
- `run: |`执行多行 Bash代码块。
- `GITHUB_REF_TYPE`在 `v*`推送时为 `tag`，分支推送时为 `branch`。
- `[[ "${GITHUB_REF_TYPE}" == "tag" ]]`判断是否由标签触发。
- `${GITHUB_REF_NAME#v}`删除开头的 `v`。
- `echo "value=..." >> "$GITHUB_OUTPUT"`写入输出键和值。
- `else`分支原样写入分支名。
- `fi`结束条件块。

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

`install -d`创建目录，权限为 `0755`，所有者为当前 SSH用户。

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
  GHCR_OWNER: ${{ github.repository_owner }}
  GHCR_USERNAME: ${{ secrets.GHCR_USERNAME }}
  GHCR_TOKEN: ${{ secrets.GHCR_TOKEN }}
  TAG: ${{ needs.test-and-build.outputs.tag }}
  REACT_SPA_HTTP_PORT: ${{ vars.REACT_SPA_HTTP_PORT || '30001' }}
  REACT_SPA_DEPLOY_DIR: ${{ vars.REACT_SPA_DEPLOY_DIR }}
```

仓库所有者、加密凭据、分支名或 SemVer 标签、宿主机端口和目录分别传入远端。

```bash
set -euo pipefail
GHCR_OWNER="$(echo "${GHCR_OWNER}" | tr '[:upper:]' '[:lower:]')"
cd "${REACT_SPA_DEPLOY_DIR}"
chmod +x deploy.sh
export REACT_SPA_HTTP_PORT
./deploy.sh
```

脚本先转小写所有者、进入目录、设置可执行权限，再导出端口并启动 `deploy.sh`。其他变量已经由 SSH Action放入远端环境，`deploy.sh`可以直接读取。

## deploy.sh 完整源码

```bash
#!/usr/bin/env bash
set -euo pipefail

GHCR_OWNER="${GHCR_OWNER:?GHCR_OWNER is required}"
GHCR_USERNAME="${GHCR_USERNAME:?GHCR_USERNAME is required}"
GHCR_TOKEN="${GHCR_TOKEN:?GHCR_TOKEN is required}"
TAG="${TAG:?TAG is required}"
REACT_SPA_HTTP_PORT="${REACT_SPA_HTTP_PORT:-30001}"

printf '%s' "${GHCR_TOKEN}" | docker login ghcr.io -u "${GHCR_USERNAME}" --password-stdin

cat > .env <<EOF
GHCR_OWNER=${GHCR_OWNER}
TAG=${TAG}
REACT_SPA_HTTP_PORT=${REACT_SPA_HTTP_PORT}
EOF

docker rm -f cloud-native-deploy-templates-react-spa >/dev/null 2>&1 || true
docker compose pull
docker compose up -d --remove-orphans --force-recreate
docker image prune -f
```

按 5 个小阶段阅读脚本：

1. `set -euo pipefail`和必需变量表达式校验执行环境。
2. `docker login`通过 stdin授权 GHCR，不把令牌放进命令参数。
3. `cat > .env`把工作流变量变成 Compose 插值。
4. `docker rm -f cloud-native-deploy-templates-react-spa >/dev/null 2>&1 || true`只删除当前模板固定名称旧容器，保证 Compose 能安全重建同名容器。
5. `pull`、`up`、`prune`拉取提交镜像、启动隔离服务、清理项目孤儿容器和悬空镜像。

Compose 顶层 `name: cloud-native-deploy-templates-react-spa` 隔离 React 与 .NET 项目。固定 `container_name` 用于稳定运维与清理，不是 Compose 项目隔离的替代方案。

确认镜像、Compose、Nginx 和虚拟机更新的关系后，再继续阅读[配置指南](./configuration)。
