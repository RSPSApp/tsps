// Run after `yarn build`: node --test tests/fired-ammo-lifetime.test.cjs
// Fired ammunition on the floor lasts 200 ticks (rsprox_transcripts/243/920587.txt: adamant arrows, reveal=100,
// despawn=200), and lies apart from a kill's arrows on the same tile (242/920096.txt ticks 7613-7620 and 9295-9352).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { RangedWeapon } = require("../dist/game/content/combat/ranged/RangedData");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");

let core;
let I;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let next = 9120;
const owners = [];
afterEach(() => {
  for (const name of owners.splice(0)) for (const pile of [...ItemOnGroundManager.ownedBy(name)]) ItemOnGroundManager.deregister(pile);
});

function shooter(t, weaponId, ammoId) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("shooter" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3222, 3218, 0));
  owners.push(p.getUsername());
  t.after(() => { core.TaskManager.cancelTasks(p.getIndex()); p.setRegistered(false); });
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(weaponId, ammoId ? 1 : 50));
  if (ammoId) p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(ammoId, 50));
  p.getCombat().setRangedWeapon(RangedWeapon.getFor(p));
  t.mock.method(Math, "random", () => 0.5); // every shot lands on the floor (no Ava's)
  return p;
}

const TILE = () => new core.Location(3223, 3218, 0);
const fire = (p) => CombatFactory.decrementAmmo(p, TILE(), 1);
const loot = (p, itemId, amount) => PM.emitCustomEvent("npc-drops:place", { player: p, drops: [{ itemId, amount }], location: TILE() });
const piles = (p) => ItemOnGroundManager.ownedBy(p.getUsername()).filter((pile) => !pile.isPendingRemoval());
const amounts = (p) => piles(p).map((pile) => pile.getItem().getAmount());

test("a fired arrow and a thrown knife last 200 ticks on the floor", (t) => {
  for (const [weapon, ammo] of [[I.MAGIC_SHORTBOW, I.RUNE_ARROW], [I.RUNE_KNIFE, null]]) {
    const p = shooter(t, weapon, ammo);
    fire(p);
    const [pile] = piles(p);
    assert.equal(pile.getItem().getId(), ammo ?? weapon);
    assert.equal(pile.getDespawnDelay(), 200);
    t.mock.restoreAll();
  }
});

test("ammunition fired in a room with its own floor lifetime keeps the room's", (t) => {
  const p = shooter(t, I.MAGIC_SHORTBOW, I.RUNE_ARROW);
  const room = { groundItemDespawnDelay: () => 18000, getPlayers: () => [], isDestroyed: () => false };
  p.getPrivateArea = () => room;
  fire(p);
  assert.equal(piles(p)[0].getDespawnDelay(), 18000);
});

test("a kill's arrows and fired ones of the same kind stay two piles, whichever lands first", (t) => {
  const first = shooter(t, I.MAGIC_SHORTBOW, I.RUNE_ARROW);
  fire(first);
  fire(first);
  assert.deepEqual(amounts(first), [2], "fired arrows join each other");
  loot(first, I.RUNE_ARROW, 5);
  fire(first);
  assert.deepEqual(amounts(first), [3, 5]);
  assert.deepEqual(piles(first).map((pile) => pile.getDespawnDelay()), [200, 200]);
  t.mock.restoreAll();

  const second = shooter(t, I.MAGIC_SHORTBOW, I.RUNE_ARROW);
  loot(second, I.RUNE_ARROW, 5);
  fire(second);
  assert.deepEqual(amounts(second), [5, 1]);
});
