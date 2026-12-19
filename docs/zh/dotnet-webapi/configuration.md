# .NET WebAPI 配置指南

运行部署工作流前，需要完成 GitHub、虚拟机、SSH、GHCR 和防火墙配置。

## GitHub 仓库 Variables

在仓库的 **Settings** > **Secrets and variables** > **Actions** 页面，切换到 **Variables** 标签页中的 **Repository variables** 区域创建：

| Variable | 示例 | 用途 |
|---|---|---|
| `DOTNET_WEBAPI_DEPLOY_DIR` | `/opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker` | 虚拟机部署目录，[查看部署文件](./#deployment-files) |
| `DOTNET_WEBAPI_HTTP_PORT` | `30000` | Nginx 对外监听端口 |

## GitHub 仓库 Secrets

在仓库的 **Settings** > **Secrets and variables** > **Actions** 页面，切换到 **Secrets** 标签页中的 **Repository secrets** 区域创建：

> **先准备这些值，再逐个添加 Secret：**
>
> - `VM_SSH_KEY`：先完成 [SSH 密钥生成与上传](#ssh-key)。
> - `GHCR_USERNAME` 和 `GHCR_TOKEN`：先完成 [创建读取 GHCR 的 PAT](#create-ghcr-pat)。
> - `VM_HOST`、`VM_USER` 和 `VM_SSH_PORT`：从虚拟机的 IP、登录用户名和 SSH 配置中获取。

| Secret | 用途 |
|---|---|
| `VM_HOST` | 虚拟机 IP 或域名 |
| `VM_USER` | SSH 用户名 |
| `VM_SSH_PORT` | SSH 端口，通常为 `22` |
| `VM_SSH_KEY` | 私钥全文 |
| `GHCR_USERNAME` | GitHub 用户名或组织名 |
| `GHCR_TOKEN` | 具有 `read:packages` 的 PAT |

<a id="ssh-key"></a>
### SSH 密钥

有两种方式。优先使用云控制台密钥对。

#### 方式一：在云厂商控制台创建（推荐）

- **Azure**：创建虚拟机时选择“使用现有公钥”或“新生成密钥对”；生成后下载私钥，公钥自动绑定到 VM。
- **阿里云**：进入 ECS 控制台，打开 **密钥对**，创建密钥对并绑定实例；下载私钥后妥善保存。
- **腾讯云**：进入 CVM 或轻量应用服务器控制台，打开 **SSH 密钥**，创建或导入公钥并绑定实例；下载私钥供 GitHub Actions 使用。

下载私钥后：

1. 通过云厂商控制台确认实例允许登录的用户名。
2. 测试登录：`ssh -i deploy-vm-key <用户>@<虚拟机IP>`。
3. 将私钥全文保存到 GitHub Secret `VM_SSH_KEY`。
4. 不要提交私钥、公钥或把私钥放入仓库文档。

#### 方式二：在本机生成并上传公钥

Linux、macOS 或 Windows PowerShell：

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-dotnet-deploy"
```

在 Linux/macOS 使用：

```bash
ssh-copy-id -i deploy-vm-key.pub <用户>@<虚拟机IP>
```

在 Windows PowerShell 使用：

```powershell
Get-Content .\deploy-vm-key.pub | ssh <用户>@<虚拟机IP> "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys"
```

私钥是 `deploy-vm-key`，公钥是 `deploy-vm-key.pub`。公钥可上传到云控制台或追加到虚拟机 `~/.ssh/authorized_keys`；私钥只保存到 `VM_SSH_KEY`。

<a id="create-ghcr-pat"></a>
### 创建读取 GHCR 的 PAT

小白或个人项目推荐创建 Classic PAT：

1. 登录 GitHub。
2. 点击右上角头像。
3. 打开 **Settings**。
4. 左侧点击 **Developer settings**。
5. 点击 **Personal access tokens**。
6. 点击 **Tokens (classic)**。
7. 点击 **Generate new token**，再选择 **Generate new token (classic)**。
8. 名称填写 `vm-ghcr-read` 等容易识别的名称。
9. 建议设置过期时间，生产虚拟机不要使用永久有效令牌。
10. 只勾选 `read:packages`。
11. 点击 **Generate token**。
12. 立即复制令牌，并保存到 GitHub Secret `GHCR_TOKEN`。令牌只显示一次。

GitHub 用户名填写到 `GHCR_USERNAME`。

不要把 PAT 写入仓库、Docker Compose、`.env`、截图或聊天记录。

然后保存到 GitHub 仓库：

1. 打开当前仓库。
2. 点击 **Settings**。
3. 点击 **Secrets and variables**。
4. 点击 **Actions**。
5. 打开 **Secrets** 标签页。
6. 点击 **New repository secret**。
7. 名称填写 `GHCR_TOKEN`。
8. 在 **Secret** 中粘贴 PAT。
9. 点击 **Add secret**。

## Docker 与虚拟机

参考 [Learn 的 Ubuntu Docker Engine 安装文档](https://learn.zzxwzj.com/cloud-native/docker/engine/install/ubuntu)，重新登录虚拟机并验证：

```bash
docker ps
docker compose version
```

部署目录和容器网络由 GitHub Actions 与 Docker Compose 自动创建。

## 防火墙

优先在云厂商安全组配置：

| 用途 | 端口 | 来源 |
|---|---|---|
| SSH | `22/tcp` | 限制为本机或可信办公网 IP |
| .NET WebAPI | `30000/tcp` | 公网或受控内网 |
| HTTPS | `443/tcp` | 配置 HTTPS 后开放公网 |

可选，在 Ubuntu 主机防火墙中再增加一层：

```bash
sudo ufw allow 22/tcp
sudo ufw allow 30000/tcp
sudo ufw enable
```
