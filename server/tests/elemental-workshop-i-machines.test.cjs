// Run after `yarn build`: node --test tests/elemental-workshop-i-machines.test.cjs
// The Elemental Workshop's water controls, lava trough and furnace with real packets, against public rsprox.com recordings.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./elemental-workshop-harness.cjs");

const { BIT } = h;
const INSIDE = BIT.book | BIT.key | BIT.wall | BIT.stairs;
const RUNNING = INSIDE | BIT.water | BIT.bellows | BIT.air;
const EAST = { id: 3403, at: [2726, 9908], beside: [2726, 9907], south: [2726, 9905] };
const WEST = { id: 3404, at: [2713, 9908], south: [2713, 9905] };
const TROUGH = { id: 18519, at: [2718, 9871] };
const FURNACE = { id: 3410, at: [2725, 9874], front: [2724, 9875], south: [2724, 9874] };
const PLAYER_SYNC = 20;
/** The eight walk directions of the player sync. */
const WALK = ["south-west", "south", "south-east", "west", "east", "north-west", "north", "north-east"];
/** What a cited tick shows: messages, sounds, animations, the workshop's varp and varbit busy (12393). */
const SHOWN = /^(chat|sound|anim|varp 299|varbit 12393)/;
const HANDLE = ["chat You turn the handle.", "anim 4861", "sound 1541", "varbit 12393=1"];
let I;

before(async () => { await h.start(); I = h.core.ItemIdentifiers; });
after(h.stop);

const on = (f, tick) => f.seen.filter(([at, line]) => at === tick && SHOWN.test(line)).map(([, line]) => line);
const lastStep = (f) => f.seen.findLast(([, line]) => line.startsWith("at "))[0];
const click = (f, loc) => h.click(f, loc.id, ...loc.at);
const use = (f, item, loc) => h.use(f, item, loc.id, ...loc.at);
const wire = (stage) => stage & ~BIT.wall | 1 << 15;
const held = (f) => f.p.getMovementQueue().isMovementBlocked() || f.p.getCombat().isHeldStall();
/** `f.steps` notes [tick, direction] for each one-tile walk of the player's own that the client is sent. */
const watchSteps = (f) => {
  f.steps = [];
  const session = f.p.getSession();
  Object.assign(session.getChannel(), { kind: "websocket", binaryTransport: true }); // only a real client is sent the player sync
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (frame) => {
    // The sync starts with the player's own bits: moved, updated, two for the kind (1: a walk), three for the direction.
    if (frame[0] === PLAYER_SYNC && frame[15] >> 7 === 1 && (frame[15] >> 4 & 3) === 1) f.steps.push([f.clock, WALK[frame[15] >> 1 & 7]]);
    send(frame);
    return true;
  };
  h.tick(f, 2); // the first sync is a placement
};
const smelter = (t, at = FURNACE.front) => h.actor(t, at, { stage: RUNNING | BIT.fire, items: [[I.ELEMENTAL_ORE, 2], [I.COAL, 8]] });

// 6e2a6d89 t605-610 and t625-630, f1b34443 t1151-1156 and t1170-1175, c6dc7c40 t1931-1936 and t1952-1957, 6b75afd3 t13413-13418 and t13433-13438.
test("a water control turns two ticks after the last step, busy until its gate changes three ticks later", async (t) => {
  const f = h.actor(t, EAST.south, { stage: INSIDE });
  for (const [control, bit] of [[EAST, BIT.gate2], [WEST, BIT.gate1]]) {
    if (control === WEST) { await h.walk(f, ...WEST.south); h.tick(f, 14); }
    const before = h.stage(f);
    await click(f, control);
    const turned = h.until(f, "chat You turn the handle.");
    assert.equal(turned - lastStep(f), 2);
    assert.deepEqual(on(f, turned).sort(), [...HANDLE].sort());
    h.tick(f, 2);
    assert.equal(h.stage(f), before, "not before the third tick");
    h.tick(f);
    assert.deepEqual(on(f, turned + 3), [`varp 299=${wire(before | bit)}`, "varbit 12393=0"]);
  }
});

test("a player already standing at the control turns it at once", async (t) => {
  const f = h.actor(t, EAST.beside, { stage: INSIDE });
  await click(f, EAST);
  h.tick(f);
  assert.deepEqual(on(f, f.clock).sort(), [...HANDLE].sort());
});

// 6e2a6d89 t760-764, f1b34443 t1276-1280, c6dc7c40 t2043-2047, 6b75afd3 t13523-13529.
test("the bowl goes in two ticks after the last step and comes out full two ticks later", async (t) => {
  const f = h.actor(t, [2720, 9874], { stage: INSIDE, items: [[I.A_STONE_BOWL]] });
  await use(f, I.A_STONE_BOWL, TROUGH);
  const scooped = h.until(f, "anim 4862");
  assert.equal(scooped - lastStep(f), 2);
  assert.deepEqual(on(f, scooped), ["anim 4862", "varbit 12393=1"]);
  h.tick(f, 2);
  assert.deepEqual(on(f, scooped + 1), []);
  assert.deepEqual(on(f, scooped + 2), ["chat You fill the bowl with hot lava.", "sound 1537", "varbit 12393=0"]);
  assert.equal(h.count(f, I.A_STONE_BOWL_2), 1);
});

// Beside it, the step in front (+1), in (+2), out (+6): lava 6e2a6d89 t774-781, c6dc7c40 t2059-2065, 6b75afd3 t13542-13548; ore
// 6e2a6d89 t871-877, c6dc7c40 t2197-2203, 6b75afd3 t13650-13656. Clicked while standing beside it, the step on the click's tick:
// f0b763e5 t631-636 and t834-839. Clicked in front already, nothing on the click's tick: lava f1b34443 t1291-1296; ore f1b34443
// t1371-1376, a1475de8 t440-445 and t658-663.
const USES = {
  lava: {
    start: (t, at) => h.actor(t, at, { stage: RUNNING, items: [[I.A_STONE_BOWL_2]] }),
    item: () => I.A_STONE_BOWL_2,
    in: ["chat You empty the lava into the furnace.", "sound 1538", "varbit 12393=1"],
    out: [`varp 299=${wire(RUNNING | BIT.fire)}`, "chat The furnace bursts to life.", "varbit 12393=0"],
  },
  ore: {
    start: (t, at) => smelter(t, at),
    item: () => I.ELEMENTAL_ORE,
    in: ["anim 899", "chat You place the elemental ore and four heaps of coal into the furnace.", "varbit 12393=1"],
    out: ["anim 899", "chat You retrieve a bar of elemental metal.", "varbit 12393=0"],
  },
};
for (const [what, kind] of Object.entries(USES)) {
  for (const [from, beside, step] of [
    [[2720, 9874], [2724, 9874], "north"], [[2722, 9877], [2724, 9876], "south"], // walked up
    [[2724, 9874], null, "north"], [[2724, 9876], null, "south"], [FURNACE.front, null, null], // already there
  ]) {
    test(`the ${what}, ${beside ? "walked up" : "standing"} from ${from}: the player steps in front of the furnace and it goes in on the next tick`, async (t) => {
      const f = kind.start(t, from);
      watchSteps(f);
      let clicked = f.clock + 1;
      await use(f, kind.item(), FURNACE);
      if (beside) clicked = h.until(f, `at ${beside}`) + 1;
      h.tick(f);
      assert.equal(f.clock, clicked);
      assert.deepEqual(h.at(f), FURNACE.front);
      assert.deepEqual(f.steps.filter(([tick]) => tick === clicked), step ? [[clicked, step]] : [], "the walk the client is sent");
      assert.deepEqual(on(f, clicked), [], "and nothing else yet");
      h.tick(f, 5);
      assert.deepEqual(on(f, clicked + 1), kind.in);
      for (const tick of [2, 3, 4]) assert.deepEqual(on(f, clicked + tick), []);
      assert.deepEqual(on(f, clicked + 5), kind.out);
      assert.deepEqual(h.at(f), FURNACE.front);
      assert.equal(held(f), false);
      if (what === "ore") assert.deepEqual([I.ELEMENTAL_ORE, I.COAL, I.ELEMENTAL_METAL].map((id) => h.count(f, id)), [1, 4, 1]);
      else assert.equal(h.count(f, I.A_STONE_BOWL), 1);
    });
  }
}

const TELEPORTS = {
  "a teleport spell": (f) => {
    const { widgetId } = h.core.CacheDefinitions.getSpellByName("Varrock Teleport");
    return { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1 };
  },
  "a teleport tablet": (f) => action(f, I.VARROCK_TELEPORT, "Break"),
  "the Ectophial": (f) => action(f, I.ECTOPHIAL, "Empty"),
};
const action = (f, itemId, option) => ({ type: "inventory_action", slot: f.p.getInventory().getSlotForItemId(itemId), itemId, widgetId: 149 << 16, option, optionIndex: 1 });
/** A smelter who can cast Varrock Teleport and carries a tablet and the Ectophial. */
const traveller = (t, at) => {
  const f = smelter(t, at);
  const { Skill, SkillManager } = h.core;
  f.p.getSkillManager().setMaxLevels(Skill.MAGIC, 50, false).setExperience(Skill.MAGIC, SkillManager.getExperienceForLevel(50)).setCurrentLevels(Skill.MAGIC, 50, false);
  for (const id of [I.FIRE_RUNE, I.AIR_RUNE, I.AIR_RUNE, I.AIR_RUNE, I.LAW_RUNE, I.VARROCK_TELEPORT, I.ECTOPHIAL]) f.p.getInventory().adds(id, 1);
  return f;
};
const taken = (f) => [I.ELEMENTAL_ORE, I.COAL].map((id) => h.count(f, id));

for (const [name, packet] of Object.entries(TELEPORTS)) {
  test(`${name} on any tick at the furnace: ignored while held, and what went in comes out`, async (t) => {
    for (let ticks = 0; ticks <= 6; ticks++) {
      const f = traveller(t, FURNACE.south);
      await use(f, I.ELEMENTAL_ORE, FURNACE);
      h.tick(f, ticks);
      await f.connection.dispatch([packet(f)]);
      h.tick(f, 12);
      const away = h.at(f)[1] < 9000;
      // A spell's click waits for the player's turn, which on the bar's own tick comes after the bar.
      const free = [0, 6, ...(name === "a teleport spell" ? [5] : [])];
      assert.equal(away, free.includes(ticks), `${ticks}: only before it starts or after it ends`);
      assert.deepEqual([...taken(f), h.count(f, I.ELEMENTAL_METAL)], ticks === 0 ? [2, 8, 0] : [1, 4, 1], `${ticks}`);
      assert.equal(held(f), false);
      h.logout(f);
    }
  });
}

test("moved, killed or logged out in the tick in front of the furnace: nothing goes in and the player is free", async (t) => {
  const { Location } = h.core;
  const ends = {
    moved: (f) => f.p.moveTo(new Location(2720, 9895, 0)),
    "moved away and back": (f) => { f.p.moveTo(new Location(2720, 9895, 0)); f.p.moveTo(new Location(...FURNACE.front, 0)); },
    died: (f) => f.p.setHitpoints(0),
    "logged out": (f) => h.logout(f),
    "the coal gone": (f) => f.p.getInventory().deleteNumber(I.COAL, 5),
    "the ore gone": (f) => f.p.getInventory().deleteNumber(I.ELEMENTAL_ORE, 2),
  };
  for (const [name, stop] of Object.entries(ends)) {
    const f = smelter(t, FURNACE.south);
    await use(f, I.ELEMENTAL_ORE, FURNACE);
    h.tick(f);
    assert.equal(held(f), true, name);
    stop(f);
    const before = taken(f);
    h.tick(f);
    assert.equal(f.p.getCombat().isHeldStall(), false, name);
    if (name !== "died") assert.equal(held(f), false, name);
    if (name !== "died") assert.deepEqual(taken(f), before, name);
    h.tick(f, 14);
    assert.equal(h.count(f, I.ELEMENTAL_METAL), 0, name);
    assert.deepEqual(h.since(f, 0, /^(chat You place|varbit 12393=1)/), [], name);
    assert.equal(held(f), false, name);
    h.logout(f);
  }
});

test("a walk click, a second click and a cancelled task on any tick at the furnace change nothing", async (t) => {
  const inputs = {
    walk: (f) => h.walk(f, 2720, 9874),
    "second click": (f) => use(f, I.ELEMENTAL_ORE, FURNACE),
    cancel: (f) => { h.core.TaskManager.cancelTasks(f.p); h.core.TaskManager.cancelTasks(f.p.getIndex()); },
  };
  for (const [name, input] of Object.entries(inputs)) {
    for (let ticks = 1; ticks <= 5; ticks++) {
      const f = smelter(t, FURNACE.south);
      const clicked = f.clock + 1;
      await use(f, I.ELEMENTAL_ORE, FURNACE);
      h.tick(f, ticks);
      await input(f);
      h.tick(f, 6 - ticks);
      assert.deepEqual([...taken(f), h.count(f, I.ELEMENTAL_METAL)], [1, 4, 1], `${name} ${ticks}`);
      assert.deepEqual(on(f, clicked + 5), USES.ore.out, `${name} ${ticks}`);
      assert.deepEqual(h.at(f), FURNACE.front, `${name} ${ticks}`);
      assert.equal(held(f), false);
      h.logout(f);
    }
  }
});

test("the keyboard cannot step the player off and back while they are held in front of the furnace, and can otherwise", async (t) => {
  let seq = 0;
  const keys = async (f, dx) => {
    for (let i = 0; i < 15; i++) {
      await f.connection.dispatch([{ type: "movement_input", seq: ++seq, dx, dy: 0, rotation: 0, duration: 40, active: true, running: true }]);
      await new Promise((done) => setTimeout(done, 40));
    }
  };
  const free = smelter(t, FURNACE.front);
  await keys(free, -100);
  assert.notDeepEqual(h.at(free), FURNACE.front, "a free player steps off");
  h.logout(free);
  const f = smelter(t, FURNACE.south);
  await use(f, I.ELEMENTAL_ORE, FURNACE);
  h.tick(f);
  await keys(f, -100);
  assert.deepEqual(h.at(f), FURNACE.front);
  await keys(f, 100);
  h.tick(f, 5);
  assert.deepEqual([...taken(f), h.count(f, I.ELEMENTAL_METAL)], [1, 4, 1]);
});

test("walk clicks, keyboard movement, a second click, a drop and a teleport do nothing while the player is busy", async (t) => {
  const f = smelter(t);
  await use(f, I.ELEMENTAL_ORE, FURNACE);
  h.tick(f, 2);
  const { TeleportHandler, Location } = h.core;
  for (let i = 0; i < 3; i++) {
    await h.walk(f, 2720, 9874);
    await use(f, I.ELEMENTAL_ORE, FURNACE);
    await f.connection.dispatch([
      { type: "movement_input", seq: i + 1, dx: -1, dy: 0, rotation: 0, duration: 600, active: true, running: false },
      { type: "inventory_action", slot: f.p.getInventory().getSlotForItemId(I.COAL), itemId: I.COAL, widgetId: 149 << 16, option: "Drop" },
    ]);
    assert.equal(TeleportHandler.checkReqs(f.p, new Location(3222, 3218, 0)), false);
    h.tick(f);
    assert.deepEqual(h.at(f), FURNACE.front);
  }
  assert.deepEqual([h.count(f, I.ELEMENTAL_ORE), h.count(f, I.COAL)], [1, 4], "one ore, and nothing dropped");
  h.tick(f);
  assert.equal(h.count(f, I.ELEMENTAL_METAL), 1);
  assert.equal(held(f), false);
  await h.walk(f, 2720, 9874);
  h.tick(f, 4);
  assert.notDeepEqual(h.at(f), FURNACE.front, "free again");
});

test("a turn is dropped when the player is moved, dies or logs out, and never leaves them held", async (t) => {
  const { Location } = h.core;
  const ends = {
    moved: (f) => f.p.moveTo(new Location(2720, 9895, 0)),
    died: (f) => f.p.setHitpoints(0),
    "logged out": (f) => h.logout(f),
  };
  for (const [name, stop] of Object.entries(ends)) {
    const f = h.actor(t, EAST.beside, { stage: INSIDE });
    await click(f, EAST);
    h.tick(f);
    assert.equal(held(f), true, name);
    stop(f);
    h.tick(f, 4);
    assert.equal(h.stage(f), INSIDE, name);
    assert.equal(f.p.getCombat().isHeldStall(), false, name);
    h.tick(f, 10); // the death holds the player itself until they respawn
    assert.equal(held(f), false, name);
    h.logout(f);
  }
});

test("lava and ore already in the furnace are not lost when the player is moved, dies or logs out", async (t) => {
  const { Location } = h.core;
  const ends = { moved: (f) => f.p.moveTo(new Location(2720, 9895, 0)), died: (f) => f.p.setHitpoints(0), "logged out": (f) => h.logout(f) };
  for (const [name, stop] of Object.entries(ends)) {
    const f = smelter(t);
    await use(f, I.ELEMENTAL_ORE, FURNACE);
    h.tick(f, 2);
    stop(f);
    const bars = () => h.count(f, I.ELEMENTAL_METAL);
    if (name === "logged out") assert.equal(bars(), 1, "in the inventory that is saved");
    h.tick(f, name === "died" ? 1 : 4);
    assert.equal(bars(), 1, name);
    assert.equal(f.p.getCombat().isHeldStall(), false, name);
    h.logout(f);

    const g = h.actor(t, FURNACE.front, { stage: RUNNING, items: [[I.A_STONE_BOWL_2]] });
    await use(g, I.A_STONE_BOWL_2, FURNACE);
    h.tick(g, 2);
    stop(g);
    h.tick(g, 4);
    assert.ok(h.stage(g) & BIT.fire, name);
    h.logout(g);
  }
});

test("a click or a teleport in the arrive delay: the turn and the scoop still need the player there", async (t) => {
  const f = h.actor(t, [2726, 9906], { stage: INSIDE });
  await click(f, EAST);
  h.tick(f, 2);
  await click(f, EAST);
  h.tick(f, 5);
  assert.equal(f.seen.filter(([, line]) => line === "chat You turn the handle.").length, 1, "the second click is dropped");
  assert.equal(h.stage(f), INSIDE | BIT.gate2);

  const g = h.actor(t, [2726, 9906], { stage: INSIDE });
  await click(g, EAST);
  h.tick(g, 2);
  g.p.moveTo(new h.core.Location(2720, 9895, 0));
  h.tick(g, 5);
  assert.deepEqual(g.seen.filter(([, line]) => line === "chat You turn the handle."), []);
  assert.equal(held(g), false);
});

// a1475de8 t439-445 and f0b763e5 t630-636 clear the clicked ore with four coal.
// 6e2a6d89 t760-777 fills and empties the same bowl. Spares and stale slots are local cases.
for (const action of ["fill", "pour", "smelt"]) {
  for (const stale of [false, true]) {
    test(`workshop input slot: ${action} ${stale ? "stops if the slot changes" : "uses the later copy"}`, async (t) => {
      const fill = action === "fill", smelt = action === "smelt";
      const itemId = fill ? I.A_STONE_BOWL : smelt ? I.ELEMENTAL_ORE : I.A_STONE_BOWL_2;
      const { id, at: [x, y] } = fill ? TROUGH : FURNACE;
      const f = h.actor(t, fill ? [2720, 9874] : FURNACE.front, {
        stage: smelt ? RUNNING | BIT.fire : RUNNING,
        items: [[itemId, 2], [I.COAL, 4]],
      });
      const inv = f.p.getInventory();
      await f.connection.dispatch([{ type: "inventory_use_on", slot: 1, itemId, target: { kind: "loc", id, x, y, level: 0 } }]);
      if (fill) h.until(f, "anim 4862");
      else h.tick(f);
      if (stale) inv.setItem(1, new h.core.Item(I.LOGS, 1));
      h.tick(f, 6);
      assert.equal(inv.get(0).getId(), itemId);
      const result = fill ? I.A_STONE_BOWL_2 : smelt ? I.ELEMENTAL_METAL : I.A_STONE_BOWL;
      assert.equal(inv.get(1).getId(), stale ? I.LOGS : result);
      assert.equal(h.count(f, I.COAL), smelt && !stale ? 0 : 4);
      assert.equal(Boolean(h.stage(f) & BIT.fire), smelt || (action === "pour" && !stale));
    });
  }
}
