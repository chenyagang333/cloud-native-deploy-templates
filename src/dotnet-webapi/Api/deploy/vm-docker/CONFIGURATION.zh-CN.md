# .NET WebAPI：给小白看的 GitHub 和虚拟机配置指南

[English](CONFIGURATION.md) | [中文](CONFIGURATION.zh-CN.md)

本指南只讲一个目标：让 GitHub 自动构建 .NET WebAPI，把镜像放进 GHCR，再由虚拟机使用 Docker Compose 自动运行。

## 开始前需要准备什么

- 一个 GitHub 仓库。
- 一台可以通过 SSH 登录的 Linux 虚拟机。
- 虚拟机上可以安装 Docker 和 Docker Compose。
- 可以创建虚拟机部署目录。
- 可以修改 GitHub 仓库 Settings、Secrets 和 Variables。

这是独立的 WebAPI 部署模板。API 容器内部监听 `8080`，不直接映射宿主机端口；同一 Compose 内的 Nginx 监听 `HTTP_PORT`，默认映射为 `30000:80`。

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

### 推荐：Classic PAT

本教程只需要创建一个 Classic PAT，不要同时生成 Fine-grained PAT 和 Classic PAT。

1. 打开 **Tokens (classic)**。
2. 生成新令牌。
3. 勾选 `read:packages`。
4. 复制令牌。

令牌不要保存到 Git、Dockerfile、Compose 或聊天截图中。

## 第三部分：创建 SSH 部署密钥

选择以下一种方式创建或绑定密钥。

#### 方式 A：在云厂商控制台创建密钥（推荐）

Azure、阿里云、腾讯云等虚拟机都通常支持在控制台创建或绑定 SSH 密钥：

- Azure：在创建 VM 时选择 SSH 公钥，或在 VM 的 **Reset password**/密钥重置入口更新 SSH 公钥。
- 阿里云：使用 ECS **密钥对**功能创建密钥对，将公钥绑定到实例。
- 腾讯云：使用轻量应用服务器或云服务器的 **SSH 密钥**功能创建密钥并绑定实例。

创建后：

1. 下载并妥善保存私钥，必须保密。
2. 云厂商绑定的是公钥；私钥保留在 GitHub Actions 运行者或本机。
3. 记录实例允许登录的用户名。
4. 在 GitHub Secret `VM_SSH_KEY` 中保存私钥全文。

私钥下载格式可能是 `.pem`、`.key` 或 OpenSSH 格式。不要把公钥误当私钥。

#### 方式 B：在本机生成密钥，再上传公钥

在 Win10/Win11 PowerShell 中先检查 OpenSSH：

```powershell
ssh -V
```

如果能看到 OpenSSH 版本，就可以直接从这台电脑连接虚拟机。先测试普通密码登录：

```powershell
ssh <虚拟机用户名>@<虚拟机IP或域名>
```

如果能输入虚拟机密码并登录成功，再执行公钥复制。

本机生成密钥：

```powershell
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-dotnet-deploy"
```

会生成：

- `deploy-vm-key`：私钥。
- `deploy-vm-key.pub`：公钥。

然后选择下面一种公钥上传方式：

#### Option 1：使用自动复制（推荐）

Linux 或 macOS：

```bash
ssh-copy-id -i deploy-vm-key.pub <虚拟机用户名>@<虚拟机IP或域名>
```

Windows 10/11 PowerShell：

```powershell
Get-Content .\deploy-vm-key.pub | ssh <虚拟机用户名>@<虚拟机IP或域名> "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys"
```

第一次 SSH 会提示输入虚拟机密码，不要把密码写进命令。

#### Option 2：手动复制（备用方案）

1. 在本机读取公钥：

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
   - 按 `Enter` 确认。
   - 按 `Ctrl+X` 退出。

6. 设置权限：

   ```bash
   chmod 700 ~/.ssh
   chmod 600 ~/.ssh/authorized_keys
   ```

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
| `DOTNET_WEBAPI_DEPLOY_DIR` | `/opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker` | 虚拟机上的 API 部署目录 |
| `HTTP_PORT` | `30000` | Nginx 对外监听的虚拟机端口 |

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

请按照 <a href="https://learn.zzxwzj.com/cloud-native/docker/engine/install/ubuntu" target="_blank" rel="noopener noreferrer">Install Docker Engine on Ubuntu 官方教程</a> 安装 Docker Engine 和 Docker Compose；安装完成后重新登录虚拟机，以应用 Docker 用户组。

因为部署工作流会通过 SSH 无交互执行 `sudo install -d` 创建部署目录，请确认 `VM_USER` 可以执行该目录创建命令。生产环境建议使用 sudoers 精确授权，而不是给部署用户长期的完全 sudo 权限。

## 第七部分：配置防火墙

### 推荐：在云厂商安全组中配置

Azure、阿里云、腾讯云等云控制台都提供虚拟机网络安全组或安全规则。推荐优先在这里开放：

| 用途 | 协议/端口 | 来源 |
|---|---|---|
| SSH | TCP `22` | 限制为本机或可信办公网 IP |
| Nginx HTTP | TCP `30000` | 公网或受控内网 |
| HTTPS（可选） | TCP `443` | 公网 |

不要只依赖云安全组；不使用时仍应关闭不必要端口。

### 可选：在 Ubuntu 主机防火墙中配置

云安全组和主机防火墙都允许时流量才能进入；主机防火墙不是必需的，但可作为第二道防护：

```bash
sudo ufw allow 22/tcp
sudo ufw enable
sudo ufw status
```

开放 Nginx 的 HTTP 端口：

```bash
sudo ufw allow 30000/tcp
```

云平台安全组也要按以下规则配置：

- `22`：仅允许可信来源，供部署和管理。
- `30000`：Nginx HTTP 入口。
- `443`：启用 HTTPS 时开放。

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
cd /opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker
docker compose ps
docker compose logs --tail=100 api
docker ps --filter name=cloud-native-deploy-templates-dotnet-webapi
docker ps --filter name=cloud-native-deploy-templates-dotnet-webapi-proxy
curl -i http://127.0.0.1:30000/health
```

在浏览器或其他电脑中使用：

```text
http://<虚拟机IP>:30000/health
```

