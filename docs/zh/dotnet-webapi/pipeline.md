# .NET WebAPI 流水线讲解

本页只回答：**谁、在什么时间、用什么输入调用哪个文件？**

建议阅读顺序：[模板概览](./)、[部署文件讲解](./deployment-files)、本页、[配置指南](./configuration)。

## 一次发布的全景

```text
推送或手动运行
  -> 还原并构建 API
  -> 构建 API 镜像
  -> 先清理当前分支标签对应的旧镜像
  -> 发布分支名或 SemVer 标签到 Docker Hub
  -> SSH 准备虚拟机
  -> SCP 同步部署文件
  -> 运行 deploy.sh
  -> Compose 启动 API 和 Nginx

浏览器 -> 虚拟机端口 30000 -> Nginx 代理 -> API 容器端口 8080
```

| 阶段 | 运行位置 | 输入 | 输出 |
|---|---|---|---|
| 校验 | GitHub Runner | `Api.csproj` | 成功的 Release 构建 |
| 发布 | GitHub Runner | API Docker 构建上下文 | Docker Hub 当前分支或 SemVer 镜像 |
| 准备虚拟机 | Runner通过 SSH | VM路径变量 | 部署目录 |
| 同步 | Runner通过 SCP | Compose、Nginx、环境示例、脚本 | 虚拟机运行文件 |
| 部署 | 虚拟机 Shell | 镜像地址、标签、端口 | API 与 Nginx 容器 |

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

jobs:
  test-and-build:
    runs-on: ubuntu-latest
    concurrency:
      group: dockerhub-${{ github.repository }}-dotnet-webapi
      cancel-in-progress: false
    outputs:
      image: ${{ steps.deployment-image.outputs.value }}
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-dotnet@v6
        with:
          dotnet-version: "10.0.x"
      - run: dotnet restore src/dotnet-webapi/Api/Api.csproj
      - run: dotnet build src/dotnet-webapi/Api/Api.csproj --configuration Release --no-restore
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
          images: ${{ vars.DOCKERHUB_USERNAME }}/cloud-native-deploy-templates-dotnet-webapi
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
          IMAGE_REPO: cloud-native-deploy-templates-dotnet-webapi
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
          context: ./src/dotnet-webapi/Api
          file: ./src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile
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
| `uses:` | 调用别人发布的 Action，例如检出源码或登录 Docker Hub |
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
```

- `contents: read`允许工作流读取源码，`actions/checkout`需要它。
- Docker Hub 认证通过仓库配置（`vars.DOCKERHUB_USERNAME`和 `secrets.DOCKERHUB_TOKEN`）完成，不再需要 `packages: write`。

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
- `concurrency.group`给这个应用分配一个单独的 Docker Hub 构建队列，避免多个运行同时推送同一组标签。
- `cancel-in-progress: false`表示新运行到来时不取消正在执行的运行，而是等待它完成。
- `outputs.image`把 `steps.deployment-image.outputs.value`暴露给后面的 `deploy`作业。

```yaml
concurrency:
  group: dockerhub-${{ github.repository }}-dotnet-webapi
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

### 3.2 安装 .NET

```yaml
- uses: actions/setup-dotnet@v6
  with:
    dotnet-version: "10.0.x"
```

`with`把输入传给 `actions/setup-dotnet`。这里要求安装 .NET 10 的最新可用补丁版本。

### 3.3 恢复并编译 API

```yaml
- run: dotnet restore src/dotnet-webapi/Api/Api.csproj
- run: dotnet build src/dotnet-webapi/Api/Api.csproj --configuration Release --no-restore
```

第一行读取 `Api.csproj`并下载 NuGet 依赖。第二行用 Release配置编译；`--no-restore`表示不重复还原依赖，降低时间并保证先执行的 restore 不能被跳过。

### 3.4 准备 Docker Buildx

```yaml
- uses: docker/setup-buildx-action@v4.4.1
```

它在 Runner上配置支持 BuildKit 的 Docker 构建器，后面的镜像构建步骤依赖它。

### 3.5 登录 Docker Hub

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

### 3.8 生成镜像标签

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

```yaml
- name: Generate image metadata
  id: meta
  uses: docker/metadata-action@v6.2.0
  with:
    images: ${{ vars.DOCKERHUB_USERNAME }}/cloud-native-deploy-templates-dotnet-webapi
    tags: |
      type=raw,value=${{ steps.image-tag.outputs.value }}
```

- `id: meta`使后续步骤能通过 `steps.meta.outputs.tags`和 `steps.meta.outputs.labels`读取输出。
- `images:`用 `vars.DOCKERHUB_USERNAME`拼出完整 Docker Hub 镜像仓库名。
- `tags: |`声明名为 `tags`的多行字符串。`|`告诉 YAML把下面缩进的每一行按原文保留；每一行都会作为一个标签生成规则传给 `docker/metadata-action`。
- <span v-pre>`type=raw,value=${{ steps.image-tag.outputs.value }}`</span>直接使用上一步解析并清洗后的分支名作为 Docker镜像标签，覆盖 `pull_request`（目标分支）、`push`（推送分支）和 `workflow_dispatch`（运行选择的分支）。不会生成提交 SHA或 `latest`标签。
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

### 3.8.2 删除 Docker Hub 已有标签

```yaml
- name: Delete existing Docker Hub tag
  if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
  env:
    DOCKERHUB_USERNAME: ${{ vars.DOCKERHUB_USERNAME }}
    DOCKERHUB_TOKEN: ${{ secrets.DOCKERHUB_TOKEN }}
    IMAGE_REPO: cloud-native-deploy-templates-dotnet-webapi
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
  - `IMAGE_REPO: cloud-native-deploy-templates-dotnet-webapi` 指定当前模板在 Docker Hub 上的仓库名。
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
- `push: true`表示构建成功后推送镜像到 Docker Hub（包括 Pull Request 和 Push 事件）。
- `tags`与 `labels`读取 `meta`步骤输出（`steps.meta.outputs.tags` 是多行完整镜像引用；`steps.meta.outputs.labels` 是多行 `key=value` 的 OCI 元数据标签）。
- `cache-from: type=gha`与 `cache-to: type=gha,mode=max`使用 **GHA**（GitHub Actions）缓存服务保存 Docker 构建层缓存，`mode=max` 表示尽量缓存所有中间构建阶段，加速后续构建。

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
- 镜像设置为公开（Public），虚拟机拉取镜像不需要传入 Docker Hub 凭据。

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

> **正式版本镜像发布（单独流水线）**：推送 `v*` Git Tag 时，由 `.github/workflows/dotnet-webapi-release-image.yml` 独立触发，仅使用 <span v-pre>`type=semver,pattern={{version}}`</span> 构建并推送公开镜像到 Docker Hub，不执行虚拟机部署。

Compose 顶层使用 `name: cloud-native-deploy-templates-dotnet-webapi`；固定容器名与网络名方便虚拟机运维，但不能替代 Compose 项目隔离。
