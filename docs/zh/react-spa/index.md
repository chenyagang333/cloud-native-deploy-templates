# React SPA VM/Docker 模板

本模板使用 Docker 和 Nginx 部署独立的 React SPA。

**宿主机端口：** `30001`

**容器：** `cloud-native-deploy-templates-react-spa`

## 架构

GitHub Actions 执行 lint 和构建，把镜像推送到 GHCR，把部署资源同步到 `/opt/cloud-native-deploy-templates/src/react-spa/deploy/vm-docker`，然后重建虚拟机上的容器。

- [模板说明](./readme)
- [配置指南](./configuration)
