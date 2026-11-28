#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 1 ]]; then
  echo "Usage: $0 path/to/new-backup.dump" >&2
  exit 2
fi
destination=$(realpath -m "$1")
if [[ -e "$destination" ]]; then
  echo "Destination already exists." >&2
  exit 1
fi
cd "$(dirname "$0")/../.."
if [[ -z "$(docker compose ps --status running -q neo4j)" ]]; then
  echo "Start Neo4j before running the backup." >&2
  exit 1
fi
umask 077
temporary=$(mktemp "$(dirname "$destination")/.neo4j-backup.XXXXXXXX")
cleanup() {
  local status=$?
  rm -f -- "$temporary"
  docker compose up -d --wait neo4j || status=$?
  exit "$status"
}
trap cleanup EXIT

docker compose stop --timeout 60 neo4j
docker compose run --rm --no-deps -T neo4j neo4j-admin database dump neo4j --to-stdout > "$temporary"
docker compose run --rm --no-deps -T neo4j neo4j-admin database load neo4j --from-stdin --info < "$temporary"
# Link without overwriting the destination if another process created it.
ln -- "$temporary" "$destination"
