# .NET 10 + React Docker VM Deployment Template

This template uses technology names for source-layout boundaries and GitHub Actions for build, test, package, and VM deployment.

```text
.
├── dotnet/
│   ├── FullStackTemplate.slnx
│   └── FullStackTemplate.Api/
├── react/
│   └── fullstack-template-app/
├── deploy/
│   └── compose/
│       ├── docker-compose.yml
│       └── .env.example
└── .github/
    └── workflows/
        └── build-test-deploy.yml
```

Future stacks should follow the same pattern: `java/`, `golang/`, `vue/`, `python/`, and so on. Deployment remains centralized in GitHub Actions and Docker Compose.

## Pipeline

The workflow `.github/workflows/build-test-deploy.yml`:

1. Runs the .NET build and React lint/build for pull requests and pushes.
2. Builds two immutable Linux container images for each commit:
   - `ghcr.io/<owner>/dotnet-api:<commit-sha>`
   - `ghcr.io/<owner>/react-web:<commit-sha>`
3. Pushes images to GitHub Container Registry (GHCR) on pushes to `main` and manual runs.
4. Copies `deploy/compose/docker-compose.yml` to the VM.
5. Logs in to GHCR on the VM and deploys by commit SHA.

Pull-request builds are validated but images are not published.

## GitHub Configuration

Create these **Repository variables**:

| Name | Example | Description |
| --- | --- | --- |
| `VM_DEPLOY_DIR` | `/opt/fullstack-app` | VM deployment directory |
| `HTTP_PORT` | `80` | Public HTTP port |

Create these **Repository secrets**:

| Name | Description |
| --- | --- |
| `VM_HOST` | VM IP address or hostname |
| `VM_USER` | SSH user |
| `VM_SSH_PORT` | SSH port, normally `22` |
| `VM_SSH_KEY` | OpenSSH private key |
| `GHCR_USERNAME` | GitHub username that can read the packages |
| `GHCR_TOKEN` | Fine-grained PAT or classic PAT with `read:packages` |

The workflow pushes with the built-in `GITHUB_TOKEN`. Configure GHCR package visibility and access under the repository or organization package settings. Package names are normalized to lowercase automatically.

Initialize the VM:

```bash
sudo mkdir -p /opt/fullstack-app
sudo chown "$USER:$USER" /opt/fullstack-app
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2
sudo usermod -aG docker "$USER"
```

Open ports `22` and `80` in the VM firewall/security group.

## Local Development

Run the .NET API:

```bash
cd dotnet/FullStackTemplate.Api
dotnet run --urls http://localhost:5100 --environment Development
```

Swagger: `http://localhost:5100/swagger`

Run the React app:

```bash
cd react/fullstack-template-app
pnpm install
pnpm run dev
```

Refresh the generated API client from a running API:

```bash
cd react/fullstack-template-app
pnpm run pull-api
```

## Verification and Operations

After deployment:

```bash
cd /opt/fullstack-app
docker compose ps
docker compose logs --tail=100 react dotnet
curl -fsS http://localhost/health
curl -fsS http://localhost/api/weatherforecast
```

For rollback, deploy the workflow at the desired commit SHA. The deployment uses the SHA as `TAG`, so it does not depend on the mutable `latest` tag.
