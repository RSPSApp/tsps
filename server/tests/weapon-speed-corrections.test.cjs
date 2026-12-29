// Run after `yarn build`: node --test tests/weapon-speed-corrections.test.cjs
// Three obtainable weapons swing at the wrong speed here, not the speed
// their Wiki infoboxes state: the shadow sword (10858) resolves 7 ticks
// against the Wiki's 6, the western banner 2 (13142) resolves 6 against
// the Wiki's 5, and the royal sceptre (12439) has no cache speed and fell
// back to its interface's 6 against the Wiki's 4. Per-item profiles now
// carry the Wiki speeds.
// Resolution is read through WeaponProfiles.itemAttackSpeed, the same
// lookup combat uses for a wielder.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const helperDir = require("./helpers/isolated-plugin-runtime.cjs")("weapon-speed-corrections");
process.env.TSPS_CLANS_FILE = path.join(helperDir, "clans.json");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { WeaponProfiles } = require("../dist/game/content/combat/WeaponProfile");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

test("shadow sword swings every 6 ticks, western banner 2 every 5 and royal sceptre every 4, as their Wiki infoboxes state", () => {
  assert.equal(WeaponProfiles.itemAttackSpeed(10858, undefined, -1), 6, "shadow sword (10858)");
  assert.equal(WeaponProfiles.itemAttackSpeed(13142, undefined, -1), 5, "western banner 2 (13142)");
  assert.equal(WeaponProfiles.itemAttackSpeed(12439, undefined, -1), 4, "royal sceptre (12439)");
});
