# .NET WebAPI Configuration

Configure GitHub, the VM, SSH access, GHCR, and the firewall before running the deployment workflow.

## GitHub Repository Variables

Add these under **Settings > Secrets and variables > Actions > Variables**:

| Variable | Example | Purpose |
|---|---|---|
| `DOTNET_WEBAPI_DEPLOY_DIR` | `/opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker` | Deployment directory on the VM |
| `HTTP_PORT` | `30000` | Host port published by Nginx |

## GitHub Repository Secrets

Add these under **Settings > Secrets and variables > Actions > Secrets**:

| Secret | Purpose |
|---|---|
| `VM_HOST` | VM IP address or hostname |
| `VM_USER` | SSH username |
| `VM_SSH_PORT` | SSH port, usually `22` |
| `VM_SSH_KEY` | Private SSH key |
| `GHCR_USERNAME` | GitHub username or organization |
| `GHCR_TOKEN` | PAT with `read:packages` |

## Create the GHCR Personal Access Token

For a small team or beginner setup, use a Classic PAT:

1. Sign in to GitHub.
2. Click the profile picture in the top-right corner.
3. Open **Settings**.
4. In the left sidebar, open **Developer settings**.
5. Open **Personal access tokens**.
6. Open **Tokens (classic)**.
7. Click **Generate new token**, then choose **Generate new token (classic)**.
8. Enter a name such as `vm-ghcr-read`.
9. Optionally set an expiration date. Never choose a non-expiring token for a production VM.
10. Select only `read:packages`.
11. Click **Generate token**.
12. Copy the token immediately and store it in `GHCR_TOKEN`. GitHub shows it only once.

Use the PAT username as `GHCR_USERNAME`.

Do not put the PAT in repository files, Docker Compose, `.env`, screenshots, or chat messages.

Then save it in GitHub:

1. Open the repository.
2. Open **Settings**.
3. Open **Secrets and variables**.
4. Open **Actions**.
5. Open the **Secrets** tab.
6. Click **New repository secret**.
7. Enter `GHCR_TOKEN` as the name.
8. Paste the PAT into **Secret**.
9. Click **Add secret**.

## SSH Key

Recommended: create or bind an SSH key in Azure, Alibaba Cloud, or Tencent Cloud VM settings.

Alternative: generate a key locally:

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-dotnet-deploy"
```

Copy the public key to the VM with `ssh-copy-id`, Windows PowerShell `Get-Content`, or the cloud console key-pair settings.

Store the private key only in `VM_SSH_KEY`.

## Docker and VM

Follow the Ubuntu Docker Engine installation guide in Learn, reconnect to the VM, and verify:

```bash
docker ps
docker compose version
```

The deployment directory and container network are created automatically by GitHub Actions and Docker Compose.

## GitHub Pages

Before the first documentation deployment:

1. Open the repository.
2. Open **Settings**.
3. Open **Pages**.
4. Under **Build and deployment**, set **Source** to **GitHub Actions**.
5. Keep the repository's Actions workflow permissions able to write Pages.

The workflow also passes `enablement: true` to `actions/configure-pages`, so it can enable Pages when repository permissions allow it.

## Firewall

Prefer the cloud provider security group:

| Purpose | Port | Source |
|---|---|---|
| SSH | `22/tcp` | Current workstation or trusted office network |
| .NET WebAPI | `30000/tcp` | Public or controlled private network |
| HTTPS | `443/tcp` | Public when HTTPS is configured |

Optionally add UFW rules as a second host-layer firewall:

```bash
sudo ufw allow 22/tcp
sudo ufw allow 30000/tcp
sudo ufw enable
```
