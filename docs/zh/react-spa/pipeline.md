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
  -> 发布分支名或 SemVer 标签到 Docker Hub
  -> SSH 准备虚拟机
  -> SCP 同步部署文件
  -> 运行 deploy.sh
  -> Compose 启动 Nginx
```

| 阶段 | 运行位置 | 输入 | 输出 |
|---|---|---|---|
| 校验源码 | GitHub Runner | `src/react-spa` | 锁文件、lint、build结果 |
| 构建镜像 | GitHub Runner | React 构建上下文和 Dockerfile | 以分支名或 SemVer 为标签的 Docker Hub 镜像 |
| 准备虚拟机 | Runner 通过 SSH | 密钥与 VM 路径变量 | 可写部署目录 |
| 同步文件 | Runner 通过 SCP | Compose、`.env.example`、脚本 | 虚拟机部署目录 |
| 部署 | 虚拟机 Shell | 镜像地址、标签、端口 | 重建后的 React 容器 |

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

jobs:
  test-and-build:
    runs-on: ubuntu-latest
    concurrency:
      group: dockerhub-${{ github.repository }}-react-spa
      cancel-in-progress: false
    outputs:
      image: ${{ steps.deployment-image.outputs.value }}
    defaults:
      run:
        working-directory: src/react-spa
    steps:
      - uses: actions/checkout@v7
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
      - name: Login to Docker Hub
        uses: docker/login-action@v4.2.0
        with:
          username: ${{ vars.DOCKERHUB_USERNAME }}
          password: ${{ secrets.DOCKERHUB_TOKEN }}
      - name: Set image tag branch
        id: image-tag
        env:
          RAW_BRANCH: ${{ github.base_ref || github.ref_name }}
        run: echo "value=$(printf '%s' "$RAW_BRANCH" | sed 's/[^A-Za-z0-9._-]/-/g; s/^[^A-Za-z0-9_]/_/' | cut -c1-128)" >> "$GITHUB_OUTPUT"
      - name: Generate image metadata
        id: meta
        uses: docker/metadata-action@v6.2.0
        with:
          images: ${{ vars.DOCKERHUB_USERNAME }}/cloud-native-deploy-templates-react-spa
          tags: |
            type=raw,value=${{ steps.image-tag.outputs.value }}
      - name: Set deployment image
        id: deployment-image
        env:
          META_TAGS: ${{ steps.meta.outputs.tags }}
        run: |
          IMAGE="$(printf '%s\n' "${META_TAGS}" | head -n 1)"
          echo "value=${IMAGE}" >> "$GITHUB_OUTPUT"
      - name: Delete existing Docker Hub tag
        if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
        env:
          DOCKERHUB_USERNAME: ${{ vars.DOCKERHUB_USERNAME }}
          DOCKERHUB_TOKEN: ${{ secrets.DOCKERHUB_TOKEN }}
          IMAGE_REPO: cloud-native-deploy-templates-react-spa
          IMAGE_TAG: ${{ steps.image-tag.outputs.value }}
        run: |
          set -euo pipefail
          TOKEN="$(jq -n --arg username "${DOCKERHUB_USERNAME}" --arg password "${DOCKERHUB_TOKEN}" '{username: $username, password: $password}' | curl -sf -X POST -H 'Content-Type: application/json' -d @- 'https://hub.docker.com/v2/users/login/' | jq -r '.token')"
          if [ -z "${TOKEN}" ] || [ "${TOKEN}" = "null" ]; then
            echo "Failed to obtain Docker Hub JWT token."
            exit 1
          fi
          HTTP_STATUS="$(curl -sS -o /dev/null -w '%{http_code}' -X DELETE -H "Authorization: JWT ${TOKEN}" "https://hub.docker.com/v2/namespaces/${DOCKERHUB_USERNAME}/repositories/${IMAGE_REPO}/tags/${IMAGE_TAG}/")"
          case "${HTTP_STATUS}" in
            204)
              echo "Deleted existing tag ${DOCKERHUB_USERNAME}/${IMAGE_REPO}:${IMAGE_TAG}."
              ;;
            404)
              echo "Tag ${DOCKERHUB_USERNAME}/${IMAGE_REPO}:${IMAGE_TAG} does not exist yet; continuing."
              ;;
            *)
              echo "Failed to delete tag ${DOCKERHUB_USERNAME}/${IMAGE_REPO}:${IMAGE_TAG} (HTTP ${HTTP_STATUS})."
              exit 1
              ;;
          esac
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

Pull Request 会触发镜像构建、推送到 Docker Hub，但不执行虚拟机部署（由后续 `deploy` 作业的 `if:` 控制）。

### 2. 权限与全局变量

```yaml
permissions:
  contents: read
```

`contents: read`允许读取源码。Docker Hub 认证通过仓库配置（`vars.DOCKERHUB_USERNAME`和 `secrets.DOCKERHUB_TOKEN`）完成，不需要 `packages: write`。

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
- `concurrency.group`串行执行 React 的 Docker Hub 构建和推送操作。
- `cancel-in-progress: false`允许正在运行的任务正常完成。
- `outputs.image`把完整镜像地址传给后面的 `deploy`作业。

```yaml
concurrency:
  group: dockerhub-${{ github.repository }}-react-spa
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

### 3.1 检出代码

`actions/checkout@v7`下载当前提交。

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
- name: Login to Docker Hub
  uses: docker/login-action@v4.2.0
  with:
    username: ${{ vars.DOCKERHUB_USERNAME }}
    password: ${{ secrets.DOCKERHUB_TOKEN }}
```

- 省略 `registry`时，`docker/login-action`默认登录 Docker Hub（`docker.io`）。
- <span v-pre>`username: ${{ vars.DOCKERHUB_USERNAME }}`</span>从仓库 **Variables**（而非 Secrets）读取 Docker Hub 用户名，避免完整镜像地址通过 `outputs.image`跨 Job 传递时被 GitHub Actions 脱敏丢弃。
- <span v-pre>`password: ${{ secrets.DOCKERHUB_TOKEN }}`</span>从仓库 **Secrets**读取 Docker Hub Personal Access Token。

首先按三种触发事件统一解析分支名：

```yaml
- name: Set image tag branch
  id: image-tag
  env:
    RAW_BRANCH: ${{ github.base_ref || github.ref_name }}
  run: echo "value=$(printf '%s' "$RAW_BRANCH" | sed 's/[^A-Za-z0-9._-]/-/g; s/^[^A-Za-z0-9_]/_/' | cut -c1-128)" >> "$GITHUB_OUTPUT"
```

- `- name: Set image tag branch`命名计算镜像标签分支的步骤。
- `id: image-tag`将输出暴露为 `steps.image-tag.outputs.value`。
- `env:`先将原始分支名安全传入 Shell 环境变量，避免在 `run:` 中直接拼接表达式：
  - <span v-pre>`RAW_BRANCH: ${{ github.base_ref || github.ref_name }}`</span>在 `pull_request` 事件下取 `github.base_ref`（PR 目标分支，例如 `main`）；在 `push` 或 `workflow_dispatch` 下 `base_ref` 为空，自动回退到 `github.ref_name`（推送或选择的分支）。
- `run:`将分支名清洗为合法的 Docker Tag 并写入 `$GITHUB_OUTPUT`：
  - `printf '%s' "$RAW_BRANCH"`原样输出分支名，不附加换行符。
  - `sed 's/[^A-Za-z0-9._-]/-/g; s/^[^A-Za-z0-9_]/_/'`把所有非法字符（如 `/`）替换为 `-`，并把非法首字符（如 `.` 或 `-`）替换为 `_`。
  - `cut -c1-128`将长度截断在 128 个字符以内，符合 Docker Tag 长度上限。
  - `echo "value=..." >> "$GITHUB_OUTPUT"`将清洗后的标签名写入步骤输出，供 `docker/metadata-action` 使用。

`docker/metadata-action@v6.2.0`通过 `id: meta`生成标签输出：

```yaml
images: ${{ vars.DOCKERHUB_USERNAME }}/cloud-native-deploy-templates-react-spa
tags: |
  type=raw,value=${{ steps.image-tag.outputs.value }}
```

- `images:`用 `vars.DOCKERHUB_USERNAME`拼出完整 Docker Hub 镜像仓库名。
- `tags: |`声明名为 `tags`的多行字符串。`|`告诉 YAML把后面每一行缩进文本原样传给 `docker/metadata-action`。
- <span v-pre>`type=raw,value=${{ steps.image-tag.outputs.value }}`</span>直接使用上一步解析并清洗后的分支名作为 Docker镜像标签，覆盖 `pull_request`（目标分支）、`push`（推送分支）和 `workflow_dispatch`（运行选择的分支）。不会生成提交 SHA或 `latest`标签。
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
- `push: true`表示构建成功后推送镜像到 Docker Hub（包括 Pull Request 和 Push 事件）。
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

#### 删除 Docker Hub 已有标签

```yaml
- name: Delete existing Docker Hub tag
  if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
  env:
    DOCKERHUB_USERNAME: ${{ vars.DOCKERHUB_USERNAME }}
    DOCKERHUB_TOKEN: ${{ secrets.DOCKERHUB_TOKEN }}
    IMAGE_REPO: cloud-native-deploy-templates-react-spa
    IMAGE_TAG: ${{ steps.image-tag.outputs.value }}
  run: |
    set -euo pipefail
    TOKEN="$(jq -n --arg username "${DOCKERHUB_USERNAME}" --arg password "${DOCKERHUB_TOKEN}" '{username: $username, password: $password}' | curl -sf -X POST -H 'Content-Type: application/json' -d @- 'https://hub.docker.com/v2/users/login/' | jq -r '.token')"
    if [ -z "${TOKEN}" ] || [ "${TOKEN}" = "null" ]; then
      echo "Failed to obtain Docker Hub JWT token."
      exit 1
    fi
    HTTP_STATUS="$(curl -sS -o /dev/null -w '%{http_code}' -X DELETE -H "Authorization: JWT ${TOKEN}" "https://hub.docker.com/v2/namespaces/${DOCKERHUB_USERNAME}/repositories/${IMAGE_REPO}/tags/${IMAGE_TAG}/")"
    case "${HTTP_STATUS}" in
      204)
        echo "Deleted existing tag ${DOCKERHUB_USERNAME}/${IMAGE_REPO}:${IMAGE_TAG}."
        ;;
      404)
        echo "Tag ${DOCKERHUB_USERNAME}/${IMAGE_REPO}:${IMAGE_TAG} does not exist yet; continuing."
        ;;
      *)
        echo "Failed to delete tag ${DOCKERHUB_USERNAME}/${IMAGE_REPO}:${IMAGE_TAG} (HTTP ${HTTP_STATUS})."
        exit 1
        ;;
    esac
```

由于 `docker` CLI 不支持删除 Docker Hub 远程 tag，且 Docker Hub 不支持标准 Registry V2 的 `DELETE /v2/<name>/manifests/<ref>` 接口，该步骤在 `Build and push` **之前**通过 Docker Hub HTTP API 删除当前分支旧 tag：

- `- name: Delete existing Docker Hub tag` 命名删除旧 tag 的步骤。
- `if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'` 仅在推送和手动触发时执行，避免 Pull Request 删除线上分支标签。
- `env:` 将凭据和目标信息安全传入 Shell 环境变量：
  - <span v-pre>`DOCKERHUB_USERNAME: ${{ vars.DOCKERHUB_USERNAME }}`</span> 从仓库 **Variables** 读取 Docker Hub 命名空间/用户名。
  - <span v-pre>`DOCKERHUB_TOKEN: ${{ secrets.DOCKERHUB_TOKEN }}`</span> 从仓库 **Secrets** 读取 Personal Access Token（需具备 **Read, Write, & Delete** 权限）。
  - `IMAGE_REPO: cloud-native-deploy-templates-react-spa` 指定当前模板在 Docker Hub 上的仓库名。
  - <span v-pre>`IMAGE_TAG: ${{ steps.image-tag.outputs.value }}`</span> 读取前面步骤计算并清洗后的分支 tag。
- `run: |` 执行多行 Bash 脚本：
  - `set -euo pipefail` 遇错即停（`-e`）、未定义变量报错（`-u`）、管道内任一命令失败即整体失败（`-o pipefail`）。
  - `TOKEN="$(jq -n ... | curl -sf -X POST ... | jq -r '.token')"` 用 `jq -n --arg` 安全构造 JSON 请求体，调用 Docker Hub 登录接口 `https://hub.docker.com/v2/users/login/` 获取响应（`curl -sf` 静音且 HTTP 出错时失败），并用 `jq -r '.token'` 提取 JWT token。
  - `if [ -z "${TOKEN}" ] || [ "${TOKEN}" = "null" ]; then ... exit 1; fi` 当未获取到有效 JWT token 时直接终止步骤。
  - `HTTP_STATUS="$(curl -sS -o /dev/null -w '%{http_code}' -X DELETE -H "Authorization: JWT ${TOKEN}" "https://hub.docker.com/v2/namespaces/${DOCKERHUB_USERNAME}/repositories/${IMAGE_REPO}/tags/${IMAGE_TAG}/")"` 携带 JWT token 发送 `DELETE` 请求删除指定 tag，丢弃响应体（`-o /dev/null`）并仅捕获 HTTP 状态码（`-w '%{http_code}'`）。
  - `case "${HTTP_STATUS}" in` 根据状态码分支处理：
    - `204)` 表示旧 tag 删除成功，打印提示信息。
    - `404)` 表示该 tag 尚不存在（如首次推送），打印提示后继续构建推送。
    - `*)` 表示其他异常状态码（例如 `401`/`403` 权限不足），打印错误状态码并以退出码 `1` 终止步骤。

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

完整镜像地址、宿主机端口和目录分别传入远端（镜像设置为公开 Public，虚拟机拉取无需 Docker Hub 凭据）。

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

> **正式版本镜像发布（单独流水线）**：推送 `v*` Git Tag 时，由 `.github/workflows/react-spa-release-image.yml` 独立触发，仅使用 <span v-pre>`type=semver,pattern={{version}}`</span> 构建并推送公开镜像到 Docker Hub，不执行虚拟机部署。

Compose 顶层 `name: cloud-native-deploy-templates-react-spa` 隔离 React 与 .NET 项目。固定 `container_name` 用于稳定运维与清理，不是 Compose 项目隔离的替代方案。

确认镜像、Compose、Nginx 和虚拟机更新的关系后，再继续阅读[配置指南](./configuration)。
