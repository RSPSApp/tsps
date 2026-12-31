const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { ContentApi } = require("../dist/net/http/ContentApi");
const { getWorldDefinition } = require("../dist/game/definition/WorldDefinition");

test("the login profile includes only registered plugins' Hub IDs without changing world settings", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "client-requirements-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sprites = require.resolve("../plugins/world/CustomSprites.plugin.js");
  fs.writeFileSync(path.join(dir, "CustomSprites.plugin.js"), `module.exports = require(${JSON.stringify(sprites)})`);
  function add(name, requiredClientPlugins, extra = "") {
    const folder = path.join(dir, "imported", name.toLowerCase());
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "plugin.json"), JSON.stringify({ name, requiredClientPlugins }));
    fs.writeFileSync(path.join(folder, name + ".plugin.js"), `module.exports = { name: "${name}", register() {}, ${extra} }`);
  }
  add("Mounts", ["summoning", "real-weather"]);
  add("Companies", ["summoning"]);
  add("Disabled", ["disabled"], "enabled: false");
  add("Broken", ["broken"], "register() { throw new Error('fixture') }");
  add("Missing", ["missing"], "dependsOn: ['Absent']");
  add("Invalid", ["partial", "../bad"]);
  const world = getWorldDefinition();
  PluginManager.loadFromDirectory(dir);
  const response = ContentApi.resolve("GET", "/api/login-screen");
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(response.body).clientProfile, {
    name: world.name,
    required: [...new Set([...(world.clientProfile?.required ?? []), "summoning", "real-weather"])],
  });
  assert.deepEqual(getWorldDefinition().clientProfile, world.clientProfile);
});
