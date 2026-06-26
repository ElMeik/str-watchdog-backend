FROM node:22-slim AS builder
WORKDIR /app

RUN corepack enable

COPY package.json pnpm-lock.yaml* .npmrc* ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm run build

# Drop devDependencies from node_modules before copying into the runtime image
RUN pnpm prune --prod

FROM node:22-slim
WORKDIR /app

RUN groupadd --gid 1000 node \
  && useradd --uid 1000 --gid node --shell /bin/bash --create-home node

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/package.json ./package.json

USER node
EXPOSE 3000
CMD ["node", "dist/index.js"]
