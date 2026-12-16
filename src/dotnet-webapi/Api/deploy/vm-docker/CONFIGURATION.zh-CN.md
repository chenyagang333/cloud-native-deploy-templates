# .NET WebAPI：给小白看的 GitHub 和虚拟机配置指南

[English](CONFIGURATION.md) | [中文](CONFIGURATION.zh-CN.md)

本指南只讲一个目标：让 GitHub 自动构建 .NET WebAPI，把镜像放进 GHCR，再由虚拟机使用 Docker Compose 自动运行。

## 开始前需要准备什么

- 一个 GitHub 仓库。
- 一台可以通过 SSH 登录的 Linux 虚拟机。
- 虚拟机上可以安装 Docker 和 Docker Compose。
- 可以创建虚拟机部署目录。
- 可以修改 GitHub 仓库 Settings、Secrets 和 Variables。

API 容器内部监听 `8080`，并通过 `API_HTTP_PORT` 映射到虚拟机，默认映射为 `8080:8080`。

## 第一部分：在 GitHub 中允许工作流发布镜像

### 1. 设置 Actions 权限

1. 打开 GitHub 仓库。
2. 点击 **Settings**。
3. 点击 **Actions**。
4. 点击 **General**。
5. 找到 **Workflow permissions**。
6. 选择 **Read and write permissions**。
7. 点击 **Save**。

这样工作流中的 `GITHUB_TOKEN` 就能发布 `dotnet-webapi` 镜像。

### 2. 检查 API 包

工作流第一次成功运行后：

1. 打开仓库所属用户或组织的 **Packages**。
2. 找到 `dotnet-webapi`。
3. 打开 **Package settings**。

私有包需要虚拟机使用 GitHub 用户名和 PAT 登录读取。

## 第二部分：创建读取 GHCR 的 PAT

### Fine-grained PAT

1. 点击 GitHub 头像。
2. 打开 **Settings**。
3. 打开 **Developer settings**。
4. 打开 **Personal access tokens**。
5. 打开 **Fine-grained tokens**。
6. 创建令牌并选择仓库或组织。
7. 授予 `read:packages`。
8. 生成后立即复制令牌。

### Classic PAT

1. 打开 **Tokens (classic)**。
2. 生成新令牌。
3. 勾选 `read:packages`。
4. 复制令牌。

令牌不要保存到 Git、Dockerfile、Compose 或聊天截图中。

## 第三部分：创建 SSH 部署密钥

在自己的电脑上执行：

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-dotnet-deploy"
```

会生成：

- `deploy-vm-key`：私钥。
- `deploy-vm-key.pub`：公钥。

把公钥复制到虚拟机：

```bash
ssh-copy-id -i deploy-vm-key.pub <虚拟机用户名>@<虚拟机IP或域名>
```

如果没有 `ssh-copy-id`，登录虚拟机并编辑：

```bash
mkdir -p ~/.ssh
nano ~/.ssh/authorized_keys
chmod 700 ~/.ssh
chmod 600 ~/.ssh/authorized_keys
```

把 `deploy-vm-key.pub` 的全部内容粘贴进去。

测试私钥登录：

```bash
ssh -i deploy-vm-key <虚拟机用户名>@<虚拟机IP或域名>
```

私钥是密钥，不能提交到仓库。

## 第四部分：在 GitHub 创建仓库 Variables

打开：

**Repository Settings** > **Secrets and variables** > **Actions** > **Variables**

逐个添加：

| 变量名 | 示例 | 含义 |
|---|---|---|
| `DOTNET_WEBAPI_DEPLOY_DIR` | `/opt/deploy/dotnet-webapi` | 虚拟机上的 API 部署目录 |
| `API_HTTP_PORT` | `8080` | 映射到容器 `8080` 的虚拟机端口 |

Variables 适合保存目录、地址和端口，不适合保存密钥。

## 第五部分：在 GitHub 创建 Secrets

打开：

**Repository Settings** > **Secrets and variables** > **Actions** > **Secrets**

逐个添加：

| Secret 名称 | 值 |
|---|---|
| `VM_SSH_KEY` | 私钥 `deploy-vm-key` 的全部内容 |
| `VM_HOST` | 虚拟机 IP 或域名 |
| `VM_USER` | SSH 登录用户名 |
| `VM_SSH_PORT` | SSH 端口，通常为 `22` |
| `GHCR_USERNAME` | GitHub 用户名或组织名 |
| `GHCR_TOKEN` | 具有 `read:packages` 的 PAT |

查看私钥：

```bash
cat deploy-vm-key
```

复制包括下面两行在内的全部内容：

```text
-----BEGIN OPENSSH PRIVATE KEY-----
-----END OPENSSH PRIVATE KEY-----
```

## 第六部分：准备虚拟机

使用私钥登录：

```bash
ssh -i deploy-vm-key <虚拟机用户名>@<虚拟机IP或域名>
```

### 安装 Docker

```bash
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```

退出并重新登录：

```bash
exit
ssh -i deploy-vm-key <虚拟机用户名>@<虚拟机IP或域名>
```

验证：

```bash
docker ps
docker compose version
```

### 创建 API 部署目录

```bash
sudo mkdir -p /opt/deploy/dotnet-webapi
sudo chown "$USER:$USER" /opt/deploy/dotnet-webapi
```

工作流会把以下文件复制到这里：

- `docker-compose.yml`
- `.env.example`
- `deploy.sh`

### 创建共享 Docker 网络

```bash
docker network create template-deployment
```

部署脚本会自动检查并创建网络。反向代理和其他容器也可以加入这个网络。

## 第七部分：配置防火墙

至少开放 SSH：

```bash
sudo ufw allow 22/tcp
sudo ufw enable
sudo ufw status
```

开放 API 的宿主机端口：

```bash
sudo ufw allow 8080/tcp
```

如果 `API_HTTP_PORT` 使用了其他端口，请将 `8080` 改成对应端口。

云平台安全组也要按以下规则配置：

- `22`：仅允许可信来源，供部署和管理。
- `80`：反向代理时开放。
- `443`：使用 HTTPS 时开放。

## 第八部分：运行工作流

1. 修改 `src/dotnet-webapi/**` 下的文件并推送到 `main`。
2. 打开 GitHub 仓库。
3. 点击 **Actions**。
4. 找到并点击 **Deploy .NET WebAPI to VM with Docker**。
5. 点击 **Run workflow** 手动部署。

Pull Request 只构建和测试，不发布镜像，也不部署。

工作流部署时会：

1. 将 API 部署文件复制到虚拟机。
2. 在虚拟机登录 GHCR。
3. 写入当前 GitHub 用户和 commit SHA。
4. 拉取对应版本镜像。
5. 重建 API 容器。

## 第九部分：验证部署

在 GitHub 中：

1. 打开 **Actions**。
2. 打开最近一次运行。
3. 确认构建和部署 Job 都成功。

在虚拟机中：

```bash
cd /opt/deploy/dotnet-webapi
docker compose ps
docker compose logs --tail=100 api
docker ps --filter name=dotnet-webapi
curl -i http://127.0.0.1:8080/health
```

从同一 Docker 网络测试健康端点：

```bash
docker run --rm --network template-deployment curlimages/curl:latest \
  curl -i http://dotnet-webapi:8080/health
```

在其他电脑中使用：

```text
http://<虚拟机IP>:<API_HTTP_PORT>/health
```

如果端口保持默认 `8080`，访问 `http://<虚拟机IP>:8080/health`。

## 第十部分：配置反向代理和 HTTPS

反向代理应当：

- 监听虚拟机 `80` 和 `443`。
- 将 `/api/` 等公开路径转发到 `dotnet-webapi:8080`。
- 保留 `X-Forwarded-For` 请求头。
- 保留 `X-Forwarded-Proto` 请求头。
- 使用证书终止 HTTPS，并将 HTTP 重定向到 HTTPS。

反向代理容器必须加入 `template-deployment` 网络才能通过容器名访问 API。

本仓库的应用已经读取转发请求头，但没有配置 Nginx、域名、证书和云平台 DNS。

## 第十一部分：回滚

在 GitHub 提交记录或工作流中找到旧版本 commit SHA：

```bash
cd /opt/deploy/dotnet-webapi
export GHCR_OWNER="<小写GitHub用户名或组织名>"
export TAG="<旧commit完整或短SHA>"
docker compose pull
docker compose up -d --force-recreate
```
