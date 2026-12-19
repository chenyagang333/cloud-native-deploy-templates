# React SPA Configuration

Configure GitHub, the VM, SSH access, GHCR, and the firewall before running the React deployment workflow.

## GitHub Repository Variables

| Variable | Example | Purpose |
|---|---|---|
| `REACT_SPA_DEPLOY_DIR` | `/opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker` | Deployment directory on the VM |
| `HTTP_PORT` | `30001` | Public host port |

## GitHub Repository Secrets

| Secret | Purpose |
|---|---|
| `VM_HOST` | VM IP address or hostname |
| `VM_USER` | SSH username |
| `VM_SSH_PORT` | SSH port, usually `22` |
| `VM_SSH_KEY` | Private SSH key |
| `GHCR_USERNAME` | GitHub username or organization |
| `GHCR_TOKEN` | PAT with `read:packages` |

## Create the GHCR Personal Access Token

Use a Classic PAT for this template:

1. Sign in to GitHub.
2. Click the profile picture in the top-right corner.
3. Open **Settings**.
4. Open **Developer settings** in the left sidebar.
5. Open **Personal access tokens**.
6. Open **Tokens (classic)**.
7. Click **Generate new token**, then **Generate new token (classic)**.
8. Name it `vm-ghcr-read`.
9. Set an expiration date.
10. Select only `read:packages`.
11. Generate the token and copy it immediately.
12. Save the token as the `GHCR_TOKEN` repository secret.

The corresponding GitHub username or organization owner is `GHCR_USERNAME`.

## GitHub Pages

Before the first documentation deployment:

1. Open **Settings** > **Pages**.
2. Set **Source** to **GitHub Actions**.
3. Confirm Actions has repository Pages write permissions.

Save the PAT as a repository secret:

1. Open the repository.
2. Open **Settings** > **Secrets and variables** > **Actions**.
3. Open **Secrets**.
4. Click **New repository secret**.
5. Use `GHCR_TOKEN` as the secret name.
6. Paste the PAT and click **Add secret**.

## SSH and Firewall

Recommended: create or bind an SSH key in the cloud console. Alternative: generate one locally and copy the public key to `~/.ssh/authorized_keys`.

Recommended: configure the VM security group first:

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
