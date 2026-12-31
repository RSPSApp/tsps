"use strict";
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\spirit-trees-" + process.pid;
const { resolvePluginEnabled } = require("../dist/plugins/PluginManager");

before(async () => {
  const load = h.PM.loadPluginSwitches;
  h.PM.loadPluginSwitches = function (settings) {
    const config = load.call(this, settings);
    config.switches.set("spirittrees", false);
    return config;
  };
  try { await h.setup([[2542, 3170]]); }
  finally { h.PM.loadPluginSwitches = load; }
});
after(() => h.teardown());

test("Farming stays enabled without SpiritTrees and cannot start a trip", t => {
  assert.ok(h.PM.loadedPlugins.includes("Farming"));
  assert.ok(!h.PM.loadedPlugins.includes("SpiritTrees"));
  const { player } = h.actor(t, { at: [2542, 3170, 0], done: ["tree_gnome_village"] });
  h.PM.emitCustomEvent("spirit-trees:open", { player, x: 3059, y: 3257, z: 0 });
  assert.equal(player.getAttribute("spirit-trees:menu") == null, true);
  assert.notEqual(player.getInterfaceId(), 187);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
});

test("world plugin switches are independent in either direction", () => {
  const worlds = [false, true, false].map(enabled =>
    h.PM.parsePluginSwitches({ plugins: { SpiritTrees: enabled, Farming: !enabled } }));
  const active = name => worlds.map(({ switches, defaultEnabled }) =>
    resolvePluginEnabled(switches, defaultEnabled, name, name, undefined));
  assert.deepEqual(active("SpiritTrees"), [false, true, false]);
  assert.deepEqual(active("Farming"), [true, false, true]);
});
