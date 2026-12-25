// Run after `yarn build`: node --test tests/interrupted-walk-clicks.test.cjs
// An item, a spell or an option used on an object, an NPC, a player or a ground item is queued behind
// the walk there. If a trade opens or the player dies on the way, the click must not run. All Settings,
// which live opens over the game rather than as a blocking screen, must not stop it. Native input:
// real Players in the World, their ClientConnection and the packets the client sends, advanced with
// World.process().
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
const NPC_TILE = { x: 3306, y: 3454 };
const TRADE_SCREEN = 335;
const BANK_SCREEN = 12;
const ALL_SETTINGS = 134;
const ALL_SETTINGS_BUTTON = (116 << 16) | 32; // the settings tab's "All Settings"
const TRADE_OPEN = 2;
let core, nextName = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const { x, y } of [EARTH_RUINS, EARTH_OBELISK, WILDERNESS_ALTAR, NPC_TILE]) core.RegionManager.loadMapFiles(x, y);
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
  player.setUsername(`walkclick${++nextName}`);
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

/** Alice asks Bob to trade, makes her click, and Bob accepts while Alice is still walking. */
async function tradeOpensOnTheWay(alice, bob, click) {
  await send(alice, { type: "player_option", index: bob.player.getIndex(), option: 2 });
  ticks();
  await send(alice, click);
  ticks();
  await send(bob, { type: "player_option", index: alice.player.getIndex(), option: 2 });
  for (let i = 0; i < 3 && alice.player.getTrading().getState() !== TRADE_OPEN; i++) ticks();
  assert.equal(alice.player.getTrading().getState(), TRADE_OPEN, "the trade opened");
  assert.equal(alice.player.getMovementQueue().isMovings(), true, "Alice has not arrived yet");
}

function assertStillTrading(...players) {
  for (const { player } of players) {
    assert.equal(player.getTrading().getState(), TRADE_OPEN);
    assert.equal(player.getInterfaceId(), TRADE_SCREEN);
  }
}

/** A hit that kills the player in `delay` ticks: by default the next, before a click made now is answered. */
function lethalHit(t, { player }, delay = 1) {
  const npc = core.NPC.create(core.NpcIdentifiers.GOBLIN, player.getLocation().clone().add(3, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => { if (npc.isRegistered()) core.World.getNpcs().removes(npc); });
  core.CombatFactory.addPendingHit(new core.PendingHit(npc, player, core.CombatFactory.MELEE_COMBAT, {
    delay, damage: 50, rollAccuracy: false,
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

/** An NPC standing seven tiles south of where the NPC tests' players start. */
function npcAt(t, npcId, { x, y } = NPC_TILE) {
  const npc = core.NPC.create(npcId, new core.Location(x, y, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => { if (npc.isRegistered()) core.World.getNpcs().removes(npc); });
  return npc;
}

function npcOption({ player }, npc, name) {
  const option = npc.getCurrentDefinition(player).getActions().findIndex((action) => action?.toLowerCase() === name);
  assert.notEqual(option, -1, `the NPC has a ${name} option`);
  return { type: "npc_option", index: npc.getIndex(), clickType: option + 1 };
}

function itemOnNpc({ player }, npc, itemId) {
  const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  return { type: "item_on_npc", widgetId: core.Inventory.INTERFACE_ID, targetIndex: npc.getIndex(), itemId, slot };
}

/** The chat messages the player is sent from now on. */
function messages(t, { player }) {
  const sent = [];
  const sender = player.getPacketSender();
  const send = sender.sendMessage.bind(sender);
  t.mock.method(sender, "sendMessage", (message, ...rest) => { sent.push(message); return send(message, ...rest); });
  return sent;
}

const talking = ({ player }) => player.getDialogueManager().isActive();
const SHEEP = () => core.NpcIdentifiers.SHEEP_5;
const BANKER = () => core.NpcIdentifiers.BANKER;
const OAK_NOTE = () => core.ItemDefinition.forId(core.ItemIdentifiers.OAK_LOGS).getNoteId();
const noteKit = () => [[OAK_NOTE(), 5], [core.ItemIdentifiers.COINS, 100]];

test("an NPC's options still work after a walk", async (t) => {
  const banker = npcAt(t, BANKER());
  const talker = actor(t, 3306, 3461);
  ticks();
  await send(talker, npcOption(talker, banker, "talk-to"));
  ticks(8);
  assert.equal(talking(talker), true, "the banker talks");

  const customer = actor(t, 3306, 3461);
  ticks();
  await send(customer, npcOption(customer, banker, "bank"));
  ticks(8);
  assert.equal(customer.player.getInterfaceId(), BANK_SCREEN);
});

test("a trade opened on the way to a banker drops Talk-to", async (t) => {
  const banker = npcAt(t, BANKER());
  const alice = actor(t, 3306, 3461);
  const bob = actor(t, 3307, 3461);
  ticks();
  await tradeOpensOnTheWay(alice, bob, npcOption(alice, banker, "talk-to"));
  ticks(8);
  assert.equal(talking(alice), false, "no conversation opened over the trade");
  assertStillTrading(alice, bob);
});

test("a trade opened on the way to a banker is not closed by the bank", async (t) => {
  const banker = npcAt(t, BANKER());
  const alice = actor(t, 3306, 3461);
  const bob = actor(t, 3307, 3461);
  ticks();
  await tradeOpensOnTheWay(alice, bob, npcOption(alice, banker, "bank"));
  ticks(8);
  assertStillTrading(alice, bob);
});

test("a player killed on the tick they reach a banker opens nothing", async (t) => {
  const banker = npcAt(t, BANKER());
  for (const option of ["talk-to", "bank"]) {
    const alice = actor(t, 3306, 3458, [], 10);
    ticks();
    lethalHit(t, alice, 2);
    await send(alice, npcOption(alice, banker, option));
    ticks(2);
    assert.equal(alice.player.getHitpoints(), 0);
    assert.deepEqual(at(alice), [3306, 3456], "the player reached the banker");
    assert.equal(talking(alice), false, option);
    assert.notEqual(alice.player.getInterfaceId(), BANK_SCREEN, option);
  }
});

test("a banknote used on Phials after a walk opens the exchange, unless a trade opened on the way", async (t) => {
  const phials = npcAt(t, core.NpcIdentifiers.PHIALS);
  const customer = actor(t, 3306, 3461, noteKit());
  ticks();
  await send(customer, itemOnNpc(customer, phials, OAK_NOTE()));
  ticks(10);
  assert.equal(talking(customer), true, "the exchange menu opened");

  const alice = actor(t, 3306, 3461, noteKit());
  const bob = actor(t, 3307, 3461);
  ticks();
  await tradeOpensOnTheWay(alice, bob, itemOnNpc(alice, phials, OAK_NOTE()));
  ticks(10);
  assert.equal(talking(alice), false, "no menu opened over the trade");
  assertStillTrading(alice, bob);
});

test("shears used on a sheep after a walk give wool, unless a trade opened on the way", async (t) => {
  const { SHEARS, WOOL } = core.ItemIdentifiers;
  const shearer = actor(t, 3306, 3461, [[SHEARS, 1]]);
  ticks();
  await send(shearer, itemOnNpc(shearer, npcAt(t, SHEEP()), SHEARS));
  ticks(14);
  assert.equal(held(shearer, WOOL), 1);

  const alice = actor(t, 3306, 3461, [[SHEARS, 1]]);
  const bob = actor(t, 3307, 3461);
  ticks();
  await tradeOpensOnTheWay(alice, bob, itemOnNpc(alice, npcAt(t, SHEEP()), SHEARS));
  ticks(14);
  assert.equal(held(alice, WOOL), 0, "no wool arrived behind the trade screen");
  assertStillTrading(alice, bob);
});

test("a spell cast on an NPC from out of range resolves after the walk, unless a trade opened on the way", async (t) => {
  const refusal = "You can't attack this npc.";
  const spell = core.CacheDefinitions.getSpellByName("Wind Strike");
  const hans = npcAt(t, core.NpcIdentifiers.HANS, { x: 3316, y: 3463 });
  const cast = { type: "spell_on_npc", targetIndex: hans.getIndex(), spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId };
  const kit = [[core.ItemIdentifiers.AIR_RUNE, 10], [core.ItemIdentifiers.MIND_RUNE, 10]];
  const caster = actor(t, 3300, 3463, kit);
  const answers = messages(t, caster);
  ticks();
  await send(caster, cast);
  ticks(13);
  assert.ok(answers.includes(refusal), "the cast reached Hans");

  const alice = actor(t, 3300, 3463, kit);
  const bob = actor(t, 3301, 3463);
  const interrupted = messages(t, alice);
  ticks();
  await tradeOpensOnTheWay(alice, bob, cast);
  ticks(13);
  assert.equal(interrupted.includes(refusal), false, "the cast did not run behind the trade screen");
  assertStillTrading(alice, bob);
});

/** Makes the click, then opens All Settings from the settings tab two ticks into the walk. */
async function settingsOpenOnTheWay(f, click) {
  await send(f, click);
  ticks(2);
  await send(f, { type: "widget_action", widgetId: ALL_SETTINGS_BUTTON, option: "All Settings", slot: -1, opId: 1 });
  assert.equal(f.player.getInterfaceId(), ALL_SETTINGS, "All Settings opened");
  ticks();
  assert.equal(f.player.getMovementQueue().isMovings(), true, "the walk goes on");
}

// Live opens All Settings as an overlay: rsprox 339, 572 and 3389 among others (IF_OPENSUB type 1).
test("All Settings opened on the way does not drop an NPC's option", async (t) => {
  const banker = npcAt(t, BANKER());
  const customer = actor(t, 3306, 3461);
  ticks();
  await settingsOpenOnTheWay(customer, npcOption(customer, banker, "bank"));
  ticks(8);
  assert.equal(customer.player.getInterfaceId(), BANK_SCREEN);
});

test("All Settings opened on the way does not drop an item or a spell on an object", async (t) => {
  const pilgrim = actor(t, 3311, 3469, [[core.ItemIdentifiers.EARTH_TALISMAN, 1]]);
  ticks();
  await settingsOpenOnTheWay(pilgrim, itemOn(pilgrim, EARTH_RUINS, core.ItemIdentifiers.EARTH_TALISMAN));
  ticks(16);
  assert.deepEqual(at(pilgrim), EARTH_ALTAR);

  const caster = actor(t, 3086, 9939, orbKit());
  ticks();
  await settingsOpenOnTheWay(caster, chargeEarthOrb());
  ticks(12);
  assert.equal(held(caster, core.ItemIdentifiers.EARTH_ORB), 1);
});

test("All Settings opened on the way does not drop an item on an NPC", async (t) => {
  const { SHEARS, WOOL } = core.ItemIdentifiers;
  const shearer = actor(t, 3306, 3461, [[SHEARS, 1]]);
  ticks();
  await settingsOpenOnTheWay(shearer, itemOnNpc(shearer, npcAt(t, SHEEP()), SHEARS));
  ticks(14);
  assert.equal(held(shearer, WOOL), 1);
});

// Clicks on ground items and players: an open lane east of Varrock. A walker starts at
// its west end and Bob, who trades, beside them; the click's target is at `x` further east.
const LANE_Y = 3463;
const LANE_START = 3300;
const NEAR = 3308;
const FAR = 3316; // further than Telekinetic Grab reaches from the start

const inLane = (t, x, items, hitpoints) => actor(t, x, LANE_Y, items, hitpoints);

/** `amount` of an item on the lane at `x`, the player's own. */
function onGround(t, { player }, itemId, x, amount = 1) {
  const item = core.ItemOnGroundManager.registerLocation(player, new core.Item(itemId, amount), new core.Location(x, LANE_Y, 0));
  t.after(() => { if (core.World.getItems().includes(item)) core.ItemOnGroundManager.deregister(item); });
  return item;
}

const groundOption = (itemId, option) => ({ type: "ground_item_action", itemId, x: NEAR, y: LANE_Y, option });

function itemOnPlayer({ player }, target, itemId) {
  const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  return { type: "item_on_player", targetIndex: target.player.getIndex(), itemId, slot, widgetId: core.Inventory.INTERFACE_ID };
}

function telegrab(itemId) {
  const spell = core.CacheDefinitions.getSpellByName("Telekinetic Grab");
  return { type: "spell_on_ground", spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId, groundItemId: itemId, x: FAR, y: LANE_Y };
}

const grabKit = () => [[core.ItemIdentifiers.LAW_RUNE, 1], [core.ItemIdentifiers.AIR_RUNE, 1]];

test("Take picks an item up after a walk, unless a trade opened on the way", async (t) => {
  const { COINS } = core.ItemIdentifiers;
  const looter = inLane(t, LANE_START);
  onGround(t, looter, COINS, NEAR, 50);
  ticks();
  await send(looter, groundOption(COINS, "Take"));
  ticks(12);
  assert.equal(held(looter, COINS), 50);

  const alice = inLane(t, LANE_START);
  const bob = inLane(t, LANE_START + 1);
  onGround(t, alice, COINS, NEAR, 50);
  ticks();
  await tradeOpensOnTheWay(alice, bob, groundOption(COINS, "Take"));
  ticks(12);
  assert.equal(held(alice, COINS), 0, "nothing was picked up behind the trade screen");
  assertStillTrading(alice, bob);
});

test("a player killed as they reach an item does not pick it up", async (t) => {
  const { COINS } = core.ItemIdentifiers;
  const alice = inLane(t, NEAR - 3, [], 10);
  onGround(t, alice, COINS, NEAR, 50);
  ticks();
  lethalHit(t, alice, 4);
  await send(alice, groundOption(COINS, "Take"));
  ticks(4);
  assert.equal(alice.player.getHitpoints(), 0);
  assert.deepEqual(at(alice), [NEAR, LANE_Y], "the player reached the item");
  assert.equal(held(alice, COINS), 0);
});

test("logs on the ground are lit after a walk, unless a trade opened on the way", async (t) => {
  const { LOGS, TINDERBOX } = core.ItemIdentifiers;
  const lighting = core.CacheDefinitions.getSeqId("human_createfire");
  /** The number of lighting animations the player starts from now on. */
  const lights = ({ player }) => {
    let count = 0;
    const perform = player.performAnimation.bind(player);
    t.mock.method(player, "performAnimation", (animation) => { if (animation?.getId?.() === lighting) count++; return perform(animation); });
    return () => count;
  };
  const clicks = {
    "a log's own Light": () => groundOption(LOGS, "Light"),
    "a tinderbox on a log": () => ({
      type: "item_on_ground", itemId: TINDERBOX, slot: 0, widgetId: core.Inventory.INTERFACE_ID, groundItemId: LOGS, x: NEAR, y: LANE_Y,
    }),
  };
  for (const [name, click] of Object.entries(clicks)) {
    const camper = inLane(t, LANE_START, [[TINDERBOX, 1]]);
    onGround(t, camper, LOGS, NEAR);
    const lit = lights(camper);
    ticks();
    await send(camper, click());
    ticks(9);
    assert.ok(lit() > 0, name);

    const alice = inLane(t, LANE_START, [[TINDERBOX, 1]]);
    const bob = inLane(t, LANE_START + 1);
    onGround(t, alice, LOGS, NEAR);
    const litInTrade = lights(alice);
    ticks();
    await tradeOpensOnTheWay(alice, bob, click());
    ticks(12);
    assert.equal(litInTrade(), 0, `${name}, behind the trade screen`);
    assertStillTrading(alice, bob);
  }
});

test("Telekinetic Grab cast from out of range resolves after the walk, unless a trade opened on the way", async (t) => {
  const { COINS, LAW_RUNE } = core.ItemIdentifiers;
  const caster = inLane(t, LANE_START, grabKit());
  onGround(t, caster, COINS, FAR, 50);
  ticks();
  await send(caster, telegrab(COINS));
  ticks(18);
  assert.equal(held(caster, COINS), 50);
  assert.equal(held(caster, LAW_RUNE), 0);

  const alice = inLane(t, LANE_START, grabKit());
  const bob = inLane(t, LANE_START + 1);
  onGround(t, alice, COINS, FAR, 50);
  ticks();
  await tradeOpensOnTheWay(alice, bob, telegrab(COINS));
  ticks(18);
  assert.equal(held(alice, LAW_RUNE), 1, "no rune was spent behind the trade screen");
  assert.equal(held(alice, COINS), 0);
  assertStillTrading(alice, bob);
});

test("an item used on a player after a walk works, unless a trade or a death stopped it on the way", async (t) => {
  const { CHRISTMAS_CRACKER } = core.ItemIdentifiers;
  const wishing = ({ player }) => player.getCreationMenu() != null;
  const friend = inLane(t, NEAR);
  const puller = inLane(t, LANE_START, [[CHRISTMAS_CRACKER, 1]]);
  ticks();
  await send(puller, itemOnPlayer(puller, friend, CHRISTMAS_CRACKER));
  ticks(10);
  assert.equal(wishing(puller), true, "the wish menu opened");

  const alice = inLane(t, LANE_START, [[CHRISTMAS_CRACKER, 1]]);
  const bob = inLane(t, LANE_START + 1);
  ticks();
  await tradeOpensOnTheWay(alice, bob, itemOnPlayer(alice, friend, CHRISTMAS_CRACKER));
  ticks(10);
  assert.equal(wishing(alice), false, "no menu opened over the trade");
  assertStillTrading(alice, bob);

  const carol = inLane(t, NEAR - 3, [[CHRISTMAS_CRACKER, 1]], 10);
  ticks();
  lethalHit(t, carol, 2);
  await send(carol, itemOnPlayer(carol, friend, CHRISTMAS_CRACKER));
  ticks(2);
  assert.equal(carol.player.getHitpoints(), 0);
  assert.deepEqual(at(carol), [NEAR - 1, LANE_Y], "the player reached the other");
  assert.equal(wishing(carol), false);
});

test("an item used on a player stops when the item has left its slot on the way", async (t) => {
  // The trade screens' buttons wait on both clocks, so each tick moves them on by its 600 ms.
  let elapsed = 0;
  const [now, performanceNow] = [Date.now.bind(Date), performance.now.bind(performance)];
  t.mock.method(Date, "now", () => now() + elapsed);
  t.mock.method(performance, "now", () => performanceNow() + elapsed);
  const pass = (n) => { for (let i = 0; i < n; i++) { elapsed += 600; ticks(); } };
  const { CHRISTMAS_CRACKER: CRACKER } = core.ItemIdentifiers;
  const trade = (action) => ({ type: "trade_action", action, itemId: CRACKER, slot: 0, quantity: 1 });

  // A 23-tile route round the buildings west of Varrock square: accepting pauses a player for a
  // second, which would end a walk along a straight lane.
  core.RegionManager.loadMapFiles(3225, 3441);
  const friend = actor(t, 3230, 3440);
  const alice = actor(t, 3225, 3441, [[CRACKER, 1], [CRACKER, 1]]);
  const bob = actor(t, 3226, 3441);
  pass(1);
  await send(alice, { type: "player_option", index: bob.player.getIndex(), option: 2 });
  pass(1);
  await send(alice, itemOnPlayer(alice, friend, CRACKER));
  await send(bob, { type: "player_option", index: alice.player.getIndex(), option: 2 });
  pass(1);
  assert.equal(alice.player.getTrading().getState(), TRADE_OPEN, "the trade opened");
  await send(alice, trade("offer"));
  pass(7);
  for (const action of ["accept", "confirm_accept"]) {
    await send(alice, trade(action));
    pass(action === "accept" ? 0 : 2);
    await send(bob, trade(action));
    if (action === "accept") pass(2);
  }
  assert.equal(held(bob, CRACKER), 1, "the trade went through");
  assert.equal(alice.player.busy(), false);
  assert.ok(alice.player.getLocation().getDistance(friend.player.getLocation()) > 1, "Alice has not arrived yet");
  pass(20);
  assert.equal(alice.player.getLocation().getDistance(friend.player.getLocation()), 1, "Alice reached the other player");
  assert.equal(alice.player.getCreationMenu() != null, false, "the use stopped");
  assert.equal(held(alice, CRACKER), 1, "the cracker in the other slot stays");
});

test("a player's option after a walk runs, unless a trade opened on the way", async (t) => {
  const REPORT = 8;
  const ran = [];
  const emit = PM.emitPlayerOption;
  t.mock.method(PM, "emitPlayerOption", (event) => { ran.push(event.player); return emit.call(PM, event); });
  const other = inLane(t, NEAR);
  const report = { type: "player_option", index: other.player.getIndex(), option: REPORT };
  const reporter = inLane(t, LANE_START);
  ticks();
  await send(reporter, report);
  ticks(10);
  assert.equal(ran.includes(reporter.player), true);

  const alice = inLane(t, LANE_START);
  const bob = inLane(t, LANE_START + 1);
  ticks();
  await tradeOpensOnTheWay(alice, bob, report);
  ticks(10);
  assert.equal(ran.includes(alice.player), false);
  assertStillTrading(alice, bob);
});

test("All Settings or a conversation opened on the way does not drop a Take", async (t) => {
  const { COINS } = core.ItemIdentifiers;
  const looter = inLane(t, LANE_START);
  onGround(t, looter, COINS, NEAR, 50);
  ticks();
  await settingsOpenOnTheWay(looter, groundOption(COINS, "Take"));
  ticks(10);
  assert.equal(held(looter, COINS), 50);

  const talker = inLane(t, LANE_START);
  onGround(t, talker, COINS, NEAR, 50);
  ticks();
  await send(talker, groundOption(COINS, "Take"));
  ticks(2);
  talker.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "Hello.")));
  assert.equal(talking(talker), true);
  ticks(10);
  assert.equal(held(talker, COINS), 50);
});
