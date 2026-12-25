# .NET WebAPI VM/Docker Template

This template deploys a standalone ASP.NET Core `.NET WebAPI` to a Linux VM with Docker Compose and Nginx.

## Project files

The template is organized into four main layers:

1. **Application source**: `src/dotnet-webapi/Api/`, including the project file, controllers, and `Program.cs`.
2. **Docker build context**: `src/dotnet-webapi/Api/`, not `deploy/vm-docker/`.
3. **Deployment assets**: `src/dotnet-webapi/Api/deploy/vm-docker/`, including Compose, Nginx, environment examples, and the deployment script.
4. **Automation entry point**: `.github/workflows/dotnet-webapi-vm-docker.yml`, which builds, publishes, and deploys the application.

This is a standalone template. It does not include React or duplicate deployment code for another application.

## What this template does

Deploying a backend for the first time usually requires understanding application builds, container images, Docker Hub, reverse proxying, VM access, and deployment automation. This template keeps those steps in a reusable structure:

- Application source stays in `src/dotnet-webapi/Api/`.
- Deployment resources stay beside the concrete project.
- GitHub Actions builds, tests, pushes, and deploys the application.
- The VM runs Docker Compose without duplicating source code.
- Nginx receives public HTTP traffic and forwards it to the API container.

## Project structure

```text
src/dotnet-webapi/
├── dotnet-webapi.slnx
└── Api/
    ├── Api.csproj
    ├── Program.cs
    ├── Controllers/
    ├── .dockerignore
    └── deploy/
        └── vm-docker/
            ├── Dockerfile
            ├── docker-compose.yml
            ├── nginx.conf
            ├── deploy.sh
            └── .env.example
```

Key files:

- `Api.csproj` and `Program.cs`: application source.
- `Dockerfile`: compile and publish the application into a runtime image.
- `docker-compose.yml`: start the API and Nginx containers.
- `nginx.conf`: reverse-proxy HTTP traffic and forwarded headers.
- `deploy.sh`: pull the branch or SemVer image from Docker Hub, and recreate containers.
- `.env.example`: documents runtime Compose values.

## Runtime architecture

```text
Browser / HTTP client
        |
        | 30000
        v
Nginx container
        |
        | dotnet-webapi:8080
        v
.NET API container
```

**Host port:** `30000`

**Containers:**

- `cloud-native-deploy-templates-dotnet-webapi`
- `cloud-native-deploy-templates-dotnet-webapi-proxy`

**Docker network:** `cloud-native-deploy-templates-dotnet-webapi-network`

- [Deployment Files Guide](./deployment-files)
- [Configuration Guide](./configuration)

<a id="deployment-files"></a>
## Deployable Files

- `Dockerfile`: build the application image.
- `docker-compose.yml`: start API and Nginx containers.
- `nginx.conf`: expose HTTP and proxy requests to the API.
- `.env.example`: runtime environment values.
- `deploy.sh`: pull the image from Docker Hub, and recreate containers.
- GitHub Actions: build, test, publish, and deploy.
