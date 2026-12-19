# React SPA VM/Docker Template

This template deploys a standalone React SPA to a Linux VM with Docker and Nginx.

## Project files

The template is organized into four main layers:

1. **Application source**: `src/react-spa/`, including React, Vite, pnpm, and build configuration.
2. **Docker build context**: `src/react-spa/`, not `deploy/vm-docker/`.
3. **Deployment assets**: `src/react-spa/deploy/vm-docker/`, including Compose, Nginx, environment examples, and the deployment script.
4. **Automation entry point**: `.github/workflows/react-spa-vm-docker.yml`, which installs, checks, builds, publishes, and deploys the application.

This is a standalone template without a backend service or shared front-end/backend network.

## What this template does

The template provides a fixed structure for React build artifacts, Docker images, GHCR, VM deployment, Nginx, and GitHub Actions:

- Application source stays in `src/react-spa/`.
- Deployment resources stay beside the application project.
- GitHub Actions runs lint, build, image publishing, and deployment.
- The VM runs Docker Compose without duplicating source code.
- Nginx serves static files and SPA route fallback.

## Project structure

```text
src/react-spa/
├── package.json
├── pnpm-lock.yaml
├── vite.config.ts
├── index.html
├── src/
├── Dockerfile
├── .dockerignore
└── deploy/
    └── vm-docker/
        ├── docker-compose.yml
        ├── nginx.conf
        ├── deploy.sh
        └── .env.example
```

Key files:

- `package.json` and `pnpm-lock.yaml`: dependencies and pnpm tooling.
- `src/`: React source code.
- `Dockerfile`: build static assets and copy them into Nginx.
- `docker-compose.yml`: start the React container and publish the host port.
- `nginx.conf`: serve static assets and SPA fallback routes.
- `deploy.sh`: log in to GHCR, pull the commit-SHA image, and recreate the container.
- `.env.example`: runtime Compose values.

## Runtime architecture

```text
Browser / HTTP client
        |
        | 30001
        v
React SPA Nginx container
        |
        | static files
        v
/usr/share/nginx/html
```

**Host port:** `30001`

**Container:** `cloud-native-deploy-templates-react-spa`

## Deployable Files

- `Dockerfile`
- `docker-compose.yml`
- `nginx.conf`
- `.env.example`
- `deploy.sh`
- GitHub Actions workflow

## Local Validation

```bash
cd src/react-spa
pnpm install --frozen-lockfile
pnpm run lint
pnpm run build
```

## Deployment Verification

```bash
curl -I http://127.0.0.1:30001/
```

- [Configuration Guide](./configuration)
