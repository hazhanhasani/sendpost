ARG BASE
FROM ${BASE} AS production
ENV DEBIAN_FRONTEND=noninteractive LC_ALL=C TZ=UTC
RUN set -eu; apt-get update; \
    apt-get install -y --no-install-recommends clamav=1.4.6+dfsg-0+deb12u1 clamav-freshclam=1.4.6+dfsg-0+deb12u1 ffmpeg=7:5.1.9-0+deb12u1 ca-certificates; \
    rm -rf /var/lib/apt/lists/*; \
    timeout 300s freshclam --stdout --datadir=/var/lib/clamav; \
    (test -s /var/lib/clamav/daily.cvd || test -s /var/lib/clamav/daily.cld); \
    (test -s /var/lib/clamav/main.cvd || test -s /var/lib/clamav/main.cld); \
    mkdir -p /app/sidecar /run/sendpost-media; \
    chmod 0750 /run/sendpost-media; chown 65534:57051 /run/sendpost-media; \
    cv="$(clamscan --version | sed -n 's/^ClamAV \([^ /]*\).*/\1/p')"; \
    fv="$(ffmpeg -version | awk 'NR==1 {print $3}')"; \
    test "$cv" = 1.4.6; test "$fv" = 5.1.9-0+deb12u1; \
    printf '{"clamav":"%s","ffmpeg":"%s"}\n' "$cv" "$fv" >/app/versions.json; \
    printf '{"type":"module"}\n' >/app/package.json; node --version
WORKDIR /app
COPY local-validation.js quarantine.js /app/
COPY protocol.js engine.js main.js /app/sidecar/
USER 65534:57051
ENTRYPOINT ["/usr/local/bin/node","/app/sidecar/main.js"]
FROM production AS fixture
COPY certify.mjs /app/sidecar/certify.mjs
ENTRYPOINT ["/usr/local/bin/node","/app/sidecar/certify.mjs"]
