# React SPA 配置指南

运行 React 部署工作流前，需要完成 GitHub、虚拟机、SSH、GHCR 和防火墙配置。

## GitHub 仓库 Variables

| Variable | 示例 | 用途 |
|---|---|---|
| `REACT_SPA_DEPLOY_DIR` | `/opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker` | 虚拟机部署目录 |
| `HTTP_PORT` | `30001` | 对外访问端口 |

## GitHub 仓库 Secrets

| Secret | 用途 |
|---|---|
| `VM_HOST` | 虚拟机 IP 或域名 |
| `VM_USER` | SSH 用户名 |
| `VM_SSH_PORT` | SSH 端口，通常为 `22` |
| `VM_SSH_KEY` | 私钥全文 |
| `GHCR_USERNAME` | GitHub 用户名或组织名 |
| `GHCR_TOKEN` | 具有 `read:packages` 的 PAT |

## 创建读取 GHCR 的 PAT

本模板推荐使用 Classic PAT：

1. 登录 GitHub。
2. 点击右上角头像。
3. 打开 **Settings**。
4. 左侧打开 **Developer settings**。
5. 点击 **Personal access tokens**。
6. 点击 **Tokens (classic)**。
7. 点击 **Generate new token**，再选择 **Generate new token (classic)**。
8. 名称填写 `vm-ghcr-read`。
9. 设置过期时间。
10. 只勾选 `read:packages`。
11. 生成后立即复制令牌。
12. 保存到仓库 Secret `GHCR_TOKEN`。

对应的 GitHub 用户名或组织名填写到 `GHCR_USERNAME`。

## GitHub Pages

第一次部署文档站前：

1. 打开 **Settings** > **Pages**。
2. 将 **Source** 设置为 **GitHub Actions**。
3. 确认 Actions 工作流拥有仓库 Pages 写入权限。

然后保存到仓库 Secret：

1. 打开仓库。
2. 打开 **Settings** > **Secrets and variables** > **Actions**。
3. 打开 **Secrets**。
4. 点击 **New repository secret**。
5. 名称填写 `GHCR_TOKEN`。
6. 粘贴 PAT 并点击 **Add secret**。

## SSH 与防火墙

推荐在云控制台创建或绑定 SSH 密钥；也可以在本机生成密钥并复制公钥到 `~/.ssh/authorized_keys`。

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
