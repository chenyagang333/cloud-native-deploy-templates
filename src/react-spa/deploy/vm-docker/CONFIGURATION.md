# React SPA: GitHub and VM configuration guide

[English](CONFIGURATION.md) | [中文](CONFIGURATION.zh-CN.md)

This guide covers the configuration required before running `react-spa-vm-docker.yml`.

## 1. Prepare Docker package access

GitHub Actions builds and pushes images to GitHub Container Registry (GHCR).

1. Open the repository's **Settings**.
2. Open **Actions** > **General**.
3. Set **Workflow permissions** to **Read and write permissions**.
4. Open **Packages** under the repository owner's package settings.
5. Create or confirm these packages:
   - `react-spa`
6. Set package visibility according to your deployment needs.
7. Grant the repository read/write access to each package.

The workflows use `GITHUB_TOKEN` to publish packages. The VM uses a separate read credential.

## 2. Create a read credential for the VM

Create a GitHub Personal Access Token (PAT) that can read GHCR packages.

For a fine-grained PAT, grant repository/package access with:

- `read:packages`

For a classic PAT, enable:

- `read:packages`

Record both values:

- The GitHub username or organization account.
- The PAT value.

Do not place the PAT in repository files or Docker Compose files.

## 3. Create an SSH key for GitHub Actions

On a trusted workstation:

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-deploy"
```

Copy the public key to the VM:

```bash
ssh-copy-id -i deploy-vm-key.pub <VM_USER>@<VM_HOST>
```

If `ssh-copy-id` is unavailable, append `deploy-vm-key.pub` to the VM user's `~/.ssh/authorized_keys` and set permissions:

```bash
chmod 700 ~/.ssh
chmod 600 ~/.ssh/authorized_keys
```

Keep `deploy-vm-key` private. It becomes the `VM_SSH_KEY` repository secret.

## 4. Create GitHub repository variables

Open **Settings** > **Secrets and variables** > **Actions** > **Variables**, then add:

| Variable | Example | Purpose |
|---|---|---|
| `REACT_SPA_DEPLOY_DIR` | `/opt/deploy/react-spa` | React deployment directory on the VM |
| `HTTP_PORT` | `80` | Host port exposed by React Nginx |

Create environment variables if you use a GitHub Environment; otherwise repository variables are sufficient.

## 5. Create GitHub repository secrets

Open **Secrets and variables** > **Actions** > **Secrets**, then add:

| Secret | Value |
|---|---|
| `VM_HOST` | VM IP address or hostname |
| `VM_USER` | Linux user used by SSH |
| `VM_SSH_PORT` | SSH port, normally `22` |
| `VM_SSH_KEY` | Private key generated in step 3 |
| `GHCR_USERNAME` | GitHub username or organization owner |
| `GHCR_TOKEN` | PAT with `read:packages` |

Secrets are encrypted by GitHub Actions and should never be committed to the repository.

## 6. Prepare the VM

Connect as a user with sudo access:

```bash
ssh <VM_USER>@<VM_HOST>
```

Install Docker and Docker Compose:

```bash
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```

Log out and reconnect so the Docker group assignment takes effect.

Create deployment directories:

```bash
sudo mkdir -p /opt/deploy/react-spa
sudo chown "$USER:$USER" /opt/deploy/react-spa
```

## 7. Configure firewall and ports

On Ubuntu:

```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw enable
sudo ufw status
```

Also open these ports in the cloud provider or physical network firewall:

- TCP `22` for SSH.
- TCP `80` for React HTTP traffic.
- TCP `443` when HTTPS is configured.

Restrict SSH access to trusted source addresses when possible.

## 8. Run the deployment workflow

1. Push a change under `src/react-spa/**`.
2. Open **Actions** in GitHub.
3. Select `Deploy React SPA to VM with Docker`.
4. Confirm that the pull request validation workflow uses a successful build.
5. For a manual run, select **Run workflow** and choose `main`.

Pushes to `main` and manual runs publish the image and deploy it to the VM.

## 9. Verify deployment

React SPA:

```bash
curl -I http://<VM_HOST>:<HTTP_PORT>/
docker ps --filter name=react-spa
docker logs react-spa
```

## 10. Optional HTTPS and domain configuration

For a public deployment, configure DNS for a domain or subdomain and add an HTTPS reverse proxy in front of Docker. The proxy should:

- Forward port `80` traffic to the React container or HTTP redirect target.
- Terminate HTTPS on port `443`.
- Route application API paths to the `.NET API` container if the API is deployed behind the same proxy.

## 11. Rollback

Both workflows tag images with immutable Git commit SHAs.

To run a previous React image:

```bash
cd /opt/deploy/react-spa
export GHCR_OWNER="<github-owner>"
export TAG="<previous-commit-sha>"
export HTTP_PORT="80"
docker compose pull
docker compose up -d --force-recreate
```

