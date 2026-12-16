# React SPA：给小白看的 GitHub 和虚拟机配置指南

[English](CONFIGURATION.md) | [中文](CONFIGURATION.zh-CN.md)

本指南只讲一个目标：让 GitHub 自动构建 React SPA，把镜像放进 GHCR，再由虚拟机使用 Docker Compose 自动运行。

## 开始前需要准备什么

- 一个 GitHub 仓库。
- 一台可以通过 SSH 登录的 Linux 虚拟机。
- 虚拟机的公网 IP 或域名。
- 可以在虚拟机上开放端口的权限。
- 可以修改 GitHub 仓库 Settings、Secrets 和 Variables 的权限。

部署使用的端口：

| 端口 | 用途 |
|---|---|
| `22` | GitHub Actions 通过 SSH 登录虚拟机 |
| `80` | React 网站的 HTTP 访问 |
| `443` | HTTPS，暂时不需要可不开放 |

## 第一部分：在 GitHub 中允许工作流发布镜像

### 1. 设置 Actions 权限

1. 打开 GitHub 仓库。
2. 点击顶部或左侧的 **Settings**。
3. 点击左侧 **Actions**。
4. 点击 **General**。
5. 找到 **Workflow permissions**。
6. 选择 **Read and write permissions**。
7. 点击 **Save**。

这样工作流里的 `GITHUB_TOKEN` 就能把 React 镜像发布到 GHCR。

### 2. 检查 React 包

工作流第一次成功运行后：

1. 打开仓库页面。
2. 点击页面右侧或仓库个人信息中的 **Packages**。
3. 找到名为 `react-spa` 的包。
4. 打开包的 **Package settings**。

如果包设为私有，虚拟机拉取镜像时必须登录 GHCR。

如果暂时不确定私有还是公开，建议先设置为私有，更安全。

## 第二部分：在 GitHub 创建读取镜像的 PAT

虚拟机下载镜像时，需要一个可以读取 GHCR 包的个人令牌。

### 方法一：Fine-grained PAT

1. 点击 GitHub 右上角头像。
2. 进入 **Settings**。
3. 点击 **Developer settings**。
4. 点击 **Personal access tokens**。
5. 点击 **Fine-grained tokens**。
6. 点击 **Generate new token**。
7. 选择仓库或组织范围。
8. 给令牌 `read:packages` 权限。
9. 生成后立即复制令牌。

### 方法二：Classic PAT

1. 点击 **Settings**。
2. 点击 **Developer settings**。
3. 点击 **Personal access tokens**。
4. 点击 **Tokens (classic)**。
5. 点击 **Generate new token**。
6. 勾选 `read:packages`。
7. 复制令牌。

令牌只显示一次，漏复制就重新生成，不要截图或提交到 Git。

## 第三部分：创建 SSH 部署密钥

在自己日常使用 SSH 的电脑上执行：

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-react-deploy"
```

执行时直接按回车接受默认选项。

会生成两个文件：

- `deploy-vm-key`：私钥，只能自己保存。
- `deploy-vm-key.pub`：公钥，放到虚拟机。

### 把公钥放到虚拟机

```bash
ssh-copy-id -i deploy-vm-key.pub <虚拟机用户名>@<虚拟机IP或域名>
```

如果没有 `ssh-copy-id`，手动登录虚拟机：

```bash
mkdir -p ~/.ssh
nano ~/.ssh/authorized_keys
```

把 `deploy-vm-key.pub` 的全部内容粘贴到文件中，然后执行：

```bash
chmod 700 ~/.ssh
chmod 600 ~/.ssh/authorized_keys
```

测试私钥登录：

```bash
ssh -i deploy-vm-key <虚拟机用户名>@<虚拟机IP或域名>
```

## 第四部分：在 GitHub 创建仓库 Variables

打开：

**Repository Settings** > **Secrets and variables** > **Actions** > **Variables**

点击 **New repository variable**，逐个添加：

| 变量名 | 示例 | 含义 |
|---|---|---|
| `REACT_SPA_DEPLOY_DIR` | `/opt/deploy/react-spa` | 虚拟机上的 React 部署目录 |
| `HTTP_PORT` | `80` | 网站对外使用的虚拟机端口 |

Variables 的值不是密钥，只适合保存部署目录、端口和地址。

## 第五部分：在 GitHub 创建 Secrets

打开：

**Repository Settings** > **Secrets and variables** > **Actions** > **Secrets**

点击 **New repository secret**，添加：

| Secret 名称 | 值 |
|---|---|
| `VM_SSH_KEY` | 私钥 `deploy-vm-key` 的全部内容 |
| `VM_HOST` | 虚拟机 IP 或域名 |
| `VM_USER` | SSH 登录用户名 |
| `VM_SSH_PORT` | SSH 端口，通常为 `22` |
| `GHCR_USERNAME` | GitHub 用户名或组织名 |
| `GHCR_TOKEN` | 具有 `read:packages` 权限的 PAT |

查看私钥：

```bash
cat deploy-vm-key
```

复制包括下面两行在内的全部内容：

```text
-----BEGIN OPENSSH PRIVATE KEY-----
-----END OPENSSH PRIVATE KEY-----
```

不要把私钥或 PAT 写入仓库代码。

## 第六部分：准备虚拟机

使用刚才测试成功的私钥登录：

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

如果提示没有 Docker 权限，执行 `groups` 查看是否包含 `docker`，并再次重新登录。

### 创建 React 部署目录

```bash
sudo mkdir -p /opt/deploy/react-spa
sudo chown "$USER:$USER" /opt/deploy/react-spa
```

如果仓库配置中修改了 `REACT_SPA_DEPLOY_DIR`，请把上面的目录改成相同路径。

工作流会自动把 React 的 `docker-compose.yml`、`.env.example` 和 `deploy.sh` 复制到这里。

## 第七部分：开放虚拟机防火墙端口

使用 Ubuntu UFW 时：

```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw enable
sudo ufw status
```

启用 HTTPS 时再开放：

```bash
sudo ufw allow 443/tcp
```

同时检查云平台的安全组：

- 保留 SSH `22`，但最好限制可信来源。
- 对网站开放 `80`。
- 使用 HTTPS 时开放 `443`。

## 第八部分：运行部署工作流

1. 打开 GitHub 仓库。
2. 点击 **Actions**。
3. 找到并点击 **Deploy React SPA to VM with Docker**。
4. 点击右侧的 **Run workflow**。
5. 分支选择 `main`。
6. 点击绿色的 **Run workflow**。

推送代码到 `main` 时工作流也会自动运行。

Pull Request 只执行测试和构建，不发布镜像，也不部署到虚拟机。

工作流成功后会：

1. 用固定版本的 Node 和 pnpm 构建 React。
2. 推送镜像到 GHCR。
3. 使用 SSH 登录虚拟机。
4. 同步 Compose 和部署脚本。
5. 拉取与当前 commit 对应的镜像。
6. 重建 React 容器。

## 第九部分：验证部署

在 GitHub 中：

1. 打开 **Actions**。
2. 点击最近一次工作流运行。
3. 确认构建和部署两个 Job 都为绿色成功。

在虚拟机中：

```bash
cd /opt/deploy/react-spa
docker compose ps
docker compose logs --tail=100 web
curl -I http://127.0.0.1:80/
```

在浏览器或其他电脑中：

```text
http://<虚拟机IP或域名>:<HTTP_PORT>/
```

例如 `HTTP_PORT=80` 时：

```text
http://203.0.113.10/
```

## 第十部分：回滚到旧版本

从 GitHub 工作流或提交记录中找到旧的 commit SHA：

```bash
cd /opt/deploy/react-spa
export GHCR_OWNER="<小写GitHub用户名或组织名>"
export TAG="<旧commit的完整或短SHA>"
export HTTP_PORT="80"
docker compose pull
docker compose up -d --force-recreate
```
