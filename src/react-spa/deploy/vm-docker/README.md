# React SPA VM/Docker Template

[English](README.md) | [中文](README.zh-CN.md)

This template deploys the standalone React SPA to a Linux VM with Docker Compose and Nginx.

## Architecture

```text
GitHub Actions
  -> lint and build React
  -> push React image to GHCR
  -> copy deployment files to /opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker
  -> run deploy.sh on the VM

Host port 30001
  -> react-spa Nginx container port 80
```

| Resource | Name |
|---|---|
| React container | `cloud-native-deploy-templates-react-spa` |
| Container port | `80` |
| Host port | `30001` |

## Files

- `Dockerfile`: builds the React application and runtime Nginx image.
- `docker-compose.yml`: publishes the React container.
- `nginx.conf`: serves SPA routes and static assets.
- `.env.example`: documents Compose environment values.
- `deploy.sh`: logs in to GHCR, writes runtime `.env`, pulls the image, and recreates the container.
- `CONFIGURATION.md`: GitHub, SSH key, VM, and firewall setup.

The deployment directory is created automatically by the GitHub Actions workflow.

## From Zero to Deployment

1. Complete [GitHub and VM configuration](CONFIGURATION.md).
2. Configure repository variables and secrets.
3. Create the VM SSH key through the cloud console or locally.
4. Add the VM port `30001` to the cloud security group.
5. Push a change under `src/react-spa/**` or run the workflow manually.
6. Confirm the build and deploy jobs succeed.
7. Visit `http://<VM_HOST>:30001/`.

This template is independent and does not include a `.NET API`, shared network, or combined reverse proxy.
