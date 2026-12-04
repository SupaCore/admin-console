# SupaCore Admin Console — multi-stage, non-root, no secrets.
#
# Build:  docker build --build-arg VITE_API_URL=<gateway-url> -t admin-console:<tag> .
#         (VITE_API_URL is required: the build fails without it, by design —
#         the console talks only to the api-gateway and must never ship
#         without an API URL.)
# Run:    docker run --rm -p 8080:8080 admin-console:<tag>
#
# The image serves the static Vite build with nginx-unprivileged (runs as
# the `nginx` user, listens on 8080). No secrets are baked in: the only
# build-time value is the public gateway URL, which is also the only
# `VITE_*` var the bundle contains. Never pass a token/key/secret as a
# build arg or env var — the browser holds no credentials at all.

# syntax=docker/dockerfile:1
FROM node:24-alpine AS build
WORKDIR /app

# pnpm version is pinned by the `packageManager` field in package.json.
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile

COPY . .
ARG VITE_API_URL
RUN test -n "$VITE_API_URL" || (echo "VITE_API_URL build arg is required" >&2 && exit 1)
RUN pnpm build

FROM nginxinc/nginx-unprivileged:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
USER nginx
