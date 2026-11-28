#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
exec ./scripts/validation/cypher.sh < scripts/seed/daily.cypher
