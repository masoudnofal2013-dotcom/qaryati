# Base stage
FROM node:26-bookworm-slim AS base

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Build stage
FROM base AS builder

COPY package.json package-lock.json ./

RUN npm ci

COPY . .



RUN npm run build

# Migration stage
FROM builder AS migration

USER node

CMD ["./node_modules/.bin/prisma", "migrate", "deploy"]

# Production dependencies
FROM builder AS production-deps

RUN npm prune --omit=dev

# Runtime stage
FROM base AS runtime

ENV NODE_ENV=production

COPY --from=builder /app/package.json ./
COPY --from=builder /app/package-lock.json ./
COPY --from=builder /app/dist ./dist
COPY --from=production-deps /app/node_modules ./node_modules

USER node

EXPOSE 3000

CMD ["node", "dist/main.js"]