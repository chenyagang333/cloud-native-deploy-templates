# React SPA Configuration

Configure GitHub, the VM, SSH access, Docker Hub, and the firewall before running the React deployment workflow.

## GitHub Repository Variables

Add these in **Repository variables** under **Settings** > **Secrets and variables** > **Actions** > **Variables**:

| Variable | Example | Purpose |
|---|---|---|
| `REACT_SPA_DEPLOY_DIR` | `/opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker` | VM deployment directory, [view deployable files](./#deployment-files) |
| `REACT_SPA_HTTP_PORT` | `30001` | Public host port |
| `DOCKERHUB_USERNAME` | `your-dockerhub-username` | Docker Hub username (stored as a Variable so `outputs.image` is not masked across jobs) |

## GitHub Repository Secrets

Add these in **Repository secrets** under **Settings** > **Secrets and variables** > **Actions** > **Secrets**:

> **Prepare these values before creating the secrets:**
>
> - `VM_SSH_KEY`: complete [SSH key creation and upload](#ssh-key) first.
> - `VM_HOST`, `VM_USER`, and `VM_SSH_PORT`: get them from the VM IP, login username, and SSH configuration.
> - `DOCKERHUB_TOKEN`: create a Docker Hub Personal Access Token (**Read, Write, & Delete**) under Docker Hub **Account Settings** > **Personal access tokens**.
> - This template's Docker Hub repositories are **Public**, so the VM does **not** need Docker Hub credentials to pull images.

| Secret | Purpose |
|---|---|
| `VM_HOST` | VM IP address or hostname |
| `VM_USER` | SSH username |
| `VM_SSH_PORT` | SSH port, usually `22` |
| `VM_SSH_KEY` | Private SSH key |
| `DOCKERHUB_TOKEN` | Docker Hub Personal Access Token for pushing images |

<a id="ssh-key"></a>
### SSH Key

Choose one of these options.

#### Option A: Create or bind a key in the cloud console (recommended)

- **Azure:** Choose an SSH public key when creating the VM or update it in the VM reset-key settings.
- **Alibaba Cloud:** Create an ECS key pair and bind it to the instance.
- **Tencent Cloud:** Create or import an SSH key in CVM/Lighthouse and bind it to the instance.

Download the private key and test:

```bash
ssh -i deploy-vm-key <username>@<VM_HOST>
```

#### Option B: Generate locally and upload the public key

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-react-deploy"
```

Linux/macOS:

```bash
ssh-copy-id -i deploy-vm-key.pub <username>@<VM_HOST>
```

Windows PowerShell:

```powershell
Get-Content .\deploy-vm-key.pub | ssh <username>@<VM_HOST> "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys"
```

Store the private key in `VM_SSH_KEY`. Upload the public key through the cloud console or append it to `~/.ssh/authorized_keys`.

<a id="public-dockerhub-repo"></a>
### Set the Docker Hub Repository Visibility to Public

Docker Hub creates new repositories as Public by default (unless your organization defaults to Private). Verify once that `<DOCKERHUB_USERNAME>/cloud-native-deploy-templates-react-spa` is **Public** so the VM can pull images without logging in:

1. Sign in to [Docker Hub](https://hub.docker.com/).
2. Open the `cloud-native-deploy-templates-react-spa` repository.
3. Open **Settings** and confirm the repository visibility is **Public**.
4. Make sure the token stored in `DOCKERHUB_TOKEN` has **Read, Write, & Delete** permission (required to delete existing branch tags via the Docker Hub HTTP API).

## Docker and VM

Follow the [Ubuntu Docker Engine installation guide in Learn](https://learn.zzxwzj.com/cloud-native/docker/engine/install/ubuntu), reconnect to the VM, and verify:

```bash
docker ps
docker compose version
```

The deployment directory is created automatically by GitHub Actions, and Docker Compose pulls and recreates containers.

## Firewall

Configure the VM security group first:

| Purpose | Port | Source |
|---|---|---|
| SSH | `22/tcp` | Trusted workstation or office network |
| React | `30001/tcp` | Public or controlled private network |
| HTTPS | `443/tcp` | Public, only if HTTPS is configured |

Optional UFW configuration:

```bash
sudo ufw allow 22/tcp
sudo ufw allow 30001/tcp
sudo ufw enable
```
