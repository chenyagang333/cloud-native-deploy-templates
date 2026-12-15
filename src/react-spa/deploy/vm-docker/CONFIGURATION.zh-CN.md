# React SPA：GitHub 和虚拟机配置指南

[English](CONFIGURATION.md) | [中文](CONFIGURATION.zh-CN.md)

本指南说明运行 `react-spa-vm-docker.yml` 前需要完成的配置。

## 1. 准备 Docker 镜像访问权限

GitHub Actions 会构建并将镜像推送到 GitHub Container Registry（GHCR）。

1. 打开仓库的 **Settings**。
2. 打开 **Actions** > **General**。
3. 将 **Workflow permissions** 设置为 **Read and write permissions**。
4. 在仓库或组织的 **Packages** 中确认存在 `react-spa` 包。
5. 按需要设置包的可见性，并授予仓库读写权限。

工作流使用内置 `GITHUB_TOKEN` 发布镜像，虚拟机使用单独的读取凭据。

## 2. 创建虚拟机读取 GHCR 的凭据

创建具有 `read:packages` 权限的 GitHub Personal Access Token（PAT）。

- Fine-grained PAT：授予仓库或包的读取权限，并允许读取包。
- Classic PAT：启用 `read:packages`。

不要把 PAT 写入仓库、Dockerfile 或 Compose 文件。

## 3. 创建 GitHub Actions 使用的 SSH 密钥

在可信工作站上执行：

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-deploy"
ssh-copy-id -i deploy-vm-key.pub <VM_USER>@<VM_HOST>
```

如果无法使用 `ssh-copy-id`，将公钥写入虚拟机的 `~/.ssh/authorized_keys`：

```bash
chmod 700 ~/.ssh
chmod 600 ~/.ssh/authorized_keys
```

私钥 `deploy-vm-key` 用作仓库 Secret `VM_SSH_KEY`；公钥只放在虚拟机上。

## 4. 创建 GitHub 仓库变量

打开 **Settings** > **Secrets and variables** > **Actions** > **Variables**，添加：

| 变量 | 示例 | 用途 |
|---|---|---|
| `REACT_SPA_DEPLOY_DIR` | `/opt/deploy/react-spa` | 虚拟机上的 React 部署目录 |
| `HTTP_PORT` | `80` | React Nginx 对外暴露的宿主机端口 |

如果使用 GitHub Environment，也可以在 Environment 中创建变量。

## 5. 创建 GitHub 仓库 Secrets

打开 **Secrets and variables** > **Actions** > **Secrets**，添加：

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

重新登录以应用 Docker 用户组，然后创建部署目录：

```bash
sudo mkdir -p /opt/deploy/react-spa
sudo chown "$USER:$USER" /opt/deploy/react-spa
```

## 7. 配置防火墙端口

```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw enable
sudo ufw status
```

云平台安全组或物理网络防火墙也要开放：

- TCP `22`：SSH。
- TCP `80`：React HTTP。
- TCP `443`：HTTPS（启用 HTTPS 时）。

建议将 SSH 来源限制为可信 IP。

## 8. 运行部署工作流

1. 修改 `src/react-spa/**` 下的文件并推送。
2. 打开 GitHub 仓库的 **Actions**。
3. 选择 `Deploy React SPA to VM with Docker`。
4. 推送到 `main` 或手动选择 **Run workflow**。

工作流会构建镜像、推送到 GHCR、同步部署资源并在虚拟机上执行部署。

## 9. 验证部署

```bash
curl -I http://<VM_HOST>:<HTTP_PORT>/
docker ps --filter name=react-spa
docker logs react-spa
```

## 10. 配置 HTTPS 和域名

如需公网访问，应配置 DNS，并在 Docker 前增加反向代理：

- 监听端口 `80`，可重定向到 HTTPS。
- 监听端口 `443`，终止 HTTPS。
- 如果同时部署 API，把 `/api/` 等路径转发到 .NET WebAPI 容器。

本仓库不配置证书或反向代理，需要在虚拟机上单独设置。

## 11. 回滚

镜像使用不可变的 Git commit SHA 标签。

```bash
cd /opt/deploy/react-spa
export GHCR_OWNER="<github-owner>"
export TAG="<previous-commit-sha>"
export HTTP_PORT="80"
docker compose pull
docker compose up -d --force-recreate
```
