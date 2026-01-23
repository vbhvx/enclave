# syntax=docker/dockerfile:1
# Multi-stage, non-root. One image serves both `web` and `worker` (different commands).
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Build needs the variables to exist, not to be real.
ENV DATABASE_URL=postgres://build:build@localhost:5432/build SESSION_PEPPER=build-time-placeholder-build-time-placeholder ENCRYPTION_KEY=build-time-placeholder-build-time-placeholder
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S enclave && adduser -S enclave -G enclave
COPY --from=build --chown=enclave:enclave /app ./
USER enclave
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
CMD ["npx", "next", "start", "-p", "3000"]
