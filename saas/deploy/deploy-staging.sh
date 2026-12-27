#!/bin/sh
# Run only from a reviewed repository checkout; never use this to upgrade a live service.
set -eu
cd "$(dirname "$0")/../.."
: "${SAAS_SECRETS_DIR:?Use absolute private secret path outside checkout}"
: "${SAAS_IMAGE_TAG:?Set exact reviewed commit SHA}"
case "$SAAS_SECRETS_DIR" in /*) ;; *) echo "Absolute secret path required" >&2; exit 1;; esac
# Keep the first rehearsal private and prevent paid or publishing actions regardless of ambient config.
export SAAS_PUBLISH_ENABLED=false SAAS_BILLING_ENABLED=false SAAS_PUBLIC_ORIGIN=
# The rehearsal must not hold any live bot credentials.
for file in customer_bot_token customer_webhook_secret; do
  [ -f "$SAAS_SECRETS_DIR/$file" ] && [ ! -s "$SAAS_SECRETS_DIR/$file" ] || {
    echo 'Staging requires empty customer bot credentials.' >&2; exit 1;
  }
done
case "$SAAS_IMAGE_TAG" in *[!0-9a-f]*|'') echo "Invalid release SHA" >&2; exit 1;; esac
[ "${#SAAS_IMAGE_TAG}" -eq 40 ] && [ "$(git rev-parse HEAD)" = "$SAAS_IMAGE_TAG" ] || {
  echo 'Checkout is not the reviewed release.' >&2; exit 1;
}
[ -z "$(git status --porcelain --untracked-files=normal)" ] || {
  echo 'Refusing a dirty release checkout.' >&2; exit 1;
}
compose() { docker compose -p sendpost-subscription-staging -f saas/deploy/compose.yml "$@"; }
# Do not apply a migration to an already-running stage; take a verified backup and drain first.
if [ -n "$(compose ps --status running -q api worker)" ]; then
  echo 'Existing staging app is running; drain and back up first.' >&2; exit 1
fi
# Git checkout may have umask 077; bind-mounted init scripts must be readable by the database UID.
chmod 0644 saas/deploy/init-db.sh saas/deploy/redis-start.sh
compose config -q
compose build api
compose up -d --wait postgres redis
compose --profile maintenance run --rm --no-deps migrate
compose up -d --no-deps --wait api worker
# Non-destructive readiness, no Telegram/AI action.
curl --fail --silent --show-error --max-time 10 http://127.0.0.1:18768/healthz
printf '\nSaaS staging readiness checked; live publishing and billing remain disabled.\n'
