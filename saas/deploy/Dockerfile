# Use the same reviewed Node 24 base as the existing VPS engine.
FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS deps
WORKDIR /app/saas
COPY saas/package*.json ./
# Do not install unpinned dependencies in production. npm ci fails without lock.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
WORKDIR /app/saas
COPY --chown=10001:10001 --from=deps /app/saas/node_modules ./node_modules
COPY --chown=10001:10001 saas/ ./
COPY --chown=10001:10001 src/memory.js /app/src/memory.js
COPY --chown=10001:10001 src/style-policy.js /app/src/style-policy.js
COPY --chown=10001:10001 package.json /app/package.json
RUN chmod 0755 /app /app/saas /app/src && find /app/saas /app/src -type d -exec chmod 0755 {} + && find /app/saas /app/src -type f -exec chmod u+r {} + && chmod 0644 /app/package.json
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["node","deploy/start.mjs"]
CMD ["api"]
