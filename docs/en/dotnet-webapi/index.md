# .NET WebAPI VM/Docker Template

This template deploys a standalone `.NET WebAPI` with Docker Compose and Nginx.

**Host port:** `30000`

**Containers:**

- `cloud-native-deploy-templates-dotnet-webapi`
- `cloud-native-deploy-templates-dotnet-webapi-proxy`

**Docker network:** `cloud-native-deploy-templates-dotnet-webapi-network`

## Architecture

GitHub Actions builds the application image, pushes it to GHCR, copies the deployment unit to `/opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker`, and runs `deploy.sh`.

Nginx listens on the VM host port and forwards HTTP requests to the API container on port `8080`. The API container does not publish `8080` directly.

- [Template README](./readme)
- [Configuration Guide](./configuration)
