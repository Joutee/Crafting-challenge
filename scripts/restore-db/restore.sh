#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 1 || ! -f "$1" ]]; then
  echo "Usage: $0 path/to/neo4j.dump" >&2
  exit 2
fi
dump=$(realpath "$1")
cd "$(dirname "$0")/../.."
running=$(docker compose ps --status running -q neo4j)
if [[ -n "$running" ]]; then
  echo "Stop the Neo4j service before restoring a dump." >&2
  exit 1
fi

docker compose run --rm --no-deps -T neo4j neo4j-admin database load neo4j --from-stdin --info < "$dump"
docker compose run --rm --no-deps -T neo4j neo4j-admin database load neo4j --from-stdin < "$dump"
docker compose up -d --wait neo4j
docker compose run --rm --build --no-deps -T backend sh -c 'npm run migrate:positions && npm run validate'
