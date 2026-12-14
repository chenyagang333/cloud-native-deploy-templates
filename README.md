# .NET WebAPI + React SPA Docker VM Deployment Template

This repository separates application source code from deployment targets:

```text
.
├── src/
│   ├── dotnet-webapi/
│   │   ├── dotnet-webapi.slnx
│   │   └── Api/
│   │       └── deploy/
│   │           └── vm-docker/
│   └── react-spa/
│       └── deploy/
│           └── vm-docker/
└── .github/
    └── workflows/
        ├── dotnet-webapi-vm.yml
        └── react-spa-vm.yml
```

Each application has one source tree and independent deployment units colocated with the concrete project. Kubernetes or another deployment target can be added under `src/react-spa/deploy/` or `src/dotnet-webapi/Api/deploy/` without duplicating application source code.

## Architecture

The repository follows a source-and-deployment separation:

- `src/<application>/` contains application and solution-level structure.
- `src/<application>/<Project>/` contains a concrete source project. The main .NET project is named `Api`.
- React is a single project at `src/react-spa/`; .NET keeps its solution in `src/dotnet-webapi/` and its WebAPI project in `src/dotnet-webapi/Api/`.
- `src/<application>/<Project>/deploy/<target>/` contains Dockerfiles, Compose files, scripts, environment examples, and target-specific manifests for that project.
- `.github/workflows/<application>-<target>.yml` connects an application source directory to one deployment target.

Names use lowercase DNS-compatible words separated by hyphens. Applications use `dotnet-webapi` and `react-spa` because this repository is a technology-template catalog. Future business services should preferably use role-oriented names such as `catalog-service` or `billing-service`.

For example, adding Kubernetes support does not duplicate React or .NET source code. It adds deployment units such as `src/react-spa/deploy/k8s/` or `src/dotnet-webapi/Api/deploy/k8s/`, while the existing source remains at the project root.

Docker build context is the concrete project root. For React it is `./src/react-spa`; for .NET it is `./src/dotnet-webapi/Api`. Dockerfile paths are relative to that context. This keeps deployment configuration attached to the project and makes it easy to extract the complete project unit later.

The repository uses `deploy/` rather than `.deploy/` because deployment assets are project content, not hidden tool configuration. The workflow names and directory names intentionally emphasize different dimensions:

- Workflow: `<application>-<deployment-target>` because it represents an executable build/deploy unit.
- Directory: `src/react-spa/deploy/<target>/` or `src/dotnet-webapi/Api/deploy/<target>/`, because deployment assets travel with the concrete project.

## Pipeline

- `.github/workflows/dotnet-webapi-vm.yml` builds `src/dotnet-webapi/Api/Api.csproj`, packages context `src/dotnet-webapi/Api`, and deploys `src/dotnet-webapi/Api/deploy/vm-docker`.
- `.github/workflows/react-spa-vm.yml` builds and deploys `src/react-spa` and `src/react-spa/deploy/vm-docker`.
- Pull requests validate builds but do not publish or deploy images.
- Pushes to `main` and manual runs publish immutable commit-SHA images:
  - `ghcr.io/<owner>/dotnet-webapi:<commit-sha>`
  - `ghcr.io/<owner>/react-spa:<commit-sha>`

The workflows sync only the affected deployment unit to the VM and run its `deploy.sh` script.

## GitHub Configuration

Create these **Repository variables**:

| Name | Example | Description |
|---|---|---|
| `DOTNET_WEBAPI_DEPLOY_DIR` | `/opt/deploy/dotnet-webapi` | .NET WebAPI deployment directory |
| `REACT_SPA_DEPLOY_DIR` | `/opt/deploy/react-spa` | React SPA deployment directory |
| `HTTP_PORT` | `80` | Public HTTP port |

Create these **Repository secrets**:

| Name | Description |
|---|---|
| `VM_HOST` | VM IP address or hostname |
| `VM_USER` | SSH user |
| `VM_SSH_PORT` | SSH port, normally `22` |
| `VM_SSH_KEY` | OpenSSH private key |
| `GHCR_USERNAME` | GitHub username that can read the packages |
| `GHCR_TOKEN` | Fine-grained PAT or classic PAT with `read:packages` |

The workflow pushes with the built-in `GITHUB_TOKEN`. Configure GHCR package visibility and access under the repository or organization package settings.

Initialize the VM:

```bash
sudo mkdir -p /opt/deploy/dotnet-webapi /opt/deploy/react-spa
sudo chown "$USER:$USER" /opt/deploy/dotnet-webapi /opt/deploy/react-spa
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2
sudo usermod -aG docker "$USER"
```

Open ports `22` and `80` in the VM firewall/security group.

## Local Development

Run the .NET WebAPI:

```bash
cd src/dotnet-webapi
dotnet run --urls http://localhost:5100 --environment Development
```

Swagger: `http://localhost:5100/swagger`

Run the React SPA:

```bash
cd src/react-spa
pnpm install
pnpm run dev
```

Build the containers from the repository root:

```bash
docker build -f src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile -t dotnet-webapi:local src/dotnet-webapi/Api
docker build -f src/react-spa/deploy/vm-docker/Dockerfile -t react-spa:local src/react-spa
```

## Verification and Operations

After deployment:

```bash
cd /opt/deploy/dotnet-webapi
docker compose ps
docker compose logs --tail=100 api

cd /opt/deploy/react-spa
docker compose ps
docker compose logs --tail=100 web
curl -fsS http://localhost/
```
