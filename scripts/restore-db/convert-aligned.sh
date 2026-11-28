#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 3 || ! -x "$1" || ! -f "$2" || ! -d "$3" ]]; then
  echo "Usage: $0 /path/to/enterprise/bin/neo4j-admin source.dump output-directory" >&2
  exit 2
fi
admin=$(realpath "$1")
source_dump=$(realpath "$2")
destination=$(realpath "$3")
if [[ -e "$destination/neo4j.dump" || -e "$destination/neo4j-schema.cypher" ]]; then
  echo "Output dump or schema export already exists." >&2
  exit 1
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/conf" "$work/logs" "$work/schema" "$work/staging"
export NEO4J_CONF="$work/conf"
export HEAP_SIZE=512m
cat > "$NEO4J_CONF/neo4j.conf" <<CONFIG
server.directories.data=$work/data
server.directories.logs=$work/logs
server.jvm.additional=--add-opens=java.base/java.nio=ALL-UNNAMED
CONFIG
"$admin" database load neo4j --from-stdin < "$source_dump"
# Export schema separately because Enterprise-only constraints prevent Community from opening the store.
"$admin" database copy --to-format=aligned --temp-path="$work/staging" \
  --to-path-schema="$work/schema" neo4j neo4j
"$admin" database info neo4j
"$admin" database dump neo4j --to-path="$destination"
cp -- "$work/schema/neo4j-schema.cypher" "$destination/"
