# .NET WebAPI Pipeline Guide

This guide answers: **who runs which file, at what time, and with what input?**

Read [Overview](./), [Deployment Files](./deployment-files), this guide, and [Configuration](./configuration) in that order.

## One release at a glance

```text
Push or manual run
  -> restore and build API
  -> build API image
  -> clean only the current branch tag
  -> publish branch or SemVer tag to Docker Hub
  -> SSH prepare VM
  -> SCP deployment files
  -> run deploy.sh
  -> Compose starts API and Nginx

Browser -> VM port 30000 -> Nginx proxy -> API container port 8080
```

| Stage | Runs on | Input | Output |
|---|---|---|---|
| Validate | GitHub runner | `Api.csproj` | successful Release build |
| Publish | GitHub runner | API Docker build context | current branch or SemVer image in Docker Hub |
| Prepare VM | GitHub runner via SSH | VM path variable | deployment directory |
| Sync | GitHub runner via SCP | Compose, Nginx, environment, script | runtime files on the VM |
| Deploy | VM shell | image reference, tag, host port | API and Nginx containers |

## Complete workflow

```yaml
name: Deploy .NET WebAPI to VM with Docker

on:
  pull_request:
    paths:
      - "src/dotnet-webapi/**"
      - ".github/workflows/dotnet-webapi-vm-docker.yml"
  push:
    branches: [main]
    paths:
      - "src/dotnet-webapi/**"
      - ".github/workflows/dotnet-webapi-vm-docker.yml"
  workflow_dispatch:

permissions:
  contents: read

jobs:
  test-and-build:
    runs-on: ubuntu-latest
    concurrency:
      group: dockerhub-${{ github.repository }}-dotnet-webapi
      cancel-in-progress: false
    outputs:
      image: ${{ steps.deployment-image.outputs.value }}
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-dotnet@v6
        with:
          dotnet-version: "10.0.x"
      - run: dotnet restore src/dotnet-webapi/Api/Api.csproj
      - run: dotnet build src/dotnet-webapi/Api/Api.csproj --configuration Release --no-restore
      - uses: docker/setup-buildx-action@v4.4.1
      - name: Login to Docker Hub
        uses: docker/login-action@v4.2.0
        with:
          username: ${{ vars.DOCKERHUB_USERNAME }}
          password: ${{ secrets.DOCKERHUB_TOKEN }}
      - name: Set image tag branch
        id: image-tag
        env:
          RAW_BRANCH: ${{ github.base_ref || github.ref_name }}
        run: echo "value=$(printf '%s' "$RAW_BRANCH" | sed 's/[^A-Za-z0-9._-]/-/g; s/^[^A-Za-z0-9_]/_/' | cut -c1-128)" >> "$GITHUB_OUTPUT"
      - name: Generate image metadata
        id: meta
        uses: docker/metadata-action@v6.2.0
        with:
          images: ${{ vars.DOCKERHUB_USERNAME }}/cloud-native-deploy-templates-dotnet-webapi
          tags: |
            type=raw,value=${{ steps.image-tag.outputs.value }}
      - name: Set deployment image
        id: deployment-image
        env:
          META_TAGS: ${{ steps.meta.outputs.tags }}
        run: |
          IMAGE="$(printf '%s\n' "${META_TAGS}" | head -n 1)"
          echo "value=${IMAGE}" >> "$GITHUB_OUTPUT"
      - name: Delete existing Docker Hub tag
        if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
        env:
          DOCKERHUB_USERNAME: ${{ vars.DOCKERHUB_USERNAME }}
          DOCKERHUB_TOKEN: ${{ secrets.DOCKERHUB_TOKEN }}
          IMAGE_REPO: cloud-native-deploy-templates-dotnet-webapi
          IMAGE_TAG: ${{ steps.image-tag.outputs.value }}
        run: |
          set -euo pipefail
          TOKEN="$(jq -n --arg username "${DOCKERHUB_USERNAME}" --arg password "${DOCKERHUB_TOKEN}" '{username: $username, password: $password}' | curl -sf -X POST -H 'Content-Type: application/json' -d @- 'https://hub.docker.com/v2/users/login/' | jq -r '.token')"
          if [ -z "${TOKEN}" ] || [ "${TOKEN}" = "null" ]; then
            echo "Failed to obtain Docker Hub JWT token."
            exit 1
          fi
          HTTP_STATUS="$(curl -sS -o /dev/null -w '%{http_code}' -X DELETE -H "Authorization: JWT ${TOKEN}" "https://hub.docker.com/v2/namespaces/${DOCKERHUB_USERNAME}/repositories/${IMAGE_REPO}/tags/${IMAGE_TAG}/")"
          case "${HTTP_STATUS}" in
            204)
              echo "Deleted existing tag ${DOCKERHUB_USERNAME}/${IMAGE_REPO}:${IMAGE_TAG}."
              ;;
            404)
              echo "Tag ${DOCKERHUB_USERNAME}/${IMAGE_REPO}:${IMAGE_TAG} does not exist yet; continuing."
              ;;
            *)
              echo "Failed to delete tag ${DOCKERHUB_USERNAME}/${IMAGE_REPO}:${IMAGE_TAG} (HTTP ${HTTP_STATUS})."
              exit 1
              ;;
          esac
      - name: Build and push
        uses: docker/build-push-action@v7.4.0
        with:
          context: ./src/dotnet-webapi/Api
          file: ./src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile
          push: true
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
          IMAGE: ${{ needs.test-and-build.outputs.image }}
          DOTNET_WEBAPI_HTTP_PORT: ${{ vars.DOTNET_WEBAPI_HTTP_PORT || '30000' }}
          DOTNET_WEBAPI_DEPLOY_DIR: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          envs: IMAGE,DOTNET_WEBAPI_HTTP_PORT,DOTNET_WEBAPI_DEPLOY_DIR
          script: |
            set -euo pipefail
            cd "${DOTNET_WEBAPI_DEPLOY_DIR}"
            chmod +x deploy.sh
            export IMAGE DOTNET_WEBAPI_HTTP_PORT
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

Double braces are GitHub expressions evaluated before execution. For example, `github.ref_name` becomes the current branch or tag name and `secrets.VM_HOST` becomes the saved VM address. They are not Bash variables.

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
    tags:
      - "v*"
    paths:
      - "src/dotnet-webapi/**"
  workflow_dispatch:
```

- `pull_request` reacts to pull-request events.
- `paths` prevents unrelated changes from running this workflow. It includes both `src/dotnet-webapi/**` and `.github/workflows/dotnet-webapi-vm-docker.yml`, so application or pipeline changes trigger it.
- `push.branches: [main]` permits branch builds and deployments from `main`.
- `push.tags: ['v*']` permits SemVer release builds when a `v`-prefixed tag is pushed.
- The push event has the same path filter.
- `workflow_dispatch` adds a manual **Run workflow** action.

Pull requests run validation and image build, while publication and VM deployment are controlled by later conditions.

## 2. Permissions and shared environment

```yaml
permissions:
  contents: read
```

`contents: read` lets `actions/checkout` read the repository. Docker Hub authentication uses repository configuration (`vars.DOCKERHUB_USERNAME` and `secrets.DOCKERHUB_TOKEN`), so `packages: write` is not required.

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
- `concurrency.group` gives this application a single Docker Hub build/push queue, so two runs cannot race against the same tags.
- `cancel-in-progress: false` lets the active run finish instead of cancelling it when a new run starts.
- `outputs.image` publishes `steps.deployment-image.outputs.value` to the later `deploy` job.

```yaml
concurrency:
  group: dockerhub-${{ github.repository }}-dotnet-webapi
  cancel-in-progress: false
outputs:
  image: ${{ steps.deployment-image.outputs.value }}
```

- `concurrency:` starts the serialized-run settings.
- `group:` is the unique queue name, combining repository and application names.
- `cancel-in-progress: false` means waiting runs are retained rather than discarded.
- `outputs:` declares values that one job exposes to another job.
- `image:` names the exposed output.
- `steps.deployment-image.outputs.value` reads the full image reference written by the step whose ID is `deployment-image`.

### 3.1 Checkout

```yaml
- uses: actions/checkout@v7
```

`uses` calls a published Action. Checkout downloads the selected repository commit to the runner. `@v7` pins the Action major version.

### 3.2 Install .NET

```yaml
- uses: actions/setup-dotnet@v6
  with:
    dotnet-version: "10.0.x"
```

`with` configures the Action. The selected SDK is .NET 10, allowing the latest patch in that release line.

### 3.3 Restore and build

```yaml
- run: dotnet restore src/dotnet-webapi/Api/Api.csproj
- run: dotnet build src/dotnet-webapi/Api/Api.csproj --configuration Release --no-restore
```

Restore downloads NuGet dependencies for the concrete project. Build compiles it in Release mode. `--no-restore` avoids repeating the previous step and ensures dependency restoration remains explicit.

### 3.4 Prepare Buildx

```yaml
- uses: docker/setup-buildx-action@v4.4.1
```

This configures a BuildKit-capable builder for the later image build.

### 3.5 Log in to Docker Hub

```yaml
- name: Login to Docker Hub
  uses: docker/login-action@v4.2.0
  with:
    username: ${{ vars.DOCKERHUB_USERNAME }}
    password: ${{ secrets.DOCKERHUB_TOKEN }}
```

- `registry` is omitted so `docker/login-action` defaults to Docker Hub (`docker.io`).
- <span v-pre>`username: ${{ vars.DOCKERHUB_USERNAME }}`</span> reads the Docker Hub username from repository **Variables** (not Secrets) so that the full image reference passed through `outputs.image` is not masked or dropped by GitHub Actions.
- <span v-pre>`password: ${{ secrets.DOCKERHUB_TOKEN }}`</span> reads the Docker Hub Personal Access Token from repository **Secrets**.

### 3.8 Generate image metadata

First, resolve the branch name for the Docker image tag across all three events:

```yaml
- name: Set image tag branch
  id: image-tag
  env:
    RAW_BRANCH: ${{ github.base_ref || github.ref_name }}
  run: echo "value=$(printf '%s' "$RAW_BRANCH" | sed 's/[^A-Za-z0-9._-]/-/g; s/^[^A-Za-z0-9_]/_/' | cut -c1-128)" >> "$GITHUB_OUTPUT"
```

- `- name: Set image tag branch` names the step that computes the image tag branch.
- `id: image-tag` exposes the step output as `steps.image-tag.outputs.value`.
- `env:` passes the raw branch name into the shell safely instead of interpolating GitHub expressions directly inside `run:`:
  - <span v-pre>`RAW_BRANCH: ${{ github.base_ref || github.ref_name }}`</span> selects `github.base_ref` (the target branch, for example `main`) on `pull_request` events; when `base_ref` is empty (`push` or `workflow_dispatch`), it falls back to `github.ref_name` (the pushed or selected branch).
- `run:` formats the branch name into a valid Docker tag and appends it to `$GITHUB_OUTPUT`:
  - `printf '%s' "$RAW_BRANCH"` prints the branch name verbatim without adding a trailing newline.
  - `sed 's/[^A-Za-z0-9._-]/-/g; s/^[^A-Za-z0-9_]/_/'` replaces any character not allowed in Docker tags (such as `/`) with `-`, and replaces an invalid leading character (such as `.` or `-`) with `_`.
  - `cut -c1-128` truncates the result to at most 128 characters, matching the Docker tag length limit.
  - `echo "value=..." >> "$GITHUB_OUTPUT"` writes the sanitized tag name to the step output for `docker/metadata-action`.

```yaml
- name: Generate image metadata
  id: meta
  uses: docker/metadata-action@v6.2.0
  with:
    images: ${{ vars.DOCKERHUB_USERNAME }}/cloud-native-deploy-templates-dotnet-webapi
    tags: |
      type=raw,value=${{ steps.image-tag.outputs.value }}
```

- `id: meta` lets later steps reference `steps.meta.outputs.tags` and `steps.meta.outputs.labels`.
- `images:` sets the full Docker Hub repository name using `vars.DOCKERHUB_USERNAME`.
- `tags: |` declares a multiline value named `tags`. The `|` tells YAML to preserve the following indented lines as literal text; each line is one tag-generation rule passed to `docker/metadata-action`.
- <span v-pre>`type=raw,value=${{ steps.image-tag.outputs.value }}`</span> uses the exact sanitized branch name resolved in the previous step as the Docker image tag across `pull_request` (target branch), `push` (pushed branch), and `workflow_dispatch` (selected branch). Neither commit-SHA nor `latest` tags are added.
- `steps.meta.outputs.labels` is a multiline `key=value` string of **OCI** (Open Container Initiative) image metadata labels—such as `org.opencontainers.image.revision`, `org.opencontainers.image.source`, and `org.opencontainers.image.version`—so the image can be traced back to its commit and repository.

#### 3.8.1 Set the deployment image

```yaml
- name: Set deployment image
  id: deployment-image
  env:
    META_TAGS: ${{ steps.meta.outputs.tags }}
  run: |
    IMAGE="$(printf '%s\n' "${META_TAGS}" | head -n 1)"
    echo "value=${IMAGE}" >> "$GITHUB_OUTPUT"
```

- `name:` gives the shell step a readable title.
- `id: deployment-image` names this step so later jobs can read `steps.deployment-image.outputs.value`.
- <span v-pre>`META_TAGS: ${{ steps.meta.outputs.tags }}`</span> under `env:` safely passes the full image list (one line or multiple lines) into the shell without interpolating multiline text directly into the script.
- `run: |` executes the indented Bash block.
- `IMAGE="$(printf '%s\n' "${META_TAGS}" | head -n 1)"` takes only the first line as the deployment image:
  - `printf '%s\n' "${META_TAGS}"` prints the contents verbatim.
  - `|` pipes that output to the next command.
  - `head -n 1` keeps only the first line (every tag generated in the same build points to the exact same image digest, so any line refers to the same image).
- `echo "value=${IMAGE}" >> "$GITHUB_OUTPUT"` writes the full image reference in `key=value` output format for the `deploy` job.

### 3.8.2 Delete the existing Docker Hub tag

```yaml
- name: Delete existing Docker Hub tag
  if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
  env:
    DOCKERHUB_USERNAME: ${{ vars.DOCKERHUB_USERNAME }}
    DOCKERHUB_TOKEN: ${{ secrets.DOCKERHUB_TOKEN }}
    IMAGE_REPO: cloud-native-deploy-templates-dotnet-webapi
    IMAGE_TAG: ${{ steps.image-tag.outputs.value }}
  run: |
    set -euo pipefail
    TOKEN="$(jq -n --arg username "${DOCKERHUB_USERNAME}" --arg password "${DOCKERHUB_TOKEN}" '{username: $username, password: $password}' | curl -sf -X POST -H 'Content-Type: application/json' -d @- 'https://hub.docker.com/v2/users/login/' | jq -r '.token')"
    if [ -z "${TOKEN}" ] || [ "${TOKEN}" = "null" ]; then
      echo "Failed to obtain Docker Hub JWT token."
      exit 1
    fi
    HTTP_STATUS="$(curl -sS -o /dev/null -w '%{http_code}' -X DELETE -H "Authorization: JWT ${TOKEN}" "https://hub.docker.com/v2/namespaces/${DOCKERHUB_USERNAME}/repositories/${IMAGE_REPO}/tags/${IMAGE_TAG}/")"
    case "${HTTP_STATUS}" in
      204)
        echo "Deleted existing tag ${DOCKERHUB_USERNAME}/${IMAGE_REPO}:${IMAGE_TAG}."
        ;;
      404)
        echo "Tag ${DOCKERHUB_USERNAME}/${IMAGE_REPO}:${IMAGE_TAG} does not exist yet; continuing."
        ;;
      *)
        echo "Failed to delete tag ${DOCKERHUB_USERNAME}/${IMAGE_REPO}:${IMAGE_TAG} (HTTP ${HTTP_STATUS})."
        exit 1
        ;;
    esac
```

Because `docker` CLI does not support deleting remote Docker Hub tags and Docker Hub does not support the standard Registry V2 `DELETE /v2/<name>/manifests/<ref>` endpoint, this step calls the Docker Hub HTTP API **before** `Build and push`:

- `- name: Delete existing Docker Hub tag` names the cleanup step.
- `if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'` runs tag deletion only on pushes and manual runs, not on pull requests.
- `env:` passes credentials and target coordinates safely into the shell:
  - <span v-pre>`DOCKERHUB_USERNAME: ${{ vars.DOCKERHUB_USERNAME }}`</span> provides the Docker Hub namespace/username from repository **Variables**.
  - <span v-pre>`DOCKERHUB_TOKEN: ${{ secrets.DOCKERHUB_TOKEN }}`</span> provides the Personal Access Token from repository **Secrets** (it must have **Read, Write, & Delete** scope).
  - `IMAGE_REPO: cloud-native-deploy-templates-dotnet-webapi` selects this template's Docker Hub repository name.
  - <span v-pre>`IMAGE_TAG: ${{ steps.image-tag.outputs.value }}`</span> selects the sanitized branch tag computed earlier.
- `run: |` executes the indented multiline Bash script:
  - `set -euo pipefail` exits on command error (`-e`), unset variables (`-u`), or pipeline failures (`-o pipefail`).
  - `TOKEN="$(jq -n ... | curl -sf -X POST ... | jq -r '.token')"` safely encodes `username` and `password` as JSON with `jq -n --arg`, sends it to Docker Hub's login endpoint `https://hub.docker.com/v2/users/login/` via `curl -sf` (silent, fail on HTTP errors), and extracts the `.token` string with `jq -r`.
  - `if [ -z "${TOKEN}" ] || [ "${TOKEN}" = "null" ]; then ... exit 1; fi` stops the job if no valid JWT token was returned.
  - `HTTP_STATUS="$(curl -sS -o /dev/null -w '%{http_code}' -X DELETE -H "Authorization: JWT ${TOKEN}" "https://hub.docker.com/v2/namespaces/${DOCKERHUB_USERNAME}/repositories/${IMAGE_REPO}/tags/${IMAGE_TAG}/")"` sends an authenticated `DELETE` request to remove the existing branch tag, discards the response body (`-o /dev/null`), and captures only the HTTP status code (`-w '%{http_code}'`).
  - `case "${HTTP_STATUS}" in` handles the response status:
    - `204)` prints confirmation when the existing tag was deleted.
    - `404)` prints a message and continues on the first run when the tag does not exist yet.
    - `*)` prints the unexpected HTTP status (for example `401` or `403` when the token lacks Delete permission) and exits with `1` to fail the step.

### 3.9 Build and publish the image

```yaml
- name: Build and push
  uses: docker/build-push-action@v7.4.0
  with:
    context: ./src/dotnet-webapi/Api
    file: ./src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile
    push: true
    tags: ${{ steps.meta.outputs.tags }}
    labels: ${{ steps.meta.outputs.labels }}
    cache-from: type=gha
    cache-to: type=gha,mode=max
```

- `context` defines what Docker may copy into the build.
- `file` selects the template's Dockerfile.
- `push: true` pushes the image to Docker Hub after build (for both pull requests and pushes).
- `tags` and `labels` come from the metadata step (`steps.meta.outputs.tags` is a multiline list of full image references; `steps.meta.outputs.labels` is a multiline `key=value` list of OCI metadata labels).
- `cache-from: type=gha` and `cache-to: type=gha,mode=max` store Docker build-layer cache in the **GHA** (GitHub Actions) cache service; `mode=max` caches intermediate build stages to speed up later builds.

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

Each flag in the remote command means:

| Flag | Meaning |
| --- | --- |
| `sudo` | Runs directory creation with elevated privileges (paths under `/opt/...` usually require root) |
| `install -d` | Creates the directory (similar to `mkdir -p`; succeeds if it already exists) |
| `-m 0755` | Sets directory permissions: owner can read/write/enter, others can read/enter |
| `-o "$USER"` | Sets the directory owner to the current SSH user |
| `-g "$USER"` | Sets the directory group to the current SSH user's group |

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
  IMAGE: ${{ needs.test-and-build.outputs.image }}
  DOTNET_WEBAPI_HTTP_PORT: ${{ vars.DOTNET_WEBAPI_HTTP_PORT || '30000' }}
  DOTNET_WEBAPI_DEPLOY_DIR: ${{ vars.DOTNET_WEBAPI_DEPLOY_DIR }}
```

The full image reference comes from `test-and-build.outputs.image`, and ordinary configuration comes from Variables. `|| '30000'` supplies the template default when no port variable exists. Because the Docker Hub repository is **Public**, the VM does not need Docker Hub credentials to pull images.

### 4.4 Run the deployment script

```bash
set -euo pipefail
cd "${DOTNET_WEBAPI_DEPLOY_DIR}"
chmod +x deploy.sh
export IMAGE DOTNET_WEBAPI_HTTP_PORT
./deploy.sh
```

`envs` selects which values enter the remote shell. The script enters the VM directory, grants execute permission, exports values to the child process, and runs `deploy.sh`.

## Complete deploy script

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

Read the script in this order:

1. Validate the environment with `set -euo pipefail` (`-e` exits on error, `-u` fails on unset variables, `-o pipefail` fails a pipeline if any command in it fails) and required-variable expressions.
2. Write the runtime `.env` consumed by Compose (no `docker login` is needed because the package is **Public**).
3. `docker rm -f cloud-native-deploy-templates-dotnet-webapi-proxy cloud-native-deploy-templates-dotnet-webapi >/dev/null 2>&1 || true` removes only this template's stale fixed-name proxy and API containers (`-f` stops running containers before removing them, `>/dev/null 2>&1` silences output, and `|| true` allows a first deployment where they do not exist yet).
4. Run `docker compose pull` for the image, then run `docker compose up -d --remove-orphans --force-recreate`:

| Flag | Meaning |
| --- | --- |
| `up` | Creates and starts the services (containers, networks, volumes, etc.) defined in `docker-compose.yml` |
| `-d` | **Detached mode**: runs in the background without holding the current terminal |
| `--remove-orphans` | Deletes **orphan containers** created by an older Compose configuration whose services are no longer in the file |
| `--force-recreate` | **Forces container recreation** even if configuration and image appear unchanged (instead of reusing the existing container) |

5. Run `docker image prune -f` (`image prune` removes unused `<none>` dangling images; `-f` skips interactive confirmation).

> **Versioned release images (separate workflow):** Pushing a `v*` Git tag triggers `.github/workflows/dotnet-webapi-release-image.yml`, which only builds and pushes the public SemVer image (<span v-pre>`type=semver,pattern={{version}}`</span>) to Docker Hub, with no VM deployment.

Compose uses `name: cloud-native-deploy-templates-dotnet-webapi`; fixed container names and the network name support VM operations but do not replace project isolation.
