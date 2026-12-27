#!/usr/bin/env bash
# Starts the submission in ./submission, only ever on a throwaway GitHub machine.
# Writes "where" for the next step: --url for a running site, --root for plain files.
#
# A project with a start script runs from a copy, as its own user, which can't
# read or change this job's files. Anything else is served as plain files.
set -eo pipefail
quote() { sed "s/^/| /"; } # so output from the site can't pose as a GitHub command
chmod 750 "$HOME"
sudo useradd --create-home site
rm -rf submission/.git
sudo cp -r submission /srv/site
if ! node -e 'const p = JSON.parse(require("fs").readFileSync("/srv/site/package.json", "utf8")); process.exit(p.scripts && p.scripts.start ? 0 : 1)' 2>/dev/null; then
  echo "where=--root /srv/site" >> "$GITHUB_OUTPUT"
  exit 0
fi
sudo chown -R site:site /srv/site
cd /srv/site
as_site() { sudo -u site env -i HOME=/home/site PATH="$PATH" CI=true PORT=4173 "$@"; }
if [ -f package-lock.json ]; then as_site npm ci --ignore-scripts --no-audit --no-fund 2>&1 | quote; fi
as_site npm run build --if-present 2>&1 | quote || echo "::warning::The build failed"
as_site npm start > "$RUNNER_TEMP/site.log" 2>&1 &
for _ in $(seq 60); do
  if curl -s -o /dev/null --max-time 2 http://localhost:4173/; then break; fi
  sleep 1
done
tail -n 20 "$RUNNER_TEMP/site.log" | quote
echo "where=--url http://localhost:4173" >> "$GITHUB_OUTPUT"
