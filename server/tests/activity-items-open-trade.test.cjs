// Run after `yarn build`: node --test tests/activity-items-open-trade.test.cjs
//
// An activity takes its own items back as the player leaves. A trade open then is declined: what the player offered of
// the activity's goes with the rest, and the player's own offer and the partner's come back to them, once each. Real
// plugins, cache, players, trades and the activities' own exits.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const OWN = 1319; // Rune 2h sword
const PARTNERS = 4151; // Abyssal whip
const OUTSIDE = [3165, 3487, 0];

before(() => h.setup([[3165, 3487], [3362, 9640], [2381, 9489], [2421, 9524], [2426, 3076], [2440, 3090], [3141, 3635]]));
after(() => h.teardown());

const loc = (tile) => new h.core.Location(...tile);
const amount = (f, id) => f.player.getInventory().getAmount(id);
const ground = (f, id) => h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((g) => g.getItem().getId() === id);
const lying = (f, id) => ground(f, id).reduce((n, g) => n + g.getItem().getAmount(), 0);
/** In the pack, on the ground, or in the chest a failed raid at the Tombs sends lost things to. */
const all = (f, id) => amount(f, id) + lying(f, id) + (require("../plugins/minigames/toa/Retrieval.TombsOfAmascut").held(f.player)?.items ?? [])
  .filter((item) => item?.id === id).reduce((n, item) => n + item.amount, 0);
const actor = (t, at) => h.actor(t, { at, done: [] });

/** `a` offers `items` (one each) and `b` theirs; both have accepted the first screen when `screen` is 2. */
function trade(a, b, items, screen) {
  const trading = [a, b].map((f) => f.player.getTrading());
  for (const own of trading) {
    own.acceptDelayRemaining = () => 0;
    own.button_delay.finished = own.request_delay.finished = () => true;
  }
  trading[0].requestTrade(b.player);
  trading[1].requestTrade(a.player);
  for (const [f, ids] of [[a, items], [b, [PARTNERS]]]) {
    const inventory = f.player.getInventory();
    for (const id of ids) {
      inventory.adds(id, 1);
      f.player.getTrading().handleItem(id, 1, inventory.getSlotForItemId(id), inventory, f.player.getTrading().getContainer());
    }
    assert.equal(f.player.getTrading().getContainer().getValidItems().length, ids.length, "on offer");
  }
  if (screen === 2) for (const own of trading) own.acceptTrade();
  assert.equal(a.player.getInterfaceId(), screen === 2 ? 334 : 335);
}

/** The activity's items are gone and everyone's own is back with them, whatever closes afterwards. */
function settled(a, b, items) {
  for (const f of [a, b]) f.player.getPacketSender().sendInterfaceRemoval();
  for (const id of items) assert.equal(amount(a, id) + amount(b, id), 0, `${id} stays behind`);
  assert.equal(all(a, OWN), 1, "the player's own offer");
  assert.equal(all(b, PARTNERS), 1, "the partner's offer");
  assert.equal(amount(b, OWN) + amount(a, PARTNERS), 0, "nothing changed hands");
  for (const f of [a, b]) assert.equal(f.player.getTrading().getContainer().getValidItems().length, 0);
}

const together = (a, b) => { b.player.moveTo(a.player.getLocation().clone()); h.ticks(a, 1); };

const ACTIVITIES = {
  "Castle Wars, the game ends"(t) {
    const [a, b, other] = [[2381, 9489, 0], [2381, 9489, 0], [2421, 9524, 0]].map((at) => actor(t, at));
    for (const f of [a, b, other]) h.tick(f);
    for (let i = 0; i < 400 && a.player.getLocation().getY() > 9000; i++) for (const f of [a, b, other]) h.tick(f);
    for (const f of [a, b, other]) h.tick(f);
    together(a, b);
    return { a, b, items: [4049, 4053], everyone: true, end() { other.player.moveTo(loc(OUTSIDE)); h.ticks(other, 3); h.ticks(a, 200); } };
  },
  "Castle Wars, leaving"(t) {
    const g = this["Castle Wars, the game ends"](t);
    return { ...g, everyone: false, end() { g.a.player.moveTo(loc(OUTSIDE)); h.ticks(g.a, 3); } };
  },
  "Soul Wars, the game ends"(t) {
    const { items, lobby } = require("../plugins/minigames/soulwars/Common.SoulWars").data;
    const { Game } = require("../plugins/minigames/soulwars/Match.SoulWars");
    const [a, b] = [0, 1].map(() => actor(t, lobby.afterGame));
    const game = new Game([a.player, b.player]);
    game.start();
    t.after(() => game.finish(null));
    h.ticks(a, 2);
    together(a, b);
    return { a, b, items: [items.bones, items.fragment], everyone: true, end: () => game.finish(null) };
  },
  "Trouble Brewing, the game ends"(t) {
    const [a, b] = [3812, 3813].map((x) => actor(t, [x, 3020, 0]));
    for (const f of [a, b]) h.tick(f);
    const game = require("../plugins/minigames/troublebrewing/Game.TroubleBrewing").startNew({ red: [], blue: [a.player, b.player] });
    h.ticks(a, 2);
    together(a, b);
    return { a, b, items: [8938, 8972], everyone: true, end() { game.finish(); h.ticks(a, 2); } };
  },
  "Creature Graveyard, leaving"(t) {
    const [a, b] = [0, 1].map(() => actor(t, [3363, 9638, 1]));
    for (const f of [a, b]) h.tick(f);
    return { a, b, items: [1963], end() { a.player.moveTo(loc(OUTSIDE)); h.ticks(a, 3); } };
  },
  "Chambers of Xeric, the raid is destroyed"(t) {
    const g = this["Chambers of Xeric, leaving"](t);
    return { ...g, everyone: true, end() { g.raid.destroy("empty"); h.ticks(g.a, 5); h.ticks(g.b, 1); } };
  },
  "Chambers of Xeric, leaving"(t) {
    const { Raid } = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
    const { Party } = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
    const [a, b] = [0, 1].map(() => actor(t, [1246, 3558, 0]));
    const players = [a.player, b.player];
    const party = Object.assign(new Party(a.player, { key: "x", name: "x", ranks: null, members: players }), {
      isLeader: () => true, members: () => players, channel: () => null,
    });
    const raid = party.raid = new Raid(party);
    for (const player of players) raid.enter(player);
    h.ticks(a, 10);
    together(a, b);
    return { a, b, raid, items: [20996, 20984], end() { raid.leave(a.player); h.ticks(a, 5); } };
  },
  "Tombs of Amascut, a failed raid"(t) {
    const g = this["Tombs of Amascut, leaving"](t);
    return { ...g, everyone: true, end() { g.raid.fail(); h.ticks(g.a, 8); } };
  },
  "Tombs of Amascut, leaving"(t) {
    const Raid = require("../plugins/minigames/toa/RaidState.TombsOfAmascut");
    const Parties = require("../plugins/minigames/toa/Parties.TombsOfAmascut");
    const [a, b] = [0, 1].map(() => actor(t, [3359, 9113, 0]));
    const party = Parties.createParty(a.player);
    party.players.push(b.player);
    const raid = Raid.begin(a.player);
    for (const f of [a, b]) raid.enterRoom(f.player, "MAIN_HALL");
    t.after(() => raid.dispose());
    h.ticks(a, 8);
    assert.ok(a.player.getPrivateArea(), "inside the tombs");
    together(a, b);
    return { a, b, raid, items: [27315, 27323], end() { raid.leave(a.player); h.ticks(a, 8); } };
  },
  "Last Man Standing, the player's own things come back"(t) {
    const Stash = require("../plugins/minigames/lms/Stash.LastManStanding");
    const [a, b] = [0, 1].map(() => actor(t, OUTSIDE));
    Stash.save(a.player);
    return { a, b, items: [385], own: 0, end() { Stash.restore(a.player); } };
  },
};

for (const [name, enter] of Object.entries(ACTIVITIES)) {
  for (const screen of [1, 2]) {
    test(`${name}, trade screen ${screen}`, (t) => {
      const { a, b, items, own = 1, end } = enter.call(ACTIVITIES, t);
      for (const f of [a, b]) f.player.getInventory().resetItems();
      trade(a, b, own ? [...items, OWN] : items, screen);
      end();
      if (!own) a.player.getInventory().adds(OWN, 1);
      settled(a, b, items);
    });
  }
}

// ---- Both packs filled since the offers were made, as worn things taken off do.
const JUNK = [1267, 1269, 1271, 1273, 1275, 1205, 1277, 1279, 1281, 1283, 1285, 1287, 1289, 1291, 1293, 1295, 1297, 1299, 1301, 1303, 1305, 1307, 1309, 1311, 1313, 1315, 1317, 1333];

function fill(f, next) {
  const inventory = f.player.getInventory();
  for (let k = 0; inventory.getFreeSlots() > 0; k++) inventory.adds(next(k), 1);
}

for (const [name, enter] of Object.entries(ACTIVITIES).filter(([name]) => !name.startsWith("Last Man"))) {
  test(`${name}, packs full of the activity's items: both offers come back into the room they leave`, (t) => {
    const { a, b, items, everyone, end } = enter.call(ACTIVITIES, t);
    for (const f of [a, b]) f.player.getInventory().resetItems();
    trade(a, b, [...items, OWN], 2);
    fill(a, () => items[0]);
    if (everyone) fill(b, () => items[0]);
    end();
    settled(a, b, items);
    if (name.includes("failed raid")) return; // Their own things are in the retrieval chest or kept.
    assert.equal(amount(a, OWN), 1);
    assert.equal(amount(b, PARTNERS), 1);
  });

  test(`${name}, a pack full of the player's own: what does not fit lies where they are afterwards`, (t) => {
    const { a, b, items, everyone, end } = enter.call(ACTIVITIES, t);
    for (const f of [a, b]) f.player.getInventory().resetItems();
    trade(a, b, [...items, OWN], 1);
    for (const f of everyone ? [a, b] : [a]) fill(f, (k) => JUNK[k]);
    end();
    settled(a, b, items);
    if (name.includes("failed raid")) { // In the retrieval chest or kept, with the rest.
      assert.equal(lying(a, OWN) + lying(b, PARTNERS), 0, "not on the ground");
      return;
    }
    for (const id of items) assert.equal(name.startsWith("Chambers") ? 0 : lying(a, id), 0, `${id} is not left lying anywhere`);
    for (const [f, id] of everyone ? [[a, OWN], [b, PARTNERS]] : [[a, OWN]]) {
      const [left] = ground(f, id);
      assert.ok(left, "on the ground");
      assert.equal(left.getPrivateArea(), null, "not part of an instance they left");
      assert.ok(left.getPosition().getDistance(f.player.getLocation()) <= 8, `${left.getPosition()} from ${f.player.getLocation()}`);
    }
  });

  test(`${name}, after a death with the trade open`, (t) => {
    const { a, b, items, end } = enter.call(ACTIVITIES, t);
    for (const f of [a, b]) f.player.getInventory().resetItems();
    trade(a, b, [...items, OWN], 2);
    a.player.setHitpoints(0);
    h.ticks(a, 15);
    assert.equal(a.player.getAttribute("gravestones:grave")?.items?.length ?? 0, 0, "a safe death");
    assert.equal(amount(a, OWN), 1);
    assert.equal(amount(b, PARTNERS), 1);
    end();
    settled(a, b, items);
  });
}

for (const [name, enter] of Object.entries(ACTIVITIES).filter(([name]) => /ends|destroyed|failed/.test(name))) {
  test(`${name}, the partner's offer of the activity's items from a pack full of their own`, (t) => {
    const { a, b, items, end } = enter.call(ACTIVITIES, t);
    for (const f of [a, b]) f.player.getInventory().resetItems();
    trade(b, a, items, 1);
    fill(b, (k) => JUNK[k]);
    end();
    if (name.startsWith("Chambers")) for (const id of items) for (const g of ground(b, id)) assert.notEqual(g.getPrivateArea(), null, `${id} lies in the raid`);
    else for (const id of items) assert.equal(lying(b, id), 0, `${id} is not left lying anywhere`);
    for (const id of items) assert.equal(amount(a, id) + amount(b, id), 0, `${id} stays behind`);
    assert.equal(all(a, PARTNERS), 1);
  });
}

const WAITING = "inventory:window-items";
const waiting = (f, id) => (f.player.getAttribute(WAITING) ?? []).filter((row) => row.id === id).reduce((n, row) => n + row.amount, 0);
/** The partner's offer once: beside their full pack in an instance, whose floor goes with it, else where they stand. */
function partnerHas(b) {
  const inside = !!b.player.getPrivateArea() && !b.player.getPrivateArea().countsAsMainWorld();
  assert.deepEqual([amount(b, PARTNERS), lying(b, PARTNERS), waiting(b, PARTNERS)], inside ? [0, 0, 1] : [0, 1, 0], "the partner's offer");
}

/** A new login from the player's save, read back from its file format. */
function relogin(t, f) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  const save = codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec)));
  const next = actor(t, OUTSIDE);
  save.applyToPlayer(next.player);
  h.PM.emitPlayerLogin({ player: next.player, username: next.player.getUsername() });
  h.ticks(next, 3);
  return next;
}

for (const [name, enter] of Object.entries(ACTIVITIES).filter(([name]) => /leaving|Soul Wars|Brewing/.test(name))) {
  for (const full of ["the player's own", "the activity's items"]) {
    test(`${name.split(",")[0]}, a logout with a pack full of ${full}: the offer comes back at the next login`, (t) => {
      const { a, b, items } = enter.call(ACTIVITIES, t);
      h.ticks(b, 1);
      for (const f of [a, b]) f.player.getInventory().resetItems();
      trade(a, b, [...items, OWN], 1);
      for (const f of [a, b]) fill(f, (k) => (full === "the player's own" ? JUNK[k] : items[0]));
      a.player.onLogout();
      assert.equal(lying(a, OWN), 0, "nothing of theirs is left where they were");
      partnerHas(b);
      const next = relogin(t, a);
      assert.equal(all(next, OWN), 1);
      for (const g of ground(next, OWN)) assert.ok(g.getPosition().getDistance(next.player.getLocation()) <= 8);
      // The Graveyard's own stay in the room, where this login is; elsewhere it is outside.
      if (!name.startsWith("Creature")) for (const id of items) assert.equal(all(next, id), 0, `${id} stays behind`);
    });
  }
}

// ---- A lost connection closes the trade before the logout itself.
const lose = (f) => f.connection.cleanup("socket_close");
const gone = (...fs) => fs.every((f) => f.player.hasLeftWorld());

for (const [name, enter] of Object.entries(ACTIVITIES).filter(([name]) => /leaving|Soul Wars|Brewing/.test(name))) {
  test(`${name.split(",")[0]}, a lost connection with a full pack: the offer comes back at the next login`, (t) => {
    const { a, b, items } = enter.call(ACTIVITIES, t);
    h.ticks(b, 1);
    for (const f of [a, b]) f.player.getInventory().resetItems();
    trade(a, b, [...items, OWN], 1);
    for (const f of [a, b]) fill(f, (k) => JUNK[k]);
    lose(a);
    h.core.World.process();
    assert.ok(gone(a));
    assert.equal(lying(a, OWN), 0, "nothing of theirs is left where they were");
    partnerHas(b);
    const next = relogin(t, a);
    assert.equal(all(next, OWN), 1);
    if (!name.startsWith("Creature")) for (const id of items) assert.equal(all(next, id), 0, `${id} stays behind`);
  });
}

const WILDERNESS = [3141, 3635, 0];
for (const [place, at] of [["outside", OUTSIDE], ["in the Wilderness", WILDERNESS]]) {
  const traders = (t) => {
    const [a, b] = [0, 1].map(() => actor(t, at));
    for (const f of [a, b]) h.ticks(f, 1);
    trade(a, b, [OWN], 1);
    for (const f of [a, b]) fill(f, (k) => JUNK[k]);
    return [a, b];
  };

  test(`both sides of a trade ${place} lose their connection in the same tick`, (t) => {
    const [a, b] = traders(t);
    lose(a);
    lose(b);
    h.core.World.process();
    assert.ok(gone(a, b));
    assert.deepEqual([lying(a, OWN), waiting(a, OWN)], [0, 1]);
    assert.equal(all(relogin(t, a), OWN), 1);
    // The first one's close declined the trade with the other still connected: theirs came back as to anyone there.
    assert.deepEqual([lying(b, PARTNERS), waiting(b, PARTNERS)], [1, 0]);
  });

  test(`both sides of a trade ${place} are logged out in the same tick`, (t) => {
    const [a, b] = traders(t);
    for (const f of [a, b]) h.core.World.getRemovePlayerQueue().push(f.player);
    h.core.World.process();
    assert.ok(gone(a, b));
    for (const [f, id] of [[a, OWN], [b, PARTNERS]]) assert.deepEqual([lying(f, id), waiting(f, id)], [0, 1]);
  });

  test(`a lost connection during a fight ${place}: they are still there, and so is what does not fit`, (t) => {
    const [a, b] = traders(t);
    a.player.getCombat().setUnderAttack(b.player);
    lose(a);
    assert.deepEqual([lying(a, OWN), waiting(a, OWN)], [1, 0]);
    h.core.World.process();
    assert.equal(gone(a), false);
  });

  test(`a lost connection on the tick of the killing blow ${place}: the death counts what does not fit`, (t) => {
    const [a] = traders(t);
    a.player.setHitpoints(0);
    lose(a);
    assert.deepEqual([lying(a, OWN), waiting(a, OWN)], [0, 1]);
    h.core.World.process();
    assert.equal(gone(a), false);
    for (let i = 0; i < 20 && !gone(a); i++) h.core.World.process();
    assert.equal(gone(a), true);
    const grave = (a.player.getAttribute("gravestones:grave")?.items ?? []).filter((item) => item?.id === OWN);
    assert.deepEqual([all(a, OWN) + grave.length, waiting(a, OWN)], [1, 0], "once, where the death put it");
  });
}

/** One of two trading beside an activity is moved into it as it starts; the other is not in it. */
const STARTS = {
  "Soul Wars"(t) {
    const { items, lobby } = require("../plugins/minigames/soulwars/Common.SoulWars").data;
    const { Game } = require("../plugins/minigames/soulwars/Match.SoulWars");
    const [a, b, c] = [0, 1, 2].map(() => actor(t, lobby.afterGame));
    return { a, b, item: items.fragment, start() { const game = new Game([a.player, c.player]); game.start(); t.after(() => game.finish(null)); } };
  },
  "Trouble Brewing"(t) {
    const [a, b, c] = [3812, 3812, 3813].map((x) => actor(t, [x, 3020, 0]));
    for (const f of [a, b, c]) h.tick(f);
    return { a, b, item: 8972, start() {
      const game = require("../plugins/minigames/troublebrewing/Game.TroubleBrewing").startNew({ red: [], blue: [a.player, c.player] });
      t.after(() => game.finish());
    } };
  },
};

for (const [name, enter] of Object.entries(STARTS)) {
  test(`${name} starts for one side of a trade: it cannot be completed from inside`, (t) => {
    const { a, b, item, start } = enter(t);
    trade(a, b, [OWN], 1);
    start();
    h.ticks(a, 3);
    const inventory = a.player.getInventory();
    inventory.adds(item, 1);
    a.player.getTrading().handleItem(item, 1, inventory.getSlotForItemId(item), inventory, a.player.getTrading().getContainer());
    for (const f of [a, b, a, b]) f.player.getTrading().acceptTrade();
    assert.deepEqual([amount(b, item), amount(b, OWN), amount(a, PARTNERS)], [0, 0, 0], "nothing changed hands");
    assert.deepEqual([amount(a, item), amount(a, OWN), amount(b, PARTNERS)], [1, 1, 1], "each has their own back");
  });
}
