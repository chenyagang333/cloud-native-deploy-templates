# .NET WebAPI: GitHub and VM configuration guide

[English](CONFIGURATION.md) | [中文](CONFIGURATION.zh-CN.md)

This guide covers the configuration required before running `dotnet-webapi-vm-docker.yml`.

## 1. Prepare Docker package access

GitHub Actions builds and pushes the API image to GitHub Container Registry (GHCR).

1. Open the repository's **Settings**.
2. Open **Actions** > **General**.
3. Set **Workflow permissions** to **Read and write permissions**.
4. Open **Packages** under the repository owner's package settings.
5. Create or confirm the `dotnet-webapi` package.
6. Set package visibility according to your deployment requirements.
7. Grant the repository read/write access to the package.

The workflow uses `GITHUB_TOKEN` to publish the package. The VM uses a separate read credential.

## 2. Create a read credential for the VM

Create a GitHub Personal Access Token (PAT) with package read access.

- Fine-grained PAT: grant repository/package access with `read:packages`.
- Classic PAT: enable `read:packages`.

Do not place the PAT in Dockerfiles, Compose files, or repository code.

## 3. Create an SSH key for GitHub Actions

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-deploy"
ssh-copy-id -i deploy-vm-key.pub <VM_USER>@<VM_HOST>
```

If `ssh-copy-id` is unavailable, append the public key to `~/.ssh/authorized_keys`:

```bash
chmod 700 ~/.ssh
chmod 600 ~/.ssh/authorized_keys
```

Keep `deploy-vm-key` private. It becomes `VM_SSH_KEY`.

## 4. Create GitHub repository variables

Open **Settings** > **Secrets and variables** > **Actions** > **Variables** and add:

| Variable | Example | Purpose |
|---|---|---|
| `DOTNET_WEBAPI_DEPLOY_DIR` | `/opt/deploy/dotnet-webapi` | API deployment directory on the VM |

Create an environment in GitHub if environment-scoped variables are preferred.

## 5. Create GitHub repository secrets

Open **Secrets and variables** > **Actions** > **Secrets** and add:

| Secret | Value |
|---|---|
| `VM_HOST` | VM IP address or hostname |
| `VM_USER` | Linux user used by SSH |
| `VM_SSH_PORT` | SSH port, normally `22` |
| `VM_SSH_KEY` | Private key generated in step 3 |
| `GHCR_USERNAME` | GitHub username or organization owner |
| `GHCR_TOKEN` | PAT with `read:packages` |

## 6. Prepare the VM

```bash
ssh <VM_USER>@<VM_HOST>
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```

Reconnect to apply the Docker group change, then create the deployment directory:

```bash
sudo mkdir -p /opt/deploy/dotnet-webapi
sudo chown "$USER:$USER" /opt/deploy/dotnet-webapi
```

Create the shared Docker network:

```bash
docker network create template-deployment
```

The deployment script creates this network automatically if it is missing.

## 7. Configure firewall access

Allow SSH:

```bash
sudo ufw allow 22/tcp
sudo ufw enable
sudo ufw status
```

Restrict SSH to trusted source addresses when possible. If a reverse proxy will expose the API, open only the proxy ports publicly instead of directly exposing container port `8080`.

## 8. Run the workflow

1. Push a change under `src/dotnet-webapi/**`.
2. Open **Actions** in GitHub.
3. Select `Deploy .NET WebAPI to VM with Docker`.
4. Use **Run workflow** for a manual deployment from `main`.

## 9. Verify deployment

```bash
cd /opt/deploy/dotnet-webapi
docker compose ps
docker logs dotnet-webapi
docker exec dotnet-webapi dotnet --list-runtimes
```

The health check is also reachable from a reverse proxy or internal Docker network. The container listens on port `8080`; `EXPOSE 8080` documents that port but does not publish it to the host.

## 10. Optional reverse proxy and HTTPS

Configure a reverse proxy for public HTTPS traffic:

- Listen on port `443` for HTTPS.
- Forward API paths to the container port `8080`.
- Preserve `X-Forwarded-For` and `X-Forwarded-Proto`.

The API accepts forwarded headers in `Program.cs`. The repository does not configure the reverse proxy or certificates.

## 11. Rollback

Images use immutable Git commit SHA tags.

```bash
cd /opt/deploy/dotnet-webapi
export GHCR_OWNER="<github-owner>"
export TAG="<previous-commit-sha>"
docker compose pull
docker compose up -d --force-recreate
```
