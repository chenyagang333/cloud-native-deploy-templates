# Repository Instructions

## AI Documentation Constraint

- This rule applies to every future repository change that modifies, creates, or restructures specified code.
- Whenever code is changed, synchronize the matching English and Chinese documentation in the same work item.
- For any specified code block, explain every line in beginner-friendly language. Do not replace real code lines with vague summaries such as "set parameters", "handle deployment", or "run the script".
- For multiline YAML/code blocks, explain the block marker and every inner line: for example, explain `tags: |` as a multiline literal value and explain each `type=` rule separately, including its input, effect, and generated output.
- Explain purpose, inputs, outputs, conditions, side effects, and how the line connects to the next line or file. For naturally cohesive blocks, explain every meaningful line or small block explicitly.
- Do not present only a workflow overview. Include the complete source or configuration, then follow it with a top-to-bottom line-by-line or block-by-block explanation.
- This rule covers GitHub Actions YAML, Dockerfiles, Compose files, shell scripts, environment examples, and related configuration or documentation snippets.
- The user-facing documentation must not leave the reader needing to infer what any specified line does.

## Scope

- Treat this file as the repository-specific authority for repository layout and naming.
- Use the conventions below for this template repository. They are not a claim that every monorepo must use application-scoped deployment directories.
- In large repositories with explicitly centralized shared infrastructure, a `deploy/<target>/<application>/` layout may be preferable; do not silently introduce that layout here.

## Architecture

- Keep deployment configuration with the concrete application project.
- Framework-only projects use `src/<application>/deploy/<target>/`; solution-based projects use `src/<application>/<Project>/deploy/<target>/`.
- For .NET applications, keep the solution above its project directories: `src/<application>/<application>.slnx` plus `src/<application>/<Project>/`.
- Name the main WebAPI project `Api`; keep the outer template name in kebab-case, for example `dotnet-webapi`.
- Keep deployment configuration project-scoped so each application is independently reusable.
- Keep deployment instructions in `docs/en/<template>/` and `docs/zh/<template>/`, not in Markdown files under `deploy/` directories.
- Do not duplicate application source code for VM, Docker, Kubernetes, or other deployment targets.
- An application's deployment target owns its Dockerfile, Compose file, scripts, environment examples, and platform manifests.
- Future deployment targets belong with the concrete project, for example `src/react-spa/deploy/k8s/` or `src/dotnet-webapi/Api/deploy/k8s/`.
- Use the visible name `deploy/`, not `.deploy/`; hidden directories should be reserved for tool or platform configuration.

## Naming

- Use lowercase DNS-compatible names with hyphens, following the Kubernetes/Docker resource convention.
- Name applications by technology and responsibility when this repository serves as a technology template:
  - `.NET WebAPI`: `dotnet-webapi`
  - React single-page application: `react-spa`
- Name GitHub Actions workflows as `<application>-<deployment-target>.yml`, for example `dotnet-webapi-vm-docker.yml`.
- Name documentation deployment workflows by their purpose and destination, for example `documentation-github-pages.yml`.
- Mirror repository deployment paths below `/opt/<repository-name>/` on VMs, for example `/opt/cloud-native-deploy-templates/src/dotnet-webapi/Api/deploy/vm-docker/` and `/opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker/`.
- For VM/Docker templates, use a fixed port starting from `30000`, assigned once and documented per template. Do not use `80`, `443`, `8080`, or `3000` as template defaults:
  - `dotnet-webapi-vm-docker`: host port `30000`
  - `react-spa-vm-docker`: host port `30001`
  - Assign future templates the next available port from `30002`, in application/template registration order.
- Use application-prefixed GitHub variables and Compose environment names for host ports, for example `DOTNET_WEBAPI_HTTP_PORT` and `REACT_SPA_HTTP_PORT`, so templates sharing one repository do not collide.
- Container names and GHCR package/image names must start with the repository name and include the full template name, for example `cloud-native-deploy-templates-dotnet-webapi`, `cloud-native-deploy-templates-dotnet-webapi-proxy`, and `cloud-native-deploy-templates-react-spa`.
- Docker networks should use the repository/template prefix, for example `cloud-native-deploy-templates-dotnet-webapi-network`.
- Keep application source code under `src/` and documentation under `docs/`; the VitePress documentation code is not application source code.
- Keep the documentation domain `cloud-native-deploy-templates.zzxwzj.com` and preserve the Learn-compatible VitePress logo identity.
- Keep only `/logo.webp` in `docs/public/` until a custom domain is configured. Add `CNAME` only during custom-domain setup, and remove unrelated static assets.
- Header navigation must include a `Templates` / `模板` dropdown. Add every future template to this dropdown and to `docs/_data/categories.ts`.
- Keep README template discovery as a single documentation-site link; do not maintain a per-template list in README. When a template is added or removed, update the documentation index and template navigation automatically; README text and its link remain stable so future templates are discovered from the documentation site.
- The documentation footer resource list must contain only `Learn`; GitHub remains in the header social links.
- Add English and Chinese documentation pages for every template: overview, pipeline guide, and configuration guide. Merge README content into the overview page; do not create separate README pages or Markdown under `deploy/` directories.
- Template overview pages must use the same learning modules: project files, what the template solves, project structure, runtime architecture, host/container/port names, and deployable files.
- Template pipelines must add a dedicated pipeline guide between the overview and configuration pages. It must teach GitHub Actions YAML syntax before the workflow walkthrough, including `on`, `jobs`, `runs-on`, `steps`, `uses`, `run`, `with`, `env`, `secrets`, `vars`, `github`, `if`, `needs`, and multiline `script: |` blocks. Then it must explain the workflow YAML and deployment script from top to bottom in beginner-friendly language, connecting each real configuration value to its purpose. Every specified line must be explained explicitly for beginners; cohesive blocks may be explained line by line or by named small block.
- Every deployment template must add an English and Chinese deployment-files guide beside its pipeline/configuration guides. Teach beginners in this order: execution map, image construction, runtime composition, proxy behavior, runtime variables, VM update script, and GitHub Actions orchestration. For every file, show the complete source, state the problem it solves, explain meaningful lines or cohesive blocks, and describe how it connects to the next file. Keep this as the reusable tutorial structure for future templates.
- React deployment directories use `src/<application>/deploy/<target>/`; .NET deployment directories use `src/<application>/<Project>/deploy/<target>/`.
- Prefer clear role-oriented names such as `catalog-service` or `billing-service` for business services. Avoid framework-only names when they obscure the service's responsibility.
- Workflow names describe the action unit as `<application>-<deployment-target>.yml`; deployment directories describe assets relative to the concrete project. This name/order difference is intentional.

## Adding an Application

Create one source directory at `src/<application>/` and place deployment assets with the concrete project.

- Put build and test code only in the source directory.
- Set Docker build context to the application source root `src/<application>/`.
- For .NET, set Docker build context to `src/<application>/<Project>/` and CI restore/build to the concrete `.csproj`; use `.slnx` for local IDE and solution-level test workflows.
- Write Dockerfile source paths relative to the concrete Docker context, not relative to the Dockerfile's `deploy/<target>/` directory.
- Place an application-local `.dockerignore` at the Docker build-context root.
- Put platform configuration and Docker build instructions in the concrete project's `deploy/<target>/` directory.
- Add an application-and-target workflow under `.github/workflows/`.
- Add a `push.paths` and `pull_request.paths` filter covering `src/<application>/**` and the application workflow file under `.github/workflows/`, so source and pipeline changes both trigger the workflow.
- Sync only the application deployment unit and set `strip_components` to the VM/Docker source path depth:
  - `src/<application>/deploy/<target>/`: 4 components
  - `src/<application>/<Project>/deploy/<target>/`: 5 components
- Use one branch tag for the daily branch and immutable SemVer tags for formal releases; do not add commit-SHA or `latest` tags unless a template deliberately requires a separate compatibility contract.
- Do not add a separate copy of the source tree for each deployment target.

## Adding a Deployment Target

- Create the target directory beside the concrete project: `src/<application>/deploy/<target>/` or `src/<application>/<Project>/deploy/<target>/`.
- Keep source-build behavior unchanged unless a target genuinely requires a new build artifact.
- Add or update the application workflow for that target using `<application>-<target>.yml`.
- Keep the same container image and source tag contract unless the target requires a deliberate compatibility change.

## Validation

- Before completing source or Docker build changes, run the smallest relevant build and test commands.
- For .NET changes, restore and build `src/dotnet-webapi/Api/Api.csproj` in Release configuration.
- For React changes, run `pnpm install --frozen-lockfile`, `pnpm run lint`, and `pnpm run build` in `src/react-spa`.
- When Docker is available, validate changed Dockerfiles and Compose files locally.
- Update README and workflow path filters whenever source or deployment paths change.
