// Run after `yarn build`: node --test tests/ferry-fare-talks.test.cjs
// A trip asked for in a talk follows the ferries' answer, fare and all: Captain Barnaby, Andras, Kathy Corkat, Sandicrahb,
// Larry's boat to the iceberg and Auguste's first flight. The rules of a last click are
// quest-ferry-talks.test.cjs's. Real plugins, players and clicks.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const Common = require("../plugins/world/ferries/Common.Ferries");
const Controls = require("../plugins/world/balloontransport/Controls.BalloonTransport");

const UNREACHED = "I can't reach that!";
const COINS = 995, LOGS = 1511, TINDERBOX = 590, KARAMJA_GLOVES = 11136, CHAROS_A = 6465;
const ARMS = "making_friends_with_my_arm", FLIGHT = "enlightened_journey";
/** npc: id and tile; at: the player's; `cost` coins of the `coins` carried; `to`: the landing;
 * `last`: the option that is itself the last click, where no line follows it. */
const TALKS = {
  "Barnaby, Rimmington to Ardougne": { npc: [8763, 2916, 3225, 0], at: [2917, 3225, 0], coins: 100, cost: 30, picks: ["I'd like to go to Ardougne."], to: [2683, 3263, 1] },
  "Barnaby, Brimhaven to Ardougne, in Karamja gloves": { npc: [8764, 2773, 3229, 0], at: [2772, 3229, 0], coins: 100, cost: 15, hands: KARAMJA_GLOVES, picks: ["I'd like to go to Ardougne."], to: [2683, 3263, 1] },
  "Barnaby, Ardougne to Brimhaven": { npc: [3650, 2679, 3275, 0], at: [2680, 3275, 0], coins: 30, cost: 30, picks: ["I'd like to go to Brimhaven."], to: [2775, 3233, 1] },
  "Barnaby, charmed": { npc: [8763, 2916, 3225, 0], at: [2917, 3225, 0], coins: 100, cost: 0, ring: CHAROS_A, picks: ["[Charm] Or I could pay you nothing at all..."], last: "Ardougne.", to: [2683, 3263, 1] },
  "Andras, out": { npc: [8267, 3671, 3543, 0], at: [3671, 3542, 0], coins: 12500, cost: 10000, picks: ["Yes please."], to: [3661, 3277, 0] },
  "Andras, out with access": { npc: [8267, 3671, 3543, 0], at: [3671, 3542, 0], coins: 12500, cost: 0, attributes: { "andras:permanent-access": true }, picks: ["Yes please."], to: [3661, 3277, 0] },
  "Andras, back": { npc: [8268, 3662, 3278, 0], at: [3662, 3279, 0], coins: 5, cost: 0, picks: ["Yes please."], to: [3671, 3542, 0] },
  "Kathy, north": { npc: [6207, 2368, 3486, 0], at: [2368, 3485, 0], coins: 200, cost: 50, picks: ["Can you take me downstream in your boat?", "I'm not afraid - let's go!", "Alright, I'll pay."], to: [2357, 3641, 0] },
  "Kathy, charmed": { npc: [6207, 2368, 3486, 0], at: [2368, 3485, 0], coins: 200, cost: 0, ring: CHAROS_A, picks: ["Can you take me downstream in your boat?", "I'm not afraid - let's go!", "[Charm] A lady this beautiful shouldn't be so afraid!"], to: [2357, 3641, 0] },
  "Kathy, south": { npc: [4299, 2357, 3640, 0], at: [2357, 3641, 0], coins: 200, cost: 0, picks: ["Yes please."], to: [2368, 3486, 0] },
  "Sandicrahb, out": { npc: [7483, 1782, 3458, 0], at: [1782, 3459, 0], coins: 10000, cost: 10000, picks: ["Can you ferry me to that island?", "Ok, here's the ridiculous sum of money..."], to: [1778, 3417, 0] },
  "Sandicrahb, back": { npc: [7484, 1779, 3418, 0], at: [1779, 3417, 0], coins: 5, cost: 0, picks: ["Yes please, I'm done here."], to: [1784, 3458, 0] },
};

/** The player no port is open to just now (TeleportHandler.destinationAllowed). */
let closedTo = null;

before(async () => {
  await h.setup([[2707, 3734], [2808, 3355], [1495, 2985], [1442, 2977], ...Object.values(TALKS).flatMap(({ npc, to }) => [npc.slice(1, 3), to.slice(0, 2)])], { definitions: true });
  h.PM.createApi("ClosedPortStandIn").onCanTeleport((event) => {
    if (event.player === closedTo) event.allow = false;
  });
});
after(() => h.teardown());

const place = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const amount = (f, id) => f.player.getInventory().getAmount(id);
const heard = (f, text) => f.messages.some((message) => message.text === text);
const moveTo = (f, [x, y, z]) => { f.player.moveTo(new h.core.Location(x, y, z)); h.ticks(f, 2); };

const STATES = {
  "not beside": (f) => { const [x, y, z] = place(f); moveTo(f, [x + 5, y, z]); },
  busy: (f) => f.player.getMovementQueue().setBlockMovement(true),
  refused: (f) => f.player.getTimers().registers(h.core.TimerKey.STUN, 60),
  closed: (f) => { closedTo = f.player; },
};

/** A talk up to the line after its picks, which is left on the screen. */
async function lastLine(t, { npc: [id, ...tile], at, coins = 0, hands, ring, attributes = {}, picks, items = [], key = "lost_city", stage = 0 }) {
  h.key = key;
  const f = h.actor(t, { at, done: [], stage, attributes, items });
  const { Equipment, Item } = h.core;
  if (coins) f.player.getInventory().adds(COINS, coins);
  if (hands) f.player.getEquipment().setItem(Equipment.HANDS_SLOT, new Item(hands, 1));
  if (ring) f.player.getEquipment().setItem(Equipment.RING_SLOT, new Item(ring, 1));
  f.npc = h.spawn(f, id, tile);
  f.npc.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 3);
  f.messages.length = 0;
  await h.talk(f, f.npc);
  for (const pick of picks) {
    for (let i = 0; i < 12 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
    await h.choose(f, pick);
  }
  return f;
}

/** Clicks the talk to its end, then waits for the trip. */
async function finish(f, last = null, ticks = 24) {
  for (let i = 0; last && i < 12 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  if (last && h.shown(f)) await h.choose(f, last);
  for (let i = 0; i < ticks; i++) {
    if (h.shown(f)?.text && !Common.travelling(f.player)) await h.continueLine(f);
    else h.tick(f);
  }
}

test("beside him the trip goes, for the fare it always had", async (t) => {
  for (const [name, talk] of Object.entries(TALKS)) {
    const f = await lastLine(t, talk);
    await finish(f, talk.last);
    assert.deepEqual(place(f), talk.to, name);
    assert.equal(amount(f, COINS), talk.coins - talk.cost, name);
    if (/Barnaby/.test(name)) assert.equal(heard(f, `You pay Captain Barnaby ${talk.cost} coins.`), talk.cost > 0, name);
  }
});

test("a trip that doesn't go takes nothing and leaves the player where they are", async (t) => {
  for (const [name, talk] of Object.entries(TALKS)) {
    for (const [state, set] of Object.entries(STATES)) {
      const f = await lastLine(t, talk);
      set(f);
      const from = place(f);
      await finish(f, talk.last);
      closedTo = null;
      assert.deepEqual(place(f), from, `${name}, ${state}`);
      assert.equal(amount(f, COINS), talk.coins, `${name}, ${state}`);
      assert.equal(h.shown(f), null, `${name}, ${state}: the talk is over`);
      assert.equal(Common.travelling(f.player), false, `${name}, ${state}`);
      if (state === "not beside") assert.ok(heard(f, UNREACHED), name);
    }
  }
});

test("walked up to, he takes the fare as he sails, and only if it is still carried", async (t) => {
  const talk = TALKS["Barnaby, Rimmington to Ardougne"];
  // The second time he has gone further than a talk reaches, and the player hasn't moved.
  for (const [dropped, x] of [[false, 2915], [false, 2912], [true, 2915]]) {
    const f = await lastLine(t, talk);
    f.npc.moveTo(new h.core.Location(x, 3225, 0));
    h.tick(f);
    assert.equal(h.core.PathFinder.reachedEntity(f.player, f.npc), false);
    // The menu's pick is a line of the player's own; its continue is the last click.
    await h.continueLine(f);
    assert.equal(amount(f, COINS), 100, "nothing is taken on the way");
    if (dropped) f.player.getInventory().deleteNumber(COINS, 80);
    await finish(f);
    assert.deepEqual(place(f), dropped ? [2916, 3225, 0] : talk.to, String(x));
    assert.equal(amount(f, COINS), dropped ? 20 : 70);
  }
});

test("moving on the spot ends the shared ferrymen's last fare lines", async t => {
  for (const name of ["Andras, out", "Kathy, north", "Sandicrahb, out"]) {
    const talk = TALKS[name], f = await lastLine(t, talk);
    assert.ok(h.shown(f), name);
    f.player.moveTo(f.player.getLocation().clone());
    await finish(f);
    assert.deepEqual(place(f), talk.at, name);
    assert.equal(amount(f, COINS), talk.coins, name);
    assert.equal(h.shown(f), null);
  }
});

test("Larry's boat to the iceberg leaves from where his line began", async (t) => {
  h.key = ARMS;
  for (const state of [null, "not beside", "busy", "refused", "closed"]) {
    const f = h.actor(t, { at: [2707, 3732, 0], done: [], stage: 200 });
    h.ticks(f, 3);
    await h.clickObject(f, 21176, [2708, 3732], 2);
    assert.equal(h.shown(f)?.who, "Larry");
    if (state) (state === "not beside" ? () => moveTo(f, [2707, 3728, 0]) : STATES[state])(f);
    const from = place(f);
    if (h.shown(f)) await h.continueLine(f);
    h.ticks(f, 30);
    closedTo = null;
    assert.deepEqual(place(f), state ? from : [2660, 3989, 1], state ?? "beside it");
    assert.equal(h.shown(f), null, state ?? "beside it");
  }
});

test("Auguste's first flight takes off from beside him, and keeps the logs otherwise", async (t) => {
  const talk = { key: FLIGHT, stage: 90, npc: [4715, 2808, 3355, 0], at: [2808, 3354, 0], items: [TINDERBOX, ...Array(10).fill(LOGS)], picks: ["Okay."] };
  for (const state of [null, "he walked off", "not beside", "busy", "refused"]) {
    const f = await lastLine(t, talk);
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.FIREMAKING, 20, false); // the first flight's level
    for (let i = 0; i < 12 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
    const flies = state === null || state === "he walked off";
    if (state === "he walked off") f.npc.moveTo(new h.core.Location(2808, 3362, 0));
    else if (state) STATES[state](f);
    if (h.shown(f)) await h.choose(f, "Take logs from my inventory first.");
    h.ticks(f, 3);
    assert.equal(Controls.inFlight(f.player), flies, state ?? "beside him");
    assert.equal(amount(f, LOGS), flies ? 0 : 10, state ?? "beside him");
  }
});

for (const name of ["Barnaby, charmed", "Kathy, charmed"]) {
  test(name + " never converts a lost charm into a paid or free trip", async t => {
    const talk = TALKS[name], f = await lastLine(t, talk);
    assert.ok(h.shown(f));
    f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(-1, 0));
    await finish(f, talk.last);
    assert.deepEqual(place(f), talk.at);
    assert.equal(amount(f, COINS), talk.coins);
    assert.equal(Common.travelling(f.player), false);
  });
}

test("both Antonia charms require the ring at boarding", async t => {
  for (const [npc, at, to] of [
    [[13984, 1495, 2985, 0], [1494, 2985, 0], [1443, 2977, 0]],
    [[13985, 1442, 2977, 0], [1443, 2977, 0], [1494, 2985, 0]],
  ]) {
    for (const remove of [true, false]) {
      const f = await lastLine(t, { npc, at, coins: 100, ring: CHAROS_A, picks: ["[Charm] How about I pay you nothing at all..."] });
      if (remove) f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(-1, 0));
      await finish(f);
      assert.deepEqual(place(f), remove ? at : to);
      assert.equal(amount(f, COINS), 100);
    }
  }
});
