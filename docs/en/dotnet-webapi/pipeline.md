# .NET WebAPI Pipeline Guide

This guide answers: **who runs which file, at what time, and with what input?**

Read [Overview](./), [Deployment Files](./deployment-files), this guide, and [Configuration](./configuration) in that order.

## One release at a glance

```text
Push or manual run
  -> restore and build API
  -> build API image
  -> clean only the current branch tag
  -> publish branch or SemVer tag to GHCR
  -> SSH prepare VM
  -> SCP deployment files
  -> run deploy.sh
  -> Compose starts API and Nginx

Browser -> VM port 30000 -> Nginx proxy -> API container port 8080
```

| Stage | Runs on | Input | Output |
|---|---|---|---|
| Validate | GitHub runner | `Api.csproj` | successful Release build |
| Publish | GitHub runner | API Docker build context | current branch or SemVer image in GHCR |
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
      - ".github/workflows/dotnet-webapi-vm-docker.yml"
  push:
    branches: [main]
    paths:
      - "src/dotnet-webapi/**"
      - ".github/workflows/dotnet-webapi-vm-docker.yml"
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
      group: ghcr-${{ github.repository }}-dotnet-webapi
      cancel-in-progress: false
    outputs:
      image: ${{ steps.deployment-image.outputs.value }}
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
        uses: docker/login-action@v4.2.0
        with:
          registry: ${{ env.GHCR_REGISTRY }}
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - name: Generate image metadata
        id: meta
        uses: docker/metadata-action@v6.2.0
        with:
          images: ${{ env.GHCR_REGISTRY }}/${{ env.GHCR_OWNER }}/cloud-native-deploy-templates-dotnet-webapi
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
          context: ./src/dotnet-webapi/Api
          file: ./src/dotnet-webapi/Api/deploy/vm-docker/Dockerfile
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
          package: cloud-native-deploy-templates-dotnet-webapi
          delete-untagged: true
          validate: true
          dry-run: true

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
  packages: write
```

`contents: read` lets `actions/checkout` read the repository. `packages: write` permits image publication to GitHub Container Registry (GHCR).

```yaml
env:
  GHCR_REGISTRY: ghcr.io
```

Top-level `env` is available to the whole workflow. Login and image metadata reuse `env.GHCR_REGISTRY` instead of duplicating `ghcr.io`.

After uploading the new image, the VM workflow previews GHCR cleanup with `dataaxiom/ghcr-cleanup-action@v1`. It currently has `dry-run: true`, so it reports candidates without deleting them. The release workflow does not run cleanup because SemVer images must be retained.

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
- `concurrency.group` gives this application a single GHCR build/deployment cleanup queue, so two runs cannot race against the same package tags.
- `cancel-in-progress: false` lets the active run finish instead of cancelling it when a new run starts.
- `outputs.image` publishes `steps.deployment-image.outputs.value` to the later `deploy` job.

```yaml
concurrency:
  group: ghcr-${{ github.repository }}-dotnet-webapi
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

### 3.5 Restore and build

```yaml
- run: dotnet restore src/dotnet-webapi/Api/Api.csproj
- run: dotnet build src/dotnet-webapi/Api/Api.csproj --configuration Release --no-restore
```

Restore downloads NuGet dependencies for the concrete project. Build compiles it in Release mode. `--no-restore` avoids repeating the previous step and ensures dependency restoration remains explicit.

### 3.6 Prepare Buildx

```yaml
- uses: docker/setup-buildx-action@v4.4.1
```

This configures a BuildKit-capable builder for the later image build.

### 3.6 Log in to GHCR

```yaml
- name: Login to GHCR
  uses: docker/login-action@v4.2.0
  with:
    registry: ${{ env.GHCR_REGISTRY }}
    username: ${{ github.actor }}
    password: ${{ secrets.GITHUB_TOKEN }}
```

- `registry` reads `ghcr.io` from the workflow environment.
- `username` is the event actor.
- `password` uses GitHub's temporary token, not a token committed to the repository.

### 3.8 Generate image metadata

```yaml
- name: Generate image metadata
  id: meta
  uses: docker/metadata-action@v6.2.0
```

`id: meta` lets later steps reference `steps.meta.outputs.tags` and `steps.meta.outputs.labels`.

```yaml
tags: |
  type=ref,event=branch
  type=semver,pattern={{version}}
```

- `tags: |` declares a multiline value named `tags`. The `|` tells YAML to preserve the following indented lines as literal text; each line is one tag-generation rule passed to `docker/metadata-action`.
- `type=ref,event=branch` is the first rule. `type=ref` uses GitHub's current ref, and `event=branch` limits this rule to branch events. A push to `main` therefore generates the image tag `main`; if a branch name contains `/`, Docker replaces it with `-` because `/` is not allowed in image tags.
- <span v-pre>`type=semver,pattern={{version}}`</span> is the second rule. `type=semver` recognizes a semantic-version tag, and <span v-pre>`pattern={{version}}`</span> generates the full normalized version without the leading `v`. A `v1.2.3` tag therefore generates `1.2.3`.
- Pull requests do not publish an image. Branch builds maintain `main`, while formal tag builds maintain only the corresponding SemVer tag.
- Each `on.push` event evaluates only the **current pushed ref** (`github.ref`) and does not scan historical commit tags: pushing `main` produces `ghcr.io/<owner>/cloud-native-deploy-templates-dotnet-webapi:main`, and pushing `v1.2.3` produces `ghcr.io/<owner>/cloud-native-deploy-templates-dotnet-webapi:1.2.3`.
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
- `push: true` pushes the image to GHCR after build (for both pull requests and pushes).
- `tags` and `labels` come from the metadata step (`steps.meta.outputs.tags` is a multiline list of full image references; `steps.meta.outputs.labels` is a multiline `key=value` list of OCI metadata labels).
- `cache-from: type=gha` and `cache-to: type=gha,mode=max` store Docker build-layer cache in the **GHA** (GitHub Actions) cache service; `mode=max` caches intermediate build stages to speed up later builds.

### 3.10 Preview old GHCR images

```yaml
- name: Preview GHCR cleanup
  if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
  uses: dataaxiom/ghcr-cleanup-action@v1
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
    package: cloud-native-deploy-templates-dotnet-webapi
    delete-untagged: true
    validate: true
    dry-run: true
```

Line-by-line:

- `- name: Preview GHCR cleanup` defines the displayed cleanup step name.
- `if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'` means this step runs only after a push or manual run; pull requests do not mutate GHCR.
- `uses: dataaxiom/ghcr-cleanup-action@v1` selects the cleanup Action.
- `with:` starts the Action input block.
- <span v-pre>`token: ${{ secrets.GITHUB_TOKEN }}`</span> supplies the workflow's GitHub token to the GHCR registry and Package API.
- `package: cloud-native-deploy-templates-dotnet-webapi` limits cleanup to this template's container package.
- `delete-untagged: true` selects Package Versions that have no Docker tag.
- `validate: true` performs an informational post-run check that every multi-architecture image still has its platform manifests. It warns but does not automatically repair missing manifests.
- `dry-run: true` logs the deletion plan and does not change GHCR. Review the workflow summary and logs before changing it to `false`.

`actions/delete-package-versions@v5` can delete an old Package Version by one simple untagged rule. `dataaxiom/ghcr-cleanup-action@v1` understands tags, manifest indexes, platform manifests, and referrers; it only stages Package Versions for deletion after applying the configured rules.

These are different objects: a Docker tag is a name such as `main`; a GHCR Package Version is a registry/package record; an OCI Image Index is a multi-platform manifest; platform manifests are `linux/amd64` and `linux/arm64` children; attestations and cosign records are referrers associated with an image. A tag, or a tag on the index, should not be confused with the untagged UI rows created for child or referrer objects.

After the new upload, `main` points to the new index and the previous `main` index becomes untagged. The cleanup Action removes that old untagged image while protecting current tags and child manifests referenced by valid indexes. When a multi-architecture index is selected for deletion, its child platform images and referrers are included according to the Action's relationship logic. `validate: true` only checks completeness; it does not repair partial images. Do not enable `delete-ghost-images`, `delete-partial-images`, or `delete-orphaned-images` unless their separate behavior is explicitly needed.

| Option | Difference |
| --- | --- |
| `delete-tags` | Deletes matching Docker tags. Removing a tag from an image that still has another tag unlinks only that tag. |
| `exclude-tags` | Always protects matching tags and their associated whole images, ahead of other rules. |
| `keep-n-tagged` | Keeps the newest N tagged images and can be restricted with `delete-tags` or `exclude-tags`. |
| `keep-n-untagged` | Keeps the newest N untagged images, whereas `delete-untagged: true` deletes all selected untagged images. |
| `dry-run` | Reports the plan only. The Job Summary and logs show planned deletion count and digests; no real deletion occurs. |

The workflow's existing concurrency group serializes this package's build and cleanup step. The cleanup step is in the build job after the Build and push step, so the new `main` tag has been applied and the previous index becomes untagged before cleanup runs. No separate cleanup job is needed. Release and VM workflows use separate packages, so their cleanup operations do not compete for the same package.

Package deletion requires `permissions: packages: write` in the workflow. The package owner must also grant this repository **Admin** under **Package Settings → Manage Actions access**. For this same-repository package, a PAT is not required; a classic PAT with `write:packages` and `delete:packages` is needed only for cross-repository wildcard or expanded-package cleanup. Initially review the `deleted-count`, `deleted-multi-arch-count`, and deleted digest plan in the Action summary. Only after confirming that the current `main` index and valid children are not listed should `dry-run` be changed to `false`.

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

The full image reference comes from `test-and-build.outputs.image`, and ordinary configuration comes from Variables. `|| '30000'` supplies the template default when no port variable exists. Because the GHCR package is **Public**, `GHCR_USERNAME` and `GHCR_TOKEN` are not needed.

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

> **Versioned release images (separate workflow):** Pushing a `v*` Git tag triggers `.github/workflows/dotnet-webapi-release-image.yml`, which only builds and pushes the public SemVer image (<span v-pre>`type=semver,pattern={{version}}`</span>) to GHCR. It does not delete releases or run GHCR cleanup, and it has no VM deployment.

Compose uses `name: cloud-native-deploy-templates-dotnet-webapi`; fixed container names and the network name support VM operations but do not replace project isolation.
