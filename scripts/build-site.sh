#!/bin/bash
# Builds the app and its sync server into OUT as apezzi.k5d.de serves them: scripts/build-site.sh OUT [VERSION].
# version.json lists every file's SHA-256, by which scripts/deploy.py uploads only what changed.
set -o errexit -o nounset -o pipefail
mkdir -p "$1"
out=$(cd "$1" && pwd)
cd "$(dirname "$0")/.."
version=${2:-local-$(git rev-parse --short HEAD)}
APEZZI_SYNC=true npm run build -- --base-href /
rsync --archive --delete dist/apezzi/browser/ "$out/"
python3 - "$out" "$version" <<'PY'
import hashlib, json, sys
from pathlib import Path

site, version = Path(sys.argv[1]), sys.argv[2]
files = {p.relative_to(site).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(site.rglob("*")) if p.is_file()}
for name in ("index.html", "ngsw-worker.js", "ngsw.json"):
    if name not in files:
        sys.exit(f"the build has no {name}")
(site / "version.json").write_text(json.dumps({"version": version, "files": files}, indent=1) + "\n")
print(f"version.json: {version}, {len(files)} files")
PY
# after version.json, as browsers can't compare these with it
cp server/sync.php server/.htaccess "$out/"
