FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json tsconfig.json tsconfig.build.json ./
RUN npm ci --ignore-scripts
COPY src ./src
COPY scripts/normalize-cli-lf.mjs ./scripts/normalize-cli-lf.mjs
COPY examples/samples/mercury-usd.csv examples/samples/hostile-dde.csv examples/samples/stripe-balance-usd.csv ./examples/samples/
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --chown=node:node package.json ./
COPY --chown=node:node --from=builder /app/dist ./dist
USER node
ENTRYPOINT ["node", "/app/dist/cli.js", "mcp"]
