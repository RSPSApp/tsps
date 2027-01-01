// Run after `yarn build`: node --test tests/ratcatchers-tasks.test.cjs
//
// Ratcatchers' work: the mansion's guards and trellis, the warehouse's holes and the King Rat, the rats and the pole.
// Real plugins, packets, map and ticks. Tiles, ranges, texts and ticks are from the user's revision 243 recordings
// (local 1003249 and 1003250); the flee and death lines are the Wiki's. No client ran.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Mansion = require("../plugins/quests/ratcatchers/Mansion.Ratcatchers");
const Warehouse = require("../plugins/quests/ratcatchers/Warehouse.Ratcatchers");

h.key = "ratcatchers";
let I;
before(async () => {
  await h.setup([[2850, 5100], [2830, 5070], [3270, 3380]]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const CAT = 1561;
const actor = (t, options) => {
  const f = h.actor(t, { done: ["gertrudes_cat", "ictlharins_little_helper"], ...options });
  f.calls.length = 0;
  f.messages.length = 0;
  return f;
};
const varbit = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).map((c) => c.args[1]).at(-1);
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const texts = (f) => f.messages.map((m) => m.text);
const amount = (f, id) => f.player.getInventory().getAmount(id);

test("a patrol goes back and forth over its stops", () => {
  const round = { stops: [[1, 1], [2, 2], [3, 3]], phase: 0 };
  assert.deepEqual([0, 1, 2, 3, 4].map((leg) => Mansion.stopAt(round, leg)[0]), [1, 2, 3, 2, 1]);
  assert.deepEqual(Mansion.stopAt({ stops: [[5, 5]] }, 9), [5, 5]);
});

test("a guard spots a thief within 6 tiles in sight; four ticks later the player is at the gates and can walk on", (t) => {
  const f = actor(t, { stage: 4, at: [2846, 5067, 0] });
  h.tick(f);
  const guard = h.spawn(f, 1000, [2840, 5067, 0]);
  h.tick(f);
  assert.equal(guard.getForcedChat(), "Halt thief!");
  assert.equal(varbit(f, 14605), 1);
  h.ticks(f, 5);
  assert.deepEqual(tile(f), [2848, 5064, 0]);
  assert.equal(texts(f).filter((text) => text.startsWith("You've been spotted")).length, 1);
  assert.equal(varbit(f, 14605), 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a teleport that lands while the guard's spell is under way is not undone", (t) => {
  const f = actor(t, { stage: 4, at: [2846, 5067, 0] });
  h.tick(f);
  h.spawn(f, 1000, [2840, 5067, 0]);
  h.ticks(f, 2);
  f.player.moveTo(new h.core.Location(3267, 3379, 0));
  h.ticks(f, 6);
  assert.deepEqual(tile(f), [3267, 3379, 0]);
  assert.equal(varbit(f, 14605), 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("seven tiles away, or upstairs, nobody is spotted", (t) => {
  const far = actor(t, { stage: 4, at: [2847, 5067, 0] });
  h.tick(far);
  h.spawn(far, 1000, [2840, 5067, 0]);
  const above = actor(t, { stage: 4, at: [2846, 5067, 1] });
  h.ticks(far, 3);
  h.ticks(above, 3);
  assert.deepEqual(texts(far).concat(texts(above)).filter((text) => text.startsWith("You've been spotted")), []);
});

test("the first player on a floor finds its guards on their rounds, a tick before any of them can see", (t) => {
  const f = actor(t, { stage: 4, at: [2860, 5060, 0] });
  const guard = h.spawn(f, 1001, [2850, 5062, 0]);
  h.tick(f);
  const clock = h.core.World.processCycle, leg = Math.floor(clock / Mansion.LEG_TICKS);
  const [x, y] = Mansion.onTheWay(Mansion.stopAt(Mansion.PATROLS[1001], leg - 1), Mansion.stopAt(Mansion.PATROLS[1001], leg), clock % Mansion.LEG_TICKS);
  assert.deepEqual([guard.getLocation().getX(), guard.getLocation().getY()], [2800 + x, 5000 + y]);
  assert.deepEqual(Mansion.onTheWay([40, 74], [27, 67], 3), [37, 71]);
  assert.deepEqual(Mansion.onTheWay([40, 74], [40, 67], 30), [40, 67]);
});

test("a guard put back at the start of a leg walks it from the next tick", () => {
  const { World, Location, NPC } = h.core;
  const { LEG_TICKS, PATROLS, stopAt } = Mansion;
  const guard = NPC.create(1001, new Location(2841, 5079, 0));
  World.getNpcs().add(guard);
  const area = h.core.AreaManager?.get?.(guard.getLocation()) ?? require("../dist/game/model/areas/AreaManager").AreaManager.get(guard.getLocation());
  while (World.processCycle % LEG_TICKS !== 0) World.processCycle++;
  const leg = World.processCycle / LEG_TICKS, at = () => [guard.getLocation().getX() - 2800, guard.getLocation().getY() - 5000];
  area.process(guard);
  assert.deepEqual(at(), stopAt(PATROLS[1001], leg - 1));
  guard.resetUpdating?.();
  guard.setNeedsPlacement?.(false);
  for (let i = 0; i < 12; i++) { World.processCycle++; area.process(guard); guard.getMovementQueue().process(); }
  World.getNpcs().remove(guard);
  assert.deepEqual(at(), stopAt(PATROLS[1001], leg));
});

// ---- the warehouse ----

const LADDER = { type: "object_option", id: 11794, x: 3268, y: 3379, clickType: 1 };
async function upstairs(t, stage, items) {
  const f = actor(t, { stage, at: [3267, 3379, 0], items });
  await h.dispatch(f, LADDER);
  h.ticks(f, 6);
  assert.equal(tile(f)[2], 1, "upstairs");
  assert.ok(f.player.getPrivateArea() !== null, "in the player's own copy");
  // The copy's tile for a source tile, from the ladder's head.
  const [x, y] = tile(f);
  f.at = (sx, sy) => [x + sx - 3269, y + sy - 3379];
  return f;
}
/** The holes' tiles as clicked in 1003249 (ticks 3456-3506 and 4095). */
const HOLE_TILES = { 10346: [3265, 3378], 10347: [3273, 3377], 10348: [3273, 3381], 10349: [3271, 3384], 10320: [3271, 3380] };
async function use(f, itemId, objectId, slot = f.player.getInventory().getSlotForItemId(itemId)) {
  const [x, y] = f.at(...HOLE_TILES[objectId]);
  await h.dispatch(f, { type: "item_on_object", itemId, slot, objectId, x, y });
  for (let i = 0; i < 14 && !h.shown(f) && !f.messages.length; i++) h.tick(f);
}

for (const reverse of [false, true]) test(`poisoning cheese changes only the chosen slot (cheese first: ${reverse})`, async (t) => {
  const f = actor(t, { stage: 8, at: [3267, 3379, 0], items: [I.VIAL, I.CHEESE, I.RAT_POISON, I.CHEESE] });
  const inv = f.player.getInventory();
  inv.deleteAtSlot(0);
  const poison = { slot: 2, itemId: I.RAT_POISON };
  const cheese = { slot: 3, itemId: I.CHEESE };
  await h.dispatch(f, { type: "inventory_use_on", ...(reverse ? cheese : poison),
    target: { kind: "inventory", ...(reverse ? poison : cheese) } });
  assert.deepEqual(inv.getItems().slice(0, 4).map(item => item.getId()), [-1, I.CHEESE, I.RAT_POISON, I.POISONED_CHEESE]);
  assert.equal(texts(f).filter(line => line === "You pour a tiny drop of rat poison on the cheese.").length, 1);
});

for (const reverse of [false, true]) test(`noted cheese gets the normal refusal and leaves plain cheese alone (note first: ${reverse})`, async (t) => {
  const f = actor(t, { stage: 8, at: [3267, 3379, 0], items: [I.RAT_POISON, I.CHEESE_2, I.CHEESE] });
  const poison = { slot: 0, itemId: I.RAT_POISON };
  const note = { slot: 1, itemId: I.CHEESE_2 };
  await h.dispatch(f, { type: "inventory_use_on", ...(reverse ? note : poison),
    target: { kind: "inventory", ...(reverse ? poison : note) } });
  assert.deepEqual(f.player.getInventory().getItems().slice(0, 3).map(item => item.getId()), [I.RAT_POISON, I.CHEESE_2, I.CHEESE]);
  assert.equal(amount(f, I.POISONED_CHEESE), 0);
  assert.equal(texts(f).filter(line => line === "Nothing interesting happens.").length, 1);
});

test("baiting a hole consumes the clicked cheese even if another comes first", async (t) => {
  const f = await upstairs(t, 8, [I.POISONED_CHEESE, I.POISONED_CHEESE]);
  f.messages.length = 0;
  await use(f, I.POISONED_CHEESE, Warehouse.HOLES[0], 1);
  assert.deepEqual(f.player.getInventory().getItems().slice(0, 2).map(item => item.getId()), [I.POISONED_CHEESE, -1]);
});

test("poisoned cheese at the four holes sets their bits, takes the cheese and ends the job with the last", async (t) => {
  const f = await upstairs(t, 8, Array(4).fill(I.POISONED_CHEESE));
  for (const [index, id] of Warehouse.HOLES.entries()) {
    f.messages.length = 0;
    f.said.length = 0;
    await use(f, I.POISONED_CHEESE, id);
    const placed = f.tick;
    await h.converse(f, async () => { for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f); });
    assert.equal(texts(f)[0], "You place the poisoned cheese near the rat hole.");
    assert.match(texts(f)[1], /^You hear the scuttling/);
    assert.ok(f.said.length > 0 && f.said[0].tick - placed <= 5, "the player's line follows");
    assert.equal(varbit(f, 1406 + index), 1);
    assert.equal(amount(f, I.POISONED_CHEESE), 3 - index);
  }
  assert.equal(varbit(f, 1405), 15);
  assert.equal(varbit(f, 1404), 55);
  assert.equal(h.stage(f), 9);
});

test("a logout before the player's line keeps the hole poisoned; the fourth one ends the job at login", async (t) => {
  const f = await upstairs(t, 8, [I.POISONED_CHEESE]);
  f.player.setAttribute("quest.ratcatchers.holes", 7);
  f.messages.length = 0;
  await use(f, I.POISONED_CHEESE, 10349);
  assert.equal(h.stage(f), 8);
  f.player.getArea().leave(f.player, true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(h.stage(f), 9);
});

test("plain cheese or anything else at a hole is refused and kept", async (t) => {
  const f = await upstairs(t, 8, [I.CHEESE]);
  const lines = await h.converse(f, () => use(f, I.CHEESE, Warehouse.HOLES[0]));
  assert.ok(lines.length > 0);
  assert.equal(amount(f, I.CHEESE), 1);
  assert.equal(h.stage(f), 8);
});

const CAREFUL = "Be careful in there, cat!", NASTY = "Go get that nasty rat, don't back down!";
/** Math.random for the fight alone: `lands(who)` says whether a blow does, and one that lands does its maximum. */
function rolls(t, lands) {
  const original = Math.random;
  let damage = false, blow = 0;
  Math.random = () => {
    if (!new Error().stack.includes("at blow ")) return original();
    if (damage) { damage = false; return 0.999; }
    damage = lands(blow++ % 2 === 0 ? "rat" : "cat");
    return damage ? 0 : 0.999;
  };
  t.after(() => { Math.random = original; });
}
async function fight(t, order, lands = () => false) {
  const f = await upstairs(t, 12, [CAT, I.SALMON, I.SALMON]);
  rolls(t, lands);
  f.lines = await h.converse(f, () => use(f, CAT, Warehouse.WALL_HOLE), ["Yes", order]);
  assert.equal(amount(f, CAT), 0, "the cat is through the wall");
  f.messages.length = 0;
  return f;
}
function bottomless(f, uses) {
  const item = new h.core.Item(I.BOTTOMLESS_MILK_BUCKET, 1);
  item.setMetaValue("bottomless-milk", { uses, type: I.BUCKET_OF_MILK });
  f.player.getInventory().add(item, false);
}
const usesLeft = (f) => f.player.getInventory().getItems().find((item) => item?.getId?.() === I.BOTTOMLESS_MILK_BUCKET)?.getMetaValue("bottomless-milk")?.uses;
const catsLeft = (f) => amount(f, CAT) + (f.player.getAttribute("pets:current")?.isRegistered?.() ? 1 : 0);

test("the accuracy and damage of a blow", () => {
  assert.equal(Warehouse.blow({ attack: 4, maxHit: 1 }, { defence: 0 }, () => 0.999), 0);
  const roll = [0, 0.999];
  assert.equal(Warehouse.blow({ attack: 4, maxHit: 1 }, { defence: 0 }, () => roll.shift()), 1);
  assert.ok(Warehouse.accuracy(4, 0) > Warehouse.accuracy(4, 2));
});

test("the order sets whether the cat may withdraw (varbit 1403)", async (t) => {
  assert.equal(varbit(await fight(t, CAREFUL), 1403), 1);
  assert.equal(varbit(await fight(t, NASTY), 1403), 0);
});

test("the cat kills the King Rat: the message, the stage and the cat back once", async (t) => {
  const f = await fight(t, NASTY, (who) => who === "cat");
  const jingle = t.mock.method(f.player.getPacketSender(), "sendJingle");
  h.ticks(f, 60);
  assert.ok(texts(f).includes("The rat is dead!"));
  assert.deepEqual(jingle.mock.calls.map((call) => call.arguments), [[123, 9333]]);
  assert.equal(h.stage(f), 13);
  assert.equal(varbit(f, 1404), 85);
  assert.equal(catsLeft(f), 1);
});

test("a careful cat flees on its last hitpoint and comes back; one told not to back down dies", async (t) => {
  const careful = await fight(t, CAREFUL, (who) => who === "rat");
  h.ticks(careful, 60);
  assert.ok(texts(careful).concat(careful.said.map((line) => line.text)).some((text) => /flees from the king rat/.test(text)));
  assert.equal(catsLeft(careful), 1);
  assert.equal(h.stage(careful), 12);
  const nasty = await fight(t, NASTY, (who) => who === "rat");
  h.ticks(nasty, 60);
  assert.equal(catsLeft(nasty), 0);
  assert.equal(h.stage(nasty), 12);
});

// 75de82ea56fc48e0b32bb926a1108aaa t4225-4226: the cat answers on the feed tick and is healed for the next hit.
test("feeding just before a King Rat hit saves a careful cat from fleeing", async (t) => {
  const f = await fight(t, CAREFUL, (who) => who === "rat");
  const hits = t.mock.method(h.core.NPC.prototype, "showHitsplat");
  const catHp = () => hits.mock.calls.filter((call) => call.arguments[2]?.max === 6).map((call) => call.arguments[2].current);
  for (let i = 0; i < 24 && catHp().at(-1) !== 2; i++) h.tick(f);
  assert.equal(catHp().at(-1), 2);
  h.ticks(f, 2);
  const say = t.mock.method(h.core.NPC.prototype, "forceChat");
  await use(f, I.SALMON, Warehouse.WALL_HOLE);
  assert.equal(amount(f, I.SALMON), 1);
  const answered = say.mock.calls.some((call) => call.arguments[0] === "Meoow!");
  h.tick(f);
  assert.equal(catHp().at(-1), 5, "the next blow takes one from full health");
  assert.ok(answered, "the cat answered when the fish was taken");
  h.ticks(f, 4);
  assert.equal(catHp().at(-1), 4, "the cat stayed in the fight");
});

test("fish through the wall heals the cat: fed in time it outlives the blows that would have killed it", async (t) => {
  const f = await fight(t, NASTY, (who) => who === "rat");
  h.ticks(f, 16);
  await use(f, I.SALMON, Warehouse.WALL_HOLE);
  assert.equal(amount(f, I.SALMON), 1);
  assert.ok(texts(f).includes("You drop some supplies through the broken wall to help your cat."));
  h.ticks(f, 14);
  assert.ok(!f.said.some((line) => /killed|died/i.test(line.text)), "still fighting at tick 30");
});

test("fish through the wall is a meal for a kitten: its 24 minutes start again; a leaping trout isn't taken", async (t) => {
  const KITTEN = 1555, MINUTE = 60_000;
  const f = await upstairs(t, 12, [KITTEN, I.SALMON, I.LEAPING_TROUT]);
  rolls(t, () => false);
  f.player.setAttribute("pets:cat", { stage: "kitten", growth: 0, hungerAt: Date.now() + MINUTE, hungerStage: 2, attentionAt: Date.now() + 40 * MINUTE });
  await h.converse(f, () => use(f, KITTEN, Warehouse.WALL_HOLE), ["Yes", NASTY]);
  h.ticks(f, 16);
  await use(f, I.LEAPING_TROUT, Warehouse.WALL_HOLE);
  assert.deepEqual([amount(f, I.LEAPING_TROUT), f.player.getAttribute("pets:cat").hungerStage], [1, 2]);
  await use(f, I.SALMON, Warehouse.WALL_HOLE);
  const { hungerAt, hungerStage } = f.player.getAttribute("pets:cat");
  assert.deepEqual([amount(f, I.SALMON), Math.round((hungerAt - Date.now()) / MINUTE), hungerStage], [0, 24, 0]);
});

test("a bucket of milk heals the cat too, and the bucket comes back; bread is refused", async (t) => {
  const f = await fight(t, NASTY, (who) => who === "rat");
  h.ticks(f, 16);
  for (const id of [I.BUCKET_OF_MILK, I.BREAD]) f.player.getInventory().add(new h.core.Item(id, 1), false);
  await use(f, I.BUCKET_OF_MILK, Warehouse.WALL_HOLE);
  await use(f, I.BREAD, Warehouse.WALL_HOLE);
  assert.deepEqual([I.BUCKET_OF_MILK, I.BUCKET, I.BREAD].map((id) => amount(f, id)), [0, 1, 1]);
});

test("a bottomless bucket heals it for one use", async (t) => {
  const f = await fight(t, NASTY, (who) => who === "rat");
  h.ticks(f, 16);
  bottomless(f, 10);
  await use(f, I.BOTTOMLESS_MILK_BUCKET, Warehouse.WALL_HOLE);
  assert.ok(texts(f).includes("You drop some supplies through the broken wall to help your cat."));
  assert.equal(usesLeft(f), 9);
});

test("leaving before the box says the cat died forgets the cat as the box does", async (t) => {
  const record = { stage: "cat", growth: 5, ratsCaught: 44 };
  const doomed = async () => {
    const f = await fight(t, NASTY, (who) => who === "rat");
    f.player.setRegistered(true);
    f.player.setAttribute("pets:cat", record);
    return f;
  };
  const known = (f) => f.player.getAttribute("pets:cat") ?? null;
  const first = await doomed();
  let ticks = 0;
  while (known(first) && ticks < 80) { h.tick(first); ticks++; }
  assert.equal(known(first), null, "forgotten with the box");
  const f = await doomed();
  h.ticks(f, ticks - 1);
  assert.ok(known(f), "a tick before the box");
  f.player.getArea().leave(f.player, false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(known(f), null);
  assert.equal(catsLeft(f), 0);
});

// ---- another pet at the player's heels ----

const KITTEN = 1555, HELLCAT = 7582;
/** The fight with a kitten following: cats in the backpack and on the floor, and the follower's item. */
async function accompanied(t, order, lands) {
  const f = await upstairs(t, 12, [CAT]);
  h.PM.emitCustomEvent("pets:summon", { player: f.player, itemId: KITTEN });
  h.ticks(f, 2);
  f.kitten = f.player.getAttribute("pets:current");
  assert.ok(f.kitten?.isRegistered(), "the kitten follows");
  f.player.setAttribute("pets:cat", { ...f.player.getAttribute("pets:cat"), growth: 200 });
  rolls(t, lands ?? (() => false));
  await h.converse(f, () => use(f, CAT, Warehouse.WALL_HOLE), ["Yes", order]);
  assert.equal(amount(f, CAT), 0);
  f.player.setRegistered(true);
  return f;
}
const kittenStays = (f) => {
  assert.ok(f.player.getAttribute("pets:current") === f.kitten && f.kitten.isRegistered(), "the kitten still follows");
  assert.equal(f.player.getAttribute("pets:cat")?.growth, 200);
};

test("with another pet out the cat comes back once, to the backpack: a win, Call follower, the ladder", async (t) => {
  const won = await accompanied(t, NASTY, (who) => who === "cat");
  h.ticks(won, 60);
  assert.equal(h.stage(won), 13);
  assert.equal(amount(won, CAT), 1);
  kittenStays(won);
  const called = await accompanied(t, CAREFUL);
  h.PM.emitCustomEvent("follower:call", { player: called.player, handled: false });
  h.ticks(called, 5);
  assert.equal(amount(called, CAT), 1);
  kittenStays(called);
  const left = await accompanied(t, CAREFUL);
  const [x, y] = left.at(3268, 3379);
  await h.dispatch(left, { type: "object_option", id: 11795, x, y, clickType: 1 });
  h.ticks(left, 12);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(amount(left, CAT), 1);
});

test("a logout in the fight with another pet out: both are back after the login", async (t) => {
  const f = await accompanied(t, CAREFUL);
  f.player.getArea().leave(f.player, true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.setRegistered(false);
  await new Promise((resolve) => setImmediate(resolve));
  f.player.setRegistered(true);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 4);
  const pet = f.player.getAttribute("pets:current");
  const held = [...(pet?.isRegistered?.() ? [pet.getId()] : [])];
  const kittenNpc = f.kitten.getId(), kittens = amount(f, KITTEN) + (held.includes(kittenNpc) ? 1 : 0);
  const grown = amount(f, CAT) + (pet?.isRegistered?.() && pet.getId() !== kittenNpc ? 1 : 0);
  assert.deepEqual([kittens, grown], [1, 1]);
});

test("a cat killed in there leaves the following kitten's growth alone", async (t) => {
  const f = await accompanied(t, NASTY, (who) => who === "rat");
  h.ticks(f, 80);
  assert.equal(amount(f, CAT), 0, "the cat is dead");
  assert.equal(f.player.getAttribute("quest.ratcatchers.fighting-cat") || 0, 0);
  kittenStays(f);
});

test("a hellcat calls Miaooow! through the wall and as it comes back, a cat Meeeew! (1003250 ticks 5157 and 5353)", async (t) => {
  const { NPC } = h.core;
  for (const [item, line] of [[HELLCAT, "Miaooow!"], [CAT, "Meeeew!"]]) {
    const f = await upstairs(t, 12, [item]);
    f.player.setRegistered(true);
    rolls(t, (who) => who === "cat");
    const heard = [], say = NPC.prototype.forceChat;
    NPC.prototype.forceChat = function (text) { heard.push(text); return say.call(this, text); };
    try {
      await h.converse(f, () => use(f, item, Warehouse.WALL_HOLE), ["Yes", CAREFUL]);
      h.ticks(f, 80);
    } finally { NPC.prototype.forceChat = say; }
    assert.deepEqual(heard.filter((text) => text === "Miaooow!" || text === "Meeeew!"), [line, line]);
  }
});

test("Call follower on the worn tab calls the cat out of the fight", async (t) => {
  const f = await fight(t, CAREFUL);
  f.player.setRegistered(true);
  const request = { player: f.player, handled: false };
  h.PM.emitCustomEvent("follower:call", request);
  assert.equal(request.handled, true);
  assert.equal(catsLeft(f), 1);
  h.ticks(f, 40);
  assert.equal(h.stage(f), 12);
  assert.equal(catsLeft(f), 1);
});

test("climbing down withdraws the cat", async (t) => {
  const f = await fight(t, CAREFUL);
  f.player.setRegistered(true);
  const [x, y] = f.at(3268, 3379);
  await h.dispatch(f, { type: "object_option", id: 11795, x, y, clickType: 1 });
  h.ticks(f, 12);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(tile(f), [3267, 3379, 0]);
  assert.ok(f.player.getPrivateArea() === null);
  assert.equal(catsLeft(f), 1);
  assert.equal(f.player.getAttribute("quest.ratcatchers.fighting-cat") || 0, 0);
  const cat = f.player.getAttribute("pets:current");
  await h.dispatch(f, { type: "npc_option", index: cat.getIndex(), clickType: cat.getCurrentDefinition(f.player).getActions().indexOf("Pick-up") + 1 });
  h.ticks(f, 6);
  assert.equal(amount(f, CAT), 1, "picked up at once");
});

test("a logout in the fight keeps the cat for the next login, and leaves none behind in the world", async (t) => {
  const f = await fight(t, CAREFUL);
  f.player.setRegistered(true);
  // As World takes a player out: their area first.
  f.player.getArea().leave(f.player, true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.setRegistered(false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(catsLeft(f), 0);
  assert.equal(f.player.getAttribute("quest.ratcatchers.fighting-cat"), CAT);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(catsLeft(f), 1);
  assert.equal(f.player.getAttribute("quest.ratcatchers.fighting-cat"), 0);
});

// ---- the rats ----

/** A catch as the Pets plugin reports it, and the follow-up it plays once the rat is gone. */
function catchRat(f, id, name, at) {
  const cat = f.cat ??= h.spawn(f, 1619, [at[0] + 1, at[1], at[2]]);
  const event = { player: f.player, cat, location: new h.core.Location(...at), verminId: id, verminName: name, followUp: null };
  h.PM.emitCustomEvent("pets:vermin-caught", event);
  return event;
}

test("eight sewer rats: the counter climbs, the eighth sends 15 and the cat speaks; other rats do not count", (t) => {
  const f = actor(t, { stage: 2, at: [3250, 9860, 0], items: [CAT] });
  catchRat(f, 2854, "Rat", [3200, 3400, 0]);
  catchRat(f, 2510, "Giant rat", [3250, 9860, 0]);
  assert.equal(varbit(f, 1423) ?? 0, 0);
  for (let count = 1; count < 8; count++) {
    assert.equal(catchRat(f, 2854, "Rat", [3250, 9860, 0]).followUp, null);
    assert.equal(varbit(f, 1423), count);
  }
  const last = catchRat(f, 2854, "Rat", [3250, 9860, 0]);
  assert.equal(varbit(f, 1404), 15);
  last.followUp();
  h.tick(f);
  assert.ok(h.shown(f), "the cat has something to say");
  assert.equal(h.stage(f), 2, "the sisters are told first");
});

test("the mansion's six rats each hide for the player who caught them, and the sixth sends 35", (t) => {
  const f = actor(t, { stage: 5, at: [2860, 5095, 1] });
  for (let index = 0; index < 6; index++) {
    catchRat(f, 6224 + index, "Rat", [2860, 5095, 1]);
    assert.equal(varbit(f, 1424 + index), 1);
    if (index < 5) assert.equal(varbit(f, 1423), index + 1);
  }
  assert.equal(h.stage(f), 6);
  assert.equal(varbit(f, 1404), 35);
});

test("a wielded rat pole is offered each rat until it holds six", async (t) => {
  const f = actor(t, { stage: 22, at: [3267, 3379, 0] });
  const slot = h.core.Equipment.WEAPON_SLOT;
  assert.equal(catchRat(f, 2854, "Rat", [3267, 3379, 0]).followUp, null, "no pole, no question");
  f.player.getEquipment().setItem(slot, new h.core.Item(6778, 1));
  catchRat(f, 2854, "Rat", [3267, 3379, 0]).followUp();
  await h.choose(f, "Yes.");
  assert.equal(f.player.getEquipment().get(slot).getId(), 6779);
  assert.ok(texts(f).includes("You add a rat to the pole."));
  assert.equal(catchRat(f, 2854, "Rat", [3267, 3379, 0]).followUp, null, "a full pole takes no more");
});

test("the directions lead from Ardougne to the mansion's gates, and nowhere from elsewhere", async (t) => {
  const read = async (at, cat = [CAT]) => {
    const f = actor(t, { stage: 4, at, items: [I.DIRECTIONS, ...cat] });
    await h.converse(f, async () => {
      await h.dispatch(f, { type: "inventory_action", itemId: I.DIRECTIONS, slot: 0, widgetId: 149 << 16, option: "Read", optionIndex: 1 });
    }, ["Follow the directions to the house."]);
    h.ticks(f, 8);
    return f;
  };
  assert.deepEqual(tile(await read([2563, 3320, 0])), [2848, 5064, 0]);
  assert.deepEqual(tile(await read([3267, 3379, 0])), [3267, 3379, 0]);
  assert.deepEqual(tile(await read([2563, 3320, 0], [])), [2563, 3320, 0], "not without a grown cat");
});

// ---- the mansion's ways in and out ----

const click = (f, id, [x, y], clickType = 1) => h.dispatch(f, { type: "object_option", id, x, y, clickType });

test("climbing a trellis lands upstairs, sends 30 and moves the checkpoint north", async (t) => {
  const f = actor(t, { stage: 4, at: [2844, 5106, 0] });
  await click(f, 10323, [2844, 5105]);
  h.ticks(f, 5);
  assert.deepEqual(tile(f), [2844, 5104, 1]);
  assert.equal(h.stage(f), 5);
  assert.equal(varbit(f, 1404), 30);
  h.tick(f);
  h.spawn(f, 1008, [2846, 5104, 1]);
  h.ticks(f, 7);
  assert.deepEqual(tile(f), [2846, 5111, 0], "caught upstairs: back to the trellis, not to the gates");
});

test("the gates ask first; staying says so, leaving goes back to Ardougne", async (t) => {
  const stay = actor(t, { stage: 4, at: [2848, 5065, 0] });
  await h.converse(stay, () => click(stay, 10318, [2848, 5064]), ["No I've changed my mind."]);
  assert.ok(texts(stay).includes("You decide to stay in the garden."));
  const leave = actor(t, { stage: 4, at: [2848, 5065, 0] });
  await h.converse(leave, () => click(leave, 10318, [2848, 5064]), ["Yes, let's get out of here!"]);
  h.ticks(leave, 6);
  assert.deepEqual(tile(leave), [2662, 3304, 0]);
  assert.equal(leave.player.getMovementQueue().isMovementBlocked(), false);
});

test("a tree in the garden is not chopped", async (t) => {
  const f = actor(t, { stage: 4, at: [2841, 5071, 0], items: [I.BRONZE_AXE] });
  await click(f, 1276, [2841, 5072]);
  h.ticks(f, 4);
  assert.ok(texts(f).some((text) => text.startsWith("If you cut down this tree")), JSON.stringify(texts(f)));
});

test("Ali Morrisane looks away for a player who has finished The Feud, and only then", (t) => {
  const seen = (done) => {
    const f = actor(t, { stage: 4, at: [2846, 5067, 0], done: ["gertrudes_cat", "ictlharins_little_helper", ...done] });
    h.tick(f);
    const ali = h.spawn(f, 4585, [2844, 5067, 0]);
    h.ticks(f, 3);
    h.core.World.getNpcs().remove(ali);
    return texts(f);
  };
  assert.ok(seen(["the_feud"]).some((text) => text.startsWith("Ali Morrisane spots you")));
  assert.ok(!seen([]).some((text) => text.startsWith("Ali Morrisane spots you")));
});

test("Remove-rat takes one rat off the pole; an empty pole has none to take", async (t) => {
  const f = actor(t, { stage: 2, at: [3250, 9860, 0] });
  const [empty, one, two] = [6773, 6774, 6775];
  const remove = (itemId) => h.dispatch(f, { type: "inventory_action", slot: 0, itemId, widgetId: 149 << 16, option: "Remove-rat", optionIndex: 2 });
  f.player.getInventory().setItem(0, new h.core.Item(two, 1));
  await remove(two);
  assert.equal(amount(f, one), 1);
  await remove(one);
  await remove(empty);
  assert.equal(amount(f, empty), 1);
});

test("the manual's Read leaves another item called Book to its own quest", async (t) => {
  const arrav = require("../plugins/quests/QuestRuntime").getRegisteredQuests().findLast((quest) => quest.key === "shield_of_arrav");
  const f = actor(t, { at: [2830, 5070, 0], items: [I.BOOK] });
  arrav.setStage(f.player, 1);
  await h.dispatch(f, { type: "inventory_action", itemId: I.BOOK, slot: 0, widgetId: 149 << 16, option: "Read", optionIndex: 1 });
  assert.equal(arrav.getStage(f.player), 2, "the Shield of Arrav book was read");
});
