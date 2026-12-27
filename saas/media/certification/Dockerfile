ARG BASE
FROM ${BASE} AS tools
ENV DEBIAN_FRONTEND=noninteractive LC_ALL=C TZ=UTC
RUN set -eu; apt-get update; \
    clam="$(apt-cache policy clamav | awk '/Candidate:/ {print $2; exit}')"; \
    fresh="$(apt-cache policy clamav-freshclam | awk '/Candidate:/ {print $2; exit}')"; \
    ff="$(apt-cache policy ffmpeg | awk '/Candidate:/ {print $2; exit}')"; \
    node="$(apt-cache policy nodejs | awk '/Candidate:/ {print $2; exit}')"; \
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
