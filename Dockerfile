# SupaCore Admin Console — multi-stage, non-root, no secrets.
#
# Build:  docker build --build-arg VITE_API_URL=<gateway-url> \
#           [--build-arg VITE_TELEMETRY_ENABLED=true] \
#           [--build-arg VITE_ENVIRONMENT_LABEL=Staging] -t admin-console:<tag> .
#         (VITE_API_URL is required: the build fails without it, by design —
#         the console talks only to the api-gateway and must never ship
#         without an API URL. VITE_TELEMETRY_ENABLED is optional: only the
#         exact value "true" enables A5 telemetry; unset/false is a silent
#         no-op and the telemetry code is tree-shaken out of the bundle.)
# Run:    docker run --rm -p 8080:8080 admin-console:<tag>
#
# The image serves the static Vite build with nginx-unprivileged (runs as
# the `nginx` user, listens on 8080). No secrets are baked in: the only
# build-time values are the public gateway URL and the optional telemetry
# flag — also the only `VITE_*` vars the bundle contains. Never pass a
# token/key/secret as a build arg or env var — the browser holds no
# credentials at all.

# syntax=docker/dockerfile:1
FROM node:24-alpine AS build
WORKDIR /app

# pnpm version is pinned by the `packageManager` field in package.json.
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile

COPY . .
ARG VITE_API_URL
ARG VITE_TELEMETRY_ENABLED
ARG VITE_ENVIRONMENT_LABEL
ENV VITE_TELEMETRY_ENABLED=$VITE_TELEMETRY_ENABLED
ENV VITE_ENVIRONMENT_LABEL=$VITE_ENVIRONMENT_LABEL
RUN test -n "$VITE_API_URL" || (echo "VITE_API_URL build arg is required" >&2 && exit 1)
RUN pnpm build

FROM nginxinc/nginx-unprivileged:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
USER nginx
