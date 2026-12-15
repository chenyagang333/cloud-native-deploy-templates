# .NET WebAPI：GitHub 和虚拟机配置指南

[English](CONFIGURATION.md) | [中文](CONFIGURATION.zh-CN.md)

本指南说明运行 `dotnet-webapi-vm-docker.yml` 前需要完成的配置。

## 1. 准备 Docker 镜像访问权限

GitHub Actions 会构建并将镜像推送到 GHCR。

1. 打开仓库的 **Settings**。
2. 打开 **Actions** > **General**。
3. 将 **Workflow permissions** 设置为 **Read and write permissions**。
4. 在仓库或组织的 **Packages** 中确认存在 `dotnet-webapi` 包。
5. 设置包的可见性，并授予仓库读写权限。

工作流使用内置 `GITHUB_TOKEN` 发布镜像，虚拟机使用单独的读取凭据。

## 2. 创建虚拟机读取 GHCR 的凭据

创建具有 `read:packages` 权限的 PAT。

- Fine-grained PAT：授予仓库或包的读取权限。
- Classic PAT：启用 `read:packages`。

不要把 PAT 写入 Dockerfile、Compose、`.env` 或仓库代码。

## 3. 创建 SSH 密钥

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-deploy"
ssh-copy-id -i deploy-vm-key.pub <VM_USER>@<VM_HOST>
```

如果无法使用 `ssh-copy-id`，将公钥追加到虚拟机的 `~/.ssh/authorized_keys`：

```bash
chmod 700 ~/.ssh
chmod 600 ~/.ssh/authorized_keys
```

私钥 `deploy-vm-key` 用作仓库 Secret `VM_SSH_KEY`。

## 4. 创建 GitHub 仓库变量

打开 **Settings** > **Secrets and variables** > **Actions** > **Variables**，添加：

| 变量 | 示例 | 用途 |
|---|---|---|
| `DOTNET_WEBAPI_DEPLOY_DIR` | `/opt/deploy/dotnet-webapi` | 虚拟机上的 API 部署目录 |

可以在 GitHub Environment 中创建环境变量，以进一步限制生效范围。

## 5. 创建 GitHub 仓库 Secrets

| Secret | 值 |
|---|---|
| `VM_HOST` | 虚拟机 IP 或主机名 |
| `VM_USER` | 用于 SSH 的 Linux 用户 |
| `VM_SSH_PORT` | SSH 端口，通常为 `22` |
| `VM_SSH_KEY` | 第 3 步生成的私钥 |
| `GHCR_USERNAME` | GitHub 用户名或组织名 |
| `GHCR_TOKEN` | 具有 `read:packages` 的 PAT |

## 6. 准备虚拟机

```bash
ssh <VM_USER>@<VM_HOST>
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```

重新登录以应用 Docker 用户组：

```bash
sudo mkdir -p /opt/deploy/dotnet-webapi
sudo chown "$USER:$USER" /opt/deploy/dotnet-webapi
docker network create template-deployment
```

部署脚本会在共享 Docker 网络不存在时自动创建它。

## 7. 配置防火墙

```bash
sudo ufw allow 22/tcp
sudo ufw enable
sudo ufw status
```

建议不要直接公开容器端口 `8080`。如需公开访问，使用反向代理监听 `80/443`，再转发到容器。

## 8. 运行工作流

1. 修改 `src/dotnet-webapi/**` 下的文件并推送。
2. 打开 GitHub 仓库的 **Actions**。
3. 选择 `Deploy .NET WebAPI to VM with Docker`。
4. 推送到 `main` 或手动选择 **Run workflow**。

## 9. 验证部署

```bash
cd /opt/deploy/dotnet-webapi
docker compose ps
docker logs dotnet-webapi
docker exec dotnet-webapi dotnet --list-runtimes
```

容器内部监听端口 `8080`；`EXPOSE 8080` 只是声明端口，不会把端口发布到宿主机。

## 10. 配置反向代理和 HTTPS

反向代理应：

- 监听 `443` 并终止 HTTPS。
- 将 `/api/` 等 API 路径转发到容器端口 `8080`。
- 保留 `X-Forwarded-For` 和 `X-Forwarded-Proto` 请求头。

应用已通过 `Program.cs` 使用转发请求头，反向代理和证书需要在虚拟机上单独配置。

## 11. 回滚

镜像使用不可变的 Git commit SHA 标签。

```bash
cd /opt/deploy/dotnet-webapi
export GHCR_OWNER="<github-owner>"
export TAG="<previous-commit-sha>"
docker compose pull
docker compose up -d --force-recreate
```
