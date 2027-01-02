// Run after `yarn build`: node --test tests/tears-of-guthix-interrupts.test.cjs
//
// The timed steps of Tears of Guthix broken off on every tick: the creature's approach and the float, the pick's swing and
// the climb. By a real death, a teleport spell, a tablet, a move, a logout, a walk, Escape, the run orb, an emote and a
// side tab. Real packets and every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, LUMBRIDGE, CHASM, AWAY, CLICKS, at, home, send, readyToTeleport, logout, queuedLogout, each, OTHER_BOXES, box } = require("./helpers/tears-of-guthix-interrupts.cjs");

const LIGHT_CREATURE = 401, ATTRACT = 1;
const LEDGE = [3231, 9527], CREATURE_AT = [3229, 9524], SHELF = [3224, 9504];
/** The creature is there after 3 ticks and the float starts 2 later; 28 ticks on, down; the tick after, free. */
const FLOAT_FROM = 5, DONE = FLOAT_FROM + 30;
const FLOATING = 2048, FLOAT_UP = 2046, FLOAT_DOWN = 2047;
const MINE_TICKS = 5;
let I;

before(async () => {
  h.key = "tears_of_guthix";
  await h.setup([[3225, 9517], [3252, 9516], LUMBRIDGE], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

function actor(t, tile, items = []) {
  const f = h.actor(t, { stage: 1, at: [...tile, CHASM], done: [], items, attributes: { "tears-of-guthix:heard-intro": true, "account:onboarded": true } });
  readyToTeleport(f);
  for (const skill of [h.core.Skill.MINING, h.core.Skill.CRAFTING]) f.player.getSkillManager().setMaxLevels(skill, 50, false).setCurrentLevel(skill, 50, false);
  h.ticks(f, 2);
  return f;
}

/** The lantern's bearer on the ledge, with Attract just taken by a creature of the test's own. */
async function attract(t) {
  const f = actor(t, LEDGE, [I.SAPPHIRE_LANTERN_3]);
  f.creature = h.spawn(f, LIGHT_CREATURE, [...CREATURE_AT, CHASM]);
  f.creature.getMovementQueue().setBlockMovement?.(true);
  await send(f, { type: "npc_option", index: f.creature.getIndex(), clickType: ATTRACT });
  for (let i = 0; i < 5 && !attracted(f); i++) h.tick(f);
  assert.ok(attracted(f), "the creature comes");
  return f;
}
const attracted = (f) => f.messages.some(({ text }) => /attracted to your beam/.test(text));
/** The player is held from the approach on; this is the float itself. */
const floats = (f) => f.player.getMovementQueue().isMovementBlocked() && f.animations.some(({ id }) => id === FLOAT_UP);

/** Nothing of the crossing is left on the player or the creature. */
function free(f, what, dying = false) {
  if (!dying) assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
  assert.equal(f.player.getForceMovement() ?? null, null, `${what}: still gliding`);
  assert.notEqual(f.player.getRenderAnimations()?.[0], FLOATING, `${what}: still floating`);
  assert.equal(f.creature.getNpcTransformationId(), -1, `${what}: the creature`);
}

for (const [name, leave] of Object.entries(AWAY)) {
  test(`the crossing, left by ${name} on every tick`, async () => {
    for (let ticks = 0; ticks < DONE; ticks++) await each(async (t) => {
      const f = await attract(t), what = `${name}, ${ticks} ticks on`;
      h.ticks(f, ticks);
      const from = at(f), held = f.player.getMovementQueue().isMovementBlocked(), animated = f.animations.length;
      await leave(f);
      // While held, approach or float, a teleport is refused and the crossing goes on.
      const refused = held && /teleport/.test(name);
      for (let i = 0; i < DONE + 5; i++) {
        h.tick(f);
        if (!refused && !home(f)) assert.deepEqual(at(f), from, `${what}: carried on to ${at(f)}`);
      }
      if (refused) assert.deepEqual(at(f), SHELF, what);
      else {
        assert.ok(home(f), `${what}: at ${at(f)}`);
        const after = f.animations.slice(animated).map(({ id }) => id);
        assert.ok(!after.includes(FLOAT_UP) && !after.includes(FLOAT_DOWN), `${what}: ${after}`);
      }
      free(f, what);
    });
  });
}

test("a spell or tablet tried while the creature is coming is refused and uses nothing up", async () => {
  for (const name of ["a teleport spell", "a teleport tablet"]) for (let ticks = 0; ticks < 3; ticks++) await each(async (t) => {
    const f = await attract(t), what = `${name}, ${ticks} ticks on`;
    h.ticks(f, ticks);
    assert.equal(floats(f), false, what);
    const pack = () => [I.LUMBRIDGE_TELEPORT, I.LAW_RUNE, I.AIR_RUNE, I.EARTH_RUNE].map((id) => f.player.getInventory().getAmount(id));
    const had = pack(), animated = f.animations.length;
    await AWAY[name](f);
    assert.deepEqual([pack(), f.animations.length, f.player.isTeleportingReturn()], [had, animated, false], what);
    h.ticks(f, DONE + 5);
    assert.deepEqual([at(f), pack()], [SHELF, had], what);
    free(f, what);
  });
});

for (const [name, click] of Object.entries(CLICKS)) {
  test(`the crossing, with ${name} on every tick`, async () => {
    for (let ticks = 0; ticks < DONE; ticks++) await each(async (t) => {
      const f = await attract(t), what = `${name}, ${ticks} ticks on`;
      h.ticks(f, ticks);
      const floating = floats(f);
      const before = { running: f.player.isRunningReturn(), animated: f.animations.length, prayers: [...f.player.getPrayerActive()] };
      await click(f);
      if (floating) assert.deepEqual({ running: f.player.isRunningReturn(), animated: f.animations.length, prayers: [...f.player.getPrayerActive()] }, before, what);
      h.ticks(f, DONE + 5);
      // A walk is refused from the approach on and the crossing goes on; on the last tick they are free again. The other
      // clicks still do what they say in the approach.
      if (name === "a one-tile walk" && ticks === DONE - 1) assert.deepEqual(at(f), [SHELF[0], SHELF[1] + 1], `${what}: free again`);
      else assert.deepEqual(at(f), SHELF, what);
      free(f, what);
    });
  });
}

test("a logout on every tick of the crossing: on the ledge before the float, on the shelf in it", async () => {
  for (const [name, first] of Object.entries({ "a logout": () => {}, "a logout while dying": AWAY["a death"], "a logout while teleporting": AWAY["a teleport spell"] })) {
    for (let ticks = 0; ticks < DONE; ticks++) await each(async (t) => {
      const f = await attract(t), what = `${name}, ${ticks} ticks on`;
      h.ticks(f, ticks);
      const floating = floats(f);
      await first(f);
      logout(f);
      if (floating) assert.deepEqual(at(f), SHELF, what);
      const saved = at(f);
      assert.ok(floating || saved[1] >= SHELF[1] + 20 || ticks >= DONE - 1, `${what}: saved at ${saved}`);
      h.tick(f); // the creature hops off the shelf for a tick
      free(f, what, name === "a logout while dying"); // the death holds the player itself
    });
  }
});

test("the menu of ways after the quest goes on to nothing once the player has left", async () => {
  for (const [name, leave] of Object.entries({ nothing: () => {}, ...AWAY, ...CLICKS })) for (const way of [1, 2]) await each(async (t) => {
    const f = actor(t, LEDGE, [I.SAPPHIRE_LANTERN_3]), what = `${name}, way ${way}`;
    h.quest().setStage(f.player, 2);
    h.quest("while_guthix_sleeps").setStage(f.player, 900);
    f.creature = h.spawn(f, LIGHT_CREATURE, [...CREATURE_AT, CHASM]);
    f.creature.getMovementQueue().setBlockMovement?.(true);
    await send(f, { type: "npc_option", index: f.creature.getIndex(), clickType: ATTRACT });
    for (let i = 0; i < 5 && !h.core.MultiChatboxPrompt.getPending(f.player); i++) h.tick(f);
    assert.deepEqual(h.core.MultiChatboxPrompt.getPending(f.player)?.options, ["Travel across the chasm.", "Travel into the chasm."], what);
    await leave(f);
    const open = !!h.core.MultiChatboxPrompt.getPending(f.player);
    if (name === "a one-tile walk" || name === "Escape") assert.equal(open, false, `${what}: still open`);
    await send(f, { type: "dialogue_continue", widgetId: h.core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: way });
    h.ticks(f, 14);
    assert.equal(attracted(f), open && !(name in AWAY), what);
    if (name === "nothing") assert.ok(open, what);
    if (name in AWAY) assert.ok(home(f), what);
  });
});

const stones = (f) => f.player.getInventory().getAmount(I.MAGIC_STONE);

test("the stone comes only to a player who stays at the rock", async () => {
  for (const [name, leave] of Object.entries({ ...AWAY, ...CLICKS, nothing: () => {} })) {
    for (let ticks = 0; ticks < MINE_TICKS; ticks++) await each(async (t) => {
      const f = actor(t, [3222, 9499], [I.BRONZE_PICKAXE]), what = `${name}, ${ticks} ticks on`;
      await send(f, { type: "object_option", id: 6669, x: 3221, y: 9499, clickType: 1 });
      for (let i = 0; i < 5 && !f.messages.some(({ text }) => /swing your pick/.test(text)); i++) h.tick(f);
      assert.ok(f.messages.some(({ text }) => /swing your pick/.test(text)), what);
      h.ticks(f, ticks);
      const from = at(f);
      await leave(f);
      h.ticks(f, 14);
      // A walk clicked on the last tick sets off as the stone comes. Live sends busy in the swing, so an earlier one may be refused; ours sets off.
      const stays = name === "a one-tile walk" && ticks < MINE_TICKS - 1 ? at(f).join() === from.join() : !(name in AWAY);
      assert.equal(f.messages.some(({ text }) => /manage to mine/.test(text)), stays, what);
      assert.equal(stones(f), stays ? 1 : 0, what);
      if (name in AWAY) assert.ok(home(f), what);
    });
  }
});

test("a pack that fills up during the swing gets no stone and no word of one", async (t) => {
  const f = actor(t, [3222, 9499], [I.BRONZE_PICKAXE]);
  await send(f, { type: "object_option", id: 6669, x: 3221, y: 9499, clickType: 1 });
  for (let i = 0; i < 5 && !f.messages.some(({ text }) => /swing your pick/.test(text)); i++) h.tick(f);
  while (!f.player.getInventory().isFull()) f.player.getInventory().add(new h.core.Item(I.BRONZE_PICKAXE, 1), false);
  h.ticks(f, 14);
  assert.equal(stones(f), 0);
  assert.ok(!f.messages.some(({ text }) => /manage to mine/.test(text)));
});

test("a logout during the swing gives no stone, and one before a climb's slide saves the player where they stand", async () => {
  const gone = (f) => { logout(f); f.player.setRegistered(false); };
  for (let ticks = 0; ticks < MINE_TICKS; ticks++) await each(async (t) => {
    const f = actor(t, [3222, 9499], [I.BRONZE_PICKAXE]);
    await send(f, { type: "object_option", id: 6669, x: 3221, y: 9499, clickType: 1 });
    for (let i = 0; i < 5 && !f.messages.some(({ text }) => /swing your pick/.test(text)); i++) h.tick(f);
    h.ticks(f, ticks);
    gone(f);
    h.ticks(f, 14);
    assert.equal(stones(f), 0, `${ticks} ticks on`);
  });
  for (let ticks = 0; ticks < 4; ticks++) await each(async (t) => {
    const f = actor(t, [3238, 9499]);
    await send(f, { type: "object_option", id: 6672, x: 3239, y: 9499, clickType: 1 });
    h.ticks(f, ticks);
    const from = at(f);
    gone(f);
    h.ticks(f, 14);
    assert.deepEqual(at(f), from, `${ticks} ticks on`);
  });
});

test("clicks during a climb leave the player on one side of the slope, free to walk", async () => {
  for (const [name, click] of Object.entries(CLICKS)) for (let ticks = 0; ticks < 4; ticks++) await each(async (t) => {
    const f = actor(t, [3238, 9499]), what = `${name}, ${ticks} ticks on`;
    await send(f, { type: "object_option", id: 6672, x: 3239, y: 9499, clickType: 1 });
    h.ticks(f, ticks);
    await click(f);
    h.ticks(f, 14);
    if (name !== "a one-tile walk") assert.deepEqual(at(f), [3240, 9499], what);
    else assert.notEqual(at(f)[0], 3239, `${what}: on the rocks`);
    assert.equal(f.player.getForceMovement() ?? null, null, what);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, what);
  });
});

test("a climb broken off before its slide leaves the player where the exit takes them", async () => {
  for (const [name, leave] of Object.entries(AWAY)) for (let ticks = 0; ticks < 4; ticks++) await each(async (t) => {
    const f = actor(t, [3238, 9499]), what = `${name}, ${ticks} ticks on`;
    await send(f, { type: "object_option", id: 6672, x: 3239, y: 9499, clickType: 1 });
    h.ticks(f, ticks);
    const from = at(f), slid = from[0] === 3240;
    await leave(f);
    for (let i = 0; i < 14; i++) {
      h.tick(f);
      if (!slid && !home(f)) assert.deepEqual(at(f), from, `${what}: climbed on`);
    }
    // On the slide a teleport is refused, as on any obstacle.
    assert.ok(home(f) || (slid && /teleport/.test(name)), `${what}: at ${at(f)}`);
    assert.equal(f.player.getForceMovement() ?? null, null, what);
  });
});

/** Each held step, begun: its actor, how many ticks it lasts, and whether it has been done. */
const STEPS = {
  "the crossing": { ticks: DONE, begin: attract, done: (f) => at(f).join() === SHELF.join() },
  "the swing": { ticks: MINE_TICKS, begin: swing, done: (f) => stones(f) === 1 },
  "a climb down": { ticks: 2, begin: (t) => climb(t, [3238, 9499], 6672, [3239, 9499]), done: (f) => at(f)[0] === 3240 },
  "a climb up": { ticks: 1, begin: (t) => climb(t, [3241, 9525], 6673, [3240, 9525]), done: (f) => at(f)[0] === 3239 },
};
async function swing(t) {
  const f = actor(t, [3222, 9499], [I.BRONZE_PICKAXE]);
  await send(f, { type: "object_option", id: 6669, x: 3221, y: 9499, clickType: 1 });
  for (let i = 0; i < 5 && !f.messages.some(({ text }) => /swing your pick/.test(text)); i++) h.tick(f);
  return f;
}
async function climb(t, tile, id, [x, y]) {
  const f = actor(t, tile);
  await send(f, { type: "object_option", id, x, y, clickType: 1 });
  return f;
}

for (const [step, { ticks: length, begin, done }] of Object.entries(STEPS)) {
  test(`${step}: a logout queued while dying leaves on the respawn's tick, in Lumbridge`, async () => {
    for (let ticks = 0; ticks < length; ticks++) await each(async (t) => {
      const f = await begin(t), what = `${ticks} ticks on`;
      h.ticks(f, ticks);
      await AWAY["a death"](f);
      const from = queuedLogout(f);
      assert.ok(home(f), `${what}: respawned at ${from}, saved at ${at(f)}`);
      assert.deepEqual(at(f), from, what);
      assert.notEqual(f.player.getRenderAnimations()?.[0], FLOATING, what);
      for (let i = 0; i < 14; i++) h.core.TaskManager.process();
      assert.deepEqual(at(f), from, `${what}: afterwards`);
      assert.equal(stones(f), 0, what);
      if (f.creature) free(f, what);
    });
  });

  test(`${step}: a logout while teleporting gives nothing and moves the player no further`, async () => {
    for (const spell of ["a teleport spell", "a teleport tablet"]) for (let ticks = 0; ticks < length; ticks++) await each(async (t) => {
      const f = await begin(t), what = `${spell}, ${ticks} ticks on`;
      h.ticks(f, ticks);
      const held = f.player.getMovementQueue().isMovementBlocked(), stood = at(f), was = done(f);
      await AWAY[spell](f);
      queuedLogout(f);
      const saved = at(f);
      // The float may begin on the tick the queued logout takes, so it is asked for afterwards.
      const floated = f.animations.some(({ id }) => id === FLOAT_UP);
      if (step === "the crossing" && floated) assert.deepEqual(saved, SHELF, what);
      else if (step === "the crossing" && held) assert.deepEqual(saved, stood, `${what}: refused in the approach`);
      else assert.ok(home(f) || saved.join() === stood.join(), `${what}: from ${stood}, saved at ${saved}`);
      for (let i = 0; i < 14; i++) h.core.TaskManager.process();
      assert.deepEqual(at(f), saved, `${what}: afterwards`);
      if (step === "the swing") assert.equal(done(f), was, what);
      if (f.creature) free(f, what);
    });
  });

  test(`${step}: a box that opens on the way is left alone, and leaves the step alone`, async () => {
    for (const [name, open] of Object.entries(OTHER_BOXES)) for (let ticks = 0; ticks < length; ticks++) await each(async (t) => {
      const f = await begin(t), what = `${name}, ${ticks} ticks on`;
      h.ticks(f, ticks);
      open(f);
      const other = box(f), serial = f.player.getTeleportSerial();
      h.ticks(f, length + 25);
      assert.ok(done(f), `${what}: at ${at(f)}`);
      // The step's own move closes a menu that waits for its answer (docs/dialogue-click-close.md).
      const closed = name === "a menu" && f.player.getTeleportSerial() !== serial;
      assert.equal(box(f)[0], closed ? -1 : other[0], `${what}: the box ${closed ? "closes" : "stays"}`);
      if (!closed) assert.equal(box(f)[1], other[1], what);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, what);
      if (f.creature) free(f, what);
    });
  });
}

test("the menu of ways: a box that opens before it or in its place stays, and its old options do nothing", async () => {
  for (const [name, open] of Object.entries(OTHER_BOXES)) for (const early of [true, false]) await each(async (t) => {
    const f = actor(t, LEDGE, [I.SAPPHIRE_LANTERN_3]), what = `${name}, ${early ? "before it" : "in its place"}`;
    h.quest().setStage(f.player, 2);
    h.quest("while_guthix_sleeps").setStage(f.player, 900);
    f.creature = h.spawn(f, LIGHT_CREATURE, [...CREATURE_AT, CHASM]);
    f.creature.getMovementQueue().setBlockMovement?.(true);
    await send(f, { type: "npc_option", index: f.creature.getIndex(), clickType: ATTRACT });
    if (!early) for (let i = 0; i < 5 && !h.core.MultiChatboxPrompt.getPending(f.player); i++) h.tick(f);
    open(f);
    const other = box(f);
    h.ticks(f, 25);
    assert.equal(box(f)[0], other[0], `${what}: the box stays`);
    assert.equal(box(f)[1], other[1], what);
    if (name !== "a menu") await send(f, { type: "dialogue_continue", widgetId: h.core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
    h.ticks(f, 14);
    assert.equal(attracted(f), false, what);
    assert.deepEqual(at(f), LEDGE, what);
  });
});
