ARG BASE
FROM ${BASE}
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY media/ ./media/
COPY migrations/ ./migrations/
COPY billing/ ./billing/
COPY combined.mjs ./combined.mjs
USER 10001:10001
ENTRYPOINT ["/usr/local/bin/node","/app/combined.mjs"]
