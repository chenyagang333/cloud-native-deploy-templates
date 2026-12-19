# .NET WebAPI VM/Docker Template

[English](README.md) | [中文](README.zh-CN.md)

This template deploys the standalone `dotnet-webapi` application to a Linux VM with Docker Compose and Nginx reverse proxy.

## Architecture

```text
GitHub Actions
  -> build and push .NET image to GHCR
  -> copy deployment files to /opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker
  -> run deploy.sh on the VM

Host port 30000
  -> Nginx container
  -> dotnet-webapi container port 8080
```

The API container does not expose port `8080` to the VM host. Nginx is the public HTTP entry point.

| Resource | Name |
|---|---|
| API container | `cloud-native-deploy-templates-dotnet-webapi` |
| Nginx container | `cloud-native-deploy-templates-dotnet-webapi-proxy` |
| Docker network | `cloud-native-deploy-templates-dotnet-webapi-network` |
| Host port | `30000` |
| Container API port | `8080` |

## Files

- `Dockerfile`: builds the .NET application image.
- `docker-compose.yml`: runs the API and Nginx containers.
- `nginx.conf`: forwards public HTTP traffic to the API container.
- `.env.example`: documents Compose environment values.
- `deploy.sh`: logs in to GHCR, writes the runtime `.env`, pulls the image, and recreates containers.
- `CONFIGURATION.md`: GitHub, SSH key, VM, and firewall setup.

The deployment directory is created automatically by the GitHub Actions workflow. You do not need to run `mkdir` or `chown` manually.

## From Zero to Deployment

1. Complete [GitHub and VM configuration](CONFIGURATION.md).
2. Configure repository variables and secrets.
3. Create the VM SSH key through the cloud console or locally.
4. Add the VM port `30000` to the cloud security group.
5. Push a change under `src/dotnet-webapi/**` or run the workflow manually.
6. Open `Actions` and confirm the build and deploy jobs succeed.
7. Visit `http://<VM_HOST>:30000/health`.

This template is independent of React and does not contain front-end routing or a shared front-end/network configuration.

## HTTPS

The default deployment is HTTP. To enable HTTPS:

- Add DNS for the VM or domain.
- Obtain a TLS certificate.
- Listen on port `443`.
- Add certificate mounts to Docker Compose.
- Redirect HTTP to HTTPS in `nginx.conf`.

Future combined front-end/API templates should own those shared HTTPS settings.
