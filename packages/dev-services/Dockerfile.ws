FROM node:20-alpine

WORKDIR /app

# Build from the repository root:
#   docker build -f packages/dev-services/Dockerfile.ws .
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY packages ./packages

RUN npm install -g pnpm@9 && pnpm install --frozen-lockfile

# Workspace deps must be built before dev-services (it resolves their dist/ output)
RUN pnpm --filter @hari/core build && \
    pnpm --filter @hari/ui build && \
    pnpm --filter @hari/dev-services build

WORKDIR /app/packages/dev-services

EXPOSE 3001

HEALTHCHECK --interval=5s --timeout=3s --retries=5 \
  CMD node -e "require('http').get('http://localhost:3001/health', (r) => {if (r.statusCode !== 200) throw new Error(r.statusCode)})"

CMD ["node", "dist/ws-server.js"]
