# Repository Instructions

## Scope

- Treat this file as the repository-specific authority for repository layout and naming.
- Use the conventions below for this template repository. They are not a claim that every monorepo must use application-scoped deployment directories.
- In large repositories with explicitly centralized shared infrastructure, a `deploy/<target>/<application>/` layout may be preferable; do not silently introduce that layout here.

## Architecture

- Keep application source and deployment configuration together in `src/<application>/deploy/<target>/`.
- Keep deployment configuration project-scoped so each application is independently reusable.
- Do not duplicate application source code for VM, Docker, Kubernetes, or other deployment targets.
- An application's deployment target owns its Dockerfile, Compose file, scripts, environment examples, and platform manifests.
- Future deployment targets belong under `src/<application>/deploy/`, for example `src/dotnet-webapi/deploy/k8s/`.
- Use the visible name `deploy/`, not `.deploy/`; hidden directories should be reserved for tool or platform configuration.

## Naming

- Use lowercase DNS-compatible names with hyphens, following the Kubernetes/Docker resource convention.
- Name applications by technology and responsibility when this repository serves as a technology template:
  - `.NET WebAPI`: `dotnet-webapi`
  - React single-page application: `react-spa`
- Name GitHub Actions workflows as `<application>-<deployment-target>.yml`, for example `dotnet-webapi-vm.yml`.
- Deployment directories use `src/<application>/deploy/<target>/`, for example `src/dotnet-webapi/deploy/vm-docker`.
- Prefer clear role-oriented names such as `catalog-service` or `billing-service` for business services. Avoid framework-only names when they obscure the service's responsibility.
- Workflow names describe the action unit as `<application>-<deployment-target>.yml`; deployment directories describe assets as `src/<application>/deploy/<target>/`. This name/order difference is intentional.

## Adding an Application

Create one source directory at `src/<application>/` and one deployment unit at `src/<application>/deploy/<target>/`.

- Put build and test code only in the source directory.
- Set Docker build context to the application source root `src/<application>/`.
- Write Dockerfile source paths relative to `src/<application>/`, not relative to the Dockerfile's `deploy/<target>/` directory.
- For an application-local `.dockerignore`, place it at `src/<application>/` and rely on Docker's build-context behavior.
- Put platform configuration and Docker build instructions under `src/<application>/deploy/<target>/`.
- Add an application-and-target workflow under `.github/workflows/`.
- Add a `push.paths` and `pull_request.paths` filter covering `src/<application>/**`.
- Sync only `src/<application>/deploy/<target>/` files and use `strip_components: 4` for VM/Docker deployment units.
- Use immutable commit-SHA container tags and keep the `latest` tag optional.
- Do not add a separate copy of the source tree for each deployment target.

## Adding a Deployment Target

- Create `src/<application>/deploy/<target>/` for each application supported by the target.
- Keep source-build behavior unchanged unless a target genuinely requires a new build artifact.
- Add or update the application workflow for that target using `<application>-<target>.yml`.
- Keep the same container image and source tag contract unless the target requires a deliberate compatibility change.

## Validation

- Before completing source or Docker build changes, run the smallest relevant build and test commands.
- For .NET changes, restore and build `src/dotnet-webapi/app.slnx` in Release configuration.
- For React changes, run `pnpm install --frozen-lockfile`, `pnpm run lint`, and `pnpm run build` in `src/react-spa`.
- When Docker is available, validate changed Dockerfiles and Compose files locally.
- Update README and workflow path filters whenever source or deployment paths change.
