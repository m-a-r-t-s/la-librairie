# La LibrAIrie Recommendation service image
# Build context is this folder (code/backend/services/recommendation-service):
#   docker build -t la-librairie-recommendation code/backend/services/recommendation-service
FROM node:22-alpine

WORKDIR /app

# Install production dependencies first (cached unless package.json changes).
# With npm workspaces the lock file lives in code/, so this uses npm install, not npm ci.
COPY package*.json ./
RUN npm install --omit=dev

# Copy the application code (see .dockerignore for what is left out)
COPY . .

ENV NODE_ENV=production
EXPOSE 3000

# Run as the unprivileged "node" user instead of root
USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:${PORT:-3000}/health || exit 1

CMD ["node", "app.js"]
