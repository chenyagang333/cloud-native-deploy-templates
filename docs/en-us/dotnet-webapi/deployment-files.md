# .NET WebAPI Deployment Files

Follow one request and one release before learning the syntax:

```text
Release:
.NET source -> Dockerfile -> API image -> GitHub Actions -> Docker Hub
Docker Hub -> deploy.sh -> VM -> docker-compose.yml -> API container + Nginx proxy

Request:
Browser -> VM port 30000 -> Nginx proxy -> container port 8080 -> API container
```

Learn the files in release order:

1. `Dockerfile` compiles and publishes the API into an image.
2. `docker-compose.yml` starts the API and its Nginx proxy.
3. `nginx.conf` forwards public requests to the private API port.
4. `.env.example` explains the runtime inputs.
5. `deploy.sh` pulls an exact image and replaces both containers.
6. GitHub Actions coordinates the entire release.

The build context is `src/dotnet-webapi/Api`; the deployable directory is `src/dotnet-webapi/Api/deploy/vm-docker/`.

## 1. Dockerfile: build the API image

**Problem solved:** the production VM should receive a small runtime image, not an SDK toolchain and source tree.

```dockerfile
# See https://aka.ms/customizecontainer to learn how to customize your debug container and how Visual Studio uses this Dockerfile to build your images for faster debugging.

# This stage is used when running from VS in fast mode (Default for Debug configuration)
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS base
USER $APP_UID
WORKDIR /app
EXPOSE 8080

# This stage is used to build the service project
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
ARG BUILD_CONFIGURATION=Release
WORKDIR /src
COPY ["Api.csproj", "./"]
RUN dotnet restore "./Api.csproj"
COPY . .
RUN dotnet build "./Api.csproj" -c $BUILD_CONFIGURATION -o /app/build

# This stage is used to publish the service project to be copied to the final stage
FROM build AS publish
ARG BUILD_CONFIGURATION=Release
RUN dotnet publish "./Api.csproj" -c $BUILD_CONFIGURATION -o /app/publish /p:UseAppHost=false

# This stage is used in production or when running from VS in regular mode (Default when not using the Debug configuration)
FROM base AS final
WORKDIR /app
COPY --from=publish /app/publish .
ENTRYPOINT ["dotnet", "Api.dll"]
```

### Prepare the runtime image

- `FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS base` selects the smaller ASP.NET runtime image.
- `USER $APP_UID` runs the process as the configured non-root application user.
- `WORKDIR /app` sets the runtime working directory.
- `EXPOSE 8080` documents the internal API port. The API port is not published directly to the VM.

### Restore and compile

- `FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build` adds the .NET compiler and SDK only to the build stage.
- `ARG BUILD_CONFIGURATION=Release` makes the build configuration overridable while defaulting to Release.
- `COPY ["Api.csproj", "./"]` copies only the project definition first, so NuGet restore can be cached.
- `RUN dotnet restore "./Api.csproj"` downloads NuGet dependencies.
- `COPY . .` then copies the source tree from the build context.
- `RUN dotnet build "./Api.csproj" -c $BUILD_CONFIGURATION -o /app/build` compiles the concrete `Api.csproj`.

### Publish and keep only the result

- `FROM build AS publish` reuses the SDK stage for publishing.
- `RUN dotnet publish "./Api.csproj" -c $BUILD_CONFIGURATION -o /app/publish /p:UseAppHost=false` creates deployable framework-dependent files.
- `/p:UseAppHost=false` avoids a platform-specific launcher because `dotnet Api.dll` starts the app.
- `FROM base AS final` returns to the runtime-only image.
- `COPY --from=publish /app/publish .` copies only published output.
- `ENTRYPOINT ["dotnet", "Api.dll"]` starts the ASP.NET assembly.

## 2. docker-compose.yml: define the two containers

**Problem solved:** the VM must start the API and Nginx together while exposing only the proxy to the host network.

```yaml
name: cloud-native-deploy-templates-dotnet-webapi

services:
  api:
    image: ${IMAGE}
    container_name: cloud-native-deploy-templates-dotnet-webapi
    restart: unless-stopped
    networks:
      - api

  proxy:
    image: nginx:1.30.9-alpine
    container_name: cloud-native-deploy-templates-dotnet-webapi-proxy
    ports:
      - "${DOTNET_WEBAPI_HTTP_PORT:-30000}:80"
    volumes:
      - ./nginx.conf:/etc/nginx/conf.d/default.conf:ro
    depends_on:
      - api
    restart: unless-stopped
    networks:
      - api

networks:
  api:
    name: cloud-native-deploy-templates-dotnet-webapi-network
```

### API service

- Top-level `name` isolates the Compose project and prevents cross-template orphan cleanup.
- `api.image` selects the exact Docker Hub image from `.env`.
- `container_name` gives the API a stable VM-visible name.
- No `ports` field means port `8080` stays private inside the Compose network.

### Proxy service and network

- `proxy.image` uses a pinned Nginx image.
- `${DOTNET_WEBAPI_HTTP_PORT:-30000}:80` publishes the VM's `30000` to the proxy's `80`.
- The `./nginx.conf` mount is read-only, so the container cannot modify its configuration.
- `depends_on` starts the API before the proxy, but it is not an HTTP readiness health check.
- Both services join the same `api` network.
- A fixed network name supports predictable operations and troubleshooting.

**Connection to the next file:** Nginx reaches the private API through this shared network using `nginx.conf`.

## 3. nginx.conf: forward public requests

**Problem solved:** users should connect to one VM port while the API remains private on port `8080`.

```nginx
upstream dotnet_webapi {
    server cloud-native-deploy-templates-dotnet-webapi:8080;
}

server {
    listen 80;
    server_name _;

    location /health {
        proxy_pass http://dotnet_webapi;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location / {
        proxy_pass http://dotnet_webapi;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### Find the API container

- `upstream dotnet_webapi` creates a named backend group.
- `server cloud-native-deploy-templates-dotnet-webapi:8080` resolves the API through Docker's internal DNS.

### Accept and forward HTTP traffic

- `listen 80` receives the host port mapping from Compose.
- `location /health` sends health requests to the API upstream.
- `location /` forwards all remaining application routes.
- `Host` preserves the requested host.
- `X-Forwarded-For` preserves the client address chain.
- `X-Forwarded-Proto` tells the API whether the original request used HTTP or HTTPS.

## 4. .env.example: learn the inputs

```dotenv
IMAGE=your-dockerhub-username/cloud-native-deploy-templates-dotnet-webapi:main
DOTNET_WEBAPI_HTTP_PORT=30000
```

Each value has one purpose:

- `IMAGE`: the full API image reference to deploy (including owner and branch or SemVer tag).
- `DOTNET_WEBAPI_HTTP_PORT`: the public VM port, fixed at `30000` for this template.

The workflow supplies real values; this file is a safe documentation template.

## 5. deploy.sh: replace both containers safely

**Problem solved:** the VM must create the real `.env`, pull one exact public API image without credentials, and migrate old fixed-name containers without touching another template.

```bash
#!/usr/bin/env bash
set -euo pipefail

IMAGE="${IMAGE:?IMAGE is required}"
DOTNET_WEBAPI_HTTP_PORT="${DOTNET_WEBAPI_HTTP_PORT:-30000}"

cat > .env <<EOF
IMAGE=${IMAGE}
DOTNET_WEBAPI_HTTP_PORT=${DOTNET_WEBAPI_HTTP_PORT}
EOF

docker rm -f cloud-native-deploy-templates-dotnet-webapi-proxy cloud-native-deploy-templates-dotnet-webapi >/dev/null 2>&1 || true
docker compose pull
docker compose up -d --remove-orphans --force-recreate
docker image prune -f
```

### Validate inputs

- `#!/usr/bin/env bash` selects Bash.
- `set -euo pipefail` enables strict mode. Each flag means:

| Flag | Meaning |
| --- | --- |
| `-e` | Stop the script immediately if any command exits with a non-zero status (failure) |
| `-u` | Treat unset variables as an error and exit immediately, preventing typos from becoming empty values |
| `-o pipefail` | Make a pipeline (such as `a \| b`) fail if any command inside it fails |

- `${NAME:?message}` rejects a missing image reference.
- `${DOTNET_WEBAPI_HTTP_PORT:-30000}` supplies the template default.
- Because the Docker Hub repositories are **Public**, no `docker login` or Docker Hub credentials are required on the VM.

### Prepare runtime values

- `cat > .env <<EOF` writes the values interpolated by Compose.
- The generated `.env` is runtime state; `.env.example` remains committed documentation.

### Replace the services

- `docker rm -f cloud-native-deploy-templates-dotnet-webapi-proxy cloud-native-deploy-templates-dotnet-webapi >/dev/null 2>&1 || true` removes only this template's fixed-name containers:

| Flag / Syntax | Meaning |
| --- | --- |
| `rm` | Removes the specified containers |
| `-f` | Force removal, stopping a running container before deleting it |
| `>/dev/null` | Discards normal output (stdout) to keep logs clean |
| `2>&1` | Redirects error output (stderr) to the same destination (`/dev/null`) |
| `\|\| true` | Always succeeds even if the container does not exist yet (for example, on the first deployment) |

- This cleanup is required for migration from an older Compose project label because `--force-recreate` cannot create a new container while the old one owns the same fixed name.
- `docker compose pull` downloads the exact `${IMAGE}` image.
- `docker compose up -d --remove-orphans --force-recreate` creates and starts the services:

| Flag | Meaning |
| --- | --- |
| `up` | Creates and starts the services (containers, networks, volumes, etc.) defined in `docker-compose.yml` |
| `-d` | **Detached mode**: runs in the background without holding the current terminal |
| `--remove-orphans` | Deletes **orphan containers** created by an older Compose configuration whose services are no longer in the file |
| `--force-recreate` | **Forces container recreation** even if configuration and image appear unchanged (instead of reusing the existing container) |

- `docker image prune -f` cleans up dangling images:

| Flag | Meaning |
| --- | --- |
| `image prune` | Deletes unused, untagged (`<none>`) dangling images |
| `-f` | Runs without prompting for interactive confirmation (safe for automated scripts) |

## 6. GitHub Actions workflow: connect everything

**Problem solved:** the same build, publication, file copy, and deployment sequence should run on every eligible change.

`.github/workflows/dotnet-webapi-vm-docker.yml` has `test-and-build` and `deploy` jobs. It restores and builds `Api.csproj`, clears only the current branch tag before publishing a branch or SemVer image, prepares the VM, copies only the deployment unit with `strip_components: 5`, and runs `deploy.sh`.

Continue with the [Pipeline Guide](./pipeline) for the complete workflow source and a top-to-bottom execution explanation.
