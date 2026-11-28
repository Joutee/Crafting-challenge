#!/usr/bin/env bash
set -euo pipefail

container_ip=$(ssh -T apps-server-admin "sudo -n docker inspect --format '{{(index .NetworkSettings.Networks \"minecraft-crafting-challenge_graph\").IPAddress}}' minecraft-crafting-challenge-neo4j-1")
[[ $container_ip =~ ^[0-9]+(\.[0-9]+){3}$ ]] || { echo 'Neo4j container address unavailable' >&2; exit 1; }
exec ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 \
  -L "127.0.0.1:17687:${container_ip}:7687" apps-server-admin
