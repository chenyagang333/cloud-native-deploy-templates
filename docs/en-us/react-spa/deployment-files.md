# React SPA Deployment Files

Follow one release from source code to a browser request before learning the syntax:

```text
Release:
React source -> Dockerfile -> container image -> GitHub Actions -> Docker Hub
Docker Hub -> deploy.sh -> VM -> docker-compose.yml -> Nginx container

Request:
Browser -> VM host port 30001 -> Nginx container -> static files
                                      |
                                      +-> nginx.conf
```

Learn the files in the same order as the release:

1. `Dockerfile` turns source code into an image.
2. `docker-compose.yml` describes how the VM runs that image.
3. `nginx.conf` defines how Nginx serves files inside the container.
4. `.env.example` explains the values Compose receives.
5. `deploy.sh` logs in, pulls the image, and replaces the container.
6. GitHub Actions coordinates the steps automatically.

The build context is `src/react-spa`; the deployable directory is `src/react-spa/deploy/vm-docker/`. These are intentionally different.

## 1. Dockerfile: build the image

**Problem solved:** a VM cannot run the React source directly. The Dockerfile creates a portable image containing Node-built static files and Nginx.

```dockerfile
# syntax=docker/dockerfile:1
FROM node:26.15.0-alpine3.24 AS build
WORKDIR /app

RUN npm install --global pnpm@12.30.1

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . ./

RUN pnpm run build

FROM nginx:1.30.9-alpine AS runtime
COPY --from=build /app/dist /usr/share/nginx/html
COPY deploy/vm-docker/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
```

### Build environment

- `# syntax=docker/dockerfile:1` selects the BuildKit Dockerfile parser.
- `FROM node:26.15.0-alpine3.24 AS build` starts a temporary build stage with pinned Node and Alpine versions.
- `WORKDIR /app` means all relative paths in this stage are resolved under `/app`.
- `RUN npm install --global pnpm@12.30.1` installs the same pnpm version used by CI.

### Install dependencies before copying application files

- `COPY package.json pnpm-lock.yaml ./` copies only dependency manifests first. A source edit does not invalidate the dependency cache unnecessarily.
- `RUN pnpm install --frozen-lockfile` requires the lockfile to remain authoritative.
- `COPY . ./` copies the React source after dependencies are installed.
- `RUN pnpm run build` produces the browser-ready `dist/` directory.

### Keep only runtime files

- `FROM nginx:1.30.9-alpine AS runtime` starts a smaller second stage; Node and build dependencies do not enter the final image.
- `COPY --from=build /app/dist /usr/share/nginx/html` moves only static output across stages.
- `COPY deploy/vm-docker/nginx.conf /etc/nginx/conf.d/default.conf` installs this template's Nginx configuration. The path is relative to the build context, not this file's directory.
- `EXPOSE 80` documents the Nginx port; Compose performs the actual host mapping.

## 2. docker-compose.yml: define the running container

**Problem solved:** the VM needs a repeatable description of the image, name, port, restart policy, and writable temporary directories.

```yaml
name: cloud-native-deploy-templates-react-spa

services:
  web:
    image: ${IMAGE}
    container_name: cloud-native-deploy-templates-react-spa
    ports:
      - "${REACT_SPA_HTTP_PORT:-30001}:80"
    restart: unless-stopped
    read_only: true
    tmpfs:
      - /var/cache/nginx
      - /var/run
```

### Which project and image?

- `name` fixes the Compose project identity. `--remove-orphans` can therefore remove only this project's orphan containers.
- `services.web` creates one service named `web`.
- `image` reads the full image reference `${IMAGE}` from `.env` and pulls it from Docker Hub.
- `container_name` gives the Docker container a stable operational name. It does not replace the Compose project name.

### How is it exposed and restarted?

- `${REACT_SPA_HTTP_PORT:-30001}:80` publishes VM port `30001` by default to Nginx's container port `80`.
- `restart: unless-stopped` restarts the service after failures or a VM reboot.
- `read_only` protects the root filesystem.
- The two `tmpfs` entries give Nginx only the temporary writable directories it needs.

**Connection to the next file:** Compose starts the Nginx image, but `nginx.conf` decides how that server responds.

## 3. nginx.conf: serve the SPA

**Problem solved:** Nginx must serve hashed assets efficiently and return `index.html` when a browser requests a client-side route.

```nginx
server {
    listen 80;
    server_name _;

    client_max_body_size 32m;

    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml application/xml+rss text/javascript;
    gzip_min_length 1024;

    location /assets/ {
        root /usr/share/nginx/html;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    location / {
        root /usr/share/nginx/html;
        index index.html;
        try_files $uri $uri/ /index.html;
    }
}
```

### Accept and optimize requests

- `listen 80` accepts the port exposed by Compose.
- `server_name _` is a catch-all host rule for this single-purpose server.
- `client_max_body_size 32m` limits request bodies.
- `gzip on` and `gzip_types` compress the listed response types.
- `gzip_min_length 1024` avoids compressing small responses where the overhead is unnecessary.

### Serve assets and application routes

- `location /assets/` points Vite output to `/usr/share/nginx/html`.
- `expires 1y` and `Cache-Control "public, immutable"` cache hashed filenames for a long time.
- `location /` searches the requested file first and then its directory.
- `try_files $uri $uri/ /index.html` enables client-side routing by returning the SPA entry page for unknown paths.

## 4. .env.example: learn the inputs

**Problem solved:** Compose and `deploy.sh` need runtime values, but secrets must not be committed.

```dotenv
IMAGE=your-dockerhub-username/cloud-native-deploy-templates-react-spa:main
REACT_SPA_HTTP_PORT=30001
```

Each line corresponds to one input:

- `IMAGE`: the full Docker Hub image reference to deploy (including username and branch or SemVer tag).
- `REACT_SPA_HTTP_PORT`: the VM host port, fixed at `30001` by the template.

The workflow supplies real values at runtime; `.env.example` is a safe documentation template.

## 5. deploy.sh: update the VM

**Problem solved:** the VM must create its actual `.env`, pull one exact public image without credentials, and replace the running container safely.

```bash
#!/usr/bin/env bash
set -euo pipefail

IMAGE="${IMAGE:?IMAGE is required}"
REACT_SPA_HTTP_PORT="${REACT_SPA_HTTP_PORT:-30001}"

cat > .env <<EOF
IMAGE=${IMAGE}
REACT_SPA_HTTP_PORT=${REACT_SPA_HTTP_PORT}
EOF

docker rm -f cloud-native-deploy-templates-react-spa >/dev/null 2>&1 || true
docker compose pull
docker compose up -d --remove-orphans --force-recreate
docker image prune -f
```

### Stop on invalid deployment

- `#!/usr/bin/env bash` selects Bash.
- `set -euo pipefail` enables strict mode. Each flag means:

| Flag | Meaning |
| --- | --- |
| `-e` | Stop the script immediately if any command exits with a non-zero status (failure) |
| `-u` | Treat unset variables as an error and exit immediately, preventing typos from becoming empty values |
| `-o pipefail` | Make a pipeline (such as `a \| b`) fail if any command inside it fails |

- `${NAME:?message}` rejects a missing image reference.
- `${REACT_SPA_HTTP_PORT:-30001}` is an explicit safe default.
- Because the Docker Hub repositories are **Public**, no `docker login` or Docker Hub credentials are required on the VM.

### Create runtime configuration

- `cat > .env <<EOF` writes the values used by Compose; this generated file is not the example file.

### Replace the application

- `docker rm -f cloud-native-deploy-templates-react-spa >/dev/null 2>&1 || true` removes only this template's stale fixed-name container:

| Flag / Syntax | Meaning |
| --- | --- |
| `rm` | Removes the specified container |
| `-f` | Force removal, stopping a running container before deleting it |
| `>/dev/null` | Discards normal output (stdout) to keep logs clean |
| `2>&1` | Redirects error output (stderr) to the same destination (`/dev/null`) |
| `\|\| true` | Always succeeds even if the container does not exist yet (for example, on the first deployment) |

- Why is this before Compose? `--force-recreate` cannot reuse a fixed name while a stale container from an older project label still owns it.
- `docker compose pull` downloads the exact `${IMAGE}` image.
- `docker compose up -d --remove-orphans --force-recreate` creates and starts the service:

| Flag | Meaning |
| --- | --- |
| `up` | Creates and starts the services (containers, networks, volumes, etc.) defined in `docker-compose.yml` |
| `-d` | **Detached mode**: runs in the background without holding the current terminal |
| `--remove-orphans` | Deletes **orphan containers** created by an older Compose configuration whose services are no longer in the file |
| `--force-recreate` | **Forces container recreation** even if configuration and image appear unchanged (instead of reusing the existing container) |

- `docker image prune -f` cleans dangling images after the new container starts:

| Flag | Meaning |
| --- | --- |
| `image prune` | Deletes unused, untagged (`<none>`) dangling images |
| `-f` | Runs without prompting for interactive confirmation (safe for automated scripts) |

## 6. GitHub Actions workflow: connect everything

**Problem solved:** a developer should not manually perform lint, build, image publication, VM copy, and deployment on every commit.

The workflow in `.github/workflows/react-spa-vm-docker.yml` has two jobs:

1. `test-and-build` checks the source and builds the image. Pull requests stop after validation; pushes may publish.
2. `deploy` prepares the VM, copies only the deployment unit with `strip_components: 4`, exports runtime values, and calls `deploy.sh`.

Pull requests validate the source but do not publish or deploy. Pushes to `main`, `v*` tag pushes, and manual dispatch run both jobs. The `IMAGE` passed to the VM is the full image reference containing the current branch name or the SemVer without the `v` prefix.

Continue with the [Pipeline Guide](./pipeline) for the complete workflow source and its top-to-bottom execution explanation.
