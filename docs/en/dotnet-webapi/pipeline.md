# .NET WebAPI Pipeline Guide

This guide answers: **who runs which file, at what time, and with what input?**

Read [Overview](./), [Deployment Files](./deployment-files), this guide, and [Configuration](./configuration) in that order.

## One release at a glance

```text
Push or manual run
  -> restore and build API
  -> build API image
  -> publish commit-SHA tag to GHCR
  -> SSH prepare VM
  -> SCP deployment files
  -> run deploy.sh
  -> Compose starts API and Nginx

Browser -> VM port 30000 -> Nginx proxy -> API container port 8080
```

| Stage | Runs on | Input | Output |
|---|---|---|---|
| Validate | GitHub runner | `Api.csproj` | successful Release build |
| Publish | GitHub runner | API Docker build context | commit-SHA image in GHCR |
| Prepare VM | GitHub runner via SSH | VM path variable | deployment directory |
| Sync | GitHub runner via SCP | Compose, Nginx, environment, script | runtime files on the VM |
| Deploy | VM shell | GHCR values, tag, host port | API and Nginx containers |

## Complete workflow

```yaml
name: Deploy .NET WebAPI to VM with Docker

on:
  pull_request:
    paths:
      - "src/dotnet-webapi/**"
  push:
    branches: [main]
    paths:
      - "src/dotnet-webapi/**"
  workflow_dispatch:

permissions:
  contents: read
  packages: write

env:
  GHCR_REGISTRY: ghcr.io

jobs:
  test-and-build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - name: Set lowercase GHCR owner
        run: echo "GHCR_OWNER=$(echo '${{ github.repository_owner }}' | tr '[:upper:]' '[:lower:]')" >> "$GITHUB_ENV"
      - uses: actions/setup-dotnet@v6
        with:
          dotnet-version: "10.0.x"
      - run: dotnet restore src/dotnet-webapi/Api/Api.csproj
      - run: dotnet build src/dotnet-webapi/Api/Api.csproj --configuration Release --no-restore
      - uses: docker/setup-buildx-action@v4.4.1
      - name: Login to GHCR
        if: github.event_name != 'pull_request'
        uses: docker/login-action@v4.2.0
        with:
          registry: ${{ env.GHCR_REGISTRY }}
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - name: Generate image metadata
        id: meta
        uses: docker/metadata-action@v6.2.0
        with:
          images: ${{ env.GHCR_REGISTRY }}/${{ env.GHCR_OWNER }}/dotnet-webapi
          tags: |
            type=sha,format=long,prefix=
            type=sha,format=short,prefix=sha-
            type=raw,value=latest,enable={{is_default_branch}}
      - name: Build and push
        uses: docker/build-push-action@v7.4.0
        with:
          context: ./src/dotnet-webapi/Api
          file: ./src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile
          push: ${{ github.event_name != 'pull_request' }}
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha
          cache-to: type=gha,mode=max

  deploy:
    needs: test-and-build
    if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - name: Prepare API deployment directory
        uses: appleboy/ssh-action@v1.2.5
        env:
          DOTNET_WEBAPI_DEPLOY_DIR: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          envs: DOTNET_WEBAPI_DEPLOY_DIR
          script: |
            set -euo pipefail
            sudo install -d -m 0755 -o "$USER" -g "$USER" "${DOTNET_WEBAPI_DEPLOY_DIR}"
      - name: Sync API deployment unit
        uses: appleboy/scp-action@v1
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          source: src/dotnet-webapi/Api/deploy/vm-docker/docker-compose.yml,src/dotnet-webapi/Api/deploy/vm-docker/nginx.conf,src/dotnet-webapi/Api/deploy/vm-docker/.env.example,src/dotnet-webapi/Api/deploy/vm-docker/deploy.sh
          target: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
          strip_components: 5
      - name: Deploy API
        uses: appleboy/ssh-action@v1.2.5
        env:
          GHCR_OWNER: ${{ github.repository_owner }}
          GHCR_USERNAME: ${{ secrets.GHCR_USERNAME }}
          GHCR_TOKEN: ${{ secrets.GHCR_TOKEN }}
          TAG: ${{ github.sha }}
          DOTNET_WEBAPI_HTTP_PORT: ${{ vars.DOTNET_WEBAPI_HTTP_PORT || '30000' }}
          DOTNET_WEBAPI_DEPLOY_DIR: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          envs: GHCR_OWNER,GHCR_USERNAME,GHCR_TOKEN,TAG,DOTNET_WEBAPI_HTTP_PORT,DOTNET_WEBAPI_DEPLOY_DIR
          script: |
            set -euo pipefail
            GHCR_OWNER="$(echo "${GHCR_OWNER}" | tr '[:upper:]' '[:lower:]')"
            cd "${DOTNET_WEBAPI_DEPLOY_DIR}"
            chmod +x deploy.sh
            export GHCR_OWNER GHCR_USERNAME GHCR_TOKEN TAG DOTNET_WEBAPI_HTTP_PORT
            ./deploy.sh
```

## GitHub Actions syntax primer

The workflow is YAML. Indentation creates hierarchy, `key: value` defines a setting, and `-` starts an item in a list.

| Syntax | Meaning |
|---|---|
| `name:` | Workflow label shown in GitHub Actions |
| `on:` | Events that start the workflow |
| `jobs:` | Collection of independently defined jobs |
| `runs-on:` | Machine type for a job |
| `steps:` | Ordered list of actions and shell commands |
| `uses:` | Calls a published Action |
| `run:` | Executes a shell command on the runner |
| `with:` | Inputs passed to the Action named by `uses` |
| `env:` | Environment variables for a workflow, job, or step |
| `secrets.*` | Encrypted repository or environment values |
| `vars.*` | Plain repository or environment configuration values |
| `github.*` | Current event, commit, actor, and repository context |
| `if:` | Runs an item only when the condition is true |
| `needs:` | Waits for another job to succeed |
| `id:` | Names a step so later steps can read its outputs |

Double braces are GitHub expressions evaluated before execution. For example, `github.sha` becomes the current commit SHA and `secrets.VM_HOST` becomes the saved VM address. They are not Bash variables.

The `|` in `script: |` is YAML's multiline-string marker. All indented lines are passed to the SSH Action as one shell script.

## 1. Workflow name and triggers

```yaml
name: Deploy .NET WebAPI to VM with Docker
```

`name` controls only the label displayed in GitHub Actions.

```yaml
on:
  pull_request:
    paths:
      - "src/dotnet-webapi/**"
  push:
    branches: [main]
    paths:
      - "src/dotnet-webapi/**"
  workflow_dispatch:
```

- `pull_request` reacts to pull-request events.
- `paths` prevents unrelated changes from running this workflow.
- `push.branches: [main]` permits automatic release only from `main`.
- The push event has the same path filter.
- `workflow_dispatch` adds a manual **Run workflow** action.

Pull requests run validation and image build, while publication and VM deployment are controlled by later conditions.

## 2. Permissions and shared environment

```yaml
permissions:
  contents: read
  packages: write
```

`contents: read` lets `actions/checkout` read the repository. `packages: write` permits image publication to GitHub Container Registry (GHCR).

```yaml
env:
  GHCR_REGISTRY: ghcr.io
```

Top-level `env` is available to the whole workflow. Login and image metadata reuse `env.GHCR_REGISTRY` instead of duplicating `ghcr.io`.

## 3. The `test-and-build` job

```yaml
jobs:
  test-and-build:
    runs-on: ubuntu-latest
    steps:
```

- `jobs` contains every job in the workflow.
- `test-and-build` is a job ID. The deployment job later refers to it with `needs`.
- `runs-on` selects a GitHub-hosted Ubuntu runner.
- `steps` run sequentially from top to bottom.

### 3.1 Checkout

```yaml
- uses: actions/checkout@v7
```

`uses` calls a published Action. Checkout downloads the selected repository commit to the runner. `@v7` pins the Action major version.

### 3.2 Normalize the GHCR owner

```yaml
- name: Set lowercase GHCR owner
  run: echo "GHCR_OWNER=$(echo '${{ github.repository_owner }}' | tr '[:upper:]' '[:lower:]')" >> "$GITHUB_ENV"
```

- `name` supplies a readable log title.
- `run` executes Bash.
- GitHub expands the repository owner.
- `tr` converts it to lowercase because GHCR image repository names must be lowercase.
- Appending `GHCR_OWNER=...` to `$GITHUB_ENV` makes it available to later steps in the same job.

### 3.3 Install .NET

```yaml
- uses: actions/setup-dotnet@v6
  with:
    dotnet-version: "10.0.x"
```

`with` configures the Action. The selected SDK is .NET 10, allowing the latest patch in that release line.

### 3.4 Restore and build

```yaml
- run: dotnet restore src/dotnet-webapi/Api/Api.csproj
- run: dotnet build src/dotnet-webapi/Api/Api.csproj --configuration Release --no-restore
```

Restore downloads NuGet dependencies for the concrete project. Build compiles it in Release mode. `--no-restore` avoids repeating the previous step and ensures dependency restoration remains explicit.

### 3.5 Prepare Buildx

```yaml
- uses: docker/setup-buildx-action@v4.4.1
```

This configures a BuildKit-capable builder for the later image build.

### 3.6 Log in to GHCR outside pull requests

```yaml
- name: Login to GHCR
  if: github.event_name != 'pull_request'
  uses: docker/login-action@v4.2.0
  with:
    registry: ${{ env.GHCR_REGISTRY }}
    username: ${{ github.actor }}
    password: ${{ secrets.GITHUB_TOKEN }}
```

- `if` skips login for pull requests.
- `registry` reads `ghcr.io` from the workflow environment.
- `username` is the event actor.
- `password` uses GitHub's temporary token, not a token committed to the repository.

### 3.7 Generate image metadata

```yaml
- name: Generate image metadata
  id: meta
  uses: docker/metadata-action@v6.2.0
```

`id: meta` lets later steps reference `steps.meta.outputs.tags` and `steps.meta.outputs.labels`.

```yaml
tags: |
  type=sha,format=long,prefix=
  type=sha,format=short,prefix=sha-
  type=raw,value=latest,enable={{is_default_branch}}
```

The long SHA is the immutable release identity. The short `sha-` tag is readable for operators. `latest` is generated only on the default branch.

### 3.8 Build and publish the image

```yaml
- name: Build and push
  uses: docker/build-push-action@v7.4.0
  with:
    context: ./src/dotnet-webapi/Api
    file: ./src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile
    push: ${{ github.event_name != 'pull_request' }}
    tags: ${{ steps.meta.outputs.tags }}
    labels: ${{ steps.meta.outputs.labels }}
    cache-from: type=gha
    cache-to: type=gha,mode=max
```

- `context` defines what Docker may copy into the build.
- `file` selects the template's Dockerfile.
- `push` is false for pull requests and true for eligible publication events.
- `tags` and `labels` come from the metadata step.
- GitHub Actions cache is reused through `cache-from` and `cache-to`.

## 4. The `deploy` job

```yaml
deploy:
  needs: test-and-build
  if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
  runs-on: ubuntu-latest
```

`needs` blocks deployment until `test-and-build` succeeds. The condition permits only a push or manual run, and `||` means logical OR.

### 4.1 Prepare the VM directory

The first SSH step reads `DOTNET_WEBAPI_DEPLOY_DIR` from repository Variables and passes it through `envs`. Its remote `script: |` runs:

```bash
set -euo pipefail
sudo install -d -m 0755 -o "$USER" -g "$USER" "${DOTNET_WEBAPI_DEPLOY_DIR}"
```

`install -d` creates the directory, `0755` sets permissions, and the SSH user becomes owner.

### 4.2 Copy only the deployment unit

```yaml
source: src/dotnet-webapi/Api/deploy/vm-docker/docker-compose.yml,src/dotnet-webapi/Api/deploy/vm-docker/nginx.conf,src/dotnet-webapi/Api/deploy/vm-docker/.env.example,src/dotnet-webapi/Api/deploy/vm-docker/deploy.sh
target: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
strip_components: 5
```

`source` is a comma-separated list of the four runtime files. `strip_components: 5` removes the repository path prefix so the files land directly in the VM target directory.

### 4.3 Supply deployment values

```yaml
env:
  GHCR_OWNER: ${{ github.repository_owner }}
  GHCR_USERNAME: ${{ secrets.GHCR_USERNAME }}
  GHCR_TOKEN: ${{ secrets.GHCR_TOKEN }}
  TAG: ${{ github.sha }}
  DOTNET_WEBAPI_HTTP_PORT: ${{ vars.DOTNET_WEBAPI_HTTP_PORT || '30000' }}
  DOTNET_WEBAPI_DEPLOY_DIR: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
```

Credentials come from encrypted Secrets, the commit tag comes from `github.sha`, and ordinary configuration comes from Variables. `|| '30000'` supplies the template default when no port variable exists.

### 4.4 Run the deployment script

```bash
set -euo pipefail
GHCR_OWNER="$(echo "${GHCR_OWNER}" | tr '[:upper:]' '[:lower:]')"
cd "${DOTNET_WEBAPI_DEPLOY_DIR}"
chmod +x deploy.sh
export GHCR_OWNER GHCR_USERNAME GHCR_TOKEN TAG DOTNET_WEBAPI_HTTP_PORT
./deploy.sh
```

`envs` selects which values enter the remote shell. The script normalizes the owner, enters the VM directory, grants execute permission, exports values to the child process, and runs `deploy.sh`.

## Complete deploy script

```bash
#!/usr/bin/env bash
set -euo pipefail

GHCR_OWNER="${GHCR_OWNER:?GHCR_OWNER is required}"
GHCR_USERNAME="${GHCR_USERNAME:?GHCR_USERNAME is required}"
GHCR_TOKEN="${GHCR_TOKEN:?GHCR_TOKEN is required}"
TAG="${TAG:?TAG is required}"
DOTNET_WEBAPI_HTTP_PORT="${DOTNET_WEBAPI_HTTP_PORT:-30000}"

printf '%s' "${GHCR_TOKEN}" | docker login ghcr.io -u "${GHCR_USERNAME}" --password-stdin

cat > .env <<EOF
GHCR_OWNER=${GHCR_OWNER}
TAG=${TAG}
DOTNET_WEBAPI_HTTP_PORT=${DOTNET_WEBAPI_HTTP_PORT}
EOF

docker rm -f cloud-native-deploy-templates-dotnet-webapi-proxy cloud-native-deploy-templates-dotnet-webapi >/dev/null 2>&1 || true
docker compose pull
docker compose up -d --remove-orphans --force-recreate
docker image prune -f
```

Read the script in this order:

1. Validate the environment with `set -euo pipefail` and required-variable expressions.
2. Authenticate to GHCR through stdin.
3. Write the runtime `.env` consumed by Compose.
4. `docker rm -f cloud-native-deploy-templates-dotnet-webapi-proxy cloud-native-deploy-templates-dotnet-webapi >/dev/null 2>&1 || true` removes only this template's stale fixed-name proxy and API containers.
5. Pull the exact tag, recreate the isolated Compose project, and prune dangling images.

Compose uses `name: cloud-native-deploy-templates-dotnet-webapi`; fixed container names and the network name support VM operations but do not replace project isolation.
