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

This is a standalone WebAPI template. The API listens internally on port `8080` and is not published directly to the VM. The Nginx container in the same Compose application publishes `HTTP_PORT`, defaulting to `30000:80`.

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

Recommended: Classic PAT.

Create only one Classic PAT for this tutorial. Do not create both a Fine-grained PAT and a Classic PAT.

1. Open **Tokens (classic)**.
2. Generate a token.
3. Select `read:packages`.

Copy the token immediately and do not commit or share it.

## Part 3: Create or upload an SSH key

Choose one of these options.

### Option A: Create and bind a key in the cloud console (recommended)

Azure, Alibaba Cloud, Tencent Cloud, and other VM providers usually support SSH keys:

- Azure: choose SSH public key when creating the VM, or use the VM password/reset-key feature to update the key.
- Alibaba Cloud: create an ECS key pair and bind it to the instance.
- Tencent Cloud: create or import an SSH key in CVM/Lighthouse, then bind it to the instance.

Download and securely store the generated private key. The console stores or binds the public key.

### Option B: Generate a key locally

On the workstation:

```bash
ssh-keygen -t ed25519 -f deploy-vm-key -C "github-actions-dotnet-deploy"
```

Windows 10/11 normally includes the built-in OpenSSH client. Check it in PowerShell:

```powershell
ssh -V
```

If it prints an OpenSSH version, you can connect from this Windows computer. First test normal password login:

```powershell
ssh <VM_USER>@<VM_HOST>
```

If this connection asks for a password and succeeds, public-key setup can continue.

You can upload `deploy-vm-key.pub` through the cloud console key-pair settings, or copy it with the following methods.

#### Option B1: Automatic public-key copy (recommended)

On Linux or macOS:

```bash
ssh-copy-id -i deploy-vm-key.pub <VM_USER>@<VM_HOST>
```

On Windows 10/11 PowerShell:

```powershell
Get-Content .\deploy-vm-key.pub | ssh <VM_USER>@<VM_HOST> "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys"
```

The first SSH connection prompts for the VM password. Do not put the password in the command.

#### Option B2: Manual public-key copy (fallback)

1. Read the public key on the workstation:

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
   - Press `Ctrl+X`.

6. Set permissions:

   ```bash
   chmod 700 ~/.ssh
   chmod 600 ~/.ssh/authorized_keys
   ```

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
| `DOTNET_WEBAPI_DEPLOY_DIR` | `/opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker` | Directory on the VM containing API deployment files |
| `HTTP_PORT` | `30000` | VM host port published by Nginx |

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

Follow <a href="https://learn.zzxwzj.com/cloud-native/docker/engine/install/ubuntu" target="_blank" rel="noopener noreferrer">Install Docker Engine on Ubuntu</a> to install Docker Engine and Docker Compose, then reconnect to the VM so Docker group membership takes effect.

The deployment workflow uses passwordless `sudo install -d` to create the deployment directory. Configure least-privilege sudoers access for `VM_USER` instead of granting unrestricted sudo access.

## Part 7: Configure firewall and SSH

Recommended: configure the cloud provider security group or network ACL first:

| Purpose | Protocol/port | Source |
|---|---|---|
| SSH | TCP `22` | Restrict to the current workstation or trusted office network |
| Web API | TCP `30000` | Public or controlled private network |
| HTTPS | TCP `443` | Public, only if HTTPS is configured |

Cloud security groups usually apply outside the VM and should be reviewed before adding host-firewall rules.

Optional: configure Ubuntu UFW as a second host-layer firewall:

```bash
sudo ufw allow 22/tcp
sudo ufw enable
sudo ufw status
```

Allow the Nginx HTTP port:

```bash
sudo ufw allow 30000/tcp
```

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
cd /opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker
docker compose ps
docker compose logs --tail=100 api
docker ps --filter name=cloud-native-deploy-templates-dotnet-webapi
docker ps --filter name=cloud-native-deploy-templates-dotnet-webapi-proxy
curl -i http://127.0.0.1:30000/health
```

From another workstation, use `http://<VM_HOST>:30000/health`.

