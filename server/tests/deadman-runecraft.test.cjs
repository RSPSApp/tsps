// Run after `yarn build`: node --test tests/deadman-runecraft.test.cjs
// Accumulation: five times the runes (DeadmanMode:enabled, a real Deadman character).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const NIMBLENESS = 30676;
const STOCKPILING = 30679;
const ACCUMULATION = 30682;
const realRandom = Math.random;
let core;
let next = 9300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { Math.random = realRandom; });

/** A real character of `profile` with no PvP protection left, holding `charms`. */
function character(t, charms = [], profile = "deadman") {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`charmrunecr${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3200, 3200, 0));
  player.setProfile(profile);
  player.setAttribute("deadman:protection-end-online", 0);
  for (const id of charms) player.getInventory().add(new core.Item(id), false);
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

const PURE = 7936, FIRE_RUNE = 554;

/** Crafts `essence` pure essence at the Fire Altar through the real object click. */
function craft(t, charms, profile = "deadman", essence = 4) {
  const p = character(t, charms, profile);
  p.setLocation(new core.Location(2585, 4838, 0));
  p.getSkillManager().setCurrentLevels(core.Skill.RUNECRAFTING, 14);
  p.getInventory().add(new core.Item(PURE, essence), false);
  const id = core.ObjectIdentifiers.ALTAR_37;
  const object = new core.GameObject(id, p.getLocation(), 10, 0, null);
  PM.emitObjectInteraction({ player: p, object, objectId: id, definition: core.ObjectDefinition.forPlayer(id, p), clickType: 1, handled: false });
  return p.getInventory().getAmount(FIRE_RUNE);
}
test("Accumulation makes an altar craft's runes five times as many; nothing else does", (t) => {
  assert.equal(craft(t, []), 4, "no charm");
  assert.equal(craft(t, [ACCUMULATION]), 20);
  assert.equal(craft(t, [NIMBLENESS, STOCKPILING]), 4, "other charms");
  assert.equal(craft(t, [ACCUMULATION], "main"), 4, "not a Deadman character");
});

test("Ourania's raiment bonus follows the multiplied count", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const I = core.ItemIdentifiers;
  const run = (charms) => {
    const p = character(t, charms);
    p.setLocation(new core.Location(2585, 4838, 0));
    for (const [slot, id] of [[core.Equipment.HEAD_SLOT, I.HAT_OF_THE_EYE], [core.Equipment.BODY_SLOT, I.ROBE_TOP_OF_THE_EYE],
      [core.Equipment.LEG_SLOT, I.ROBE_BOTTOMS_OF_THE_EYE], [core.Equipment.FEET_SLOT, I.BOOTS_OF_THE_EYE]]) p.getEquipment().set(slot, new core.Item(id));
    p.getInventory().add(new core.Item(PURE, 10), false);
    const before = p.getInventory().getValidItems().reduce((sum, item) => sum + item.getAmount(), 0) - 10;
    const id = core.ObjectIdentifiers.ALTAR_31;
    const object = new core.GameObject(id, p.getLocation(), 10, 0, null);
    PM.emitObjectInteraction({ player: p, object, objectId: id, definition: core.ObjectDefinition.forPlayer(id, p), clickType: 1, handled: false });
    return p.getInventory().getValidItems().reduce((sum, item) => sum + item.getAmount(), 0) - before;
  };
  const plain = run([]);
  assert.ok(plain > 10, `plain ${plain}`);
  assert.equal(run([ACCUMULATION]), plain * 5);
});
