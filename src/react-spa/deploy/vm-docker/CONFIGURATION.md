# React SPA: Beginner GitHub and VM Setup Guide

[English](CONFIGURATION.md) | [中文](CONFIGURATION.zh-CN.md)

This guide explains how to configure GitHub Actions and a Linux VM so this React SPA is built by GitHub, stored in GHCR, and deployed with Docker Compose.

## Before You Start

You need:

- A GitHub repository containing this project.
- A Linux VM with a public IP address or hostname.
- SSH access to the VM.
- Permission to open VM firewall ports.
- A GitHub account that can create repository variables and secrets.

The deployment uses ports:

| Port | Purpose |
|---|---|
| `22` | SSH used by GitHub Actions |
| `30001` | React SPA HTTP traffic |
| `443` | HTTPS, optional |

The React container listens internally on port `80` and is published through `HTTP_PORT`, defaulting to `30001`.

## Part 1: GitHub package permissions

### 1. Allow GitHub Actions to publish packages

1. Open the repository on GitHub.
2. Click **Settings**.
3. Click **Actions** in the left menu.
4. Click **General**.
5. Under **Workflow permissions**, select **Read and write permissions**.
6. Click **Save**.

This allows the workflow's built-in `GITHUB_TOKEN` to push `react-spa` to GHCR.

### 2. Check package access

After the first workflow successfully publishes a package:

1. Open the repository on GitHub.
2. Click **Packages** from the repository or account page.
3. Open `react-spa`.
4. Open **Package settings**.
5. Keep public visibility only if the VM and public users should be able to pull it without GitHub authentication.
6. For a private package, grant the repository or account package read access.

The VM still uses `GHCR_USERNAME` and `GHCR_TOKEN` to log in. The GitHub Actions publishing step uses `GITHUB_TOKEN`.

## Part 2: Create a GitHub PAT for VM image pulling

Create a Personal Access Token that can read packages.

### Recommended: Classic PAT

Create only one Classic PAT for this tutorial. Do not create both a Fine-grained PAT and a Classic PAT.

1. Open **Settings** > **Developer settings** > **Personal access tokens** > **Tokens (classic)**.
2. Generate a new token.
3. Select `read:packages`.
4. Copy the token immediately.

Do not put this token in Git, Dockerfile, Compose, `.env`, or screenshots.

## Part 3: Create or upload an SSH key

Choose one of these options.

### Option A: Create or bind a key in the cloud console (recommended)

Azure, Alibaba Cloud, and Tencent Cloud generally support SSH key pairs:

- Azure: choose SSH public key when creating the VM or update it in the VM password/reset-key feature.
- Alibaba Cloud: create an ECS key pair and bind it to the instance.
- Tencent Cloud: create or import an SSH key in CVM/Lighthouse and bind it to the instance.

Download and store the private key securely. The console stores or binds the public key.

### Option B: Generate a key locally

Run this on the workstation:

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-react-deploy"
```

Press Enter to accept the defaults. This creates:

- `deploy-vm-key`: private key.
- `deploy-vm-key.pub`: public key.

Upload `deploy-vm-key.pub` in the cloud console, or use the following methods.

### Add the public key to the VM: choose one option

Windows 10/11 normally includes the built-in OpenSSH client. Check it in PowerShell:

```powershell
ssh -V
```

If it prints an OpenSSH version, you can connect from this Windows computer. First test normal password login:

```powershell
ssh <VM_USER>@<VM_HOST>
```

If this connection asks for a password and succeeds, public-key setup can continue.

#### Option B1: Automatic public-key copy (recommended)

Use this for Linux/macOS with `ssh-copy-id`, or Windows 10/11 with PowerShell and OpenSSH.

On Linux or macOS:

```bash
ssh-copy-id -i deploy-vm-key.pub <VM_USER>@<VM_HOST>
```

On Windows 10/11 PowerShell:

```powershell
Get-Content .\deploy-vm-key.pub | ssh <VM_USER>@<VM_HOST> "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys"
```

The SSH connection prompts for the VM password. Do not put the password in the command.

Replace `<VM_USER>` with the Linux SSH username and `<VM_HOST>` with the VM IP address or hostname.

#### Option B2: Manual public-key copy (fallback)

Use this if automatic copying is unavailable or you want to inspect the file manually.

1. Read the public key on your workstation:

   Windows PowerShell:

   ```powershell
   Get-Content .\deploy-vm-key.pub
   ```

   Linux or macOS:

   ```bash
   cat deploy-vm-key.pub
   ```

2. Log in to the VM with its password:

   ```bash
   ssh <VM_USER>@<VM_HOST>
   ```

3. Create the directory and open the authorization file:

   ```bash
   mkdir -p ~/.ssh
   nano ~/.ssh/authorized_keys
   ```

4. Paste the complete public-key line from step 1 at the end of the file.

5. Save and exit `nano`:

   - Press `Ctrl+O`, then `Enter`.
   - Press `Ctrl+X` to exit.

6. Set permissions:

   ```bash
   chmod 700 ~/.ssh
   chmod 600 ~/.ssh/authorized_keys
   ```

Test login:

```bash
ssh -i deploy-vm-key <VM_USER>@<VM_HOST>
```

Keep `deploy-vm-key` private. The `.pub` file is not a secret and is safe to place on the VM.

## Part 4: Add GitHub repository variables

Open **Repository Settings** > **Secrets and variables** > **Actions** > **Variables**.

Add:

| Variable | Example | Meaning |
|---|---|---|
| `REACT_SPA_DEPLOY_DIR` | `/opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker` | Directory on the VM containing the deployment files |
| `HTTP_PORT` | `30001` | Public VM port that maps to container port `80` |

For each variable:

1. Click **New repository variable**.
2. Enter the exact name.
3. Enter the value.
4. Click **Add variable**.

Do not store SSH private keys or the PAT in variables. Variables are not encrypted secrets.

## Part 5: Add GitHub repository secrets

Open **Repository Settings** > **Secrets and variables** > **Actions** > **Secrets**.

Add:

| Secret | Value |
|---|---|
| `VM_SSH_KEY` | Complete contents of the private `deploy-vm-key` file |
| `VM_HOST` | VM IP address or hostname |
| `VM_USER` | SSH username |
| `VM_SSH_PORT` | SSH port, normally `22` |
| `GHCR_USERNAME` | GitHub username or lowercase organization name |
| `GHCR_TOKEN` | PAT with `read:packages` |

To add `VM_SSH_KEY`:

```bash
cat deploy-vm-key
```

Copy everything from `-----BEGIN OPENSSH PRIVATE KEY-----` through `-----END OPENSSH PRIVATE KEY-----`, including both lines.

For `VM_SSH_PORT`, use the repository variable instead of a secret unless you need environment-specific encryption.

## Part 6: Prepare the Linux VM

Connect to the VM:

```bash
ssh -i deploy-vm-key <VM_USER>@<VM_HOST>
```

### Install Docker

Follow <a href="https://learn.zzxwzj.com/cloud-native/docker/engine/install/ubuntu" target="_blank" rel="noopener noreferrer">Install Docker Engine on Ubuntu</a> to install Docker Engine and Docker Compose, then reconnect to the VM so Docker group membership takes effect.

The deployment workflow uses passwordless `sudo install -d` to create the deployment directory. Configure least-privilege sudoers access for `VM_USER` instead of granting unrestricted sudo access.

## Part 7: Open VM firewall ports

Recommended: configure the cloud provider security group or network ACL first:

| Purpose | Protocol/port | Source |
|---|---|---|
| SSH | TCP `22` | Restrict to the current workstation or trusted office network |
| React | TCP `30001` | Public or controlled private network |
| HTTPS | TCP `443` | Public, only if HTTPS is configured |

Cloud security groups usually apply outside the VM. The host firewall is optional.

Optional: configure Ubuntu UFW as a second host-layer firewall:

```bash
sudo ufw allow 22/tcp
sudo ufw allow 30001/tcp
sudo ufw enable
sudo ufw status
```

If using port `443` with HTTPS, also run:

```bash
sudo ufw allow 443/tcp
```

Open matching ports in the cloud provider firewall or security group.

## Part 8: Run the workflow

Push a change under `src/react-spa/**` to `main`, or run manually:

1. Open the repository.
2. Click **Actions**.
3. Select **Deploy React SPA to VM with Docker**.
4. Click **Run workflow**.
5. Select `main`.
6. Click the green **Run workflow** button.

Pull requests build and validate only. They do not publish or deploy.

GitHub Actions builds the image and pushes tags such as:

- Full commit SHA.
- Short commit SHA prefixed with `sha-`.
- `latest`, for pushes to `main`.

The deploy job copies the React deployment files to `REACT_SPA_DEPLOY_DIR`, logs in to GHCR on the VM, pulls the commit-SHA image, and recreates the container.

## Part 9: Verify the deployment

On GitHub:

1. Open **Actions**.
2. Open the latest workflow run.
3. Confirm both the build and deploy jobs complete successfully.

On the VM:

```bash
cd /opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker
docker compose ps
docker compose logs --tail=100 web
docker ps --filter name=cloud-native-deploy-templates-react-spa
curl -I http://127.0.0.1:30001/
```

From a browser or workstation, use `http://<VM_HOST>:30001/`.

