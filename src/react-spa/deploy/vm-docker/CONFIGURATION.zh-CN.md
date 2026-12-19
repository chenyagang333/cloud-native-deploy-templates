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
| `30001` | React 网站的 HTTP 访问 |
| `443` | HTTPS，暂时不需要可不开放 |

容器内部仍监听 `80`；宿主机通过固定端口 `30001` 映射。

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

### 推荐：Classic PAT

本教程只需要创建一个 Classic PAT，不要同时生成 Fine-grained PAT 和 Classic PAT。

1. 点击 **Settings**。
2. 点击 **Developer settings**。
3. 点击 **Personal access tokens**。
4. 点击 **Tokens (classic)**。
5. 点击 **Generate new token**。
6. 勾选 `read:packages`。
7. 复制令牌。

令牌只显示一次，漏复制就重新生成，不要截图或提交到 Git。

## 第三部分：创建 SSH 部署密钥

选择一种密钥方式。

#### 方式 A：在云厂商控制台创建密钥（推荐）

Azure、阿里云、腾讯云等支持在控制台创建或绑定 SSH 密钥：

- Azure：创建 VM 时选择 SSH 公钥，或在 VM 重置密钥入口更新公钥。
- 阿里云：使用 ECS 密钥对创建并绑定实例。
- 腾讯云：在 CVM 或轻量应用服务器中创建/导入 SSH 密钥并绑定实例。

下载并安全保存私钥，公钥由云厂商保存在实例配置中。

#### 方式 B：在本机生成密钥

在本机执行：

```powershell
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-react-deploy"
```

执行时直接按回车接受默认选项。

会生成：

- `deploy-vm-key`：私钥，只能自己保存。
- `deploy-vm-key.pub`：公钥，可上传到云控制台或追加到虚拟机。

### 把公钥放到虚拟机：选择其中一种方案

Win10/Win11 通常已经内置 OpenSSH 客户端。先在 PowerShell 中检查：

```powershell
ssh -V
```

如果能看到 OpenSSH 版本，就可以直接从这台电脑连接虚拟机。先测试普通密码登录：

```powershell
ssh <虚拟机用户名>@<虚拟机IP或域名>
```

如果能输入虚拟机密码并登录成功，再执行公钥复制。

#### Option 1：使用自动复制（推荐）

适合：

- Linux 或 macOS：系统中有 `ssh-copy-id`。
- Windows 10/11：使用 PowerShell，并且本机 OpenSSH 正常工作。

Linux 或 macOS：

```bash
ssh-copy-id -i deploy-vm-key.pub <虚拟机用户名>@<虚拟机IP或域名>
```

Windows 10/11 PowerShell：

```powershell
Get-Content .\deploy-vm-key.pub | ssh <虚拟机用户名>@<虚拟机IP或域名> "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys"
```

第一次连接会提示输入虚拟机密码。不要把虚拟机密码写进上面的命令。

#### Option 2：手动复制（备用方案）

适合 `ssh-copy-id` 不可用、无法自动执行公钥追加，或者希望手动检查授权文件的情况。

1. 在本机读取公钥内容：

   Windows PowerShell：

   ```powershell
   Get-Content .\deploy-vm-key.pub
   ```

   Linux 或 macOS：

   ```bash
   cat deploy-vm-key.pub
   ```

2. 使用密码登录虚拟机：

   ```bash
   ssh <虚拟机用户名>@<虚拟机IP或域名>
   ```

3. 在虚拟机中创建目录并打开授权文件：

   ```bash
   mkdir -p ~/.ssh
   nano ~/.ssh/authorized_keys
   ```

4. 在文件末尾粘贴第 1 步看到的公钥整行。

5. 保存并退出 `nano`：

   - 按 `Ctrl+O` 保存。
   - 按 `Enter` 确认文件名。
   - 按 `Ctrl+X` 退出。

6. 在虚拟机中设置权限：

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
| `REACT_SPA_DEPLOY_DIR` | `/opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker` | 虚拟机上的 React 部署目录 |
| `HTTP_PORT` | `30001` | 网站对外使用的虚拟机端口 |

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

请按照 <a href="https://learn.zzxwzj.com/cloud-native/docker/engine/install/ubuntu" target="_blank" rel="noopener noreferrer">Install Docker Engine on Ubuntu 官方教程</a> 安装 Docker Engine 和 Docker Compose；安装完成后重新登录虚拟机，以应用 Docker 用户组。

因为部署工作流会通过 SSH 无交互执行 `sudo install -d` 创建部署目录，请确认 `VM_USER` 可以执行该目录创建命令。生产环境建议使用 sudoers 精确授权，而不是给部署用户长期的完全 sudo 权限。

## 第七部分：开放虚拟机防火墙端口

### 推荐：在云厂商控制台配置安全组

Azure、阿里云和腾讯云都可在实例或虚拟网络安全组中开放端口：

| 用途 | 协议/端口 | 来源 |
|---|---|---|
| SSH | TCP `22` | 限制为本机或可信办公网 IP |
| React | TCP `30001` | 公网或受控内网 |
| HTTPS（可选） | TCP `443` | 公网 |

云安全组配置优先于主机防火墙，只有云端和主机层都允许时流量才能进入。

### 可选：在 Ubuntu 主机防火墙中配置

```bash
sudo ufw allow 22/tcp
sudo ufw allow 30001/tcp
sudo ufw enable
sudo ufw status
```

启用 HTTPS 时再开放：

```bash
sudo ufw allow 443/tcp
```

同时检查云平台的安全组：

- 保留 SSH `22`，但最好限制可信来源。
- 对网站开放 `30001`。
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
cd /opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker
docker compose ps
docker compose logs --tail=100 web
docker ps --filter name=cloud-native-deploy-templates-react-spa
curl -I http://127.0.0.1:30001/
```

在浏览器或其他电脑中：

```text
http://203.0.113.10:30001/
```

