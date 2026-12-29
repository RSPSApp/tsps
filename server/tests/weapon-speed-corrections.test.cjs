// Run after `yarn build`: node --test tests/weapon-speed-corrections.test.cjs
// Four obtainable weapons swing at the wrong speed here, not the speed
// their Wiki infoboxes state: the shadow sword (10858) resolves 7 ticks
// against the Wiki's 6, the western banner 2 (13142) resolves 6 against
// the Wiki's 5, and the royal sceptre (12439) has no cache speed and fell
// back to its interface's 6 against the Wiki's 4. Per-item profiles now
// carry the Wiki speeds. Banners carry no cache speed either and fell
// back to their interface's 5 against their pages' 4, so the BANNER
// interface profile now carries 4 (the western banner 2's per-item 5
// still wins for that item).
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
const { WeaponInterfaces } = require("../dist/game/content/combat/WeaponInterfaces");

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

test("banners resolve to their pages' 4 ticks through the BANNER interface profile", () => {
  for (const id of [4037, 4039, 8966, 8971, 11891, 13328, 24413, 25056, 25721, 25729, 25822, 26424]) {
    assert.equal(WeaponProfiles.itemAttackSpeed(id, WeaponInterfaces.BANNER, -1), 4, `banner ${id}`);
  }
  assert.equal(WeaponProfiles.itemAttackSpeed(13142, WeaponInterfaces.BANNER, -1), 5,
    "western banner 2 keeps its per-item 5 over the interface default");
});
