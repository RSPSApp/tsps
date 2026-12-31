// From server/ after `yarn build`: node --test tests/crab-trapping.test.cjs
// Crab trapping (Wiki: Crab trapping, Crab trap (baited), Red crab (Hunter); rsprox captures of others' traps on the
// Pandemonium: rsprox.net 3834, rsprox.com e4743648..., fd0bac44...; crushing crabs: rsprox.net 4100). Real plugins, cache and map; every click is a packet.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Crabs = require("../plugins/skills/hunter/Crabs.Hunter");

/** The Pandemonium's five traps, one on the Great Conch and one on the Crown Jewel: [loc, x, y]. */
const TRAPS = [[58884, 3033, 2978], [58885, 3035, 2975], [58886, 3037, 2974], [58887, 3036, 2972], [58888, 3037, 2970]];
const BLUE = [58891, 3213, 2516], RAINBOW = [58903, 1759, 2666];
const ALL_TRAPS = [...TRAPS, BLUE, RAINBOW];
const OP = { build: 1, bait: 1, empty: 1 };
const UNBUILT = 0, BUILT = 1, BAITED = 2, FULL = 3;
const LID = 13147, EMERGE = 12545, CAUGHT = 12544, PICKUP = 827, GRIND = 11095, GRIND_SOUND = 2608;
let core, I, N, Skill;

before(async () => {
  await h.setup([[3010, 2960], [3050, 2995], [3213, 2516], [3251, 2433], [1759, 2666]], { definitions: true });
  h.key = "pandemonium";
  core = h.core;
  ({ ItemIdentifiers: I, NpcIdentifiers: N, Skill } = core);
});
after(() => h.teardown());

const xpOf = (f, skill) => f.player.getSkillManager().getExperience(skill);
const count = (f, id) => f.player.getInventory().getAmount(id);
const give = (f, id, amount = 1) => f.player.getInventory().adds(id, amount);
const value = (f, trap) => f.player.getPacketSender().getVarbit(core.CacheDefinitions.getObject(trap[0]).transformVarbit);
const texts = (f) => f.messages.map((m) => String(m.text));

function setLevel(f, skill, level, boosted = level) {
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(skill, level).setExperience(skill, core.SkillManager.getExperienceForLevel(level));
  skills.setCurrentLevel(skill, boosted, false);
}

function actor(t, { at = [3034, 2976], hunter = 99, built = [], items = [] } = {}) {
  const f = h.actor(t, { at: [...at, 0], done: [] });
  setLevel(f, Skill.HUNTER, hunter);
  setLevel(f, Skill.CONSTRUCTION, 50);
  setLevel(f, Skill.COOKING, 99);
  if (built.length) f.player.setAttribute(Crabs.ATTRIBUTE, Object.fromEntries(built.map(([id]) => [id, { value: BUILT }])));
  for (const [id, amount] of items) give(f, id, amount);
  f.locs = [];
  f.synths = [];
  f.crabs = [];
  const sender = f.player.getPacketSender();
  for (const [method, note] of [["sendObjectAnimation", (o, a) => ["anim", o.getId(), a.getId()]], ["sendObjectRemoval", (o) => ["del", o.getId()]], ["sendObject", (o) => ["add", o.getId()]]]) {
    const send = sender[method].bind(sender);
    sender[method] = (...args) => { if (TRAPS.some(([id]) => id === args[0].getId())) f.locs.push([f.tick, ...note(...args)]); return send(...args); };
  }
  const synth = sender.sendSound.bind(sender);
  sender.sendSound = (id, volume, delay) => { f.synths.push([f.tick, id, delay]); return synth(id, volume, delay); };
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  turn(f);
  f.messages.length = 0;
  return f;
}

/** Runs the world's ticks for `f`, and for the players in `also` beside it, with the crabs that came up for them. */
function turn(f, ticks = 1, also = []) {
  for (let i = 0; i < ticks; i++) {
    h.tick(f);
    for (const other of also) { other.tick = f.tick; other.player.getSession().flushClient(core.World.processCycle); }
    for (const npc of core.World.getNpcs()) {
      if (npc?.getOwner() !== f.player || npc.getId() < N.RED_CRAB || npc.getId() > N.RAINBOW_CRAB_3 || f.npcs.includes(npc)) continue;
      const crab = { npc, tick: f.tick, from: npc.getLocation().clone(), steps: [], animations: [[f.tick, npc.getAnimation()?.getId()]] };
      const animate = npc.performAnimation.bind(npc);
      const distance = () => Math.min(...ALL_TRAPS.map(([, x, y]) => Math.abs(npc.getLocation().getX() - x) + Math.abs(npc.getLocation().getY() - y)));
      npc.performAnimation = (animation) => { crab.animations.push([f.tick, animation.getId()]); crab.beside = distance(); crab.faces = npc.getPositionToFace()?.toString(); return animate(animation); };
      f.crabs.push(crab);
      f.npcs.push(npc);
    }
    for (const { npc, steps } of f.crabs) {
      if (!npc.isRegistered()) continue;
      const at = npc.getLocation().toString();
      npc.process(); npc.resetUpdating();
      if (npc.getLocation().toString() !== at) steps.push(f.tick);
    }
    for (const npc of core.World.getRemoveNPCQueue().splice(0)) core.World.getNpcs().remove(npc);
  }
}

/** Sends the click and walks up to the trap; returns with the tick it was handled on run. */
async function click(f, [id, x, y], clickType = 1) {
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
  turn(f);
}
const until = (f, done, limit = 60) => { for (let i = 0; i < limit && !done(); i++) turn(f); assert.ok(done(), `in ${limit} ticks; ${texts(f).slice(-3)}`); };
const beside = (f, [, x, y]) => {
  for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
    const tile = new core.Location(x + dx, y + dy, 0);
    if (core.RegionManager.blocked(tile, null)) continue;
    f.player.getMovementQueue().reset();
    f.player.setLocation(tile);
    f.player.needsPlacement = false;
    turn(f); // clicks are dropped on the tick of a long move
    return;
  }
  assert.fail("no free tile beside the trap");
};
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const use = async (f, a, b) => {
  await f.connection.dispatch([{ type: "inventory_use_on", slot: slotOf(f, a), itemId: a, target: { kind: "inventory", slot: slotOf(f, b), id: b } }]);
  turn(f);
};
const lids = (f) => f.locs.filter(([, kind]) => kind === "anim").map(([tick, , id, seq]) => [tick, id, seq]);

test("a hole becomes a trap in 4 ticks with the best nails carried, dragon ones too, for 30 Construction XP", async (t) => {
  const f = actor(t, { items: [[I.SAW, 1], [I.HAMMER, 1], [I.PLANK, 1], [I.BRONZE_NAILS, 5], [I.DRAGON_NAILS, 5]] });
  const xp = xpOf(f, Skill.CONSTRUCTION);
  beside(f, TRAPS[0]);
  await click(f, TRAPS[0], OP.build);
  turn(f, 6);
  assert.deepEqual([value(f, TRAPS[0]), count(f, I.PLANK), f.animations.length], [UNBUILT, 1, 0], "no bucket: nothing starts and nothing is used");
  assert.match(texts(f).at(-1), /bucket/);
  give(f, I.BUCKET);
  await click(f, TRAPS[0], OP.build);
  turn(f, 3);
  assert.equal(value(f, TRAPS[0]), UNBUILT);
  turn(f);
  assert.equal(value(f, TRAPS[0]), BUILT);
  assert.deepEqual([I.PLANK, I.BUCKET, I.DRAGON_NAILS, I.BRONZE_NAILS, I.SAW].map((id) => count(f, id)), [0, 0, 3, 5, 1]);
  assert.equal(xpOf(f, Skill.CONSTRUCTION) - xp, 30);
});

for (const [index, trap] of TRAPS.entries()) {
  const lidTicks = [18, 18, 19, 18, 19][index];
  test(`the Pandemonium's trap ${index + 1}: the lid falls ${lidTicks} ticks after the bait and the trap is full 3 ticks later`, async (t) => {
    const f = actor(t, { built: [trap], items: [[I.FISH_OFFCUTS, 5]] });
    beside(f, trap);
    await click(f, trap, OP.bait);
    const baited = f.tick;
    assert.deepEqual([value(f, trap), count(f, I.FISH_OFFCUTS)], [BAITED, 4]);
    assert.deepEqual(f.animations.at(-1), { tick: baited, id: PICKUP });
    turn(f, lidTicks - 1);
    assert.deepEqual(lids(f), []);
    turn(f);
    assert.deepEqual(lids(f), [[baited + lidTicks, trap[0], LID]]);
    const [crab] = f.crabs;
    assert.deepEqual([f.crabs.length, crab.npc.getId(), crab.tick - baited], [1, N.RED_CRAB, 12]);
    const [, x, y] = trap;
    assert.equal(Math.max(Math.abs(crab.from.getX() - x), Math.abs(crab.from.getY() - y)), lidTicks - 15, "it comes up a walk away");
    assert.deepEqual(crab.steps.map((tick) => tick - baited), lidTicks === 19 ? [15, 16, 17] : [15, 16], "it walks 15 ticks after the bait");
    assert.deepEqual(crab.animations, [[baited + 12, EMERGE], [baited + lidTicks - 1, CAUGHT]], "it emerges, and drops a tick before the lid");
    assert.equal(crab.faces, new core.Location(trap[1], trap[2], 0).toString(), "towards the trap");
    assert.equal(crab.beside, 1, "straight beside the trap as its animation starts");
    assert.equal(crab.npc.getLocation().toString(), new core.Location(x, y, 0).toString(), "and on it as the lid falls");
    assert.equal(crab.npc.isOwnerOnly?.() ?? true, true);
    turn(f, 2);
    assert.equal(value(f, trap), BAITED);
    turn(f);
    assert.equal(value(f, trap), FULL);
    assert.equal(crab.npc.isRegistered(), false, "the crab is in the trap");
  });
}

test("emptying gives the crab and its XP at once, and the trap baits itself 3 ticks later or sooner with a click", async (t) => {
  const trap = TRAPS[0], f = actor(t, { built: [trap], items: [[I.FISH_OFFCUTS, 5]] });
  beside(f, trap);
  await click(f, trap, OP.bait);
  until(f, () => value(f, trap) === FULL);
  const xp = xpOf(f, Skill.HUNTER);
  // The boost has worn off: neither the emptying nor the automatic bait looks at the level.
  setLevel(f, Skill.HUNTER, 1);
  await click(f, trap, OP.empty);
  const emptied = f.tick;
  assert.deepEqual([count(f, I.RED_CRAB_2), value(f, trap)], [1, BUILT]);
  assert.equal(xpOf(f, Skill.HUNTER) - core.SkillManager.getExperienceForLevel(1), 64);
  assert.ok(xp > 0);
  assert.deepEqual(f.locs.slice(-2), [[emptied, "del", trap[0]], [emptied, "add", trap[0]]], "the loc is sent again, lid up");
  turn(f, 2);
  assert.equal(value(f, trap), BUILT);
  turn(f);
  assert.deepEqual([value(f, trap), count(f, I.FISH_OFFCUTS)], [BAITED, 3]);
  setLevel(f, Skill.HUNTER, 21);
  until(f, () => value(f, trap) === FULL);
  await click(f, trap, OP.empty);
  await click(f, trap, OP.bait);
  assert.deepEqual([value(f, trap), count(f, I.FISH_OFFCUTS)], [BAITED, 2], "the tick after");
  turn(f, 5);
  assert.equal(count(f, I.FISH_OFFCUTS), 2, "and not twice");
});

test("a walk stops the automatic bait, and a trap without bait stays empty", async (t) => {
  const trap = TRAPS[0], f = actor(t, { built: [trap], items: [[I.FISH_OFFCUTS, 2]] });
  beside(f, trap);
  await click(f, trap, OP.bait);
  until(f, () => value(f, trap) === FULL);
  await click(f, trap, OP.empty);
  const [x, y] = [f.player.getLocation().getX(), f.player.getLocation().getY()];
  const [dx, dy] = [[-1, 0], [1, 0], [0, -1], [0, 1]].find(([ax, ay]) => !core.RegionManager.blocked(new core.Location(x + ax, y + ay, 0), null));
  await f.connection.dispatch([{ type: "move", worldX: x + dx, worldY: y + dy, modifierFlags: 0, run: false }]);
  turn(f, 6);
  assert.notDeepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [x, y]);
  assert.deepEqual([value(f, trap), count(f, I.FISH_OFFCUTS)], [BUILT, 1]);
  beside(f, trap);
  await click(f, trap, OP.bait);
  until(f, () => value(f, trap) === FULL);
  await click(f, trap, OP.empty);
  turn(f, 5);
  assert.deepEqual([value(f, trap), count(f, I.RED_CRAB_2)], [BUILT, 2]);
  await click(f, trap, OP.bait);
  assert.equal(value(f, trap), BUILT);
  assert.match(texts(f).at(-1), /fish offcuts/);
});

test("the bait can't be taken out again, and a full pack leaves the crab in the trap", async (t) => {
  const trap = TRAPS[0], f = actor(t, { built: [trap], items: [[I.FISH_OFFCUTS, 1]] });
  beside(f, trap);
  await click(f, trap, OP.bait);
  await click(f, trap, OP.empty);
  assert.equal(value(f, trap), BAITED);
  until(f, () => value(f, trap) === FULL);
  give(f, I.PLANK, 28);
  await click(f, trap, OP.empty);
  assert.deepEqual([value(f, trap), count(f, I.RED_CRAB_2)], [FULL, 0]);
  assert.equal(texts(f).at(-1), "You don't have enough inventory space. You need 1 more free slot.");
});

test("someone nearby sees the lid fall and lift, never the crab", async (t) => {
  const trap = TRAPS[1], f = actor(t, { built: [trap], items: [[I.FISH_OFFCUTS, 1]] });
  const other = actor(t, { at: [3034, 2979] });
  core.World.shouldRunNetworkUpdates && t.mock.method(core.World, "shouldRunNetworkUpdates", () => true);
  beside(f, trap);
  await click(f, trap, OP.bait);
  for (let i = 0; i < 40 && value(f, trap) !== FULL; i++) turn(f, 1, [other]);
  assert.deepEqual(lids(other).map(([, id, seq]) => [id, seq]), [[trap[0], LID]]);
  assert.equal(value(other, trap) ?? UNBUILT, UNBUILT);
  assert.deepEqual([f, other].map(({ player }) => f.crabs[0].npc.canBeObservedBy(player)), [true, false]);
  await click(f, trap, OP.empty);
  assert.deepEqual(other.locs.slice(-2).map(([, kind, id]) => [kind, id]), [["del", trap[0]], ["add", trap[0]]]);
});

test("two traps at 21, five at 80, and a trap needs its crab's level", async (t) => {
  const f = actor(t, { hunter: 20, built: TRAPS, items: [[I.FISH_OFFCUTS, 10]] });
  beside(f, TRAPS[0]);
  await click(f, TRAPS[0], OP.bait);
  assert.equal(value(f, TRAPS[0]), BUILT);
  assert.match(texts(f).at(-1), /21/);
  const baited = async () => { for (const trap of TRAPS) { beside(f, trap); await click(f, trap, OP.bait); } return TRAPS.filter((trap) => value(f, trap) === BAITED).length; };
  setLevel(f, Skill.HUNTER, 21);
  assert.equal(await baited(), 2);
  setLevel(f, Skill.HUNTER, 80);
  assert.equal(await baited(), 5);
});

test("leaving the island, logging out, dying and an old save all give back an empty trap and no crab", async (t) => {
  const trap = TRAPS[0], f = actor(t, { built: [trap], items: [[I.FISH_OFFCUTS, 5]] });
  beside(f, trap);
  await click(f, trap, OP.bait);
  turn(f, 16);
  assert.equal(f.crabs.at(-1).npc.isRegistered(), true);
  f.player.setLocation(new core.Location(3100, 3100, 0));
  turn(f);
  assert.deepEqual([value(f, trap), f.crabs.at(-1).npc.isRegistered()], [BUILT, false]);
  beside(f, trap);
  await click(f, trap, OP.bait);
  turn(f, 16);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  turn(f);
  assert.deepEqual([f.player.getAttribute(Crabs.ATTRIBUTE)[trap[0]].value, f.crabs.at(-1).npc.isRegistered()], [BUILT, false]);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  beside(f, trap);
  await click(f, trap, OP.bait);
  turn(f, 16);
  h.PM.emitPlayerDeath({ player: f.player });
  turn(f);
  assert.deepEqual([value(f, trap), f.crabs.at(-1).npc.isRegistered()], [BUILT, false]);
  f.player.getAttribute(Crabs.ATTRIBUTE)[trap[0]].value = BAITED; // saved mid-catch by a server that then crashed
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(value(f, trap), BUILT);
});

test("blue and rainbow crabs: their bait, wait, XP and items", async (t) => {
  for (const [trap, level, bait, wait, npcs, items, xp] of [
    [BLUE, 48, I.FISH_OFFCUTS, 15, [N.BLUE_CRAB], [I.BLUE_CRAB], 136],
    [RAINBOW, 77, I.FINE_FISH_OFFCUTS, 25, [N.RAINBOW_CRAB, N.RAINBOW_CRAB_2, N.RAINBOW_CRAB_3], [I.RAINBOW_CRAB, I.RAINBOW_CRAB_4, I.RAINBOW_CRAB_7], 216],
  ]) {
    for (const kind of items.keys()) {
      const f = actor(t, { hunter: level, built: [trap], items: [[bait, 1]] });
      beside(f, trap);
      const random = t.mock.method(Math, "random", () => (kind + 0.5) / items.length);
      await click(f, trap, OP.bait);
      random.mock.restore();
      const baited = f.tick;
      assert.equal(value(f, trap), BAITED, `${texts(f)} at ${f.player.getLocation()}`);
      until(f, () => value(f, trap) >= FULL);
      assert.deepEqual([f.tick - baited, value(f, trap)], [wait + 6, FULL + kind]);
      assert.deepEqual(f.crabs.map(({ npc, tick }) => [npc.getId(), tick - baited]), [[npcs[kind], wait - 3]]);
      const before = xpOf(f, Skill.HUNTER);
      await click(f, trap, OP.empty);
      assert.deepEqual([count(f, items[kind]), xpOf(f, Skill.HUNTER) - before], [1, xp]);
      h.leave(f);
    }
  }
});

test("nine red crabs wander the Pandemonium, and five of each rainbow crab the Crown Jewel", () => {
  const spawns = require("../data/definitions/npc-spawns.json");
  const ids = (name) => spawns.filter((row) => row.name === name).reduce((sum, { id }) => ({ ...sum, [id]: (sum[id] ?? 0) + 1 }), {});
  assert.deepEqual(ids("Red crab"), { [N.RED_CRAB]: 9 });
  assert.deepEqual(ids("Rainbow crab"), { [N.RAINBOW_CRAB]: 5, [N.RAINBOW_CRAB_2]: 5, [N.RAINBOW_CRAB_3]: 5 });
});

test("a pestle and mortar crushes a crab every 3 ticks from the first, without a message", async (t) => {
  const f = actor(t, { items: [[I.PESTLE_AND_MORTAR, 1], [I.BLUE_CRAB, 3], [I.RED_CRAB_2, 2]] });
  await use(f, I.PESTLE_AND_MORTAR, I.BLUE_CRAB);
  const start = f.tick;
  turn(f, 12);
  assert.deepEqual(f.animations.map(({ tick, id }) => [tick - start, id]), [[0, GRIND], [3, GRIND], [6, GRIND]]);
  assert.deepEqual(f.synths.filter(([, id]) => id === GRIND_SOUND).map(([tick, , delay]) => [tick - start, delay]), [[0, 25], [3, 25], [6, 25]]);
  assert.deepEqual([count(f, I.CRAB_PASTE), count(f, I.BLUE_CRAB), count(f, I.RED_CRAB_2)], [3, 0, 2], "red crabs are another run");
  assert.deepEqual(texts(f), []);
});

test("a crushing run goes from one rainbow crab to the next in their own order", async (t) => {
  const f = actor(t, { items: [[I.PESTLE_AND_MORTAR, 1], [I.RAINBOW_CRAB_4, 1], [I.RAINBOW_CRAB_7, 1], [I.RAINBOW_CRAB, 1]] });
  await use(f, I.PESTLE_AND_MORTAR, I.RAINBOW_CRAB_4);
  const left = () => [I.RAINBOW_CRAB, I.RAINBOW_CRAB_4, I.RAINBOW_CRAB_7].map((id) => count(f, id));
  assert.deepEqual(left(), [1, 0, 1]);
  turn(f, 3);
  assert.deepEqual(left(), [0, 0, 1], "the first kind, though the third lies before it (rsprox.net 4100, tick 2861)");
  turn(f, 3);
  assert.deepEqual([left(), count(f, I.RAINBOW_CRAB_PASTE)], [[0, 0, 0], 3]);
});

test("a knife cuts a crab at once and every 3 ticks, sooner with a click, at the crab's Cooking level", async (t) => {
  for (const [crab, meat, level, xp] of [[I.RED_CRAB_2, I.RAW_RED_CRAB_MEAT, 21, 5], [I.BLUE_CRAB, I.RAW_BLUE_CRAB_MEAT, 48, 8], [I.RAINBOW_CRAB, I.RAW_RAINBOW_CRAB_MEAT, 77, 12]]) {
    const f = actor(t, { items: [[I.KNIFE, 1], [crab, 5]] });
    setLevel(f, Skill.COOKING, level - 1);
    await use(f, I.KNIFE, crab);
    turn(f, 4);
    assert.deepEqual([count(f, crab), count(f, meat)], [5, 0]);
    setLevel(f, Skill.COOKING, level - 1, level); // boosts count
    const before = xpOf(f, Skill.COOKING);
    f.player.getPacketSender().sendInterfaceRemoval();
    await use(f, I.KNIFE, crab);
    assert.equal(count(f, meat), 1);
    turn(f, 2);
    assert.equal(count(f, meat), 1);
    turn(f);
    assert.equal(count(f, meat), 2);
    await use(f, crab, I.KNIFE);
    await use(f, I.KNIFE, crab);
    assert.deepEqual([count(f, crab), count(f, meat), xpOf(f, Skill.COOKING) - before], [1, 4, 4 * xp]);
    turn(f, 3);
    assert.deepEqual([count(f, crab), count(f, meat)], [0, 5]);
    h.leave(f);
  }
});
