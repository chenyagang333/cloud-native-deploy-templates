# .NET 10 + React Docker VM Deployment Template

This template uses technology names for source-layout boundaries and GitHub Actions for build, test, package, and VM deployment.

```text
.
├── dotnet/
│   ├── app.slnx
│   └── api/
│       ├── Dockerfile
│       └── deploy/
│           ├── docker-compose.yml
│           ├── .env.example
│           └── deploy.sh
├── react/
│   └── web/
│       ├── Dockerfile
│       └── deploy/
│           ├── docker-compose.yml
│           ├── .env.example
│           └── deploy.sh
└── .github/
    └── workflows/
        ├── dotnet-api.yml
        └── react-web.yml
```

Each deployable project is an independent unit. Future stacks should follow the same pattern: `java/api/`, `golang/api/`, `vue/web/`, `python/api/`, and so on.

## Pipeline

The workflow `.github/workflows/dotnet-api.yml` builds, tests, packages, and deploys only `dotnet/api`. The workflow `.github/workflows/react-web.yml` does the same only for `react/web`.

1. Runs each unit's test/build for pull requests and pushes that affect the unit.
2. Builds an immutable Linux container image for each commit:
   - `ghcr.io/<owner>/dotnet-api:<commit-sha>`
   - `ghcr.io/<owner>/react-web:<commit-sha>`
3. Pushes images to GHCR on pushes to `main` and manual runs.
4. Syncs only that unit's `deploy/` directory to its own VM directory.
5. Logs in to GHCR on the VM and runs that unit's `deploy.sh` with the commit SHA.

Pull-request builds are validated but images are not published.

## GitHub Configuration

Create these **Repository variables**:

| Name                    | Example                  | Description                    |
| ----------------------- | ------------------------ | ------------------------------ |
| `DOTNET_API_DEPLOY_DIR` | `/opt/deploy/dotnet-api` | .NET API deployment directory  |
| `REACT_WEB_DEPLOY_DIR`  | `/opt/deploy/react-web`  | React Web deployment directory |
| `HTTP_PORT`             | `80`                     | Public HTTP port               |

Create these **Repository secrets**:

| Name            | Description                                          |
| --------------- | ---------------------------------------------------- |
| `VM_HOST`       | VM IP address or hostname                            |
| `VM_USER`       | SSH user                                             |
| `VM_SSH_PORT`   | SSH port, normally `22`                              |
| `VM_SSH_KEY`    | OpenSSH private key                                  |
| `GHCR_USERNAME` | GitHub username that can read the packages           |
| `GHCR_TOKEN`    | Fine-grained PAT or classic PAT with `read:packages` |

The workflow pushes with the built-in `GITHUB_TOKEN`. Configure GHCR package visibility and access under the repository or organization package settings. Package names are normalized to lowercase automatically.

Initialize the VM:

```bash
sudo mkdir -p /opt/deploy/dotnet-api /opt/deploy/react-web
sudo chown "$USER:$USER" /opt/deploy/dotnet-api /opt/deploy/react-web
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2
sudo usermod -aG docker "$USER"
```

Open ports `22` and `80` in the VM firewall/security group.

## Local Development

Run the .NET API:

```bash
cd dotnet/api
dotnet run --urls http://localhost:5100 --environment Development
```

Swagger: `http://localhost:5100/swagger`

Run the React app:

```bash
cd react/web
pnpm install
pnpm run dev
```

Refresh the generated API client from a running API:

```bash
cd react/web
pnpm run pull-api
```

## Verification and Operations

After deployment:

```bash
cd /opt/deploy/dotnet-api
docker compose ps
docker compose logs --tail=100 api

cd /opt/deploy/react-web
docker compose ps
docker compose logs --tail=100 web
curl -fsS http://localhost/health
curl -fsS http://localhost/api/weatherforecast
```

For rollback, deploy the workflow at the desired commit SHA. The deployment uses the SHA as `TAG`, so it does not depend on the mutable `latest` tag.
