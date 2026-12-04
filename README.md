# .NET 10 + React (Vite + pnpm + NSwag) Docker 单机 VM 部署模板

> 本仓库为全栈个人/团队项目提供标准参考实现：**「GitHub Actions 构建镜像 → 私有 Docker Registry 2.0 → Ubuntu VM (`docker compose` + Nginx 同源反代)」**。

---

## 目录结构

```text
fullstack-docker-vm-template/
├── backend/
│   ├── FullStackTemplate.slnx
│   ├── .dockerignore
│   └── FullStackTemplate.Api/          # .NET 10 WebAPI（含 /api/weatherforecast、/health、NSwag OpenAPI）
│       ├── Dockerfile                  # VS 标准 4 阶段构建（base -> build -> publish -> final）
│       └── Program.cs
├── frontend/
│   └── fullstack-template-app/         # React + Vite + TypeScript + pnpm + NSwag
│       ├── Dockerfile                  # Node 22 + pnpm build -> nginx:alpine
│       ├── nginx.conf                  # SPA 路由 fallback + /api/ 同源反代至 api:8080
│       ├── nswag.json                  # 从后端 /swagger/v1/swagger.json 生成 api-services.ts
│       └── src/api/                    # NSwag 生成的强类型 Fetch 客户端
├── .deploy/
│   └── docker/
│       ├── docker-compose.yml          # 仅 nginx 暴露 80 端口，api 内网通信 + healthcheck
│       ├── .env.example                # VM 环境变量模板
│       └── registry-setup.sh           # Ubuntu VM 一键启动 TLS + htpasswd Registry 2.0
└── .github/
    └── workflows/
        └── deploy-vm.yml               # GitHub Actions：构建推送不可变镜像 + SSH 部署到 VM
```

---

## 一、本地开发与 API 代码生成

### 1. 启动后端
```bash
cd backend/FullStackTemplate.Api
dotnet build
dotnet "bin/Debug/net10.0/FullStackTemplate.Api.dll" --urls http://localhost:5100 --environment Development
```
> Swagger 文档：`http://localhost:5100/swagger` ｜ 健康检查：`http://localhost:5100/health`

### 2. 更新前端 API 客户端（NSwag）与启动前端
```bash
cd frontend/fullstack-template-app
pnpm install
pnpm run pull-api   # 从运行中的后端拉取 swagger.json 生成 src/api/api-services.ts
pnpm dev
```

---

## 二、全新 Ubuntu 虚拟机部署全流程（SOP）

### 1. 开放云安全组 / 防火墙端口
| 端口 | 协议 | 用途 |
| --- | --- | --- |
| `80` / `443` | TCP | 对外网页与 `/api/` 访问入口 |
| `5000` | TCP | 私有 Docker Registry 2.0 |
| `22` | TCP | GitHub Actions SSH 部署 |

### 2. 在 VM 上启动私有 Docker Registry 2.0
将 `.deploy/docker/registry-setup.sh` 传到 VM 并执行（替换 `<VM_IP>` 和 `<强密码>`）：

```bash
chmod +x registry-setup.sh
sudo -E REGISTRY_IP=<VM_IP> REGISTRY_USER=regadmin REGISTRY_PASS='<强密码>' ./registry-setup.sh
```

配置本机 Docker 信任自签证书并测试登录：
```bash
sudo mkdir -p /etc/docker/certs.d/<VM_IP>:5000
sudo cp /opt/docker-registry/certs/domain.crt /etc/docker/certs.d/<VM_IP>:5000/ca.crt
docker login <VM_IP>:5000 -u regadmin
```

查看证书全文（后续需复制到 GitHub Secrets）：
```bash
sudo cat /opt/docker-registry/certs/domain.crt
```

### 3. 在 VM 上初始化业务部署目录 `/opt/fullstack-app`
```bash
sudo mkdir -p /opt/fullstack-app
sudo chown $USER:$USER /opt/fullstack-app

cat << 'EOF' > /opt/fullstack-app/.env
REGISTRY=<VM_IP>:5000
TAG=latest
HTTP_PORT=80
ASPNETCORE_ENVIRONMENT=Production
EOF

cat << 'EOF' > /opt/fullstack-app/appsettings.Production.json
{
  "Logging": {
    "LogLevel": {
      "Default": "Information",
      "Microsoft.AspNetCore": "Warning"
    }
  }
}
EOF

# 后端容器以非 Root 用户 app (UID 1654) 运行，必须授权读取配置文件
sudo chown 1654:1654 /opt/fullstack-app/appsettings*.json
sudo chmod 600 /opt/fullstack-app/appsettings*.json
```

---

## 三、在 GitHub 仓库配置 Actions Variables & Secrets

打开 GitHub 仓库 → **Settings → Secrets and variables → Actions**：

### Repository Variables（Variables 标签页）
| Name | Value 示例 | 说明 |
| --- | --- | --- |
| `REGISTRY_HOST` | `<VM_IP>:5000` | 私有仓库地址（不含 `https://`） |
| `VM_DEPLOY_DIR` | `/opt/fullstack-app` | VM 上的部署目录 |

### Repository Secrets（Secrets 标签页）
| Name | Value 示例 | 说明 |
| --- | --- | --- |
| `REGISTRY_USER` | `regadmin` | Registry 登录用户名 |
| `REGISTRY_PASSWORD` | `<强密码>` | Registry 登录密码 |
| `REGISTRY_CA_CERT` | `-----BEGIN CERTIFICATE-----...` | 自签证书全文（若使用正式 CA 证书可不填） |
| `VM_HOST` | `<VM_IP>` | 虚拟机公网 IP 或域名 |
| `VM_USER` | `ubuntu` | 虚拟机 SSH 用户名 |
| `VM_SSH_PORT` | `22` | SSH 端口 |
| `VM_SSH_KEY` | `-----BEGIN OPENSSH PRIVATE KEY-----...` | 登录 VM 的 SSH 私钥 |

---

## 四、触发部署与验收

1. 将代码推送到 `main` 分支（或在 GitHub **Actions** 页面手动点击 **Run workflow**）。
2. 流水线绿色通过后，在 VM 上验证：
   ```bash
   cd /opt/fullstack-app
   docker compose ps
   curl -i http://localhost/health
   curl -i http://localhost/api/weatherforecast
   ```
3. 浏览器直接访问 `http://<VM_IP>`，即可看到前端调用 `/api/weatherforecast` 渲染出的随机天气预报数据。

---

## 五、日常运维与回滚

- **修改后端配置**：修改 `/opt/fullstack-app/appsettings.Production.json` 后执行 `cd /opt/fullstack-app && docker compose restart api`。
- **查看实时日志**：`cd /opt/fullstack-app && docker compose logs -f --tail=100 api nginx`
- **秒级回滚**：将 `/opt/fullstack-app/.env` 中的 `TAG=` 改为目标历史 `github.run_number`，执行 `cd /opt/fullstack-app && docker compose pull && docker compose up -d --force-recreate`。
