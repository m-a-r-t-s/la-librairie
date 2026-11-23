# La LibrAIrie gateway image
# Build context is this folder: docker build -t la-librairie-gateway code/backend/gateway
FROM node:22-alpine

WORKDIR /app

# Install production dependencies first (cached unless package files change)
COPY package*.json ./
RUN npm install --omit=dev

COPY src ./src

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

# Run as the unprivileged "node" user instead of root
USER node

# GET /health answers 200 when the gateway is up
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:${PORT}/health || exit 1

CMD ["node", "src/index.js"]
