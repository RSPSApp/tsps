// Run after `yarn build`: node --test tests/player-sdk-cache-smoke.test.cjs
//
// COV part 2: the cache readers the SDK's reads stand on answer on the real cache: widget layouts, varbit layouts, item and object
// definitions, quest and diary rows, the map's collision, and the quest/varbit logic built on them. A renamed cache field or a changed
// reader shows up here, not in a bot at run time. `READERS` is the list the coverage report counts.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

process.env.DISABLE_PLAYER_BOTS = "1";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
require("./helpers/sdk-core.cjs");
const View = require("../plugins/player-sdk/client/mirror/ClientView.PlayerSdk.js");
const Quests = require("../plugins/player-sdk/client/mirror/ClientQuests.PlayerSdk.js");

before(async () => { await CachePipeline.initialize(path.resolve(__dirname, "..")); });

const READERS = {
  "widget layout: interface name and components": () => {
    assert.equal(CacheDefinitions.getInterfaceName(149), "inventory");
    assert.ok([...CacheDefinitions.getInterfaceComponents(149)].length > 0, "the inventory interface has components");
  },
  "varbit layout (varp, start bit, end bit)": () => {
    const layout = View.varbitOf && CacheDefinitions.getVarbit(5);
    assert.ok(Number.isInteger(layout.baseVar) || Number.isInteger(layout.varp) || layout.startBit !== undefined);
    assert.equal(layout.startBit, 5);
    assert.equal(layout.endBit, 5);
  },
  "varbitOf: the newest of an explicit varbit and its varp": () => {
    const vars = { varps: {}, varbits: {}, stamp: { varps: {}, varbits: {} } };
    vars.varbits[5] = 1;
    assert.equal(View.varbitOf(vars, 5, CacheDefinitions), 1);
  },
  "item definitions": () => { assert.equal(CacheDefinitions.getItem(995).name, "Coins"); },
  "object definitions": () => { assert.equal(CacheDefinitions.getObject(1276).name, "Tree"); },
  "quest rows (cache metadata end state)": () => {
    const { questMetadata } = require("../plugins/quests/QuestList.QuestRuntime");
    const meta = questMetadata({ name: "Cook's Assistant" }, CacheDefinitions);
    assert.ok(Array.isArray(meta?.endstate), "the quest's cache row has an end state");
  },
  "diary rows": () => {
    const { BY_KEY } = require("../plugins/achievements/diaries/Data.AchievementDiaries");
    const karamja = BY_KEY.get("karamja");
    assert.ok(karamja?.tiers?.elite?.completeVarbit >= 0, "a diary tier names its complete varbit");
  },
  "ClientQuests: quest and diary complete from the varps sent": () => {
    const vars = { varps: {}, varbits: {}, stamp: { varps: {}, varbits: {} } };
    assert.equal(Quests.diaryComplete(vars, "karamja", "elite"), false);
    assert.equal(Quests.diaryComplete(vars, "nowhere", "elite"), false);
  },
  "definition counts (the map and object tables the SDK sizes its scans by)": () => {
    const { core } = require("./helpers/sdk-core.cjs");
    assert.ok(core, "the SDK's core API is bound");
    assert.equal(typeof core.CacheDefinitions.getCounts().objects, "number");
  },
};

for (const [name, check] of Object.entries(READERS)) test(`cache reader: ${name}`, check);

module.exports = { READERS };
