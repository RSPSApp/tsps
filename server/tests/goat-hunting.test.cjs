// From server/ after `yarn build`: node --test tests/goat-hunting.test.cjs
// Goat hunting on Wyrmscraig (Wiki: Goat hunting, Goat Pit, Wyrmscraig Goat, Geoff; the recording described in #10149; videos
// named in Goats.Hunter.js).
// Real plugins, cache and map; every click is a packet (quest-capture-harness.cjs). The goats are run after the player
// each tick, as World.process does.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Storage = require("../plugins/items/storage/Common.StorageItems");
const Rumours = require("../plugins/skills/hunter/Rumours.Hunter");
const Hunter = require("../plugins/skills/hunter/Context.Hunter");

const PIT = [62343, 2571, 2194], SPIKES = [62349, 2578, 2202], PRODS = [62350, 2577, 2203];
const OP = { line: 1, clear: 1, check: 1, inspect: 2 };
const VARBIT = { spikes: 15724, goats: 15725, state: 15726, introduced: 15727 };
const STATE = { empty: 0, lined: 1, one: 2, some: 3, full: 4 };
const EMPTY = (holds) => `The pit is currently empty and needs lining with spikes. The pit can hold ${holds} goats.`;
let core, I, N, Skill;

before(async () => {
  await h.setup([[2560, 2176], [2590, 2210]], { definitions: true });
  h.key = "sheep_herder";
  core = h.core;
  ({ ItemIdentifiers: I, NpcIdentifiers: N, Skill } = core);
});
after(() => h.teardown());

const xpOf = (f, skill = Skill.HUNTER) => f.player.getSkillManager().getExperience(skill);
const count = (f, id) => f.player.getInventory().getAmount(id);
const varbit = (f, name) => f.player.getPacketSender().getVarbit(VARBIT[name]);
const pit = (f) => [varbit(f, "spikes"), varbit(f, "goats"), varbit(f, "state")];
const tileOf = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const texts = (f) => f.messages.map((m) => String(m.text));
const wear = (f, id) => f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, id ? new core.Item(id, 1) : new core.Item(-1, 0));

function setLevel(f, skill, level, boosted = level) {
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(skill, level).setExperience(skill, core.SkillManager.getExperienceForLevel(level));
  skills.setCurrentLevel(skill, boosted, false);
}

function stand(f, tile) {
  f.player.getMovementQueue().reset();
  f.player.setLocation(new core.Location(...tile, 0));
  f.player.needsPlacement = false;
}

function actor(t, { at = [2577, 2198], level = 99, quest = true, items = [], prod = false, state } = {}) {
  const done = quest ? ["sheep_herder", "a_kingdom_divided"] : [];
  const f = h.actor(t, { stage: quest ? h.quest("sheep_herder").completionValue : 0, at: [...at, 0], items, done });
  if (state) f.player.setAttribute("hunter:goat-pit", state);
  setLevel(f, Skill.HUNTER, level);
  setLevel(f, Skill.MAGIC, 99);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  if (prod) wear(f, I.CATTLEPROD);
  f.goats = [];
  f.sounds = [];
  f.synths = [];
  const sender = f.player.getPacketSender(), area = sender.sendAreaSound.bind(sender);
  sender.sendAreaSound = (...args) => { f.sounds.push(args[0]); return area(...args); };
  const synth = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { f.synths.push(typeof id === "number" ? id : id.getId()); return synth(id, ...rest); };
  h.tick(f); // the login's own tick, on which clicks are dropped
  f.messages.length = 0;
  return f;
}

function goat(f, tile) {
  const npc = h.spawn(f, N.WYRMSCRAIG_GOAT, [...tile, 0]);
  npc.getMovementCoordinator().setRadius?.(0);
  npc.log = [];
  const say = npc.forceChat.bind(npc), animate = npc.performAnimation.bind(npc);
  npc.forceChat = (text) => { npc.log.push([f.tick, text]); return say(text); };
  npc.performAnimation = (animation) => { npc.log.push([f.tick, animation.getId()]); return animate(animation); };
  const glide = npc.exactMove.bind(npc);
  npc.glides = [];
  npc.exactMove = (to, options) => { npc.glides.push([f.tick, options.endCycles]); return glide(to, options); };
  f.goats.push(npc);
  return npc;
}

function turn(f, cycles = 1, also = []) {
  for (let i = 0; i < cycles; i++) {
    h.tick(f);
    for (const other of also) h.tick(other);
    for (const npc of f.goats) {
      if (!npc.isRegistered()) continue;
      npc.process();
      npc.resetUpdating(); // as a cycle ends, or it stands still after an exact move
    }
  }
}

const until = (f, done, limit = 60) => { for (let i = 0; i < limit && !done(); i++) turn(f); assert.ok(done(), `in ${limit} ticks; ${texts(f).slice(-4)}`); };

/** Sends the click and runs the tick it is handled in. */
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  turn(f);
}
const click = (f, [id, x, y], clickType) => send(f, { type: "object_option", id, x, y, clickType });
const prod = (f, npc) => send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
const cast = (f, npc, name) => {
  const { widgetId, itemId } = core.CacheDefinitions.getSpellByName(name);
  return send(f, { type: "spell_on_npc", targetIndex: npc.getIndex(), spellWidget: widgetId, spellChild: -1, spellItemId: itemId });
};

/** Runs `body` with every random roll answered by `value`. */
async function rolling(value, body) {
  const random = Math.random;
  Math.random = () => value;
  try { return await body(); } finally { Math.random = random; }
}

const LINED = { spikes: true, goats: 0 };

test("from the supplies to an emptied pit with a cattleprod: 16 goats at level 60", async (t) => {
  const f = actor(t, { at: [2577, 2201], level: 60 });
  await click(f, PRODS, 1);
  until(f, () => count(f, I.CATTLEPROD) === 1);
  assert.equal(texts(f).at(-1), "You take a cattleprod.");
  await click(f, SPIKES, 1);
  until(f, () => count(f, I.WOODEN_SPIKES) === 1);
  assert.equal(texts(f).at(-1), "You take a set of wooden spikes.");
  f.player.getInventory().deleteNumber(I.CATTLEPROD, 1);
  wear(f, I.CATTLEPROD);

  await click(f, PIT, OP.inspect);
  until(f, () => texts(f).at(-1) === EMPTY(16));
  await click(f, PIT, OP.line);
  until(f, () => texts(f).at(-1) === "You line the pit with wooden spikes.");
  assert.deepEqual([f.animations.at(-1).id, count(f, I.WOODEN_SPIKES), pit(f)], [14474, 1, [0, 0, STATE.empty]]);
  turn(f, 2); // #10149: the spikes two ticks after the line
  assert.deepEqual([count(f, I.WOODEN_SPIKES), pit(f), f.synths.at(-1)], [0, [1, 0, STATE.lined], 12044]);
  await click(f, PIT, OP.check);
  until(f, () => texts(f).at(-1) === "There are no goat remains in the pit.");

  const xp = xpOf(f);
  const goats = [2199, 2200, 2201, 2202].map((y) => goat(f, [2583, y]));
  for (let n = 1; n <= 16; n++) {
    const npc = goats[n % goats.length];
    until(f, () => !npc.isUntargetable(), 30);
    npc.moveTo(new core.Location(2576, 2195, 0));
    npc.setNeedsPlacement(false);
    stand(f, [2577, 2195]);
    await prod(f, npc);
    until(f, () => varbit(f, "goats") === n, 10);
    assert.deepEqual(pit(f), [1, n, n === 1 ? STATE.one : n === 16 ? STATE.full : STATE.some]);
  }
  assert.equal(xpOf(f) - xp, 16 * 20);
  assert.equal(texts(f).at(-1), "The pit is now filled with goats.");
  await click(f, PIT, OP.inspect);
  until(f, () => texts(f).at(-1) === "The pit contains 16 goat remains, out of 16. The spikes are still sharp.");

  const loot = xpOf(f);
  setLevel(f, Skill.HUNTER, 60);
  const clearing = xpOf(f);
  assert.ok(loot > 0);
  stand(f, [2574, 2195]);
  f.synths.length = 0;
  await click(f, PIT, OP.clear); // #10149: from beside the pit the first goat goes on the click's own tick
  assert.equal(texts(f).at(-1), "You start sorting through the goat remains, breaking the spikes in the process.");
  assert.deepEqual(pit(f), [0, 15, STATE.some], "the spikes break with the first goat");
  const started = f.tick;
  until(f, () => varbit(f, "goats") === 0);
  assert.equal(f.tick - started, 15, "a goat a tick");
  assert.deepEqual(f.animations.filter(({ tick }) => tick >= started - 1).map(({ id }) => id), Array(16).fill(827));
  assert.deepEqual(f.synths.filter((id) => id === 2582), Array(16).fill(2582));
  assert.equal(h.shown(f)?.text, "There are no more goat remains in the pit.");
  assert.deepEqual(pit(f), [0, 0, STATE.empty]);
  assert.equal(xpOf(f) - clearing, 16 * 100);
  assert.equal(count(f, I.GOAT_HORN) + count(f, I.WYRMSCRAIG_GOAT_FUR), 16);
});

test("a prodded goat keeps the ticks of the videos, from each side of the pit", async (t) => {
  // [the player, the goat, where it leaps, ticks to there at two tiles a tick]
  const cases = [
    [[2578, 2194], [2577, 2194], [2574, 2195], 2],
    [[2576, 2195], [2575, 2195], [2574, 2195], 1],
    [[2565, 2194], [2566, 2194], [2570, 2195], 2],
    [[2567, 2193], [2568, 2193], [2570, 2195], 1], // wc0hPraqFVs 2:45: a row beside the pit goes in as well
    [[2571, 2189], [2571, 2190], [2572, 2193], 2],
    [[2573, 2201], [2573, 2200], [2572, 2197], 2],
  ];
  for (const [player, start, edge, walk] of cases) {
    const f = actor(t, { at: player, prod: true, state: { ...LINED } });
    const npc = goat(f, start), xp = xpOf(f);
    await rolling(0, async () => {
      await prod(f, npc);
      const from = f.tick;
      assert.deepEqual(npc.log, [[from, "BAAAAAH!"]]);
      assert.equal(f.animations.at(-1).id, 14450);
      assert.deepEqual([f.synths, f.sounds], [[12037], []], "for the player alone");
      turn(f, walk);
      assert.deepEqual(tileOf(npc), edge, `${start}`);
      turn(f);
      turn(f);
      assert.deepEqual(npc.log.slice(1), [[from + walk + 1, "Baaaaaaaaaaa!"], [from + walk + 2, 14461]]);
      assert.deepEqual([f.synths, f.sounds, npc.getEnabledOps()], [[12037, 12042], [], 0]);
      turn(f);
      assert.equal(varbit(f, "goats"), 0);
      turn(f);
      assert.deepEqual([varbit(f, "goats"), xpOf(f) - xp], [1, 20]);
    });
    assert.deepEqual(tileOf(npc), start, "back where it lives");
  }
});

test("the goats sound every time and shout only sometimes, and are home nine ticks after they go", async (t) => {
  const f = actor(t, { at: [2577, 2195], prod: true, state: { ...LINED } });
  const npc = goat(f, [2576, 2195]);
  await rolling(0.99, async () => {
    await prod(f, npc);
    until(f, () => varbit(f, "goats") === 1, 8);
  });
  assert.deepEqual([f.synths, npc.log.map(([, what]) => what), npc.isVisible()], [[12037, 12042], [14461], false]);
  turn(f, 8);
  assert.equal(npc.isVisible(), false);
  turn(f);
  assert.deepEqual([npc.isVisible(), tileOf(npc), npc.getEnabledOps()], [true, [2576, 2195], 0x1f]);
});

for (const [where, player, start, end] of [
  ["away from the pit", [2575, 2193], [2576, 2193], [2581, 2193]],
  ["at the pit from six tiles off", [2581, 2193], [2580, 2193], [2575, 2193]],
  ["past the pit", [2577, 2199], [2576, 2199], [2571, 2199]],
  // The two of #10149 that missed: the first ends at the water, the second at a blocked tile.
  ["south from 2570,2194", [2570, 2195], [2570, 2194], [2570, 2189]],
  ["south from 2574,2195", [2574, 2196], [2574, 2195], [2574, 2191]],
]) {
  test(`a goat prodded ${where} runs up to five tiles and can be prodded again`, async (t) => {
    const f = actor(t, { at: player, prod: true });
    const npc = goat(f, start), xp = xpOf(f);
    for (const again of [false, true]) {
      npc.moveTo(new core.Location(...start, 0)); // it may have wandered since the first time
      npc.setNeedsPlacement(false);
      stand(f, player);
      await prod(f, npc);
      turn(f, 3);
      assert.deepEqual(tileOf(npc), end, `again: ${again}`);
      turn(f, 6);
      assert.deepEqual([npc.isScriptedMovement(), varbit(f, "goats"), xpOf(f) - xp, texts(f)], [false, 0, 0, []]);
    }
  });
}

test("Telekinetic Grab and Dark Lure drag a goat across the pit for 10 experience", async (t) => {
  const leap = 14463;
  for (const [name, book] of [["Telekinetic Grab", "NORMAL"], ["Dark Lure", "ARCEUUS"]]) {
    // M6AFjSvRW3U: the side nearest the goat, whichever way the line runs through the pit. #10149: 30 cycles a tile.
    for (const [player, start, edge, tiles] of [
      [[2577, 2195], [2567, 2195], [2570, 2195], 3],
      [[2572, 2190], [2573, 2199], [2572, 2197], 2],
      [[2575, 2198], [2569, 2192], [2570, 2195], 3],
      [[2576, 2195], [2570, 2195], [2570, 2195], 0],
      [[2570, 2195], [2575, 2191], [2572, 2193], 3], // these two are from #10149
      [[2570, 2193], [2579, 2202], [2574, 2195], 7],
    ]) {
      const f = actor(t, { at: player, state: { ...LINED } });
      f.player.setSpellbook(core.MagicSpellbook[book]);
      f.player.getInventory().adds(I.LAW_RUNE, 9).adds(I.AIR_RUNE, 9).adds(I.DEATH_RUNE, 9).adds(I.NATURE_RUNE, 9);
      const npc = goat(f, start), xp = xpOf(f);
      await rolling(0, async () => {
        await cast(f, npc, name);
        assert.deepEqual(tileOf(npc), start, "nothing moves before the spell lands");
        until(f, () => npc.log.some(([, what]) => what === leap), 20);
        assert.deepEqual(tileOf(npc), edge, `${name} from ${start}`);
        assert.deepEqual(npc.log.map(([, what]) => what), ["Baaaa?", leap]);
        const landed = npc.log[0][0];
        assert.equal(npc.log[1][0] - landed, tiles + 1, "a tick after it gets there");
        assert.deepEqual([npc.glides, npc.getEnabledOps()], [tiles ? [[landed, tiles * 30]] : [], 0]);
        assert.deepEqual(f.synths.filter((id) => id > 12000), [12037]);
        turn(f, 2);
      });
      assert.deepEqual([varbit(f, "goats"), xpOf(f) - xp], [1, 10], name);
      assert.equal(count(f, name === "Dark Lure" ? I.DEATH_RUNE : I.LAW_RUNE), 8, "one cast of runes");
    }
  }
});

test("a pulled goat the pit isn't in front of only comes closer, and can be moved again once it is there", async (t) => {
  const f = actor(t, { at: [2580, 2199], prod: true, state: { ...LINED } });
  f.player.getInventory().adds(I.LAW_RUNE, 9).adds(I.AIR_RUNE, 9);
  const npc = goat(f, [2574, 2199]);
  await cast(f, npc, "Telekinetic Grab");
  until(f, () => npc.glides.length === 1, 10);
  assert.deepEqual([tileOf(npc), npc.glides[0][1]], [[2579, 2199], 150]);
  const bleats = () => f.synths.filter((id) => id === 12037).length;
  await prod(f, npc);
  assert.deepEqual([npc.isScriptedMovement(), tileOf(npc), bleats()], [true, [2579, 2199], 1], "not while it glides");
  turn(f, 4);
  assert.deepEqual([npc.isScriptedMovement(), varbit(f, "goats"), texts(f), npc.getEnabledOps() ?? 0x1f], [false, 0, [], 0x1f]);
  await prod(f, npc);
  assert.equal(bleats(), 2);
  until(f, () => varbit(f, "goats") === 1, 10);
  const near = goat(f, [2578, 2201]);
  await cast(f, near, "Telekinetic Grab");
  until(f, () => near.glides.length === 1, 10);
  assert.deepEqual(tileOf(near), [2579, 2200], "no further than beside the caster");
  const behind = goat(f, [2576, 2193]);
  stand(f, [2586, 2190]);
  await cast(f, behind, "Telekinetic Grab");
  until(f, () => behind.glides.length === 1, 10);
  assert.deepEqual(tileOf(behind), [2577, 2192], "no further than the water between them");
});

test("casts keep the spell's five ticks; one clicked early waits, unless the player walks off", async (t) => {
  const f = actor(t, { at: [2577, 2195], state: { ...LINED } });
  f.player.getInventory().adds(I.LAW_RUNE, 9).adds(I.AIR_RUNE, 9);
  const goats = [[2567, 2195], [2567, 2194], [2567, 2196]].map((tile) => goat(f, tile));
  await cast(f, goats[0], "Telekinetic Grab");
  const first = f.tick;
  await cast(f, goats[1], "Telekinetic Grab");
  assert.equal(count(f, I.LAW_RUNE), 8);
  until(f, () => count(f, I.LAW_RUNE) === 7, 10);
  assert.equal(f.tick - first, 5);
  await cast(f, goats[2], "Telekinetic Grab");
  stand(f, [2577, 2196]);
  turn(f, 12);
  assert.deepEqual([count(f, I.LAW_RUNE), varbit(f, "goats")], [7, 2]);
});

test("a cast that waited goes as a fresh click on a goat that has wandered off: no runes before the player is within ten tiles", async (t) => {
  const mage = (t) => {
    const f = actor(t, { at: [2577, 2195], state: { ...LINED } });
    f.player.getInventory().adds(I.LAW_RUNE, 9).adds(I.AIR_RUNE, 9);
    return f;
  };
  /** The second of two quick casts, on a goat ten tiles off that walks this many further by the tick the wait ends on. */
  const wandered = async (t, steps, then = () => {}) => {
    const f = mage(t), first = goat(f, [2567, 2195]), npc = goat(f, [2567, 2194]);
    await cast(f, first, "Telekinetic Grab");
    await cast(f, npc, "Telekinetic Grab");
    for (let i = 0; i < 3; i++) {
      if (i < steps) npc.getMovementQueue().walkStep(-1, 0);
      turn(f);
    }
    assert.deepEqual([tileOf(npc), tileOf(f.player), count(f, I.LAW_RUNE)], [[2567 - steps, 2194], [2577, 2195], 8]);
    then(npc);
    turn(f);
    return { f, npc };
  };
  /** Runs until the rune is spent; returns the ticks that took, and where the player and the goat are then. */
  const spent = (f, npc) => {
    const before = count(f, I.LAW_RUNE), from = f.tick;
    until(f, () => count(f, I.LAW_RUNE) < before, 12);
    return [f.tick - from, tileOf(f.player), tileOf(npc)];
  };

  await t.test("eleven tiles off", async (t) => {
    const { f, npc } = await wandered(t, 1);
    assert.equal(count(f, I.LAW_RUNE), 8);
    const waited = spent(f, npc);
    until(f, () => varbit(f, "goats") === 2, 20);
    await t.test("as a fresh click", async (t) => {
      const fresh = mage(t), far = goat(fresh, [2566, 2194]);
      await cast(fresh, far, "Telekinetic Grab");
      assert.deepEqual(waited, spent(fresh, far));
    });
  });
  await t.test("still ten tiles off: from the spot", async (t) => {
    const { f } = await wandered(t, 0);
    assert.deepEqual([tileOf(f.player), count(f, I.LAW_RUNE)], [[2577, 2195], 7]);
  });
  await t.test("the player walks elsewhere on the way", async (t) => {
    const { f } = await wandered(t, 3);
    assert.notDeepEqual(tileOf(f.player), [2577, 2195]);
    await send(f, { type: "move", worldX: 2580, worldY: 2198, modifierFlags: 0 });
    turn(f, 12);
    assert.deepEqual([tileOf(f.player), count(f, I.LAW_RUNE), varbit(f, "goats")], [[2580, 2198], 8, 1]);
  });
  await t.test("the goat is gone by then, into someone else's pit", async (t) => {
    const { f } = await wandered(t, 3, (npc) => Hunter.hide(npc, 9));
    turn(f, 5);
    assert.deepEqual([tileOf(f.player), count(f, I.LAW_RUNE)], [[2577, 2195], 8]);
  });
  for (const tick of [1, 2]) await t.test(`the player casts at a nearer goat on tick ${tick} of the way`, async (t) => {
    const { f, npc } = await wandered(t, 3), nearer = goat(f, [2580, 2198]);
    turn(f, tick - 1); // on tick 2 they come within ten tiles
    const at = tileOf(f.player);
    await cast(f, nearer, "Telekinetic Grab");
    turn(f, 12);
    assert.deepEqual([tileOf(f.player), count(f, I.LAW_RUNE), nearer.glides.length, npc.glides.length, texts(f)], [at, 7, 1, 0, []]);
  });
});

test("a second grab on a goat that the first one moves costs nothing, from any distance", async (t) => {
  for (const tiles of [6, 7, 8, 9, 10]) await t.test(`${tiles} tiles`, async (t) => {
    const f = actor(t, { at: [2577, 2195], state: { ...LINED } });
    f.player.getInventory().adds(I.LAW_RUNE, 9).adds(I.AIR_RUNE, 9);
    const npc = goat(f, [2577 - tiles, 2195]);
    await cast(f, npc, "Telekinetic Grab");
    await cast(f, npc, "Telekinetic Grab");
    until(f, () => varbit(f, "goats") === 1, 20);
    turn(f, 6);
    assert.deepEqual([count(f, I.LAW_RUNE), varbit(f, "goats")], [8, 1]);
  });
});

test("a click on anything else in the world takes the place of a cast that waits; one in the inventory doesn't", async (t) => {
  const clicks = {
    "their own tile": [8, () => ({ type: "move", worldX: 2577, worldY: 2201, modifierFlags: 0 })],
    "Geoff, beside them": [8, (f) => ({ type: "npc_option", index: h.spawn(f, N.GEOFF, [2577, 2202, 0]).getIndex(), clickType: 1 })],
    "an item under them": [8, () => ({ type: "ground_item_action", itemId: I.BONES, x: 2577, y: 2201, option: "Take" })],
    "another player": [8, (f, t) => ({ type: "player_option", index: actor(t, { at: [2578, 2201] }).player.getIndex(), option: 2 })],
    "that item's Examine": [7, () => ({ type: "ground_item_action", itemId: I.BONES, x: 2577, y: 2201, option: "Examine" })],
    "food": [7, (f) => ({ type: "inventory_action", itemId: I.LOBSTER, slot: f.player.getInventory().getSlotForItemId(I.LOBSTER), widgetId: 149 << 16, option: "Eat" })],
  };
  for (const [what, [runes, packet]] of Object.entries(clicks)) await t.test(what, async (t) => {
    const f = actor(t, { at: [2577, 2201], state: { ...LINED }, items: [I.LOBSTER] });
    f.player.getInventory().adds(I.LAW_RUNE, 9).adds(I.AIR_RUNE, 9);
    await cast(f, goat(f, [2582, 2198]), "Telekinetic Grab");
    await cast(f, goat(f, [2570, 2199]), "Telekinetic Grab");
    await send(f, packet(f, t));
    if (what === "food") assert.equal(count(f, I.LOBSTER), 0);
    turn(f, 8);
    assert.deepEqual([count(f, I.LAW_RUNE), tileOf(f.player)], [runes, [2577, 2201]]);
  });
});

// rsprox.net 1858 (rev 227), Dark Lure on implings: t33510 two tiles off, 66 cycles; t34006 five, 96; t33875 seven, 116.
test("Dark Lure's hit goes out with the cast, delayed as recorded, and the goat comes on the tick it lands", async (t) => {
  for (const [tiles, landing] of [[2, 66], [5, 96], [7, 116]]) {
    const f = actor(t, { at: [2580, 2199] });
    f.player.setSpellbook(core.MagicSpellbook.ARCEUUS);
    f.player.getInventory().adds(I.DEATH_RUNE, 9).adds(I.NATURE_RUNE, 9);
    const start = [2580 - tiles, 2199], npc = goat(f, start), hits = [];
    const show = npc.performGraphic.bind(npc);
    npc.performGraphic = (graphic) => { hits.push([f.tick, graphic.getId(), graphic.getDelay(), graphic.getHeight()]); return show(graphic); };
    await cast(f, npc, "Dark Lure");
    const clicked = f.tick;
    assert.deepEqual(hits, [[clicked, 1884, landing, 124]]);
    if (tiles === 2) continue; // it already stands beside the caster's reach
    until(f, () => tileOf(npc)[0] !== start[0], 10);
    assert.equal(f.tick - clicked, Math.ceil(landing / 30), `${tiles} tiles`);
  }
});

test("a Dark Lure within 17 ticks of the last stops nothing the player is doing", async (t) => {
  const f = actor(t, { at: [2574, 2196], state: { spikes: true, goats: 9 } });
  f.player.setSpellbook(core.MagicSpellbook.ARCEUUS);
  f.player.getInventory().adds(I.DEATH_RUNE, 9).adds(I.NATURE_RUNE, 9);
  const [first, second] = [[2578, 2199], [2579, 2199]].map((tile) => goat(f, tile));
  await cast(f, first, "Dark Lure");
  const lured = f.tick;
  await click(f, PIT, OP.clear);
  turn(f, 2);
  const left = varbit(f, "goats");
  await cast(f, second, "Dark Lure");
  turn(f, 2);
  assert.deepEqual([varbit(f, "goats"), count(f, I.DEATH_RUNE)], [left - 3, 8], "the clearing goes on");
  until(f, () => f.tick - lured === 16, 20);
  await cast(f, second, "Dark Lure");
  assert.equal(count(f, I.DEATH_RUNE), 7, "the 17th tick");
});

test("clicking on the pit takes the place of a cast that waits", async (t) => {
  for (const [state, option, after] of [[{ spikes: true, goats: 4 }, OP.clear, [0, 0, STATE.empty]], [{}, OP.line, [1, 0, STATE.lined]]]) {
    const f = actor(t, { at: [2574, 2196], state, items: [I.WOODEN_SPIKES] });
    f.player.getInventory().adds(I.LAW_RUNE, 9).adds(I.AIR_RUNE, 9);
    const goats = [[2578, 2199], [2579, 2199]].map((tile) => goat(f, tile));
    for (const npc of goats) await cast(f, npc, "Telekinetic Grab");
    await click(f, PIT, option);
    turn(f, 12);
    assert.deepEqual([pit(f), count(f, I.LAW_RUNE)], [after, 8]);
  }
});

test("a pit lined while a refused goat is on its way takes it after all", async (t) => {
  const f = actor(t, { at: [2574, 2195], items: [I.WOODEN_SPIKES] });
  f.player.getInventory().adds(I.LAW_RUNE, 9).adds(I.AIR_RUNE, 9);
  const npc = goat(f, [2564, 2195]);
  await cast(f, npc, "Telekinetic Grab");
  until(f, () => npc.glides.length === 1, 10);
  await click(f, PIT, OP.line);
  until(f, () => varbit(f, "goats") === 1, 20);
  assert.deepEqual(texts(f), ["You line the pit with wooden spikes."]);
});

test("a pit lined while the spell flies takes the goat; an unlined one does not", async (t) => {
  for (const lined of [true, false]) {
    const f = actor(t, { at: [2574, 2195] });
    f.player.getInventory().adds(I.LAW_RUNE, 9).adds(I.AIR_RUNE, 9).adds(I.WOODEN_SPIKES, 1);
    const npc = goat(f, [2565, 2195]);
    await cast(f, npc, "Telekinetic Grab");
    if (lined) await click(f, PIT, OP.line);
    turn(f, 14);
    assert.equal(varbit(f, "goats"), lined ? 1 : 0);
    assert.equal(texts(f).at(-1), lined ? "You line the pit with wooden spikes." : "You need to replace the spikes in the pit.");
  }
});

test("a goat pushed away from the pit runs on while it is prodded every tick", async (t) => {
  const f = actor(t, { at: [2576, 2198], prod: true });
  const npc = goat(f, [2577, 2198]);
  const packet = { type: "npc_option", index: npc.getIndex(), clickType: 1 };
  for (let i = 0; i < 3; i++) await send(f, packet);
  assert.ok(tileOf(npc)[0] >= 2580, `at ${tileOf(npc)}`);
});

test("the pit refuses a goat with worn or no spikes, or when full: the goat stops at the edge", async (t) => {
  for (const [state, line] of [
    [{}, "You need to replace the spikes in the pit."],
    [{ spikes: false, goats: 3 }, "You need to replace the spikes in the pit."],
    [{ spikes: true, goats: 24 }, "The pit is too full to hold another goat."],
  ]) {
    const f = actor(t, { at: [2577, 2195], prod: true, state });
    f.player.getInventory().adds(I.LAW_RUNE, 9).adds(I.AIR_RUNE, 9);
    const npc = goat(f, [2576, 2195]), goats = varbit(f, "goats"), xp = xpOf(f);
    await prod(f, npc);
    turn(f);
    assert.deepEqual([texts(f), tileOf(npc)], [[], [2574, 2195]]);
    turn(f); // #10149: two ticks after the prod, as it turns to the pit
    assert.deepEqual([texts(f), tileOf(npc), npc.isScriptedMovement()], [[line], [2574, 2195], false]);
    const far = goat(f, [2568, 2195]);
    await cast(f, far, "Telekinetic Grab");
    turn(f, 8);
    assert.deepEqual([texts(f), tileOf(far), varbit(f, "goats"), xpOf(f) - xp], [[line, line], [2570, 2195], goats, 0]);
    assert.deepEqual(npc.log.concat(far.log).filter(([, what]) => typeof what === "number"), [], "neither leaps");
    npc.moveTo(new core.Location(2583, 2205, 0)); // out of the next one's way
  }
});

test("goats already on their way still go in when the pit fills up or its spikes break", async (t) => {
  // -vwOJXV4JOE 7:41 to 8:08: 25 goats in a pit for 24, and the ones still coming count after the clearing starts.
  const f = actor(t, { at: [2577, 2195], prod: true, state: { spikes: true, goats: 23 } });
  const [one, two] = [goat(f, [2576, 2195]), goat(f, [2576, 2194])];
  await prod(f, one);
  stand(f, [2577, 2194]);
  await prod(f, two);
  until(f, () => varbit(f, "goats") === 25, 15);
  assert.equal(texts(f).filter((text) => text === "The pit is now filled with goats.").length, 2);
  await click(f, PIT, OP.inspect);
  until(f, () => texts(f).at(-1) === "The pit contains 25 goat remains, out of 24. The spikes are still sharp.");
});

test("a goat someone else is moving can't be taken over", async (t) => {
  const f = actor(t, { at: [2580, 2195], prod: true, state: { ...LINED } }), other = actor(t, { at: [2578, 2196], prod: true, state: { ...LINED } });
  const npc = goat(f, [2578, 2195]);
  stand(f, [2579, 2195]);
  await prod(f, npc);
  await prod(other, npc);
  assert.deepEqual(texts(other), ["Someone else is currently moving that goat!"]);
  turn(f, 8, [other]);
  assert.deepEqual([varbit(f, "goats"), varbit(other, "goats")], [1, 0]);
});

test("the quest, the level and the weapon come first", async (t) => {
  const quest = "You must complete the Sheep Herder quest to use the Wyrmscraig Goat Pit.";
  for (const [options, weapon, line] of [
    [{ quest: false }, I.CATTLEPROD, quest],
    [{ level: 59 }, I.CATTLEPROD, "You need level 60 Hunter to do this."],
    [{}, null, "You should use a cattleprod if you want to prod the goats."],
    [{}, I.BRONZE_LONGSWORD, "You don't think your current weapon would work as a cattleprod."],
  ]) {
    const f = actor(t, { at: [2577, 2195], state: { ...LINED }, ...options });
    if (weapon) wear(f, weapon);
    const npc = goat(f, [2576, 2195]);
    await prod(f, npc);
    turn(f, 6);
    assert.deepEqual([texts(f), tileOf(npc), varbit(f, "goats")], [[line], [2576, 2195], 0]);
  }
  const f = actor(t, { at: [2577, 2201], quest: false });
  for (const [object, op] of [[SPIKES, 1], [PRODS, 1], [PIT, OP.line]]) {
    f.messages.length = 0;
    await click(f, object, op);
    until(f, () => texts(f).length > 0, 20);
    assert.deepEqual(texts(f), [quest]);
  }
  assert.equal(f.player.getInventory().getFreeSlots(), 28);
});

test("the supplies fill what room there is, and hand out one cattleprod", async (t) => {
  const f = actor(t, { at: [2577, 2201] });
  await click(f, SPIKES, 2);
  until(f, () => count(f, I.WOODEN_SPIKES) === 5);
  await click(f, SPIKES, 3);
  until(f, () => count(f, I.WOODEN_SPIKES) === 15);
  assert.equal(texts(f).at(-1), "You take 10 sets of wooden spikes.");
  const asked = [], sender = f.player.getPacketSender(), ask = sender.sendEnterAmountPrompt.bind(sender);
  sender.sendEnterAmountPrompt = (title) => { asked.push(title); return ask(title); };
  await click(f, SPIKES, 4);
  until(f, () => f.player.getEnteredAmountAction() != null);
  assert.deepEqual(asked, ["How many sets of spikes would you like to take?"]);
  await f.connection.dispatch([{ type: "dialogue_amount", amount: 20 }]);
  until(f, () => count(f, I.WOODEN_SPIKES) === 28);
  assert.equal(texts(f).at(-1), "You take 13 sets of wooden spikes.");
  assert.deepEqual([f.animations.map(({ id }) => id), f.synths], [[832, 832, 832], [2582, 2582, 2582]]);
  assert.deepEqual(f.messages.slice(-3).map(({ tick }) => tick), f.animations.map(({ tick }) => tick), "on the animation's own tick");
  await click(f, PRODS, 1);
  until(f, () => h.shown(f));
  assert.equal(h.shown(f).text, "You don't have room to take a cattleprod.");
  f.player.getInventory().deleteNumber(I.WOODEN_SPIKES, 5);
  await h.continueLine(f);
  await click(f, PRODS, 1);
  until(f, () => count(f, I.CATTLEPROD) === 1);
  await click(f, PRODS, 1);
  until(f, () => h.shown(f));
  assert.equal(h.shown(f).text, "You don't feel like you need another cattleprod.");
  assert.equal(count(f, I.CATTLEPROD), 1);
});

test("the pit holds what the Wiki says for each level, boosts aside", async (t) => {
  for (const [level, holds] of [[60, 16], [68, 16], [69, 18], [76, 18], [77, 20], [84, 20], [85, 22], [92, 22], [93, 24], [99, 24]]) {
    const f = actor(t, { level });
    f.player.getSkillManager().setCurrentLevel(Skill.HUNTER, level + 5, false);
    await click(f, PIT, OP.inspect);
    until(f, () => texts(f).at(-1) === EMPTY(holds), 20);
  }
});

test("a level that makes room shows in the pit at once", async (t) => {
  const f = actor(t, { at: [2577, 2195], level: 68, prod: true, state: { spikes: true, goats: 15 } });
  f.player.getSkillManager().setExperience(Skill.HUNTER, core.SkillManager.getExperienceForLevel(69) - 5);
  await prod(f, goat(f, [2576, 2195]));
  until(f, () => varbit(f, "goats") === 16, 8);
  assert.deepEqual([f.player.getSkillManager().getMaxLevel(Skill.HUNTER), varbit(f, "state")], [69, STATE.some]);
});

test("wooden spikes can't be banked", (t) => {
  const { Bank } = require("../dist/game/model/container/impl/Bank");
  const f = actor(t, { items: [I.WOODEN_SPIKES, I.BONES, I.WOODEN_SPIKES] }), refusal = "A magical force prevents you from banking this item!";
  f.player.getBank(0).open();
  Bank.deposit(f.player, I.WOODEN_SPIKES, 0, -1, false);
  assert.deepEqual([count(f, I.WOODEN_SPIKES), texts(f)], [2, [refusal]]);
  Bank.depositItems(f.player, f.player.getInventory(), false);
  assert.deepEqual([count(f, I.WOODEN_SPIKES), count(f, I.BONES), texts(f)], [2, 0, [refusal, refusal]]);
  // A locked slot is refused before anybody asks about the spikes in it; the ones after it still say so.
  h.PM.emitCustomEvent("bank:set-deposit-locks", { player: f.player, locks: 0b1 });
  turn(f);
  Bank.depositItems(f.player, f.player.getInventory(), false);
  assert.deepEqual([count(f, I.WOODEN_SPIKES), texts(f)], [2, [refusal, refusal, refusal]]);
});

test("a cleared goat gives the Wiki's experience for the level, boosts aside", async (t) => {
  for (const [level, xp] of [[60, 100], [61, 103], [79, 157], [80, 160], [81, 161], [98, 178], [99, 179]]) {
    const f = actor(t, { at: [2575, 2195], level, state: { spikes: true, goats: 2 } });
    f.player.getSkillManager().setCurrentLevel(Skill.HUNTER, level + 5, false);
    const before = xpOf(f);
    await click(f, PIT, OP.clear);
    until(f, () => varbit(f, "goats") === 1, 5);
    assert.equal(xpOf(f) - before, xp, `level ${level}`);
  }
});

test("each goat is a horn, or a fur one time in four", async (t) => {
  for (const [roll, item] of [[0.24, "WYRMSCRAIG_GOAT_FUR"], [0.26, "GOAT_HORN"]]) {
    const f = actor(t, { at: [2575, 2195], state: { spikes: true, goats: 3 } });
    await rolling(roll, async () => {
      await click(f, PIT, OP.clear);
      until(f, () => varbit(f, "goats") === 0, 8);
    });
    assert.equal(count(f, I[item]), 3);
  }
});

test("furs go in an open fur pouch", async (t) => {
  const f = actor(t, { at: [2575, 2195], state: { spikes: true, goats: 2 }, items: [I.LARGE_FUR_POUCH_OPEN_] });
  await rolling(0.1, async () => {
    await click(f, PIT, OP.clear);
    until(f, () => varbit(f, "goats") === 0, 8);
  });
  assert.deepEqual([count(f, I.WYRMSCRAIG_GOAT_FUR), f.player.getInventory().getFreeSlots()], [0, 27]);
  assert.equal(Storage.total(f.player, Storage.FAMILIES.get("fur-pouch")), 2);
});

test("a cleared goat finds the hoof its rumour asks for", async (t) => {
  const f = actor(t, { at: [2575, 2195], state: { spikes: true, goats: 1 } });
  const rumours = Rumours.state(f.player), TECO = 4;
  rumours.active = TECO;
  rumours.assignments[TECO] = { task: Rumours.tasks.findIndex((task) => task.npc === "WYRMSCRAIG_GOAT"), count: 95, found: false };
  await rolling(0.9999, async () => {
    await click(f, PIT, OP.clear);
    until(f, () => varbit(f, "goats") === 0, 8);
  });
  assert.deepEqual([count(f, I.WYRMSCRAIG_GOAT_HOOF), count(f, I.GOAT_HORN), rumours.assignments[TECO].found], [1, 1, true]);
});

test("clearing stops at a full pack without losing a goat, and goes on after room is made", async (t) => {
  const f = actor(t, { at: [2575, 2195], state: { spikes: true, goats: 4 } });
  f.player.getInventory().adds(I.BONES, 26);
  const xp = xpOf(f);
  await click(f, PIT, OP.clear);
  turn(f, 6);
  assert.deepEqual([pit(f), f.player.getInventory().getFreeSlots(), xpOf(f) - xp], [[0, 2, STATE.some], 0, 2 * 179]);
  assert.equal(texts(f).at(-1), "You don't have enough space to sort through the goat remains.");
  f.player.getInventory().deleteNumber(I.BONES, 26);
  await click(f, PIT, OP.clear);
  until(f, () => varbit(f, "goats") === 0, 8);
  assert.equal(texts(f).filter((text) => text.startsWith("You start sorting")).length, 1, "the spikes break once");
});

test("walking away stops the clearing; clicking again and again gives a goat a tick at most", async (t) => {
  const f = actor(t, { at: [2575, 2195], state: { spikes: true, goats: 20 } });
  await click(f, PIT, OP.clear);
  for (let i = 0; i < 6; i++) {
    const goats = varbit(f, "goats");
    await click(f, PIT, OP.clear);
    assert.ok(goats - varbit(f, "goats") <= 1);
  }
  await send(f, { type: "move", worldX: 2579, worldY: 2195, modifierFlags: 0 });
  turn(f, 2);
  const left = varbit(f, "goats");
  turn(f, 6);
  assert.equal(varbit(f, "goats"), left);
  assert.equal(count(f, I.GOAT_HORN) + count(f, I.WYRMSCRAIG_GOAT_FUR), 20 - left);
});

test("one set of spikes lines the pit once, also when used on it, and none at all says so", async (t) => {
  const f = actor(t, { at: [2575, 2195] });
  await click(f, PIT, OP.line);
  until(f, () => texts(f).length > 0, 5);
  assert.deepEqual([texts(f), pit(f)], [["You need some wooden spikes to line the pit."], [0, 0, STATE.empty]]);
  f.player.getInventory().adds(I.WOODEN_SPIKES, 3);
  await click(f, PIT, OP.line);
  await click(f, PIT, OP.line);
  turn(f, 6);
  assert.deepEqual([count(f, I.WOODEN_SPIKES), pit(f)], [2, [1, 0, STATE.lined]]);

  const user = actor(t, { at: [2575, 2195], items: [I.WOODEN_SPIKES] });
  const slot = user.player.getInventory().getSlotForItemId(I.WOODEN_SPIKES);
  const [id, x, y] = PIT;
  await send(user, { type: "item_on_object", itemId: I.WOODEN_SPIKES, slot, widgetId: 149 << 16, objectId: id, x, y });
  until(user, () => varbit(user, "spikes") === 1, 6);
  assert.equal(count(user, I.WOODEN_SPIKES), 0);
});

test("logging out leaves the goats behind and keeps the pit", async (t) => {
  const f = actor(t, { at: [2578, 2195], prod: true, state: { spikes: true, goats: 5 } });
  const npc = goat(f, [2577, 2195]);
  await prod(f, npc);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const at = tileOf(npc);
  turn(f, 8);
  assert.deepEqual([tileOf(npc), f.player.getAttribute("hunter:goat-pit").goats, npc.getMovementQueue().isMovementBlocked()], [at, 5, false]);
  f.player.getPacketSender().sendVarbit(VARBIT.goats, 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(pit(f), [1, 5, STATE.some]);
});

test("Geoff tells the whole story once, whichever way the player comes to him", async (t) => {
  const talk = async (f) => {
    const geoff = h.spawn(f, N.GEOFF, [2577, 2202, 0]);
    const said = await h.converse(f, () => h.talk(f, geoff));
    return said.join("\n");
  };
  const closing = /Aye, ye could reduce me speech/, figured = /Glad t'see ye've figured out/;
  const novice = actor(t, { at: [2577, 2200] }), heads = [];
  const sender = novice.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (widget, id) => { heads.push([id, varbit(novice, "introduced")]); return animate(widget, id); };
  assert.match(await talk(novice), closing);
  // #10149: the nineteen lines' heads, and the varbit as the player's last line opens.
  assert.deepEqual(heads.map(([id]) => id), [610, 588, 555, 589, 589, 554, 605, 591, 590, 588, 589, 589, 591, 594, 588, 613, 591, 568, 615]);
  assert.deepEqual(heads.map(([, introduced]) => introduced), [...Array(17).fill(0), 1, 1]);
  assert.doesNotMatch(await talk(novice), closing);
  const leaver = actor(t, { at: [2577, 2200] });
  await h.talk(leaver, h.spawn(leaver, N.GEOFF, [2577, 2202, 0]));
  for (let i = 0; i < 10; i++) await h.continueLine(leaver);
  await send(leaver, { type: "move", worldX: 2580, worldY: 2199, modifierFlags: 0 });
  turn(leaver, 3);
  assert.deepEqual([h.shown(leaver), varbit(leaver, "introduced")], [null, 0], "left before the end");
  assert.match(await talk(leaver), closing);
  const veteran = actor(t, { at: [2577, 2200], state: { trapped: true } });
  assert.match(await talk(veteran), figured);
  assert.equal(varbit(veteran, "introduced"), 1);
  const stranger = actor(t, { at: [2577, 2200], quest: false });
  const refused = await talk(stranger);
  assert.doesNotMatch(refused, closing);
  assert.match(refused, /StatementDialogue: You need to have completed the Sheep Herder quest to hunt goats\./, "a text box");
  assert.equal(varbit(stranger, "introduced"), 0);
});

for (const [past, given] of [[1.01, false], [0.99, true]]) {
  test(`clearing a goat ${given ? "finds" : "misses"} Mr McGroot at ${past} of 1 in 40,000 less 25 a level; driving it in never finds him`, async (t) => {
    const pet = (f) => f.player.getAttribute("pets:current")?.getId() ?? null;
    const f = actor(t, { at: [2577, 2195], prod: true, state: { ...LINED } });
    const npc = goat(f, [2576, 2195]);
    await rolling(past / (40000 - 25 * 99), async () => {
      await prod(f, npc);
      until(f, () => varbit(f, "goats") === 1, 8);
      assert.deepEqual([pet(f), f.player.getAttribute("hunter:goat-pit").trapped], [null, true]);
      await click(f, PIT, OP.clear);
      until(f, () => varbit(f, "goats") === 0, 8);
    });
    assert.equal(pet(f), given ? N.MR_MCGROOT : null);
  });
}

test("the island's goats are the ones with a Prod option, and Geoff stands facing south", () => {
  const rows = require("../data/definitions/npc-spawns.json").filter((row) => row.name === "Wyrmscraig Goat");
  assert.equal(rows.length, 21);
  for (const row of rows) {
    assert.deepEqual([row.id, row.wanderRadius], [N.WYRMSCRAIG_GOAT, 3]);
    assert.ok(core.CacheDefinitions.getNpc(row.id).actions?.includes("Prod") ?? true);
  }
  // #10149: where the recorded ones came back.
  for (const [x, y] of [[2563, 2193], [2566, 2194], [2567, 2197], [2569, 2193], [2569, 2199], [2570, 2189], [2572, 2201], [2574, 2192],
    [2575, 2200], [2576, 2197], [2578, 2192], [2578, 2199]]) assert.ok(rows.some((row) => row.x === x && row.y === y), `${x},${y}`);
  const { NpcSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader");
  const { Direction } = require("../dist/game/model/Direction");
  const loader = new NpcSpawnDefinitionLoader(), row = require("../data/definitions/npc-spawns.json").find(({ name }) => name === "Geoff");
  loader.applyToWorld([loader.toDefinition(row, "test")]);
  try {
    NpcSpawnDefinitionLoader.activateNear(new core.Location(2577, 2202, 0));
    const [geoff] = [...core.World.getNpcs(), ...core.World.getAddNPCQueue()].filter((npc) => npc?.getId() === N.GEOFF);
    assert.deepEqual([tileOf(geoff), row.wanderRadius, geoff.getFace().getDirection()], [[2577, 2202], 0, Direction.SOUTH]);
  } finally {
    loader.applyToWorld([]);
  }
});
