// Run after `yarn build`: node --test tests/imbued-ring-pvp-death-alone.test.cjs
// imbued-ring-pvp-death.test.cjs again on a world with the Slayer helmet's plugin switched off: the rings pay their own
// imbues back.
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./helpers/with-plugins-off.cjs")("SlayerHelmet");
require("./imbued-ring-pvp-death.test.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

test("the Slayer helmet's plugin is off and the rings' is on", () => {
  assert.deepEqual(["SlayerHelmet", "ScrollOfImbuing"].map((name) => PluginManager.loadedPlugins.includes(name)), [false, true]);
});
