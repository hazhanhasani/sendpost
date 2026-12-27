#!/bin/sh
set -eu
grep -Eq '^[0-9a-f]{64}$' /run/secrets/redis_password || {
  echo "Invalid Redis secret" >&2
  exit 1
}
umask 077
{
  cat <<'CONF'
bind 0.0.0.0
protected-mode yes
port 6379
dir /data
appendonly yes
appendfsync everysec
maxmemory 96mb
maxmemory-policy noeviction
loglevel notice
CONF
  printf 'requirepass %s\n' "$(cat /run/secrets/redis_password)"
} >/tmp/sendpost-redis.conf
chown redis:redis /tmp/sendpost-redis.conf
exec /usr/local/bin/docker-entrypoint.sh redis-server /tmp/sendpost-redis.conf
