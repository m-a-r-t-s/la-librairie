# La LibrAIrie monolith image
# Build context is this folder (code/backend/monolith):
#   docker build -t la-librairie-api code/backend/monolith
FROM node:22-alpine

WORKDIR /app

# Install production dependencies first (cached unless package files change)
COPY package*.json ./
RUN npm install --omit=dev

# Copy the application code (see .dockerignore for what is left out)
COPY . .

ENV NODE_ENV=production
EXPOSE 3000

# Run as the unprivileged "node" user instead of root
USER node

# Docker marks the container unhealthy if the health check endpoint stops responding
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:${PORT:-3000}/api/health || exit 1

CMD ["node", "app.js"]
