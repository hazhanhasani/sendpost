# Use the same reviewed Node 24 base as the existing VPS engine.
FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS deps
WORKDIR /app/saas
COPY saas/package*.json ./
# Do not install unpinned dependencies in production. npm ci fails without lock.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
WORKDIR /app/saas
COPY --from=deps /app/saas/node_modules ./node_modules
COPY saas/ ./
COPY src/memory.js /app/src/memory.js
COPY src/style-policy.js /app/src/style-policy.js
COPY package.json /app/package.json
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["node","deploy/start.mjs"]
CMD ["api"]
