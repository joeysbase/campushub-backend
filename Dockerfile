# syntax=docker/dockerfile:1
# CampusHub production image: one Node process serves the API (/api/v1) and the built React
# client (everything else). Configure it with environment variables; see README.md.

# ---- build: compile the API (tsc) and the client (Vite) ----
FROM node:24-alpine AS build
WORKDIR /app
# Tests don't run in the image, so skip mongodb-memory-server's ~140 MB MongoDB download.
ENV MONGOMS_DISABLE_POSTINSTALL=1

COPY package.json package-lock.json ./
RUN npm ci
COPY client/package.json client/package-lock.json ./client/
RUN npm ci --prefix client

COPY tsconfig.json tsconfig.build.json ./
COPY shared ./shared
COPY src ./src
COPY client ./client
RUN npm run build && npm run build --prefix client

# ---- runtime: production dependencies and build output only ----
FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    CLIENT_DIST_DIR=/app/client/dist
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=build /app/client/dist ./client/dist

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/v1/health" > /dev/null || exit 1
CMD ["node", "dist/src/server.js"]
