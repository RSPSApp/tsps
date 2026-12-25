// Run after `yarn build`: node --test tests/deadman-spells.test.cjs
// Teleother, Tele Group and the Lunar player spells in single-way areas on a Deadman world (DeadmanMode:enabled).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { LunarSpells } = require("../dist/game/content/combat/magic/LunarSpells");
const { Location } = require("../dist/game/model/Location");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
});
after(() => PM.emitServerShutdown({}));

const restricted = (player) => {
  const request = { player, restricted: false };
  PM.emitCustomEvent("magic:single-way-restricted", request);
  return request.restricted;
};
const at = (profile, x, y) => ({ getProfile: () => profile, getLocation: () => new Location(x, y, 0), getArea: () => null, getPrivateArea: () => null });

test("a Deadman character is restricted on single-way ground outside the Wilderness; an ordinary one is not", () => {
  assert.equal(restricted(at("deadman", 3222, 3218)), true, "Lumbridge");
  assert.equal(restricted(at("main", 3222, 3218)), false);
  assert.equal(restricted(at("deadman", 3300, 3900)), false, "multicombat");
});

test("Energy Transfer is refused to or from a Deadman character in a single-way area", () => {
  const caster = (profile) => Object.assign(at(profile, 3222, 3218), {
    getAttribute: () => null, getDueling: () => ({ inDuel: () => false }),
    getLocation: () => Object.assign(new Location(3222, 3218, 0), { isWithinDistance: () => true }),
  });
  assert.equal(LunarSpells.handlePlayerTarget(caster("deadman"), caster("deadman"), "Energy Transfer"), false);
});

test("an ordinary world attaches nothing", () => {
  let attached = 0;
  require("../plugins/modes/deadman/Spells.DeadmanMode")({ getPluginConfig: () => false, onCustomEvent: () => attached++ });
  assert.equal(attached, 0);
});
