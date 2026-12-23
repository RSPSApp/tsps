// Run after `yarn build`: node --test tests/lost-connection-in-instance.test.cjs
//
// A connection lost in an instance during a fight: the player stays in the world until the fight ends. What Guide prices
// or a trade offer held and a full inventory has no room for waits beside it, whichever way that goes: they leave, they
// die, the raid fails or ends. The same for the partner in the trade, who is still connected. Each item is in one place.
// Real plugins, cache, players, trades, raids, deaths and World ticks.
process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const WAITING = "inventory:window-items";
const GODSWORD = 11802, WHIP = 4151;
const OWN = [[GODSWORD, 1], [380, 3], [995, 500]];
const FILLER = [1265, 1267, 1269, 1271, 1273, 1275, 1205, 1277, 1279, 1281, 1283, 1285, 1287, 1289, 1291, 1293, 1295, 1297, 1299, 1301, 1303, 1305, 1307, 1309, 1311, 1313, 1315, 1317];
const MINE = Object.fromEntries([...OWN, ...FILLER.map((id) => [id, 1])]);
const THEIRS = Object.fromEntries([[WHIP, 1], ...FILLER.map((id) => [id, 1])]);
const OUTSIDE = [3165, 3487, 0];
const BONES = 526, CHAMBERS_SUPPLY = 20996;

before(() => h.setup([[3165, 3487], [2909, 10319], [1246, 3558], [3222, 3218]]));
after(() => h.teardown());

const actor = (t, at) => { const f = h.actor(t, { at, done: [] }); f.player.needsPlacement = false; return f; };
const sum = (rows) => rows.reduce((out, [id, amount]) => ({ ...out, [id]: (out[id] ?? 0) + amount }), {});
const row = (item) => [item.getId(), item.getAmount()];
const pack = (f) => sum(f.player.getInventory().getValidItems().map(row));
/** The player's own; the Chambers' supplies are dropped where their carrier leaves. */
const floor = (f) => sum(h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).map((g) => row(g.getItem())).filter(([id]) => id !== BONES && id !== CHAMBERS_SUPPLY));
const beside = (f) => sum((f.player.getAttribute(WAITING) ?? []).map(({ id, amount }) => [id, amount]));
const grave = (f) => sum((f.player.getAttribute("gravestones:grave")?.items ?? []).map(({ id, amount }) => [id, amount]));
const total = (...places) => sum(places.flatMap((place) => Object.entries(place)));
const process_ = (n = 1) => { for (let i = 0; i < n; i++) h.core.World.process(); };
const lose = (f) => f.connection.cleanup("socket_close");
const online = (f) => h.core.World.getPlayerByName(f.player.getUsername()) === f.player;
const held = (raid) => (f) => sum((raid.chest().held(f.player)?.items ?? []).filter(Boolean).map((item) => [item.id, item.amount]));

/** The world until `f` is out of it. */
function untilGone(f) {
  for (let i = 0; i < 40 && online(f); i++) process_();
  assert.equal(online(f), false, "out of the world");
}

/** A new login, from the save as its file has it. */
function relogin(t, f) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const save = codec.hydratePlayerSave(JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec)), codec.reviver.bind(codec)));
  const next = actor(t, OUTSIDE);
  save.applyToPlayer(next.player);
  h.PM.emitPlayerLogin({ player: next.player, username: next.player.getUsername() });
  process_(4);
  return next;
}

const PLACES = {
  "Phantom Muspah's lair"(t) {
    const [a, b] = [0, 1].map(() => actor(t, [2909, 10319, 0]));
    // The first spikes can rise under the player, more than the starting 10 hitpoints take.
    const skills = a.player.getSkillManager(), { HITPOINTS } = h.core.Skill;
    skills.setMaxLevel(HITPOINTS, 99, false).setCurrentLevel(HITPOINTS, 99, false);
    require("../plugins/bosses/phantommuspah/Lair.PhantomMuspah").enter(a.player);
    h.ticks(a, 5);
    a.player.getPrivateArea().enter(b.player);
    // Nothing that would end the fight early.
    h.core.World.getNpcs().forEach((npc) => { if (npc?.getPrivateArea() === a.player.getPrivateArea()) h.core.World.getNpcs().remove(npc); });
    return { a, b };
  },
  "Tombs of Amascut"(t) {
    const Raid = require("../plugins/minigames/toa/RaidState.TombsOfAmascut");
    const Parties = require("../plugins/minigames/toa/Parties.TombsOfAmascut");
    const [a, b] = [0, 1].map(() => actor(t, [3359, 9113, 0]));
    Parties.createParty(a.player).players.push(b.player);
    const raid = Raid.begin(a.player);
    for (const f of [a, b]) raid.enterRoom(f.player, "MAIN_HALL");
    t.after(() => raid.dispose());
    h.ticks(a, 8);
    return { a, b, supply: 27315, fail: () => raid.fail(), end: () => raid.dispose(), leave: (f) => raid.leave(f.player) };
  },
  "Theatre of Blood"(t) {
    const Raid = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
    const [a, b] = [0, 1].map(() => actor(t, [3678, 3219, 0]));
    require("../plugins/minigames/tob/Parties.TheatreOfBlood").create(a.player).members.push(b.player);
    const raid = Raid.begin(a.player);
    for (const f of [a, b]) raid.enter(f.player);
    t.after(() => raid.dispose());
    h.ticks(a, 10);
    return { a, b, supply: 22516, fail() { for (const f of [a, b]) raid.member(f.player).jailed = true; raid.fail(); }, end: () => raid.dispose(), leave: (f) => raid.leave(f.player) };
  },
  "Chambers of Xeric"(t) {
    const { Raid } = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
    const { Party } = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
    const [a, b] = [0, 1].map(() => actor(t, [1246, 3558, 0]));
    const players = [a.player, b.player];
    const party = Object.assign(new Party(a.player, { key: "x", name: "x", ranks: null, members: players }), { isLeader: () => true, members: () => players, channel: () => null });
    const raid = party.raid = new Raid(party);
    for (const player of players) raid.enter(player);
    h.ticks(a, 10);
    return { a, b, supply: CHAMBERS_SUPPLY, end: () => raid.destroy("empty"), leave: (f) => raid.leave(f.player) };
  },
};
const CHESTS = {
  "Tombs of Amascut": { chest: () => require("../plugins/minigames/toa/Retrieval.TombsOfAmascut"), kept: 3 },
  "Theatre of Blood": { chest: () => require("../plugins/minigames/tob/Retrieval.TheatreOfBlood"), kept: 0 },
};

const WINDOWS = {
  async "Guide prices"(a) {
    for (const [groupId, childId] of [[387, 3], [464, 10]]) {
      await a.connection.dispatch([{ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
      a.connection.processTurnPackets();
    }
    assert.ok(a.player.__priceCheckerContainer.getValidItems().length >= OWN.length);
  },
  async "a trade"(a, b) {
    const trading = [a, b].map((f) => f.player.getTrading());
    for (const own of trading) own.request_delay.finished = own.button_delay.finished = () => true;
    trading[0].requestTrade(b.player);
    trading[1].requestTrade(a.player);
    for (const f of [a, b]) {
      const inventory = f.player.getInventory(), own = f.player.getTrading();
      for (const item of inventory.getValidItems()) own.handleItem(item.getId(), item.getAmount(), inventory.getSlotForItemId(item.getId()), inventory, own.getContainer());
      assert.equal(inventory.getValidItems().length, 0, "all on offer");
    }
  },
};

/** `a` in a fight, with OWN (and the raid's `supply`) in the window and a full pack; `b` the same with a whip in the trade. */
async function ready(t, place, window, { supply = false, fight = true } = {}) {
  const at = PLACES[place](t);
  const { a, b } = at;
  for (const f of [a, b]) f.player.getInventory().resetItems();
  b.player.moveTo(a.player.getLocation().clone());
  h.ticks(a, 1);
  for (const [id, amount] of supply ? [...OWN, [at.supply, 1]] : OWN) a.player.getInventory().add(new h.core.Item(id, amount), false);
  if (window === "a trade") b.player.getInventory().add(new h.core.Item(WHIP, 1), false);
  await WINDOWS[window](a, b);
  for (const f of window === "a trade" ? [a, b] : [a]) {
    for (const id of FILLER.slice(0, f.player.getInventory().getFreeSlots())) f.player.getInventory().add(new h.core.Item(id, 1), false);
    assert.equal(f.player.getInventory().getFreeSlots(), 0);
  }
  if (fight) a.player.getCombat().setUnderAttack(b.player);
  return at;
}

/** The connection goes; the player is still there with nothing of theirs on the floor. */
function cut(a) {
  lose(a);
  process_();
  assert.ok(online(a), "the fight still holds them");
  assert.deepEqual(floor(a), {}, "nothing on the instance's floor");
}

for (const place of Object.keys(PLACES)) for (const window of Object.keys(WINDOWS)) {
  test(`${place}, ${window}: held until the fight ends, everything is there at the next login`, async (t) => {
    const { a, supply } = await ready(t, place, window, { supply: place !== "Phantom Muspah's lair" });
    cut(a);
    untilGone(a);
    // The Chambers close Guide prices at any logout inside, on open ground at their entrance.
    if (place !== "Chambers of Xeric" || window !== "Guide prices") assert.deepEqual(floor(a), {});
    for (const item of h.core.ItemOnGroundManager.ownedBy(a.player.getUsername())) if (item.getItem().getId() !== CHAMBERS_SUPPLY) assert.equal(item.getPrivateArea(), null);
    const next = relogin(t, a);
    const { [supply]: _, ...own } = total(pack(next), floor(next), beside(next), floor(a));
    // Guide prices doesn't take the Tombs' supply: it stays in the pack, in the place of the last thing there.
    const carried = place === "Tombs of Amascut" && window === "Guide prices" ? FILLER.at(-1) : null;
    assert.deepEqual(own, Object.fromEntries(Object.entries(MINE).filter(([id]) => Number(id) !== carried)));
    assert.equal(_, undefined, "the raid's own stays behind");
    assert.deepEqual(beside(next), {});
  });
}

for (const window of Object.keys(WINDOWS)) {
  test(`Phantom Muspah's lair, ${window}: a death while held counts it with the rest, once`, async (t) => {
    const { a } = await ready(t, "Phantom Muspah's lair", window);
    cut(a);
    a.player.setHitpoints(0);
    process_(3);
    assert.ok(online(a), "the death ends first");
    untilGone(a);
    assert.deepEqual(total(pack(a), grave(a), beside(a), floor(a)), MINE);
    assert.deepEqual([beside(a), floor(a)], [{}, {}]);
    assert.equal(Object.keys(pack(a)).length, 3);
    assert.equal(pack(a)[GODSWORD], 1, "the most valuable is kept");
  });

  for (const [place, raid] of Object.entries(CHESTS)) test(`${place}, ${window}: the raid fails while they are held`, async (t) => {
    const { a, fail } = await ready(t, place, window);
    cut(a);
    fail();
    process_(8);
    if (online(a)) untilGone(a);
    assert.deepEqual(total(pack(a), held(raid)(a), beside(a), floor(a)), MINE);
    assert.deepEqual([beside(a), floor(a)], [{}, {}]);
    assert.equal(Object.keys(pack(a)).length, raid.kept);
  });

  for (const place of ["Tombs of Amascut", "Theatre of Blood", "Chambers of Xeric"]) for (const way of ["end", "leave"]) {
    test(`${place}, ${window}: ${way === "end" ? "the raid ends" : "they are out of the raid"} while they are held`, async (t) => {
      const at = await ready(t, place, window);
      cut(at.a);
      at[way](at.a);
      process_(6);
      if (online(at.a)) untilGone(at.a);
      assert.deepEqual(floor(at.a), {}, "nothing lies anywhere without them");
      const next = relogin(t, at.a);
      assert.deepEqual(total(pack(next), floor(next)), MINE);
    });
  }

  test(`${window}: a login while they are held is refused, and changes nothing`, async (t) => {
    const { a } = await ready(t, "Tombs of Amascut", window);
    cut(a);
    const { ClientConnection } = require("../dist/net/NetworkBuilder");
    const { CachePipeline } = require("../dist/game/cache/CachePipeline");
    const second = new ClientConnection({ kind: "test", remoteAddress: "127.0.0.1", readyState: 1, isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
    const failures = [];
    second.failLogin = (code) => failures.push(code);
    await second.login(a.player.getUsername(), "password", CachePipeline.getActive().revision);
    assert.deepEqual(failures, [5], "already logged in");
    if (window === "Guide prices") assert.equal(a.player.__priceCheckerContainer.getValidItems().length, OWN.length, "still in the window");
    else     assert.deepEqual(total(pack(a), beside(a), floor(a)), MINE);
    untilGone(a);
    const next = relogin(t, a);
    assert.deepEqual(total(pack(next), floor(next)), MINE);
  });
}

// ---- The partner, still connected.
const partner = async (t, place) => {
  const at = await ready(t, place, "a trade");
  cut(at.a);
  assert.deepEqual(floor(at.b), {}, "their offer isn't on the instance's floor either");
  assert.deepEqual(beside(at.b), { [WHIP]: 1 });
  assert.ok(at.b.messages.some(({ text }) => /returned once there is room/.test(text)));
  return at;
};

for (const place of Object.keys(PLACES)) {
  test(`${place}, the partner: their offer comes back once there is room`, async (t) => {
    const { b } = await partner(t, place);
    b.player.getInventory().delete(FILLER[0], 1);
    process_(2);
    assert.equal(pack(b)[WHIP], 1);
    assert.deepEqual([beside(b), floor(b)], [{}, {}]);
  });

  test(`${place}, the partner's own connection goes next: it waits for the next login`, async (t) => {
    const { b } = await partner(t, place);
    lose(b);
    untilGone(b);
    assert.deepEqual(floor(b), {});
    const next = relogin(t, b);
    assert.deepEqual(total(pack(next), floor(next)), THEIRS);
  });
}

test("the partner dies in the instance: their offer counts with the rest, once", async (t) => {
  const { b } = await partner(t, "Phantom Muspah's lair");
  b.player.setHitpoints(0);
  process_(12);
  assert.deepEqual(total(pack(b), grave(b)), THEIRS);
  assert.equal(pack(b)[WHIP], 1, "among the three kept");
  assert.deepEqual([beside(b), floor(b)], [{}, {}]);
});

for (const [place, raid] of Object.entries(CHESTS)) test(`${place}, the partner: the raid fails`, async (t) => {
  const { b, fail } = await partner(t, place);
  fail();
  process_(8);
  assert.deepEqual(total(pack(b), held(raid)(b)), THEIRS);
  assert.deepEqual([beside(b), floor(b)], [{}, {}]);
});

for (const place of ["Tombs of Amascut", "Theatre of Blood", "Chambers of Xeric"]) test(`${place}, the partner leaves the raid: their offer is with them outside`, async (t) => {
  const { b, leave } = await partner(t, place);
  leave(b);
  process_(8);
  assert.equal(b.player.getPrivateArea(), null);
  assert.deepEqual(total(pack(b), floor(b)), THEIRS);
  assert.deepEqual(beside(b), {});
  for (const item of h.core.ItemOnGroundManager.ownedBy(b.player.getUsername())) assert.equal(item.getPrivateArea(), null);
});

// ---- Both at once, out of a fight.
const ENDS = {
  "lose their connection": (f) => lose(f),
  "log out": (f) => h.core.World.getRemovePlayerQueue().push(f.player),
};
PLACES.outside = (t) => { const [a, b] = [0, 1].map(() => actor(t, OUTSIDE)); for (const f of [a, b]) h.ticks(f, 1); return { a, b }; };
for (const place of Object.keys(PLACES)) for (const [way, end] of Object.entries(ENDS)) for (const order of ["the first", "the second"]) {
  test(`${place}: both sides of a trade ${way} in the same tick, ${order} closing it`, async (t) => {
    const { a, b } = await ready(t, place, "a trade", { fight: false });
    for (const f of order === "the first" ? [a, b] : [b, a]) end(f);
    process_();
    assert.deepEqual([online(a), online(b)], [false, false]);
    for (const [f, own, others] of [[a, MINE, [WHIP]], [b, THEIRS, OWN.map(([id]) => id)]]) {
      const left = floor(f);
      if (place !== "outside") assert.deepEqual(left, {}, "nothing on the instance's floor");
      for (const item of h.core.ItemOnGroundManager.ownedBy(f.player.getUsername())) if (item.getItem().getId() !== BONES) assert.equal(item.getPrivateArea(), null);
      const next = relogin(t, f);
      const has = total(pack(next), floor(next), left);
      assert.deepEqual(has, own, "every item once, with its owner");
      for (const id of others) assert.equal(has[id], undefined);
      assert.deepEqual(beside(next), {});
    }
  });
}
