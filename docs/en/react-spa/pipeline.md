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
  -> publish branch or SemVer tag to GHCR
  -> SSH prepare VM
  -> SCP deployment files
  -> run deploy.sh
  -> Compose runs Nginx
```

| Stage | Runs on | Input | Output |
|---|---|---|---|
| Validate source | GitHub runner | `src/react-spa` | lockfile, lint, and build result |
| Build image | GitHub runner | React build context + Dockerfile | GHCR image tagged with the branch or SemVer |
| Prepare VM | GitHub runner via SSH | secrets and VM path variable | writable deployment directory |
| Sync files | GitHub runner via SCP | `docker-compose.yml`, `.env.example`, `deploy.sh` | deployment directory on the VM |
| Deploy | VM shell | GHCR credentials, tag, host port | recreated React container |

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
  packages: write

env:
  GHCR_REGISTRY: ghcr.io

jobs:
  test-and-build:
    runs-on: ubuntu-latest
    concurrency:
      group: ghcr-${{ github.repository }}-react-spa
      cancel-in-progress: false
    outputs:
      image: ${{ steps.deployment-image.outputs.value }}
    defaults:
      run:
        working-directory: src/react-spa
    steps:
      - uses: actions/checkout@v7
      - name: Set lowercase GHCR owner
        run: echo "GHCR_OWNER=$(echo '${{ github.repository_owner }}' | tr '[:upper:]' '[:lower:]')" >> "$GITHUB_ENV"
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
      - name: Login to GHCR
        uses: docker/login-action@v4.2.0
        with:
          registry: ${{ env.GHCR_REGISTRY }}
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - name: Generate image metadata
        id: meta
        uses: docker/metadata-action@v6.2.0
        with:
          images: ${{ env.GHCR_REGISTRY }}/${{ env.GHCR_OWNER }}/cloud-native-deploy-templates-react-spa
          tags: |
            type=ref,event=branch
      - name: Set deployment image
        id: deployment-image
        env:
          META_TAGS: ${{ steps.meta.outputs.tags }}
        run: |
          IMAGE="$(printf '%s\n' "${META_TAGS}" | head -n 1)"
          echo "value=${IMAGE}" >> "$GITHUB_OUTPUT"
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
      - name: Preview GHCR cleanup
        if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
        uses: dataaxiom/ghcr-cleanup-action@v1
        with:
          token: ${{ secrets.GITHUB_TOKEN }}
          package: cloud-native-deploy-templates-react-spa
          delete-untagged: true
          validate: true
          dry-run: true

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
  packages: write

env:
  GHCR_REGISTRY: ghcr.io
```

`contents: read` allows source checkout. `packages: write` permits GHCR publication. `GHCR_REGISTRY` is shared by the entire workflow.

After uploading the new image, the VM workflow previews GHCR cleanup with `dataaxiom/ghcr-cleanup-action@v1`. It currently has `dry-run: true`, so it reports candidates without deleting them. The release workflow does not run cleanup because SemVer images must be retained.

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
- `concurrency.group` serializes React GHCR cleanup and push operations.
- `cancel-in-progress: false` allows an active run to finish.
- `outputs.image` passes the full image reference to the later `deploy` job.

```yaml
concurrency:
  group: ghcr-${{ github.repository }}-react-spa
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

### 3.1 Checkout and GHCR owner

`actions/checkout@v7` downloads the selected commit. The next step runs:

```yaml
run: echo "GHCR_OWNER=$(echo '${{ github.repository_owner }}' | tr '[:upper:]' '[:lower:]')" >> "$GITHUB_ENV"
```

GitHub expands the owner, `tr` lowercases it, and `$GITHUB_ENV` exposes the result to later steps.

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
uses: docker/login-action@v4.2.0
```

`docker/metadata-action@v6.2.0` uses `id: meta` to generate:

```yaml
tags: |
  type=ref,event=branch
  type=semver,pattern={{version}}
```

- `tags: |` declares a multiline value named `tags`. The `|` tells YAML to pass every following indented line as literal text to `docker/metadata-action`.
- `type=ref,event=branch` uses the current Git ref for branch events. A push to `main` generates the image tag `main`; if a branch name contains `/`, Docker replaces it with `-` because `/` is not allowed in image tags.
- <span v-pre>`type=semver,pattern={{version}}`</span> recognizes a semantic-version tag and emits the full version without the leading `v`. A `v1.2.3` tag generates `1.2.3`.
- Pull requests do not publish. Neither rule generates commit-SHA or `latest` tags.
- Each `on.push` event evaluates only the **current pushed ref** (`github.ref`) and does not scan historical commit tags: pushing `main` produces `ghcr.io/<owner>/cloud-native-deploy-templates-react-spa:main`, and pushing `v1.2.3` produces `ghcr.io/<owner>/cloud-native-deploy-templates-react-spa:1.2.3`.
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
- `push: true` pushes the image to GHCR after build (for both pull requests and pushes).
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

#### Preview old GHCR images

```yaml
- name: Preview GHCR cleanup
  if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
  uses: dataaxiom/ghcr-cleanup-action@v1
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
    package: cloud-native-deploy-templates-react-spa
    delete-untagged: true
    validate: true
    dry-run: true
```

Line-by-line:

- `- name: Preview GHCR cleanup` defines the step name.
- `if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'` prevents pull-request runs from mutating GHCR.
- `uses: dataaxiom/ghcr-cleanup-action@v1` selects the cleanup Action.
- `with:` starts the input block.
- <span v-pre>`token: ${{ secrets.GITHUB_TOKEN }}`</span> authenticates package and registry API operations.
- `package: cloud-native-deploy-templates-react-spa` limits cleanup to this template's package.
- `delete-untagged: true` selects Package Versions that have no Docker tag.
- `validate: true` checks after cleanup whether every multi-architecture image has its platform children. It warns and does not automatically repair incomplete images.
- `dry-run: true` logs the deletion plan without deleting anything. Change it to `false` only after the log is reviewed.

`actions/delete-package-versions@v5` exposes a basic untagged-version delete rule. `dataaxiom/ghcr-cleanup-action@v1` understands Docker tags, OCI Image Indexes, platform manifests, and referrers before deleting candidates.

A Docker tag is a name such as `main`; a GHCR Package Version is a package record; an OCI Image Index points to `linux/amd64` and `linux/arm64` platform manifests; attestations and cosign objects are associated referrers. Untagged UI rows are not automatically independent deletion targets, because child manifests can belong to an index or referrer graph.

After the new upload, `main` points to the new index and the previous `main` index becomes untagged. The cleanup Action deletes staged Package Versions with their related platform manifests and referrers when appropriate, while protecting indexes and children still referenced by valid tags. `validate: true` does not fix or partially complete indexes.

| Option | Meaning |
| --- | --- |
| `delete-tags` | Deletes matching tags. If the underlying image has another tag, only the matching tag is unlinked. |
| `exclude-tags` | Protects matching tags and whole associated images ahead of every deletion rule. |
| `keep-n-tagged` | Keeps the newest N tagged images, optionally combined with tag patterns. |
| `keep-n-untagged` | Keeps the newest N untagged images; cannot be combined with `delete-untagged`. |
| `dry-run` | Simulates deletion and logs the planned deleted count and digests. |

Do not enable `delete-ghost-images`, `delete-partial-images`, or `delete-orphaned-images` for this template without separate evidence and review. The existing concurrency group serializes builds and cleanup for this package. The cleanup remains in the build job after Build and push, so no extra cleanup job is needed. VM and release workflows use separate packages.

The workflow grants `packages: write`. In **Package Settings → Manage Actions access**, grant this repository the **Admin** role. `GITHUB_TOKEN` is sufficient for this same-repository package. Cross-repository cleanup, wildcard package selection, and `expand-packages` require a Classic PAT with `write:packages` and `delete:packages`. Before real deletion, inspect the Action summary for `deleted-count`, `deleted-multi-arch-count`, and deleted digests, especially the current `main` index and its valid platform manifests. Only then change `dry-run: true` to `false`.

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

The remote script receives the full image reference, host port, and deployment path (the GHCR package is **Public**, so `GHCR_USERNAME` and `GHCR_TOKEN` are not needed).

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

> **Versioned release images (separate workflow):** Pushing a `v*` Git tag triggers `.github/workflows/react-spa-release-image.yml`, which only builds and pushes the public SemVer image (<span v-pre>`type=semver,pattern={{version}}`</span>) to GHCR. It does not delete releases or run GHCR cleanup, and it has no VM deployment.

The top-level `name: cloud-native-deploy-templates-react-spa` in Compose isolates this project from `.NET`. Fixed `container_name` is for stable VM operations; it is not a substitute for Compose project isolation.

For exact file syntax, continue to [Configuration](./configuration) only after the image, Compose, Nginx, and VM update sequence is clear.
