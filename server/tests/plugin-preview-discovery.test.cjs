const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "preview-discovery-"));
  const installed = path.join(dir, "installed");
  const preview = path.join(dir, "preview");
  fs.mkdirSync(installed);
  const env = { TSPS_RESTARTER: process.env.TSPS_RESTARTER, TSPS_DEV_PLUGINS: process.env.TSPS_DEV_PLUGINS };
  process.env.TSPS_RESTARTER = "nodemon";
  process.env.TSPS_DEV_PLUGINS = preview;
  const loaded = [];
  function plugin(folder, file, name) {
    const target = path.join(folder, file + ".plugin.js");
    fs.writeFileSync(target, `module.exports = { name: ${JSON.stringify(name)}, register() {} };`);
    require(target).register = () => loaded.push(file);
  }
  t.after(() => {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    PluginManager.initialized = false;
    PluginManager.loadedPlugins = [];
    fs.rmSync(dir, { recursive: true, force: true });
  });
  plugin(installed, "Original", "Local Example");
  return { installed, preview, plugin, loaded };
}

test("normal plugins load when a selected preview has retired", t => {
  const { installed, loaded } = fixture(t);
  PluginManager.loadFromDirectory(installed);
  assert.deepEqual(loaded, ["Original"]);
});

test("installed plugins win name conflicts while distinct previews still register", t => {
  const { installed, preview, plugin, loaded } = fixture(t);
  fs.mkdirSync(preview);
  plugin(preview, "Copy", "LocalExample");
  plugin(preview, "Original", "Other");
  plugin(preview, "Paired", "Paired");
  PluginManager.loadFromDirectory(installed);
  assert.deepEqual(loaded, ["Original", "Paired"]);
});

test("ordinary startup ignores a preview path", t => {
  const { installed, preview, plugin, loaded } = fixture(t);
  delete process.env.TSPS_RESTARTER;
  fs.mkdirSync(preview);
  plugin(preview, "Paired", "Paired");
  PluginManager.loadFromDirectory(installed);
  assert.deepEqual(loaded, ["Original"]);
});
