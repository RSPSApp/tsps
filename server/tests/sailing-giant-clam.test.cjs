// Run after `yarn build`: node --test tests/sailing-giant-clam.test.cjs
// The giant clam (Wiki: Giant clam and its transcript, Ocean encounters; rsprox recordings rev 235): placing an item, the
// pearl an hour later and how long it stays, against the recorded ticks.
const assert = require("node:assert/strict");
const path = require("node:path");
const { beforeEach, afterEach, test } = require("node:test");

const { createHarness, seeded } = require("./helpers/sailing-encounter-harness.cjs");
const clam = require("../plugins/skills/sailing/GiantClam.Sailing");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { Item } = require("../dist/game/model/Item");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");

const HOUR = 60 * 60 * 1000;
const CANNONBALL = 31912; // adamant, value 180
const EMPTY = "The clam is empty. For some reason, you consider placing something inside.";
const SHUT = "The clam is shut and won't budge. You don't think you'll be seeing your item again.";
const PLACED = "You place your item in the clam and it quickly snaps shut.";
const OFFERS = "The clam seems to be offering you a pearl. You take it.";
const SPITS = "The clam spits the pearl back at you, refusing to take it.";

let h;
let real;
let clock;
beforeEach(() => {
  clam.clams.clear();
  h = createHarness();
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  real = { random: Math.random, now: Date.now };
  Math.random = seeded(5);
  clock = 1_000_000;
  Date.now = () => clock;
  h.level = 98;
});
afterEach(() => {
  Math.random = real.random;
  Date.now = real.now;
  h.dispose();
});

const meet = (ahead = 2, player = h.player) => clam.spawn(player, h.ahead(ahead));
const inspect = (npc, player = h.player) => h.handlers.any.Inspect({ player, npc, handled: false });
const take = (npc, player = h.player) => h.handlers.any["Take-from"]({ player, npc, handled: false });
const use = (npc, slot = 0, player = h.player) => h.handlers.item({
  player, target: npc, item: player.bag[slot], itemId: player.bag[slot].getId(), slot, handled: false });
/** Stands where the clam is reached from, so that clicks are answered at once. */
function atTheRail(npc, player = h.player) {
  h.tick(() => inspect(npc, player));
  while (!player.line()) h.tick();
  player.continue();
  h.log.length = 0;
}
function choose(player, option) {
  player.getDialogueManager().getCurrent().execute(option);
}
/** Puts what is in `slot` into the clam: the ticks it takes. */
function feed(npc, slot = 0) {
  h.tick(() => use(npc, slot));
  while (!h.player.line()) h.tick();
  h.player.continue();
  h.tick(() => choose(h.player, 1));
  h.tick();
  h.tick();
  h.player.continue();
}
const attribute = (player = h.player) => player.attributes[clam.ATTRIBUTE];

test("an item goes in on the recorded ticks (rsprox 235/944 t1029-1040)", () => {
  const npc = meet();
  assert.deepEqual(h.log, [[0, "sound", 10969], [0, "npc", 13180]]);
  atTheRail(npc);
  h.player.bag[3] = new Item(CANNONBALL, 401);
  use(npc, 3);
  assert.equal(h.player.line(), "Item: <col=7f0000>Adamant cannonball</col><br>Do you really want to put it in the clam?<br>"
    + "You don't think you'll be able to get it back.");
  h.player.continue();
  const menu = h.player.getDialogueManager().getCurrent();
  assert.equal(menu.getTitle(), "Adamant cannonball: Put it in the clam?");
  assert.deepEqual(menu.getOptions(), ["Yes, put it in the clam.", "No, keep it."]);
  h.log.length = 0;
  const chosen = h.now;
  h.tick(() => choose(h.player, 1));
  assert.equal(h.player.line(), undefined);
  assert.equal(h.player.bag[3].getAmount(), 401);
  h.tick();
  assert.equal(h.player.bag[3].getAmount(), 400);
  h.tick();
  assert.equal(h.player.line(), PLACED);
  assert.deepEqual(h.log, [[chosen, "closes the box", 0], [chosen, "player", 827],
    [chosen + 1, "takes", 3], [chosen + 1, "varbit", [18556, 180]], [chosen + 1, "sound", 2581], [chosen + 1, "npc", 13183],
    [chosen + 1, "sound", 374], [chosen + 2, "varbit", [18556, 180]], [chosen + 2, "varbit", [18555, 1]]]);
  h.player.continue();
  inspect(npc);
  assert.equal(h.player.line(), SHUT);
  h.player.continue();
  use(npc, 3);
  assert.equal(h.player.line(), SHUT, "it holds one item");
});

test("an hour later the next clam holds the pearl, until it is taken (235/948 t8582, 235/1029 t25042-25043)", () => {
  const npc = meet();
  atTheRail(npc);
  h.player.bag[0] = new Item(CANNONBALL, 1);
  feed(npc);
  assert.equal(h.player.bag[0], undefined);
  clock += HOUR - 1;
  inspect(meet());
  assert.equal(h.player.line(), SHUT);
  h.player.continue();
  clock += 1;
  inspect(npc);
  assert.equal(h.player.line(), SHUT, "not in a clam that was there already");
  h.player.continue();
  h.log.length = 0;
  const next = meet();
  assert.deepEqual(h.at("varbit").map(([, value]) => value), [[18556, 180], [18555, 2]]);
  meet(); // missed: it keeps the pearl
  h.slots = 0;
  take(next);
  assert.deepEqual(h.player.messages, ["You don't have enough inventory space."]);
  assert.deepEqual(h.player.items, []);
  h.slots = 1;
  h.log.length = 0;
  h.events.length = 0;
  take(next);
  assert.deepEqual(h.player.items, [[I.TINY_PEARL, 1]]);
  assert.deepEqual(h.log.map(([, what, value]) => [what, value]),
    [["varbit", [18556, 0]], ["varbit", [18555, 0]], ["item", I.TINY_PEARL], ["experience", 1470]]);
  assert.deepEqual(h.events.find(([, name]) => name === "collection-log:obtain")[2], { player: h.player, itemId: I.TINY_PEARL, amount: 1 });
  assert.equal(h.player.line(), OFFERS);
  h.player.continue();
  inspect(next);
  assert.equal(h.player.line(), EMPTY);
  h.player.continue();
  h.player.bag[0] = new Item(CANNONBALL, 1);
  feed(next);
  assert.equal(attribute().value, 180, "it takes another at once");
});

test("a damaged save still gives a pearl, by the value if that is left, and frees the clam", () => {
  clock = 10 * HOUR;
  const VALUE = Math.ceil((100_000 * 5) / 3);
  const cases = [
    [{ placedAt: 0, ripe: true }, I.TINY_PEARL],
    [{ value: "180", placedAt: 0, ripe: true }, I.TINY_PEARL],
    [{ value: -5, placedAt: 0, ripe: false }, I.TINY_PEARL],
    [{}, I.TINY_PEARL],
    [true, I.TINY_PEARL],
    [[], I.TINY_PEARL],
    [{ value: VALUE }, I.GLISTENING_PEARL],
    [{ value: VALUE, ripe: true }, I.GLISTENING_PEARL],
    [{ value: VALUE, placedAt: 1e18, ripe: false }, I.GLISTENING_PEARL],
  ];
  const first = meet();
  atTheRail(first);
  for (const [saved, pearl] of cases) {
    const what = JSON.stringify(saved);
    h.player.items.length = 0;
    h.player.attributes[clam.ATTRIBUTE] = saved;
    h.handlers.login({ player: h.player });
    const npc = meet();
    take(npc);
    assert.deepEqual(h.player.items, [[pearl, 1]], what);
    h.player.continue();
    inspect(npc);
    assert.equal(h.player.line(), EMPTY, what);
    h.player.continue();
  }
});

test("a sound save is left as it is, a clock set back a little included", () => {
  for (const placedAt of [0, clock - HOUR + 1, clock + 1000]) {
    const saved = { value: 180, placedAt, ripe: placedAt === 0 };
    h.player.attributes[clam.ATTRIBUTE] = saved;
    meet();
    assert.equal(attribute() === saved, true, `${placedAt}`);
    assert.deepEqual(saved, { value: 180, placedAt, ripe: placedAt === 0 });
  }
});

test("a player who is put ashore or dies before the clam shuts keeps the item", () => {
  for (const leave of [() => { h.player.aboard = false; }, () => { h.player.hitpoints = 0; }]) {
    for (const reached of [false, true]) {
      const npc = meet();
      atTheRail(npc);
      h.player.bag[0] = new Item(CANNONBALL, 1);
      use(npc);
      h.player.continue();
      if (reached) h.tick(() => choose(h.player, 1));
      leave();
      if (!reached) h.tick(() => choose(h.player, 1));
      h.tick();
      h.tick();
      assert.equal(h.player.bag[0]?.getAmount(), 1);
      assert.equal(attribute(), undefined);
      assert.equal(h.at("player").length, reached ? 1 : 0);
      assert.equal(clam.clams.get(npc).placing.size, 0);
      Object.assign(h.player, { aboard: true, hitpoints: 99 });
    }
  }
});

test("the pearl by the item's high alchemy value (Wiki)", () => {
  const cases = [[199, I.TINY_PEARL], [200, I.SMALL_PEARL], [999, I.SMALL_PEARL], [1000, I.SHINY_PEARL], [2000, I.BRIGHT_PEARL],
    [4999, I.BRIGHT_PEARL], [5000, I.BIG_PEARL], [10000, I.HUGE_PEARL], [20000, I.ENORMOUS_PEARL], [50000, I.SHIMMERING_PEARL],
    [100000, I.GLISTENING_PEARL], [200000, I.BRILLIANT_PEARL], [499999, I.BRILLIANT_PEARL], [500000, I.RADIANT_PEARL]];
  const npc = meet();
  atTheRail(npc);
  for (const [highAlchemy, pearl] of cases) {
    h.player.items.length = 0;
    h.player.attributes[clam.ATTRIBUTE] = { value: Math.ceil((highAlchemy * 5) / 3), placedAt: 0, ripe: true };
    take(npc);
    assert.deepEqual(h.player.items, [[pearl, 1]], `${highAlchemy}`);
    h.player.continue();
  }
});

test("noted items go in; pearls, untradeable items and those alchemy won't take do not", () => {
  const npc = meet();
  atTheRail(npc);
  const whip = ItemDefinition.forId(I.ABYSSAL_WHIP);
  const note = whip.getNoteId();
  const { bag } = h.player;
  bag[0] = new Item(ItemDefinition.forId(I.TINY_PEARL).getNoteId(), 1);
  bag[1] = new Item(I.RADIANT_PEARL, 1);
  for (const slot of [0, 1]) {
    use(npc, slot);
    assert.equal(h.player.line(), SPITS);
    h.player.continue();
  }
  bag[2] = new Item(I.FIRE_CAPE, 1);
  bag[3] = new Item(I.COINS, 100);
  bag[5] = new Item(I.BARROWS_GLOVES, 1);
  assert.equal(ItemDefinition.forId(I.BARROWS_GLOVES).isAlchable(), true, "untradeable only");
  for (const slot of [2, 3, 5]) use(npc, slot);
  assert.deepEqual(h.player.messages, Array(3).fill("The clam won't take that."));
  assert.equal(h.player.line(), undefined);
  bag[4] = new Item(note, 5);
  feed(npc, 4);
  assert.equal(bag[4].getAmount(), 4);
  assert.equal(attribute().value, whip.getValue());
});

test("No keeps the item; so does losing it on the way, or a second go meanwhile", () => {
  const npc = meet();
  atTheRail(npc);
  const { bag } = h.player;
  bag[0] = new Item(CANNONBALL, 5);
  use(npc);
  h.player.continue();
  choose(h.player, 2);
  h.tick();
  h.tick();
  assert.equal(bag[0].getAmount(), 5);
  assert.equal(h.player.line(), undefined);
  use(npc);
  h.player.continue();
  h.tick(() => choose(h.player, 1));
  bag[0] = undefined; // dropped
  h.tick();
  h.tick();
  assert.equal(attribute(), undefined);
  bag[0] = new Item(CANNONBALL, 5);
  use(npc);
  h.player.continue();
  h.tick(() => {
    choose(h.player, 1);
    use(npc);
  });
  assert.equal(h.player.line(), undefined, "one at a time");
  h.tick();
  h.tick();
  assert.equal(bag[0].getAmount(), 4);
});

test("a player who logs out as it shuts finds it shut on their return", () => {
  const npc = meet();
  atTheRail(npc);
  h.player.bag[0] = new Item(CANNONBALL, 1);
  use(npc);
  h.player.continue();
  h.tick(() => choose(h.player, 1));
  h.tick();
  h.player.registered = false;
  h.tick();
  assert.equal(h.player.line(), undefined);
  h.log.length = 0;
  h.handlers.login({ player: h.player });
  assert.deepEqual(h.at("varbit").map(([, value]) => value), [[18556, 180], [18555, 1]]);
  h.log.length = 0;
  h.handlers.login({ player: h.sailor() });
  assert.deepEqual(h.log, []);
});

test("it is gone 100 ticks after the last interaction (235/1006 t2220-2320, 235/940 t5754-5854)", () => {
  const alone = meet(6);
  for (let i = 0; i < 99; i++) h.tick();
  assert.equal(alone.gone, undefined);
  h.tick();
  assert.equal(alone.gone, 99);
  const npc = meet();
  atTheRail(npc);
  for (let i = 0; i < 60; i++) h.tick();
  const last = h.now;
  h.tick(() => inspect(npc));
  while (npc.gone === undefined) h.tick();
  assert.equal(npc.gone, last + 100);
  assert.equal(clam.clams.size, 0);
});

test("everyone aboard has a clam of their own", () => {
  const friend = h.sailor(4, 2);
  friend.getIndex = () => 9;
  const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
  BoatManager.getDeck(h.boat).getPlayers = () => [h.player, friend];
  friend.attributes[clam.ATTRIBUTE] = { value: 200_000, placedAt: 0, ripe: false };
  h.level = 5; // too low to meet it themselves
  clock = HOUR;
  const npc = meet();
  inspect(npc);
  take(npc, friend);
  assert.deepEqual(friend.items, [[I.GLISTENING_PEARL, 1]]);
  h.tick();
  h.tick();
  assert.equal(attribute(), undefined);
});

test("from Sailing 40, within 8 tiles of the deck, and not in a Barracuda Trial", () => {
  const npc = meet(5);
  const route = { npc, range: 1 };
  h.handlers.route(route);
  assert.equal(route.range, 8);
  const other = { getId: () => clam.GIANT_CLAM };
  assert.equal(inspect(other), false, "one that isn't an encounter keeps the general handler");
  const share = 0.93; // the list's 90.2% to 96.2%
  const met = (level) => {
    clam.clams.clear();
    h.level = level;
    h.sail(share);
    return clam.clams.size;
  };
  assert.equal(met(39), 0);
  assert.equal(met(40), 1);
  assert.equal([...clam.clams.keys()][0].getId(), 15123);
  h.inTrial(true);
  assert.equal(met(40), 0);
});

test("with every plugin loaded, a real player's item, options and pearl on the real NPC", async (t) => {
  const { PluginManager: PM } = require("../dist/plugins/PluginManager");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
  const { TaskManager } = require("../dist/game/task/TaskManager");
  const { Location } = require("../dist/game/model/Location");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  t.after(() => PM.emitServerShutdown({}));
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(h.player.getIndex());
  p.setUsername("giantclam");
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.needsPlacement = false;
  const { x, y, z } = h.ahead(2);
  const npc = new NPC(clam.GIANT_CLAM, new Location(x, y, z));
  npc.setRegistered(true);
  p.setLocation(new Location(h.boat.deckBaseX + 4, h.boat.deckBaseY + 2, 1));
  p.setArea(BoatManager.getDeck(h.boat));
  clam.clams.set(npc, { left: 100, placing: new Set() });
  const form = () => npc.getCurrentDefinition(p).getId();
  const until = (done) => { for (let i = 0; i < 5 && !done(); i++) TaskManager.process(); };
  const dialogue = () => p.getDialogueManager().getCurrent();
  const option = () => {
    const event = { player: p, npc, npcId: npc.getContentId(p), clickType: 1, handled: false };
    PM.emitNpcInteraction(event);
    assert.equal(event.handled, true);
    until(() => p.getDialogueManager().isActive());
  };
  assert.equal(form(), 15120);
  option();
  assert.equal(dialogue()?.getText?.(), EMPTY);
  p.getDialogueManager().reset();
  p.getInventory().forceAdd(p, new Item(CANNONBALL, 3));
  const event = { player: p, target: npc, npcId: npc.getContentId(p), definition: npc.getCurrentDefinition(p),
    item: p.getInventory().getItems()[0], itemId: CANNONBALL, slot: 0, handled: false };
  PM.emitItemOnNpc(event);
  assert.equal(event.handled, true);
  until(() => p.getDialogueManager().isActive());
  p.getDialogueManager().advance();
  dialogue().execute(1);
  until(() => form() === 15121);
  assert.equal(p.getInventory().getAmount(CANNONBALL), 2);
  assert.equal(dialogue()?.getText?.(), PLACED);
  p.getDialogueManager().reset();
  option();
  assert.equal(dialogue()?.getText?.(), SHUT);
  p.getDialogueManager().reset();
  clock += HOUR;
  assert.ok(clam.spawn(p, { x, y, z }));
  assert.equal(form(), 15122);
  option();
  assert.equal(p.getInventory().getAmount(I.TINY_PEARL), 1);
  assert.equal(form(), 15120);
  // A save that lost the item's value.
  p.getDialogueManager().reset();
  p.setAttribute(clam.ATTRIBUTE, { placedAt: clock, ripe: true });
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  assert.equal(form(), 15122);
  option();
  assert.equal(dialogue()?.getText?.(), OFFERS);
  assert.equal(p.getInventory().getAmount(I.TINY_PEARL), 2);
  assert.equal(form(), 15120);
});
