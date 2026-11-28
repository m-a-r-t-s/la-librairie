# La LibrAIrie frontend image: build the React app with Node, serve it with NGINX
# Build context is this folder (code/frontend):
#   docker build -t la-librairie-frontend code/frontend

# ---- build ----
FROM node:22-alpine AS build
WORKDIR /app
# With npm workspaces the lock file lives in code/, so this uses npm install, not npm ci
COPY package*.json ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build

# ---- serve ----
FROM nginx:1.27-alpine
# Where NGINX sends /api, /graphql and /api-docs. In Kubernetes, use the full service name,
# e.g. http://gateway.la-librairie.svc.cluster.local:3000
ENV GATEWAY_URL=http://gateway:3000
# Let the nginx image read the container's DNS server into ${NGINX_LOCAL_RESOLVERS}
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1

COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY nginx/proxy-common.inc /etc/nginx/conf.d/proxy-common.inc
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

# 127.0.0.1, not localhost: in Alpine "localhost" can be IPv6 (::1), and NGINX listens on IPv4 only
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1/health || exit 1
  