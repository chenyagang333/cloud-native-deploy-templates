# React SPA VM/Docker Template

This template deploys a standalone React SPA with Docker and Nginx.

**Host port:** `30001`

**Container:** `cloud-native-deploy-templates-react-spa`

## Architecture

GitHub Actions runs lint and build, pushes the image to GHCR, copies the deployment unit to `/opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker`, and recreates the container on the VM.

- [Template README](./readme)
- [Configuration Guide](./configuration)
