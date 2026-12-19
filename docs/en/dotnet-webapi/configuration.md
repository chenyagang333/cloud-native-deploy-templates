# .NET WebAPI Configuration

Configure GitHub, the VM, SSH access, GHCR, and the firewall before running the deployment workflow.

## GitHub Repository Variables

Add these in **Repository variables** under **Settings** > **Secrets and variables** > **Actions** > **Variables**:

| Variable | Example | Purpose |
|---|---|---|
| `DOTNET_WEBAPI_DEPLOY_DIR` | `/opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker` | VM deployment directory, [view deployable files](./#deployment-files) |
| `DOTNET_WEBAPI_HTTP_PORT` | `30000` | Host port published by Nginx |

## GitHub Repository Secrets

Add these in **Repository secrets** under **Settings** > **Secrets and variables** > **Actions** > **Secrets**:

> **Prepare these values before creating the secrets:**
>
> - `VM_SSH_KEY`: complete [SSH key creation and upload](#ssh-key) first.
> - `GHCR_USERNAME` and `GHCR_TOKEN`: complete [PAT creation](#create-ghcr-pat) first.
> - `VM_HOST`, `VM_USER`, and `VM_SSH_PORT`: get them from the VM IP, login username, and SSH configuration.

| Secret | Purpose |
|---|---|
| `VM_HOST` | VM IP address or hostname |
| `VM_USER` | SSH username |
| `VM_SSH_PORT` | SSH port, usually `22` |
| `VM_SSH_KEY` | Private SSH key |
| `GHCR_USERNAME` | GitHub username or organization |
| `GHCR_TOKEN` | PAT with `read:packages` |

<a id="ssh-key"></a>
### SSH Key

Choose one of these options.

#### Option A: Create or bind a key in the cloud console (recommended)

- **Azure:** Choose an SSH public key when creating the VM, or update the key in the VM password/reset-key settings.
- **Alibaba Cloud:** Create an ECS key pair and bind it to the instance.
- **Tencent Cloud:** Create or import an SSH key in CVM/Lighthouse and bind it to the instance.

After creating the key:

1. Download and securely store the private key.
2. Confirm the VM username allowed to log in.
3. Test: `ssh -i deploy-vm-key <username>@<VM_HOST>`.
4. Store the private-key contents in `VM_SSH_KEY`.
5. Never commit or share the private key.

#### Option B: Generate locally and upload the public key

Linux, macOS, or Windows PowerShell:

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-dotnet-deploy"
```

Linux/macOS:

```bash
ssh-copy-id -i deploy-vm-key.pub <username>@<VM_HOST>
```

Windows PowerShell:

```powershell
Get-Content .\deploy-vm-key.pub | ssh <username>@<VM_HOST> "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys"
```

`deploy-vm-key` is the private key and `deploy-vm-key.pub` is the public key. Upload the public key through the cloud console or `authorized_keys`; store only the private key in `VM_SSH_KEY`.

<a id="create-ghcr-pat"></a>
### Create the GHCR Personal Access Token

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

## Docker and VM

Follow the [Ubuntu Docker Engine installation guide in Learn](https://learn.zzxwzj.com/cloud-native/docker/engine/install/ubuntu), reconnect to the VM, and verify:

```bash
docker ps
docker compose version
```

The deployment directory and container network are created automatically by GitHub Actions and Docker Compose.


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
