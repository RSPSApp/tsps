// Run after `yarn build`: node --test tests/use-on-object-interrupted.test.cjs
// An item or a spell used on an object is queued behind the walk to it. If a trade opens or the
// player dies on the way, the use must not run. Native input: real Players in the World, their
// ClientConnection and the packets the client sends, advanced with World.process().
const previousBots = process.env.DISABLE_PLAYER_BOTS;
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const EARTH_RUINS = { objectId: 34816, x: 3305, y: 3473 };
const EARTH_ALTAR = [2657, 4830];
const EARTH_OBELISK = { objectId: 2150, x: 3086, y: 9932 };
const WILDERNESS_ALTAR = { objectId: 411, x: 2947, y: 3820 };
const TRADE_SCREEN = 335;
const TRADE_OPEN = 2;
let core, nextName = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const { x, y } of [EARTH_RUINS, EARTH_OBELISK, WILDERNESS_ALTAR]) core.RegionManager.loadMapFiles(x, y);
  core.RegionManager.loadMapFiles(...EARTH_ALTAR);
  PM.emitServerStartup({});
});
after(() => {
  try { PM.emitServerShutdown({}); } finally {
    if (previousBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
    else process.env.DISABLE_PLAYER_BOTS = previousBots;
  }
});

/** A real, walking Player in the World with a client connection and `items` in the inventory. */
function actor(t, x, y, items = [], hitpoints = 99) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`useon${++nextName}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  for (const skill of [core.Skill.MAGIC, core.Skill.HITPOINTS]) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, hitpoints, false);
  player.setLocation(new core.Location(x, y, 0));
  player.needsPlacement = false;
  player.setRunning(false);
  const connection = new ClientConnection(channel);
  connection.player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  for (const [id, amount] of items) player.getInventory().addItem(new core.Item(id, amount));
  t.after(() => {
    try { player.getTrading().closeTrade(); } catch {}
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
    player.getCombat().reset?.();
    if (player.isRegistered()) core.World.getPlayers().removes(player);
  });
  return { player, connection };
}

async function send(f, ...packets) {
  await f.connection.dispatch(packets);
  f.connection.processTurnPackets();
}

function ticks(n = 1) {
  for (let i = 0; i < n; i++) core.World.process();
}

const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY()];
const held = ({ player }, id) => player.getInventory().getAmount(id);

function itemOn(f, object, itemId) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  return { type: "item_on_object", ...object, itemId, slot, widgetId: core.Inventory.INTERFACE_ID };
}

function chargeEarthOrb() {
  const spell = core.CacheDefinitions.getSpellByName("Charge Earth Orb");
  return { type: "spell_on_object", ...EARTH_OBELISK, spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId };
}

const orbKit = () => [
  [core.ItemIdentifiers.UNPOWERED_ORB, 1], [core.ItemIdentifiers.COSMIC_RUNE, 3], [core.ItemIdentifiers.EARTH_RUNE, 30],
];

/** Alice asks Bob to trade, clicks the object, and Bob accepts while Alice is still walking. */
async function tradeOpensOnTheWay(alice, bob, click) {
  await send(alice, { type: "player_option", index: bob.player.getIndex(), option: 2 });
  ticks();
  await send(alice, click);
  ticks();
  await send(bob, { type: "player_option", index: alice.player.getIndex(), option: 2 });
  ticks();
  assert.equal(alice.player.getTrading().getState(), TRADE_OPEN, "the trade opened");
  assert.equal(alice.player.getMovementQueue().isMovings(), true, "Alice has not reached the object yet");
}

function assertStillTrading(...players) {
  for (const { player } of players) {
    assert.equal(player.getTrading().getState(), TRADE_OPEN);
    assert.equal(player.getInterfaceId(), TRADE_SCREEN);
  }
}

/** A hit that kills the player on the next tick, before a click made now is answered. */
function lethalHit(t, { player }) {
  const npc = core.NPC.create(core.NpcIdentifiers.GOBLIN, player.getLocation().clone().add(3, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => { if (npc.isRegistered()) core.World.getNpcs().removes(npc); });
  core.CombatFactory.addPendingHit(new core.PendingHit(npc, player, core.CombatFactory.MELEE_COMBAT, {
    delay: 1, damage: 50, rollAccuracy: false,
  }));
}

test("a talisman held to the ruins after a walk still teleports", async (t) => {
  const alice = actor(t, 3311, 3469, [[core.ItemIdentifiers.EARTH_TALISMAN, 1]]);
  ticks();
  await send(alice, itemOn(alice, EARTH_RUINS, core.ItemIdentifiers.EARTH_TALISMAN));
  ticks(16);
  assert.deepEqual(at(alice), EARTH_ALTAR);
});

test("a trade opened on the way to the ruins drops the talisman's use", async (t) => {
  const alice = actor(t, 3311, 3469, [[core.ItemIdentifiers.EARTH_TALISMAN, 1]]);
  const bob = actor(t, 3311, 3470);
  ticks();
  await tradeOpensOnTheWay(alice, bob, itemOn(alice, EARTH_RUINS, core.ItemIdentifiers.EARTH_TALISMAN));
  ticks(16);
  assert.notDeepEqual(at(alice), EARTH_ALTAR, "Alice was not teleported out of the trade");
  assert.ok(alice.player.getLocation().getDistance(bob.player.getLocation()) < 15);
  assertStillTrading(alice, bob);
});

test("Charge Earth Orb after a walk still charges the orb", async (t) => {
  const alice = actor(t, 3086, 9939, orbKit());
  ticks();
  await send(alice, chargeEarthOrb());
  ticks(12);
  assert.equal(held(alice, core.ItemIdentifiers.EARTH_ORB), 1);
  assert.equal(held(alice, core.ItemIdentifiers.COSMIC_RUNE), 0);
});

test("a trade opened on the way to the obelisk drops the spell", async (t) => {
  const alice = actor(t, 3086, 9939, orbKit());
  const bob = actor(t, 3087, 9939);
  ticks();
  await tradeOpensOnTheWay(alice, bob, chargeEarthOrb());
  ticks(12);
  assert.equal(held(alice, core.ItemIdentifiers.EARTH_ORB), 0, "no orb was charged behind the trade screen");
  assert.equal(held(alice, core.ItemIdentifiers.COSMIC_RUNE), 3);
  assertStillTrading(alice, bob);
});

test("a player killed on the tick a spell on an object resolves does not cast it", async (t) => {
  const alice = actor(t, 3086, 9935, orbKit(), 10);
  ticks();
  lethalHit(t, alice);
  await send(alice, chargeEarthOrb());
  ticks();
  assert.equal(alice.player.getHitpoints(), 0);
  assert.equal(held(alice, core.ItemIdentifiers.EARTH_ORB), 0);
  assert.equal(held(alice, core.ItemIdentifiers.COSMIC_RUNE), 3);
});

test("a player killed on the tick an item on an object resolves does not use it", async (t) => {
  const bones = core.ItemIdentifiers.DRAGON_BONES;
  const alice = actor(t, 2948, 3820, [[bones, 1]], 10);
  ticks();
  const prayerXp = () => alice.player.getSkillManager().getExperience(core.Skill.PRAYER);
  const before = prayerXp();
  lethalHit(t, alice);
  await send(alice, itemOn(alice, WILDERNESS_ALTAR, bones));
  ticks();
  assert.equal(alice.player.getHitpoints(), 0);
  assert.equal(held(alice, bones), 1);
  assert.equal(prayerXp(), before);
});
