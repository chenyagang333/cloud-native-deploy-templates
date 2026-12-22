# React SPA Pipeline Guide

This guide answers one question: **who runs which file, at what time, and with what input?**

Read [Overview](./), [Deployment Files](./deployment-files), this guide, and [Configuration](./configuration) in that order.

## One release at a glance

```text
Push or manual run
  -> checkout source
  -> install dependencies
  -> lint
  -> build
  -> build image from Dockerfile
  -> clean only the current branch tag
  -> publish branch or SemVer tag to Docker Hub
  -> SSH prepare VM
  -> SCP deployment files
  -> run deploy.sh
  -> Compose runs Nginx
```

| Stage | Runs on | Input | Output |
|---|---|---|---|
| Validate source | GitHub runner | `src/react-spa` | lockfile, lint, and build result |
| Build image | GitHub runner | React build context + Dockerfile | Docker Hub image tagged with the branch or SemVer |
| Prepare VM | GitHub runner via SSH | secrets and VM path variable | writable deployment directory |
| Sync files | GitHub runner via SCP | `docker-compose.yml`, `.env.example`, `deploy.sh` | deployment directory on the VM |
| Deploy | VM shell | image reference, tag, host port | recreated React container |

## Complete workflow

```yaml
name: Deploy React SPA to VM with Docker

on:
  pull_request:
    paths:
      - "src/react-spa/**"
      - ".github/workflows/react-spa-vm-docker.yml"
  push:
    branches: [main]
    paths:
      - "src/react-spa/**"
      - ".github/workflows/react-spa-vm-docker.yml"
  workflow_dispatch:

permissions:
  contents: read

jobs:
  test-and-build:
    runs-on: ubuntu-latest
    concurrency:
      group: dockerhub-${{ github.repository }}-react-spa
      cancel-in-progress: false
    outputs:
      image: ${{ steps.deployment-image.outputs.value }}
    defaults:
      run:
        working-directory: src/react-spa
    steps:
      - uses: actions/checkout@v7
      - uses: pnpm/action-setup@v6.1.0
        with:
          version: 12.30.1
      - uses: actions/setup-node@v7
        with:
          node-version: "26.15.0"
          cache: pnpm
          cache-dependency-path: src/react-spa/pnpm-lock.yaml
      - run: pnpm install --frozen-lockfile
      - run: pnpm run lint
      - run: pnpm run build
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
          images: ${{ vars.DOCKERHUB_USERNAME }}/cloud-native-deploy-templates-react-spa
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
          IMAGE_REPO: cloud-native-deploy-templates-react-spa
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
          context: ./src/react-spa
          file: ./src/react-spa/deploy/vm-docker/Dockerfile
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
      - name: Prepare React deployment directory
        uses: appleboy/ssh-action@v1.2.5
        env:
          REACT_SPA_DEPLOY_DIR: ${{ vars.REACT_SPA_DEPLOY_DIR }}
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          envs: REACT_SPA_DEPLOY_DIR
          script: |
            set -euo pipefail
            sudo install -d -m 0755 -o "$USER" -g "$USER" "${REACT_SPA_DEPLOY_DIR}"
      - name: Sync React SPA deployment unit
        uses: appleboy/scp-action@v1
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          source: src/react-spa/deploy/vm-docker/docker-compose.yml,src/react-spa/deploy/vm-docker/.env.example,src/react-spa/deploy/vm-docker/deploy.sh
          target: ${{ vars.REACT_SPA_DEPLOY_DIR }}
          strip_components: 4
      - name: Deploy React SPA
        uses: appleboy/ssh-action@v1.2.5
        env:
          IMAGE: ${{ needs.test-and-build.outputs.image }}
          REACT_SPA_HTTP_PORT: ${{ vars.REACT_SPA_HTTP_PORT || '30001' }}
          REACT_SPA_DEPLOY_DIR: ${{ vars.REACT_SPA_DEPLOY_DIR }}
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          envs: IMAGE,REACT_SPA_HTTP_PORT,REACT_SPA_DEPLOY_DIR
          script: |
            set -euo pipefail
            cd "${REACT_SPA_DEPLOY_DIR}"
            chmod +x deploy.sh
            export IMAGE REACT_SPA_HTTP_PORT
            ./deploy.sh
```

## GitHub Actions syntax primer

YAML uses indentation for hierarchy, `key: value` for settings, and `-` for list items.

| Syntax | Meaning |
|---|---|
| `name:` | Workflow label shown in GitHub Actions |
| `on:` | Events that start the workflow |
| `jobs:` | Collection of jobs |
| `runs-on:` | Machine type for a job |
| `defaults:` | Shared defaults for later steps |
| `steps:` | Ordered list of actions and commands |
| `uses:` | Calls a published Action |
| `run:` | Executes a shell command on the runner |
| `with:` | Inputs passed to an Action |
| `env:` | Environment variables |
| `secrets.*` / `vars.*` | Encrypted secrets / plain configuration |
| `github.*` | Current event, commit, actor, and repository context |
| `if:` / `needs:` | Conditional execution / prerequisite job |
| `id:` | Exposes a step's outputs to later steps |

Double braces are GitHub expressions, not Bash variables. They are replaced before execution by values such as a branch name, tag name, event type, Secret, or Variable. The `|` in `script: |` marks a multiline shell script.

### 1. Workflow name and triggers

- `name: Deploy React SPA to VM with Docker` controls the displayed workflow name.
- `on.pull_request.paths` matches pull requests that change `src/react-spa/**` or `.github/workflows/react-spa-vm-docker.yml`.
- `on.push.branches: [main]` builds and deploys pushes to `main`.
- `on.push.tags: ['v*']` builds SemVer releases from `v`-prefixed tags.
- The push event uses the same path filter.
- `workflow_dispatch` exposes a manual **Run workflow** action.

Pull requests validate and build the image. Login, publication, and deployment remain conditional.

### 2. Permissions and shared environment

```yaml
permissions:
  contents: read
```

`contents: read` allows source checkout. Docker Hub authentication uses repository configuration (`vars.DOCKERHUB_USERNAME` and `secrets.DOCKERHUB_TOKEN`), so `packages: write` is not required.

## Build and test

### 3. The `test-and-build` job

```yaml
test-and-build:
  runs-on: ubuntu-latest
  defaults:
    run:
      working-directory: src/react-spa
```

- `test-and-build` is the job ID referenced by the deployment job.
- `runs-on` selects a GitHub-hosted Ubuntu runner.
- `defaults.run.working-directory` makes every `run` step start in `src/react-spa`.
- `concurrency.group` serializes React Docker Hub build and push operations.
- `cancel-in-progress: false` allows an active run to finish.
- `outputs.image` passes the full image reference to the later `deploy` job.

```yaml
concurrency:
  group: dockerhub-${{ github.repository }}-react-spa
  cancel-in-progress: false
outputs:
  image: ${{ steps.deployment-image.outputs.value }}
```

- `concurrency:` starts serialized execution settings.
- `group:` creates a React-specific queue name in the repository.
- `cancel-in-progress: false` keeps the current run running.
- `outputs:` declares a value that the next job can consume.
- `image:` names the exposed output.
- `steps.deployment-image.outputs.value` reads the full image reference generated by the named step.

### 3.1 Checkout

`actions/checkout@v7` downloads the selected commit.

### 3.2 Install tools

```yaml
- uses: pnpm/action-setup@v6.1.0
  with:
    version: 12.30.1
- uses: actions/setup-node@v7
  with:
    node-version: "26.15.0"
    cache: pnpm
    cache-dependency-path: src/react-spa/pnpm-lock.yaml
```

The first Action installs pinned pnpm. The second installs pinned Node and configures dependency caching around the React lockfile.

### 3.4 Install, lint, and build

```yaml
- run: pnpm install --frozen-lockfile
- run: pnpm run lint
- run: pnpm run build
```

Frozen install prevents undeclared lockfile changes. Lint checks source rules. Build proves Vite can generate production static files.

## Image publishing

### 3.5 Log in and publish the image

`docker/setup-buildx-action@v4.4.1` configures a BuildKit builder.

```yaml
- name: Login to Docker Hub
  uses: docker/login-action@v4.2.0
  with:
    username: ${{ vars.DOCKERHUB_USERNAME }}
    password: ${{ secrets.DOCKERHUB_TOKEN }}
```

- `registry` is omitted so `docker/login-action` defaults to Docker Hub (`docker.io`).
- <span v-pre>`username: ${{ vars.DOCKERHUB_USERNAME }}`</span> reads the Docker Hub username from repository **Variables** (not Secrets) so `outputs.image` is not masked or dropped across jobs.
- <span v-pre>`password: ${{ secrets.DOCKERHUB_TOKEN }}`</span> reads the Docker Hub Personal Access Token from repository **Secrets**.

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

`docker/metadata-action@v6.2.0` uses `id: meta` to generate:

```yaml
images: ${{ vars.DOCKERHUB_USERNAME }}/cloud-native-deploy-templates-react-spa
tags: |
  type=raw,value=${{ steps.image-tag.outputs.value }}
```

- `images:` sets the full Docker Hub repository name using `vars.DOCKERHUB_USERNAME`.
- `tags: |` declares a multiline value named `tags`. The `|` tells YAML to pass every following indented line as literal text to `docker/metadata-action`.
- <span v-pre>`type=raw,value=${{ steps.image-tag.outputs.value }}`</span> uses the exact sanitized branch name resolved in the previous step as the Docker image tag across `pull_request` (target branch), `push` (pushed branch), and `workflow_dispatch` (selected branch). Neither commit-SHA nor `latest` tags are added.
- `steps.meta.outputs.labels` is a multiline `key=value` string of **OCI** (Open Container Initiative) image metadata labels—such as `org.opencontainers.image.revision`, `org.opencontainers.image.source`, and `org.opencontainers.image.version`—so the image can be traced back to its commit and repository.

```yaml
context: ./src/react-spa
file: ./src/react-spa/deploy/vm-docker/Dockerfile
push: true
tags: ${{ steps.meta.outputs.tags }}
labels: ${{ steps.meta.outputs.labels }}
cache-from: type=gha
cache-to: type=gha,mode=max
```

- `context` is the Docker build root.
- `file` selects the template Dockerfile.
- `push: true` pushes the image to Docker Hub after build (for both pull requests and pushes).
- `tags` and `labels` read the `meta` step outputs (`tags` is a multiline list of full image references; `labels` is a multiline `key=value` list of OCI metadata labels).
- `cache-from: type=gha` and `cache-to: type=gha,mode=max` store Docker build-layer cache in the **GHA** (GitHub Actions) cache service; `mode=max` caches intermediate build stages to speed up later builds.

#### Set the deployment image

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
- `id: deployment-image` names the step for `steps.deployment-image.outputs.value`.
- <span v-pre>`META_TAGS: ${{ steps.meta.outputs.tags }}`</span> under `env:` safely passes the full image list (one line or multiple lines) into the shell without interpolating multiline text directly into the script.
- `run: |` executes the Bash block.
- `IMAGE="$(printf '%s\n' "${META_TAGS}" | head -n 1)"` takes only the first line as the deployment image:
  - `printf '%s\n' "${META_TAGS}"` prints the contents verbatim.
  - `|` pipes that output to the next command.
  - `head -n 1` keeps only the first line (every tag generated in the same build points to the exact same image digest, so any line refers to the same image).
- `echo "value=${IMAGE}" >> "$GITHUB_OUTPUT"` writes the full image reference in `key=value` format for the `deploy` job.

#### Delete the existing Docker Hub tag

```yaml
- name: Delete existing Docker Hub tag
  if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
  env:
    DOCKERHUB_USERNAME: ${{ vars.DOCKERHUB_USERNAME }}
    DOCKERHUB_TOKEN: ${{ secrets.DOCKERHUB_TOKEN }}
    IMAGE_REPO: cloud-native-deploy-templates-react-spa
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
  - `IMAGE_REPO: cloud-native-deploy-templates-react-spa` selects this template's Docker Hub repository name.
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

## Deployment

### 4. The `deploy` job

```yaml
deploy:
  needs: test-and-build
  if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
```

`needs` blocks deployment when validation or image build fails. `if` permits a push or manual run; `||` means logical OR.

### 4.1 Create the VM directory

```yaml
env:
  REACT_SPA_DEPLOY_DIR: ${{ vars.REACT_SPA_DEPLOY_DIR }}
with:
  host: ${{ secrets.VM_HOST }}
  username: ${{ secrets.VM_USER }}
  key: ${{ secrets.VM_SSH_KEY }}
  port: ${{ secrets.VM_SSH_PORT || 22 }}
  envs: REACT_SPA_DEPLOY_DIR
```

Secrets provide SSH connection values. An omitted port defaults to 22. `envs` explicitly allows the deployment directory into the remote shell.

```bash
set -euo pipefail
sudo install -d -m 0755 -o "$USER" -g "$USER" "${REACT_SPA_DEPLOY_DIR}"
```

Each flag in the remote command means:

| Flag | Meaning |
| --- | --- |
| `sudo` | Runs directory creation with elevated privileges (paths under `/opt/...` usually require root) |
| `install -d` | Creates the directory (similar to `mkdir -p`; succeeds if it already exists) |
| `-m 0755` | Sets directory permissions: owner can read/write/enter, others can read/enter |
| `-o "$USER"` | Sets the directory owner to the current SSH user |
| `-g "$USER"` | Sets the directory group to the current SSH user's group |

### 4.2 Sync runtime files

```yaml
source: src/react-spa/deploy/vm-docker/docker-compose.yml,src/react-spa/deploy/vm-docker/.env.example,src/react-spa/deploy/vm-docker/deploy.sh
target: ${{ vars.REACT_SPA_DEPLOY_DIR }}
strip_components: 4
```

Only three runtime files are copied. `strip_components: 4` removes the repository prefix so they land directly in the target directory.

### 4.3 Run the deployment script

```yaml
env:
  IMAGE: ${{ needs.test-and-build.outputs.image }}
  REACT_SPA_HTTP_PORT: ${{ vars.REACT_SPA_HTTP_PORT || '30001' }}
  REACT_SPA_DEPLOY_DIR: ${{ vars.REACT_SPA_DEPLOY_DIR }}
```

The remote script receives the full image reference, host port, and deployment path (the Docker Hub repository is **Public**, so the VM does not need Docker Hub credentials).

```bash
set -euo pipefail
cd "${REACT_SPA_DEPLOY_DIR}"
chmod +x deploy.sh
export IMAGE REACT_SPA_HTTP_PORT
./deploy.sh
```

The script enters the directory, enables execution, exports the variables, and runs `deploy.sh`.

## Complete deploy script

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

Read the script as five small stages:

1. `set -euo pipefail` (`-e` exits on error, `-u` fails on unset variables, `-o pipefail` fails a pipeline if any command in it fails) and required-variable expressions validate the execution environment.
2. `cat > .env` turns the workflow's environment variables into Compose interpolation values (no `docker login` is needed because the package is **Public**).
3. `docker rm -f cloud-native-deploy-templates-react-spa >/dev/null 2>&1 || true` removes this template's old fixed-name container so Compose can recreate the same name safely (`-f` stops a running container before removing it, `>/dev/null 2>&1` silences output, and `|| true` allows a first deployment where it does not exist yet).
4. `docker compose pull` fetches the image, then runs `docker compose up -d --remove-orphans --force-recreate`:

| Flag | Meaning |
| --- | --- |
| `up` | Creates and starts the services (containers, networks, volumes, etc.) defined in `docker-compose.yml` |
| `-d` | **Detached mode**: runs in the background without holding the current terminal |
| `--remove-orphans` | Deletes **orphan containers** created by an older Compose configuration whose services are no longer in the file |
| `--force-recreate` | **Forces container recreation** even if configuration and image appear unchanged (instead of reusing the existing container) |

5. `docker image prune -f` cleans dangling images (`image prune` removes unused `<none>` dangling images; `-f` skips interactive confirmation).

> **Versioned release images (separate workflow):** Pushing a `v*` Git tag triggers `.github/workflows/react-spa-release-image.yml`, which only builds and pushes the public SemVer image (<span v-pre>`type=semver,pattern={{version}}`</span>) to Docker Hub, with no VM deployment.

The top-level `name: cloud-native-deploy-templates-react-spa` in Compose isolates this project from `.NET`. Fixed `container_name` is for stable VM operations; it is not a substitute for Compose project isolation.

For exact file syntax, continue to [Configuration](./configuration) only after the image, Compose, Nginx, and VM update sequence is clear.
