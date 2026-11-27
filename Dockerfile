***REMOVED*** SupaCore Admin Console — multi-stage, non-root, no secrets.
***REMOVED***
***REMOVED*** Build:  docker build --build-arg VITE_API_URL=<gateway-url> -t admin-console:<tag> .
***REMOVED***         (VITE_API_URL is required: the build fails without it, by design —
***REMOVED***         the console talks only to the api-gateway and must never ship
***REMOVED***         without an API URL.)
***REMOVED*** Run:    docker run --rm -p 8080:8080 admin-console:<tag>
***REMOVED***
***REMOVED*** The image serves the static Vite build with nginx-unprivileged (runs as
***REMOVED*** the `nginx` user, listens on 8080). No secrets are baked in: the only
***REMOVED*** build-time value is the public gateway URL, which is also the only
***REMOVED*** `VITE_*` var the bundle contains. Never pass a token/key/secret as a
***REMOVED*** build arg or env var — the browser holds no credentials at all.

***REMOVED*** syntax=docker/dockerfile:1
FROM node:24-alpine AS build
WORKDIR /app

***REMOVED*** pnpm version is pinned by the `packageManager` field in package.json.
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
