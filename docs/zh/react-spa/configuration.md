# React SPA 配置指南

运行 React 部署工作流前，需要完成 GitHub、虚拟机、SSH、Docker Hub 和防火墙配置。

## GitHub 仓库 Variables

在仓库的 **Settings** > **Secrets and variables** > **Actions** 页面，切换到 **Variables** 标签页中的 **Repository variables** 区域创建：

| Variable | 示例 | 用途 |
|---|---|---|
| `REACT_SPA_DEPLOY_DIR` | `/opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker` | 虚拟机部署目录，[查看部署文件](./#deployment-files) |
| `REACT_SPA_HTTP_PORT` | `30001` | 对外访问端口 |
| `DOCKERHUB_USERNAME` | `your-dockerhub-username` | Docker Hub 用户名（放在 Variable 中，避免跨 Job 传递镜像名时被脱敏丢弃） |

## GitHub 仓库 Secrets

在仓库的 **Settings** > **Secrets and variables** > **Actions** 页面，切换到 **Secrets** 标签页中的 **Repository secrets** 区域创建：

> **先准备这些值，再逐个添加 Secret：**
>
> - `VM_SSH_KEY`：先完成 [SSH 密钥生成与上传](#ssh-key)。
> - `VM_HOST`、`VM_USER` 和 `VM_SSH_PORT`：从虚拟机的 IP、登录用户名和 SSH 配置中获取。
> - `DOCKERHUB_TOKEN`：在 Docker Hub 的 **Account Settings** > **Personal access tokens** 中创建具有 **Read, Write, & Delete** 权限的令牌。
> - 本模板的 Docker Hub 镜像为公开（Public），虚拟机拉取镜像**不需要**配置 Docker Hub 凭据。

| Secret | 用途 |
|---|---|
| `VM_HOST` | 虚拟机 IP 或域名 |
| `VM_USER` | SSH 用户名 |
| `VM_SSH_PORT` | SSH 端口，通常为 `22` |
| `VM_SSH_KEY` | 私钥全文 |
| `DOCKERHUB_TOKEN` | 用于推送镜像的 Docker Hub Personal Access Token |

<a id="ssh-key"></a>
### SSH 密钥

有两种方式。

#### 方式一：在云厂商控制台创建（推荐）

- **Azure**：创建 VM 时选择 SSH 公钥，或在重置密钥入口更新公钥。
- **阿里云**：创建 ECS 密钥对并绑定实例。
- **腾讯云**：在 CVM 或轻量应用服务器中创建/导入 SSH 密钥并绑定实例。

下载私钥并测试登录：

```bash
ssh -i deploy-vm-key <用户>@<虚拟机IP>
```

#### 方式二：在本机生成并上传公钥

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-react-deploy"
```

Linux/macOS：

```bash
ssh-copy-id -i deploy-vm-key.pub <用户>@<虚拟机IP>
```

Windows PowerShell：

```powershell
Get-Content .\deploy-vm-key.pub | ssh <用户>@<虚拟机IP> "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys"
```

私钥保存到 `VM_SSH_KEY`，公钥上传到云控制台或追加到虚拟机 `~/.ssh/authorized_keys`。

<a id="public-dockerhub-repo"></a>
### 将 Docker Hub 仓库设置为公开（Public）

Docker Hub 新建仓库默认一般为 Public（除非组织默认设为 Private）。请确认 `<DOCKERHUB_USERNAME>/cloud-native-deploy-templates-react-spa` 为 **Public**，这样虚拟机无需登录即可直接拉取镜像：

1. 登录 [Docker Hub](https://hub.docker.com/)。
2. 打开 `cloud-native-deploy-templates-react-spa` 仓库。
3. 进入 **Settings**，确认仓库可见性为 **Public**。
4. 确保 `DOCKERHUB_TOKEN` 对应的令牌拥有 **Read, Write, & Delete** 权限（用于通过 Docker Hub HTTP API 删除当前分支旧标签）。

## Docker 与虚拟机

参考 [Learn 的 Ubuntu Docker Engine 安装文档](https://learn.zzxwzj.com/cloud-native/docker/engine/install/ubuntu)，重新登录虚拟机并验证：

```bash
docker ps
docker compose version
```

部署目录由 GitHub Actions 自动创建，容器由 Docker Compose 拉取和重建。

## 防火墙

优先在云安全组配置：

| 用途 | 端口 | 来源 |
|---|---|---|
| SSH | `22/tcp` | 限制为本机或可信办公网 IP |
| React | `30001/tcp` | 公网或受控内网 |
| HTTPS | `443/tcp` | 配置 HTTPS 后开放公网 |

可选，在 Ubuntu 主机防火墙中再增加一层：

```bash
sudo ufw allow 22/tcp
sudo ufw allow 30001/tcp
sudo ufw enable
```
