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
# The file can be installed but switched off in world.json / world.local.json (read like the server does:
# readWorldConfig, mergeWorldConfig and PluginManager.parsePluginSwitches).
plugin_state=0
node - <<'JS' || plugin_state=$?
const fs = require('node:fs');
const path = require('node:path');
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const key = name => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const read = (file, label) => {
  if (!file || !fs.existsSync(file)) return {};
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!isObject(value)) throw new Error(`${label} must be an object`);
  return value;
};
// Each file's {enabled} objects become plain switches before the merge (normalizeWorldPluginConfig).
const normalize = world => {
  if (!isObject(world.plugins)) return world;
  const plugins = {};
  for (const [name, entry] of Object.entries(world.plugins)) {
    if (!isObject(entry)) { plugins[name] = entry; continue; }
    const { enabled, ...options } = entry;
    if (enabled !== undefined) plugins[name] = enabled;
    // Option keys become "plugin:key" settings; the server refuses a key or plugin name with a colon or space.
    for (const option of Object.keys(options)) {
      if (!/^[^:\s]+$/.test(option) || /[:\s]/.test(name)) throw new Error(`Invalid plugin setting plugins.${name}.${option}`);
    }
  }
  return { ...world, plugins };
};
try {
  const shipped = normalize(read('server/data/definitions/world.json', 'world.json'));
  // A saved map edit can replace or delete world.local.json; the server reads the newest layer's copy.
  const { effectiveFile } = require(path.resolve('server/plugins/world/MapEditFiles.js'));
  const local = normalize(read(effectiveFile(path.resolve('server/data/definitions/world.local.json')), 'world.local.json'));
  const merged = { ...shipped, ...local };
  if (isObject(shipped.plugins) && isObject(local.plugins)) merged.plugins = { ...shipped.plugins, ...local.plugins };
  if (merged.disabledPlugins !== undefined) {
    // A legacy disabledPlugins list replaces the plugins map.
    const legacy = merged.disabledPlugins;
    if (!Array.isArray(legacy) || legacy.some(name => typeof name !== 'string' || !name.trim())) {
      throw new Error('disabledPlugins must be a list of plugin names');
    }
    // 2: switched off by the legacy list, which makes the server ignore "plugins".
    process.exit(legacy.some(name => key(name) === 'contentbuilders') ? 2 : 0);
  }
  const plugins = merged.plugins ?? {};
  if (!isObject(plugins) || Object.values(plugins).some(value => typeof value !== 'boolean')) {
    throw new Error('"plugins" must map plugin names to true or false');
  }
  let enabled = true;
  for (const [name, value] of Object.entries(plugins)) if (key(name) === 'contentbuilders') enabled = value;
  process.exit(enabled ? 0 : 1);
} catch (error) {
  console.error(`The world config cannot be read: ${error.message}`);
  process.exit(3);
}
JS
if [[ $plugin_state -eq 3 ]]; then
  echo "The server would fail to start with it too. Fix server/data/definitions/world.json / world.local.json, then run this script again." >&2
  exit 1
elif [[ $plugin_state -eq 2 ]]; then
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
