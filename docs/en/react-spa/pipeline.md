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
    tags:
      - "v*"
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
      tag: ${{ steps.deployment-tag.outputs.value }}
    defaults:
      run:
        working-directory: src/react-spa
    steps:
      - uses: actions/checkout@v7
      - name: Set lowercase GHCR owner
        run: echo "GHCR_OWNER=$(echo '${{ github.repository_owner }}' | tr '[:upper:]' '[:lower:]')" >> "$GITHUB_ENV"
      - name: Cleanup current branch image
        if: github.event_name == 'push' && github.ref_type == 'branch'
        continue-on-error: true
        uses: dataaxiom/ghcr-cleanup-action@v1
        with:
          package: react-spa
          delete-tags: ${{ github.ref_name }}
          dry-run: false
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
          images: ${{ env.GHCR_REGISTRY }}/${{ env.GHCR_OWNER }}/react-spa
          tags: |
            type=ref,event=branch
            type=semver,pattern={{version}}
      - name: Set deployment tag
        id: deployment-tag
        run: |
          if [[ "${GITHUB_REF_TYPE}" == "tag" ]]; then
            echo "value=${GITHUB_REF_NAME#v}" >> "$GITHUB_OUTPUT"
          else
            echo "value=${GITHUB_REF_NAME}" >> "$GITHUB_OUTPUT"
          fi
      - name: Build and push
        uses: docker/build-push-action@v7.4.0
        with:
          context: ./src/react-spa
          file: ./src/react-spa/deploy/vm-docker/Dockerfile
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
          GHCR_OWNER: ${{ github.repository_owner }}
          GHCR_USERNAME: ${{ secrets.GHCR_USERNAME }}
          GHCR_TOKEN: ${{ secrets.GHCR_TOKEN }}
          TAG: ${{ needs.test-and-build.outputs.tag }}
          REACT_SPA_HTTP_PORT: ${{ vars.REACT_SPA_HTTP_PORT || '30001' }}
          REACT_SPA_DEPLOY_DIR: ${{ vars.REACT_SPA_DEPLOY_DIR }}
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          port: ${{ secrets.VM_SSH_PORT || 22 }}
          envs: GHCR_OWNER,GHCR_USERNAME,GHCR_TOKEN,TAG,REACT_SPA_HTTP_PORT,REACT_SPA_DEPLOY_DIR
          script: |
            set -euo pipefail
            GHCR_OWNER="$(echo "${GHCR_OWNER}" | tr '[:upper:]' '[:lower:]')"
            cd "${REACT_SPA_DEPLOY_DIR}"
            chmod +x deploy.sh
            export REACT_SPA_HTTP_PORT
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

Before a branch build, `dataaxiom/ghcr-cleanup-action` deletes only `github.ref_name`, which is `main`. It does not match SemVer names or remove package versions still referenced by another tag. The package must grant this repository package Admin access in GHCR Package Settings. Formal `v*` pushes run no cleanup step.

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
- `outputs.tag` passes the deployment tag to the later `deploy` job.

```yaml
concurrency:
  group: ghcr-${{ github.repository }}-react-spa
  cancel-in-progress: false
outputs:
  tag: ${{ steps.deployment-tag.outputs.value }}
```

- `concurrency:` starts serialized execution settings.
- `group:` creates a React-specific queue name in the repository.
- `cancel-in-progress: false` keeps the current run running.
- `outputs:` declares a value that the next job can consume.
- `tag:` names the exposed output.
- `steps.deployment-tag.outputs.value` reads the deployment tag generated by the named step.

### 3.1 Checkout and GHCR owner

`actions/checkout@v7` downloads the selected commit. The next step runs:

```yaml
run: echo "GHCR_OWNER=$(echo '${{ github.repository_owner }}' | tr '[:upper:]' '[:lower:]')" >> "$GITHUB_ENV"
```

GitHub expands the owner, `tr` lowercases it, and `$GITHUB_ENV` exposes the result to later steps.

### 3.2 Cleanup the current branch image

```yaml
- name: Cleanup current branch image
  if: github.event_name == 'push' && github.ref_type == 'branch'
  continue-on-error: true
  uses: dataaxiom/ghcr-cleanup-action@v1
  with:
    package: react-spa
    delete-tags: ${{ github.ref_name }}
    dry-run: false
```

- `name:` gives the cleanup step a readable title.
- `if:` runs only for branch push events.
- `continue-on-error: true` allows a first-run package-not-found error to be reported without stopping build and deployment.
- `github.event_name == 'push'` confirms the trigger is a push.
- `github.ref_type == 'branch'` excludes formal `v*` tag pushes.
- `uses:` runs `dataaxiom/ghcr-cleanup-action` at major version `v1`.
- `with:` supplies cleanup inputs.
- `package: react-spa` explicitly identifies the GHCR package instead of guessing the repository name.
- `delete-tags:` receives `github.ref_name`, which is `main`.
- `dry-run: false` performs real deletion.
- SemVer tags are not selected, and a package version remains if another tag references it.

### 3.3 Install tools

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
if: github.event_name != 'pull_request'
uses: docker/login-action@v4.2.0
```

The condition prevents pull requests from logging in or publishing.

`docker/metadata-action@v6.2.0` uses `id: meta` to generate:

```yaml
tags: |
  type=ref,event=branch
  type=semver,pattern={{version}}
```

- `tags: |` declares a multiline value named `tags`. The `|` tells YAML to pass every following indented line as literal text to `docker/metadata-action`.
- `type=ref,event=branch` uses the current Git ref for branch events. A push to `main` generates the image tag `main`.
- `type=semver,pattern={{version}}` recognizes a semantic-version tag and emits the full version without the leading `v`. A `v1.2.3` tag generates `1.2.3`.
- Pull requests do not publish. Neither rule generates commit-SHA or `latest` tags.

```yaml
context: ./src/react-spa
file: ./src/react-spa/deploy/vm-docker/Dockerfile
push: ${{ github.event_name != 'pull_request' }}
tags: ${{ steps.meta.outputs.tags }}
labels: ${{ steps.meta.outputs.labels }}
cache-from: type=gha
cache-to: type=gha,mode=max
```

- `context` is the Docker build root.
- `file` selects the template Dockerfile.
- Pull requests leave `push` false.
- `tags` and `labels` read the `meta` step outputs.
- Build cache is reused through `cache-from` and `cache-to`.

#### Set the deployment tag

```yaml
- name: Set deployment tag
  id: deployment-tag
  run: |
    if [[ "${GITHUB_REF_TYPE}" == "tag" ]]; then
      echo "value=${GITHUB_REF_NAME#v}" >> "$GITHUB_OUTPUT"
    else
      echo "value=${GITHUB_REF_NAME}" >> "$GITHUB_OUTPUT"
    fi
```

- `name:` gives the shell step a readable title.
- `id: deployment-tag` names the step for `steps.deployment-tag.outputs.value`.
- `run: |` executes the Bash block.
- `GITHUB_REF_TYPE` is `tag` for `v*` pushes and `branch` for branch pushes.
- `[[ "${GITHUB_REF_TYPE}" == "tag" ]]` checks for a tag event.
- `${GITHUB_REF_NAME#v}` removes the leading `v`.
- `echo "value=..." >> "$GITHUB_OUTPUT"` writes the output key and value.
- The `else` branch writes the unchanged branch name.
- `fi` closes the conditional block.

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

`install -d` creates the directory with mode `0755`, owned by the SSH user.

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
  GHCR_OWNER: ${{ github.repository_owner }}
  GHCR_USERNAME: ${{ secrets.GHCR_USERNAME }}
  GHCR_TOKEN: ${{ secrets.GHCR_TOKEN }}
  TAG: ${{ needs.test-and-build.outputs.tag }}
  REACT_SPA_HTTP_PORT: ${{ vars.REACT_SPA_HTTP_PORT || '30001' }}
  REACT_SPA_DEPLOY_DIR: ${{ vars.REACT_SPA_DEPLOY_DIR }}
```

The remote script receives the repository owner, encrypted credentials, exact commit, host port, and deployment path.

```bash
set -euo pipefail
GHCR_OWNER="$(echo "${GHCR_OWNER}" | tr '[:upper:]' '[:lower:]')"
cd "${REACT_SPA_DEPLOY_DIR}"
chmod +x deploy.sh
export REACT_SPA_HTTP_PORT
./deploy.sh
```

The script normalizes the owner, enters the directory, enables execution, exports the port, and runs `deploy.sh`. The other selected variables already exist in the SSH environment.

## Complete deploy script

```bash
#!/usr/bin/env bash
set -euo pipefail

GHCR_OWNER="${GHCR_OWNER:?GHCR_OWNER is required}"
GHCR_USERNAME="${GHCR_USERNAME:?GHCR_USERNAME is required}"
GHCR_TOKEN="${GHCR_TOKEN:?GHCR_TOKEN is required}"
TAG="${TAG:?TAG is required}"
REACT_SPA_HTTP_PORT="${REACT_SPA_HTTP_PORT:-30001}"

printf '%s' "${GHCR_TOKEN}" | docker login ghcr.io -u "${GHCR_USERNAME}" --password-stdin

cat > .env <<EOF
GHCR_OWNER=${GHCR_OWNER}
TAG=${TAG}
REACT_SPA_HTTP_PORT=${REACT_SPA_HTTP_PORT}
EOF

docker rm -f cloud-native-deploy-templates-react-spa >/dev/null 2>&1 || true
docker compose pull
docker compose up -d --remove-orphans --force-recreate
docker image prune -f
```

Read the script as five small stages:

1. `set -euo pipefail` and required-variable expressions validate the execution environment.
2. `docker login` authorizes GHCR access without putting the token in command arguments.
3. `cat > .env` turns the workflow's environment variables into Compose interpolation values.
4. `docker rm -f cloud-native-deploy-templates-react-spa >/dev/null 2>&1 || true` removes this template's old fixed-name container so Compose can recreate the same name safely.
5. `pull`, `up`, and `prune` fetch the commit image, start the isolated service, remove its orphan containers, and clean dangling images.

The top-level `name: cloud-native-deploy-templates-react-spa` in Compose isolates this project from `.NET`. Fixed `container_name` is for stable VM operations; it is not a substitute for Compose project isolation.

For exact file syntax, continue to [Configuration](./configuration) only after the image, Compose, Nginx, and VM update sequence is clear.
