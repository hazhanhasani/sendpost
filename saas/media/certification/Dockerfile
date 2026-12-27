ARG BASE
FROM ${BASE} AS tools
ENV DEBIAN_FRONTEND=noninteractive LC_ALL=C TZ=UTC
RUN set -eu; apt-get update; \
    clam='1.4.6+dfsg-0+deb12u1'; \
    fresh='1.4.6+dfsg-0+deb12u1'; \
    ff='7:5.1.9-0+deb12u1'; \
    node='18.20.4+dfsg-1~deb12u3'; \
    test -n "$clam" && test -n "$fresh" && test -n "$ff" && test -n "$node"; \
    printf 'Pinned package versions: clamav=%s freshclam=%s ffmpeg=%s nodejs=%s\n' "$clam" "$fresh" "$ff" "$node"; \
    apt-get install -y --no-install-recommends "clamav=$clam" "clamav-freshclam=$fresh" "ffmpeg=$ff" "nodejs=$node" ca-certificates; \
    dpkg-query -W clamav clamav-freshclam ffmpeg nodejs; \
    rm -rf /var/lib/apt/lists/*; \
    mkdir -p /cert; \
    cv="$(clamscan --version | sed -n 's/^ClamAV \([^ /]*\).*/\1/p')"; \
    fv="$(ffmpeg -version | awk 'NR==1 {print $3}')"; \
    test -n "$cv" && test -n "$fv"; \
    printf '{"clamav":"%s","ffmpeg":"%s"}\n' "$cv" "$fv" > /cert/versions.json
WORKDIR /cert
COPY local-validation.js /cert/local-validation.js
COPY certify.mjs /cert/certify.mjs
RUN printf '{"type":"module"}\n' > /cert/package.json
FROM tools AS stock-scanner
# Official signed stock definition acquisition is a setup-only step. No
# retries/mirrors/manual fake signatures; failure must stop certification.
RUN timeout 300s freshclam --stdout --datadir=/var/lib/clamav && \
    clamscan --version && \
    (test -s /var/lib/clamav/daily.cvd || test -s /var/lib/clamav/daily.cld) && \
    (test -s /var/lib/clamav/main.cvd || test -s /var/lib/clamav/main.cld)
