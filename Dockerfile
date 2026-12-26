FROM --platform=$BUILDPLATFORM docker.io/library/node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY public ./public
COPY scripts/build-static.mjs ./scripts/build-static.mjs
COPY tailwind.css vite.config.mjs ./
RUN npm run build

FROM docker.io/library/caddy:2-alpine
LABEL org.opencontainers.image.authors="LedoKun <romamp100@gmail.com>"
WORKDIR /app
COPY --from=build /app/dist /app/public
COPY Caddyfile /etc/caddy/Caddyfile
COPY scripts/start-caddy.sh /app/
EXPOSE 4000
CMD ["/bin/sh", "/app/start-caddy.sh"]
