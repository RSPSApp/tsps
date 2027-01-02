const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

test("a world with Pyramid Plunder disabled keeps Agility Pyramid without the tomb login hook", async t => {
  const load = h.PM.loadPluginSwitches.bind(h.PM);
  t.mock.method(h.PM, "loadPluginSwitches", (...args) => {
    const config = load(...args);
    const world = h.PM.parsePluginSwitches({ plugins: { PyramidPlunder: false, AgilityPyramid: true } });
    for (const [name, enabled] of world.switches) config.switches.set(name, enabled);
    return config;
  });
  const entry = [1927, 4477, 0];
  await h.setup([entry]);
  const directory = path.resolve(__dirname, "../plugins");
  const plugins = h.PM.getLoadedPluginFiles(directory);
  assert.equal(plugins.has(path.join(directory, "minigames/PyramidPlunder.plugin.js")), false);
  assert.ok(plugins.has(path.join(directory, "areas/AgilityPyramid.plugin.js")));
  const { player } = h.actor(t, { at: entry });
  t.after(h.teardown);
  h.PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false });
  assert.ok(player.getLocation().equals(new h.core.Location(...entry)));
});
