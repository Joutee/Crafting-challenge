#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
exec docker compose exec -T neo4j sh -c 'exec cypher-shell --non-interactive -a bolt://localhost:7687 -u neo4j -p "${NEO4J_AUTH#neo4j/}" -d neo4j'
