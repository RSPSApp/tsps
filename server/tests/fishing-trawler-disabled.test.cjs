"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

test("a world with FishingTrawler disabled still loads GamesRoom without a deck or notice hook", async t => {
  const root = path.resolve(__dirname, ".."), dir = path.join(root, "plugins/minigames");
  await CachePipeline.initialize(root);
  const config = PM.parsePluginSwitches({ plugins: { FishingTrawler: false, GamesRoom: true } });
  t.mock.method(PM, "loadPluginSwitches", () => ({ ...config, defaultEnabled: false }));
  const errors = t.mock.method(console, "error");
  PM.loadFromDirectory(dir);
  const files = PM.getLoadedPluginFiles(dir);
  assert.ok(files.has(path.join(dir, "GamesRoom.plugin.js")));
  assert.ok(!files.has(path.join(dir, "FishingTrawler.plugin.js")));
  assert.ok(!AreaManager.areas.some(area => area.getName() === "Fishing Trawler (deck)"));
  const input = { player: {}, packet: { type: "dialogue_continue", widgetId: (229 << 16) | 4 }, handled: false };
  PM.emitCustomEvent("player:input", input);
  assert.equal(input.handled, false);
  assert.equal(errors.mock.callCount(), 0);
});
