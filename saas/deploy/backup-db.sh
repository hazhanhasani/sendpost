#!/bin/bash
# PostgreSQL durable state only. Redis is ephemeral delivery acceleration, not authoritative billing.
# GPG public recipient must be verified by owner before first use; the private key stays off-server.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
: "${SAAS_BACKUP_DIR:?Absolute separate backup directory}"
: "${SAAS_BACKUP_GPG_RECIPIENT:?Verified recipient fingerprint}"
: "${SAAS_SECRETS_DIR:?Private secrets directory}"
: "${SAAS_IMAGE_TAG:?Live release SHA}"
[[ "$SAAS_BACKUP_DIR" = /* && -d "$SAAS_BACKUP_DIR" && ! -L "$SAAS_BACKUP_DIR" ]] || exit 1
[[ "$(stat -c %a "$SAAS_BACKUP_DIR")" == 700 ]] || { echo 'Backup dir must be mode 0700' >&2; exit 1; }
[[ "$SAAS_BACKUP_GPG_RECIPIENT" =~ ^[0-9A-Fa-f]{40,64}$ ]] || exit 1
target="$SAAS_BACKUP_DIR/sendpost-$(date -u +%Y%m%dT%H%M%SZ).dump.gpg"
temp="$(mktemp "$SAAS_BACKUP_DIR/.dump.XXXXXXXX")"
trap 'rm -f -- "$temp"' EXIT
docker compose -p sendpost-subscription-staging -f saas/deploy/compose.yml exec -T postgres \
  pg_dump --username=sendpost_bootstrap --dbname=sendpost --format=custom --no-owner --no-acl \
  | gpg --batch --yes --trust-model always --recipient "$SAAS_BACKUP_GPG_RECIPIENT" --encrypt --output "$temp"
[ -s "$temp" ] || exit 1
# Hard link guarantees failure rather than overwrite if timestamp collides.
ln "$temp" "$target"
sha256sum "$target" > "$target.sha256"
printf 'Encrypted database archive saved; independent decrypt/restore verification still required.\n'
