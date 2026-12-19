# .NET WebAPI 配置指南

运行部署工作流前，需要完成 GitHub、虚拟机、SSH、GHCR 和防火墙配置。

## GitHub 仓库 Variables

在 **Settings > Secrets and variables > Actions > Variables** 创建：

| Variable | 示例 | 用途 |
|---|---|---|
| `DOTNET_WEBAPI_DEPLOY_DIR` | `/opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker` | 虚拟机部署目录 |
| `HTTP_PORT` | `30000` | Nginx 对外监听端口 |

## GitHub 仓库 Secrets

在 **Settings > Secrets and variables > Actions > Secrets** 创建：

| Secret | 用途 |
|---|---|
| `VM_HOST` | 虚拟机 IP 或域名 |
| `VM_USER` | SSH 用户名 |
| `VM_SSH_PORT` | SSH 端口，通常为 `22` |
| `VM_SSH_KEY` | 私钥全文 |
| `GHCR_USERNAME` | GitHub 用户名或组织名 |
| `GHCR_TOKEN` | 具有 `read:packages` 的 PAT |

## 创建读取 GHCR 的 PAT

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

## SSH 密钥

推荐在 Azure、阿里云或腾讯云控制台创建并绑定 SSH 密钥。

也可以在本机生成：

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-dotnet-deploy"
```

通过云控制台、`ssh-copy-id` 或 Windows PowerShell 上传公钥。私钥只保存到 `VM_SSH_KEY`。

## Docker 与虚拟机

参考 Learn 的 Ubuntu Docker Engine 安装文档，重新登录虚拟机并验证：

```bash
docker ps
docker compose version
```

部署目录和容器网络由 GitHub Actions 与 Docker Compose 自动创建。

## GitHub Pages

第一次部署文档站前：

1. 打开仓库。
2. 打开 **Settings**。
3. 打开 **Pages**。
4. 在 **Build and deployment** 中将 **Source** 设置为 **GitHub Actions**。
5. 保持仓库 Actions 工作流拥有 Pages 写入权限。

工作流已在 `actions/configure-pages` 中设置 `enablement: true`，仓库权限允许时可自动启用 Pages。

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
