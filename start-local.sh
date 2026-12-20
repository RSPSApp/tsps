#!/usr/bin/env bash
# Launch this worktree's visual Creator without starting a duplicate local stack.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

open_page=1
case "${1:-}" in
  --no-open) open_page=0 ;;
  --help|-h)
    echo "Usage: ./start-local.sh [--no-open]"
    echo "Starts this checkout with its installed Creator plugin enabled."
    echo "If Creator is already running, opens that instance. Ctrl+C stops a newly started stack."
    exit 0 ;;
  '') ;;
  *) echo "Unknown option: $1" >&2; exit 2 ;;
esac

# Read only the worktree's assigned numeric ports. Do not source arbitrary .env code.
read -r client_port tool_port < <(node - <<'JS'
const fs = require('node:fs');
const env = fs.existsSync('.env') ? fs.readFileSync('.env', 'utf8') : '';
const number = (key, fallback) => Number(env.match(new RegExp(`^${key}=(\\d+)\\s*$`, 'm'))?.[1] ?? fallback);
console.log(number('PORT', 3000), 3890 + number('WT_SLOT', 0));
JS
)
url="http://localhost:${client_port}/?cache=1"
service="http://localhost:${tool_port}/api/info"
ready() { curl --silent --fail --max-time 2 --output /dev/null "$service"; }
open_creator() {
  echo "Creator: $url"
  echo "Choose NPC Creator or Gear Creator in the cache editor. Search a source, then drag a pictured part into the centre."
  if (( open_page )); then
    if command -v xdg-open >/dev/null 2>&1; then
      xdg-open "$url" >/dev/null 2>&1 || echo "Open the address above in your browser."
    else
      echo "Open the address above in your browser."
    fi
  fi
}
if ready; then
  echo "Using the running Creator."
  open_creator
  exit 0
fi
if [[ ! -f server/plugins/imported/content-builders/ContentBuilders.plugin.js ]]; then
  echo "Install Creator from the Plugin Hub in WorldAdmin, then stop the stack and rerun this script." >&2
  echo "See tools/content-builders/README.md for the local ZIP build and import steps." >&2
  exit 1
fi
# The file can be installed but switched off in world.json / world.local.json (read like the server does).
plugin_state=0
node - <<'JS' || plugin_state=$?
const fs = require('node:fs');
const read = file => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
const key = name => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const switches = world => {
  const result = {};
  for (const [name, entry] of Object.entries(world.plugins ?? {})) {
    const value = entry && typeof entry === 'object' ? entry.enabled : entry;
    if (typeof value === 'boolean') result[key(name)] = value;
  }
  return result;
};
const shipped = read('server/data/definitions/world.json');
const local = read('server/data/definitions/world.local.json');
// A legacy disabledPlugins list replaces the plugins map, as PluginManager reads it.
const legacy = local.disabledPlugins ?? shipped.disabledPlugins;
if (Array.isArray(legacy)) {
  // 2: switched off by the legacy list, which makes the server ignore "plugins".
  process.exit(legacy.some(name => typeof name === 'string' && key(name) === 'contentbuilders') ? 2 : 0);
}
process.exit(({ ...switches(shipped), ...switches(local) }.contentbuilders ?? true) ? 0 : 1);
JS
if [[ $plugin_state -eq 2 ]]; then
  echo "Creator is installed but switched off by the legacy \"disabledPlugins\" list, which makes the server ignore \"plugins\"." >&2
  echo "Remove ContentBuilders from disabledPlugins, or enable it in WorldAdmin (which migrates the list), then run this script again." >&2
  exit 1
elif [[ $plugin_state -ne 0 ]]; then
  echo "Creator is installed but switched off. Set \"ContentBuilders\": true under \"plugins\" in server/data/definitions/world.local.json," >&2
  echo "or enable it in WorldAdmin, then run this script again." >&2
  exit 1
fi
if curl --silent --fail --max-time 2 --output /dev/null "http://localhost:${client_port}/"; then
  echo "This checkout's client is running, but Creator is unavailable." >&2
  echo "Stop that checkout's launcher, then run this script again to enable Creator." >&2
  exit 1
fi

export CACHE_EDITOR_ENABLED=1
# Open the cache editor ourselves rather than CRA's default game page.
export BROWSER=none
(
  for ((attempt=0; attempt<180; attempt++)); do
    if ready && curl --silent --fail --max-time 2 --output /dev/null "$url"; then
      open_creator
      exit 0
    fi
    sleep 1
  done
  echo "Creator is still starting. Once startup finishes, open $url"
) &
page_waiter=$!
trap 'kill "$page_waiter" 2>/dev/null || true' EXIT
printf 'Starting Creator from %s\n' "$PWD"
printf 'Cache editor: %s\n' "$url"
npm exec --yes --package @yarnpkg/cli-dist@4.12.0 -- yarn start
