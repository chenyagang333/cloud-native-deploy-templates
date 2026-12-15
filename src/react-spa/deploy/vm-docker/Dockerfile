# syntax=docker/dockerfile:1
FROM node:26.15.0-alpine3.24 AS build
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@12.29.0 --activate

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . ./

RUN pnpm run build

FROM nginx:1.30.9-alpine AS runtime
COPY --from=build /app/dist /usr/share/nginx/html
COPY deploy/vm-docker/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
