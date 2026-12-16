# .NET WebAPI: Beginner GitHub and VM Setup Guide

[English](CONFIGURATION.md) | [中文](CONFIGURATION.zh-CN.md)

This guide explains how to configure GitHub Actions and a Linux VM so the .NET WebAPI is built by GitHub, stored in GHCR, and run on the VM with Docker Compose.

## Before You Start

You need:

- A GitHub repository containing this project.
- A Linux VM with an SSH-enabled account.
- Docker and Docker Compose installed on the VM.
- Permission to create a VM deployment directory.
- GitHub permission to create variables and secrets.

The API container listens internally on port `8080` and is published to the VM with `API_HTTP_PORT`, defaulting to `8080`.

## Part 1: GitHub package permissions

### 1. Allow GitHub Actions to publish packages

1. Open the GitHub repository.
2. Click **Settings**.
3. Click **Actions** > **General**.
4. Under **Workflow permissions**, select **Read and write permissions**.
5. Click **Save**.

This permits the workflow's built-in `GITHUB_TOKEN` to push `dotnet-webapi` to GHCR.

### 2. Check package access

After the first workflow run:

1. Open **Packages** for the repository owner.
2. Open `dotnet-webapi`.
3. Open **Package settings**.
4. Set visibility and repository access according to your security requirements.

For private packages, grant the VM account read access. The VM authenticates with `GHCR_USERNAME` and `GHCR_TOKEN`.

## Part 2: Create a PAT for the VM

Create a GitHub Personal Access Token that can read packages.

Fine-grained PAT:

1. Open GitHub profile **Settings**.
2. Open **Developer settings**.
3. Open **Personal access tokens**.
4. Open **Fine-grained tokens**.
5. Generate a token for the repository or organization.
6. Grant `read:packages`.

Classic PAT:

1. Open **Tokens (classic)**.
2. Generate a token.
3. Select `read:packages`.

Copy the token immediately and do not commit or share it.

## Part 3: Create an SSH key

On the workstation:

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-dotnet-deploy"
```

Copy the public key to the VM:

```bash
ssh-copy-id -i deploy-vm-key.pub <VM_USER>@<VM_HOST>
```

If `ssh-copy-id` is unavailable:

```bash
mkdir -p ~/.ssh
nano ~/.ssh/authorized_keys
chmod 700 ~/.ssh
chmod 600 ~/.ssh/authorized_keys
```

Paste the contents of `deploy-vm-key.pub` into `authorized_keys`.

Test login:

```bash
ssh -i deploy-vm-key <VM_USER>@<VM_HOST>
```

Keep `deploy-vm-key` private. GitHub Actions needs it to connect as `VM_SSH_KEY`.

## Part 4: Add GitHub repository variables

Open **Repository Settings** > **Secrets and variables** > **Actions** > **Variables**.

Add:

| Variable | Example | Meaning |
|---|---|---|
| `DOTNET_WEBAPI_DEPLOY_DIR` | `/opt/deploy/dotnet-webapi` | Directory on the VM containing API deployment files |
| `API_HTTP_PORT` | `8080` | VM host port mapped to container port `8080` |

Create each variable with **New repository variable**.

Do not place private keys or PATs in variables.

## Part 5: Add GitHub repository secrets

Open **Repository Settings** > **Secrets and variables** > **Actions** > **Secrets**.

Add:

| Secret | Value |
|---|---|
| `VM_SSH_KEY` | Complete private `deploy-vm-key` contents |
| `VM_HOST` | VM IP address or hostname |
| `VM_USER` | SSH username |
| `VM_SSH_PORT` | SSH port, normally `22` |
| `GHCR_USERNAME` | GitHub username or lowercase organization name |
| `GHCR_TOKEN` | PAT with `read:packages` |

To view the private key:

```bash
cat deploy-vm-key
```

Copy from the first private-key line through the final private-key line.

## Part 6: Prepare the Linux VM

Connect:

```bash
ssh -i deploy-vm-key <VM_USER>@<VM_HOST>
```

### Install Docker

```bash
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```

Disconnect and reconnect:

```bash
exit
ssh -i deploy-vm-key <VM_USER>@<VM_HOST>
```

Verify:

```bash
docker ps
docker compose version
```

### Create the deployment directory

```bash
sudo mkdir -p /opt/deploy/dotnet-webapi
sudo chown "$USER:$USER" /opt/deploy/dotnet-webapi
```

The workflow copies `docker-compose.yml`, `.env.example`, and `deploy.sh` here automatically.

### Create the shared Docker network

```bash
docker network create template-deployment
```

The API deployment script automatically creates this network if it is missing.

The network is used so a reverse proxy or another container can reach the API.

## Part 7: Configure firewall and SSH

Allow SSH:

```bash
sudo ufw allow 22/tcp
sudo ufw enable
sudo ufw status
```

Allow the configured API host port:

```bash
sudo ufw allow 8080/tcp
```

If `API_HTTP_PORT` uses a different value, replace `8080` with that value.

Open `80` and `443` only for a reverse proxy that protects and routes HTTP/HTTPS traffic.

Also configure cloud security group rules.

## Part 8: Run the workflow

1. Push a change under `src/dotnet-webapi/**` to `main`.
2. Open **Actions**.
3. Select **Deploy .NET WebAPI to VM with Docker**.
4. Choose **Run workflow** for a manual deployment.

Pull requests build and test the API but do not publish or deploy it.

The deploy job:

1. Copies the API deployment unit to `DOTNET_WEBAPI_DEPLOY_DIR`.
2. Logs in to GHCR on the VM.
3. Creates `.env` with the GitHub owner and commit SHA.
4. Pulls `ghcr.io/<owner>/dotnet-webapi:<commit-sha>`.
5. Recreates the `dotnet-webapi` container.

## Part 9: Verify the deployment

On GitHub:

1. Open **Actions**.
2. Open the latest workflow run.
3. Confirm build and deploy complete successfully.

On the VM:

```bash
cd /opt/deploy/dotnet-webapi
docker compose ps
docker compose logs --tail=100 api
docker ps --filter name=dotnet-webapi
curl -i http://127.0.0.1:8080/health
```

Check the API through a reverse proxy or from another container on `template-deployment`:

```bash
docker run --rm --network template-deployment curlimages/curl:latest \
  curl -i http://dotnet-webapi:8080/health
```

From another workstation, use `http://<VM_HOST>:<API_HTTP_PORT>/health`. For the default value, use `http://<VM_HOST>:8080/health`.

## Part 10: Configure a reverse proxy

A public API usually needs HTTPS. A reverse proxy should:

- Listen on VM port `80` or `443`.
- Route `/api/` or a chosen path to `dotnet-webapi:8080`.
- Preserve `X-Forwarded-For`.
- Preserve `X-Forwarded-Proto`.
- Terminate TLS and redirect HTTP to HTTPS.

Because the API container is on `template-deployment`, connect the reverse-proxy container to the same network.

The application already reads forwarded headers in `Program.cs`, but this repository does not configure Nginx, certificates, DNS, or hosting providers.

## Part 11: Roll back

Find a previous commit SHA from GitHub.

```bash
cd /opt/deploy/dotnet-webapi
export GHCR_OWNER="<github-owner-in-lowercase>"
export TAG="<previous-full-or-short-commit-sha>"
docker compose pull
docker compose up -d --force-recreate
```
