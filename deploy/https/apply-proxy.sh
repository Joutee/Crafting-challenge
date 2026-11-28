#!/usr/bin/env bash
# Run as root on the VPS. Keep the inode of the running proxy's file bind mount.
set -euo pipefail
cd "$(dirname "$0")"
proxy=curiocast-caddy-1
config=$(docker inspect "$proxy" --format '{{range .Mounts}}{{if eq .Destination "/etc/caddy/Caddyfile"}}{{.Source}}{{end}}{{end}}')
test -f "$config"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cp "$config" "$work/original"
python3 - "$work/original" crafting.caddyfile "$work/candidate" <<'PY'
from pathlib import Path
import sys

original, site, candidate = map(Path, sys.argv[1:])
config = original.read_text()
begin = "# BEGIN minecraft-crafting-challenge"
end = "# END minecraft-crafting-challenge"
default = "default_sni 130.61.226.64"
if begin in config:
    start = config.index(begin)
    stop = config.index(end, start) + len(end)
    config = config[:start] + config[stop:]
elif "https://130.61.226.64" in config:
    sys.exit("The IP address already has a site block")
if default not in config.split("}", 1)[0]:
    if not config.startswith("{\n") or "default_sni" in config:
        sys.exit("Review the existing global TLS options")
    config = config.replace("{\n", "{\n\t" + default + "\n", 1)
candidate.write_text(config.rstrip() + "\n\n" + begin + "\n" + site.read_text().rstrip() + "\n" + end + "\n")
PY
docker exec -i "$proxy" caddy validate --config - --adapter caddyfile < "$work/candidate"
cmp -s "$config" "$work/original" || { echo "Proxy configuration changed during validation" >&2; exit 1; }
if ! cmp -s "$config" "$work/candidate"; then
  cp -p "$config" "$config.before-crafting-$(date +%s)"
  cat "$work/candidate" > "$config"
fi
docker kill --signal=USR1 "$proxy" >/dev/null
