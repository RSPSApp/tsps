// Run after `yarn build`: node --test tests/grand-tree-walks.test.cjs
//
// The Grand Tree's scripted walks (the trapdoor and the ladder with the King, Glough's arrest) against five public
// rsprox.com recordings of the whole quest on normal worlds (docs/quests/grand-tree/README.md, "Scripted walks").
// Real packets, every plugin, the real cache and map. Ticks count from the continue that starts each scene.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const KEY = "grand_tree";
const FLOOR = 827, LADDER = 828; // the reach into the trapdoor, the climb
const TRAPDOOR = [2463, 3497, 0], CLOSED = 2446, OPEN = 2445, OPENS = 91;
const BELOW = [2463, 9896, 0], ABOVE = [2464, 3497, 0], CELL = [2464, 3496, 3], LUMBRIDGE = [3222, 3218, 0];
const KING = 1423, GLOUGH = 1424, GUARD = 1433, FOREMAN = 1429, FEMI = 1431;
const IN_CART = [2459, 3409, 0], SEAT = [2954, 3025, 0], OFFICE = [2955, 3033, 0];
const MAGIC_LEVEL = 25;
let core;

before(async () => {
  h.key = KEY;
  await h.setup([[2466, 3496], [2482, 3463], [2464, 9897], [2458, 3383], [2459, 3409], [3000, 3044], [2955, 3033]], { definitions: true });
  core = h.core;
  // World.process's order: tasks, NPCs, then each player's packets and steps. The harness leaves the NPCs standing.
  h.tick = (f) => {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    for (const npc of near(f, null, 12)) if ([KING, GUARD, FOREMAN].includes(npc.getId())) npc.process();
    f.connection.processTurnPackets();
    f.player.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.player.getIndex());
    AreaManager.process(f.player);
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
    for (const npc of near(f, null, 12)) {
      const words = npc.getForcedChat?.();
      if (words && f.words.at(-1)?.text !== words) f.words.push({ tick: f.tick, text: words });
      if ([KING, GUARD, FOREMAN].includes(npc.getId())) f.npcPath.push([f.tick, npc.getId(), tile(npc)]);
      npc.resetUpdating();
    }
    f.path.push([f.tick, at(f)]);
    const line = h.shown(f);
    if (line && f.said.at(-1)?.text !== line.text) f.said.push({ tick: f.tick, ...line });
  };
});
after(h.teardown);

const tile = (mobile) => { const l = mobile.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const at = (f) => tile(f.player);
/** The tiles an NPC steps to from a tick on, with the ticks after it; [] for one who stands. */
const steps = (f, id, from, until = Infinity) => {
  let last = f.npcPath.findLast(([tick, npc]) => npc === id && tick < from)?.[2];
  return f.npcPath.filter(([tick, npc, to]) => {
    if (npc !== id || tick < from || tick > from + until || String(to) === String(last)) return false;
    last = to;
    return true;
  }).map(([tick, , to]) => [tick - from, to.slice(0, 2)]);
};
const near = (f, id, radius) => core.World.getNpcsNear(f.player.getLocation(), radius, f.player.getPrivateArea())
  .filter((npc) => id === null || npc.getId() === id);
const object = (id, [x, y, z]) => core.MapObjects.get(id, new core.Location(x, y, z), null);
const stage = (f) => h.quest(KEY).getStage(f.player);
const blocked = (f) => f.player.getMovementQueue().isMovementBlocked();

function actor(t, tile, value, items = []) {
  const f = h.actor(t, { at: tile, done: [] });
  Object.assign(f, { words: [], path: [], npcPath: [] });
  h.quest(KEY).setStage(f.player, value);
  for (const id of items) f.player.getInventory().add(new core.Item(id, 1), false);
  t.after(() => h.ticks(f, 30)); // the trapdoor shuts again
  return f;
}

/** The King at `tile`: the harness leaves the map's own NPCs out. */
function stand(f, tile) {
  const king = near(f, KING, 12)[0] ?? h.spawn(f, KING, tile);
  king.getMovementQueue().reset();
  king.setScriptedMovement(false);
  king.moveTo(new core.Location(...tile));
  king.resetUpdating(); // or he is still marked as just placed, and stands
  return king;
}
/** The player on `tile`, as one who walked there: NPCs only walk through those who have not moved since logging in. */
function standPlayer(f, tile) {
  f.player.moveTo(new core.Location(...tile));
  f.player.claimTileOccupancy();
}

async function until(f, text) {
  for (let i = 0; i < 160; i++) {
    const line = h.shown(f);
    if (line?.text?.startsWith(text) || (line?.who === "menu" && line.text.includes(text))) return;
    if (line && line.who !== "menu") await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`"${text}" never showed; said: ${JSON.stringify(f.said.slice(-6))}`);
}

/** Continues the line showing; returns the tick the continue is handled on, which everything counts from. */
async function go(f) {
  const from = f.tick + 1;
  await h.continueLine(f);
  return from;
}
function ticksTo(f, from, text, limit = 40) {
  for (let i = 0; i < limit && !h.shown(f)?.text?.startsWith(text); i++) h.tick(f);
  assert.ok(h.shown(f)?.text?.startsWith(text), `"${text}" shows; said: ${JSON.stringify(f.said.slice(-4))}`);
  return f.tick - from;
}
const words = (f, from, text) => f.words.filter((w) => w.text === text).map((w) => w.tick - from);
const reach = (f, from, id) => f.animations.filter((a) => a.id === id && a.tick >= from).map((a) => a.tick - from);
const arrives = (f, from, [x, y, z]) => (f.path.find(([tick, p]) => tick >= from && p[0] === x && p[1] === y && p[2] === z)?.[0] ?? NaN) - from;
const firstStep = (f, from) => {
  const start = f.path.find(([tick]) => tick === from - 1)[1];
  return (f.path.find(([tick, p]) => tick >= from && String(p) !== String(start))?.[0] ?? NaN) - from;
};

/** "Not here, follow me." showing, the player and the King where the scene finds them. */
async function atTrapdoor(t, player, king, items = []) {
  const f = actor(t, player, 0, items);
  const npc = stand(f, king);
  await h.talk(f, npc);
  await until(f, "You seem worried, what's up?");
  await h.choose(f, "You seem worried, what's up?");
  await until(f, "Not here, follow me.");
  standPlayer(f, player);
  stand(f, king);
  return f;
}

// The player, the King, then "Down here.", the reach and the landing.
const DOWN = {
  "e8be9229 ticks 1062-1071": [[2466, 3497, 0], [2465, 3497, 0], 3, 8, 9],
  "3c2b27ed ticks 5750-5762": [[2467, 3495, 0], [2467, 3496, 0], 5, 11, 12],
  "84756ca9 ticks 2593-2605": [[2467, 3496, 0], [2467, 3497, 0], 5, 11, 12],
  "6f2576e1 ticks 10204-10216": [[2467, 3495, 0], [2467, 3496, 0], 5, 11, 12],
  "9fc75a7e ticks 2378-2380": [[2464, 3497, 0], [2464, 3498, 0], 0, 1, 2],
};
// His steps and their ticks, the first on the continue's own. In 6f2576e1 he stops short after two: not compared.
const KING_DOWN = {
  "e8be9229 ticks 1062-1071": [[0, [2464, 3497]], [1, [2464, 3498]]],
  "3c2b27ed ticks 5750-5762": [[0, [2466, 3497]], [1, [2465, 3497]], [2, [2464, 3497]], [3, [2464, 3498]]],
  "84756ca9 ticks 2593-2605": [[0, [2466, 3497]], [1, [2465, 3497]], [2, [2464, 3497]], [3, [2464, 3498]]],
  "9fc75a7e ticks 2378-2380": [],
};
for (const [recording, [player, king, speaks, reaches, lands]] of Object.entries(DOWN)) {
  test(`down the trapdoor waits for the King's walk and then the player's (${recording})`, async (t) => {
    const f = await atTrapdoor(t, player, king);
    const from = await go(f);
    assert.equal(object(OPEN, TRAPDOOR) !== null, speaks === 0, "open only once the King speaks");
    ticksTo(f, from, "So what is this place?");
    assert.deepEqual(words(f, from, "Down here."), [speaks]);
    assert.deepEqual(f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === OPENS).map((c) => c.tick - from), [speaks]);
    assert.deepEqual(reach(f, from, FLOOR), [reaches]);
    assert.equal(arrives(f, from, BELOW), lands);
    if (reaches - speaks > 1) assert.equal(firstStep(f, from), speaks, "the first step is on the King's own line");
    if (KING_DOWN[recording]) assert.deepEqual(steps(f, KING, from), KING_DOWN[recording], "the King's own walk");
    assert.equal(f.tick - from, lands + 6);
    assert.equal(blocked(f), false);
    h.ticks(f, 10);
    assert.ok(object(CLOSED, TRAPDOOR), "shut again");
  });
}

/** "I'll show you the way back up." showing below. */
async function atLadder(t, player, king) {
  const f = await atTrapdoor(t, ABOVE, [2464, 3498, 0]);
  await go(f);
  ticksTo(f, f.tick, "So what is this place?");
  stand(f, king);
  await until(f, "Yes.");
  await h.choose(f, "Yes.");
  await until(f, "I'll show you the way back up.");
  standPlayer(f, player);
  stand(f, king);
  return f;
}

const UP = {
  "84756ca9 ticks 2690-2700": [[2463, 9896, 0], [2466, 9898, 0], 4, 9, 10],
  "6f2576e1 ticks 10346-10356": [[2463, 9896, 0], [2464, 9896, 0], 4, 9, 10],
  "3c2b27ed ticks 5854-5864": [[2463, 9896, 0], [2462, 9896, 0], 4, 9, 10],
  "9fc75a7e ticks 2489-2500": [[2463, 9896, 0], [2464, 9895, 0], 5, 10, 11],
  "e8be9229 ticks 1165-1176": [[2462, 9897, 0], [2462, 9898, 0], 4, 10, 11],
};
// In 3c2b27ed and 9fc75a7e one of the cave's gnome guards stands in his way, so his steps are not compared.
const KING_UP = {
  "84756ca9 ticks 2690-2700": [[0, [2465, 9898]], [1, [2464, 9898]]],
  "6f2576e1 ticks 10346-10356": [[0, [2464, 9897]], [1, [2464, 9898]]],
  "e8be9229 ticks 1165-1176": [[0, [2463, 9898]], [1, [2464, 9898]]],
};
for (const [recording, [player, king, speaks, climbs, lands]] of Object.entries(UP)) {
  test(`up the ladder waits the same way (${recording})`, async (t) => {
    const f = await atLadder(t, player, king);
    const from = await go(f);
    h.ticks(f, lands + 1);
    assert.deepEqual(words(f, from, "Up here."), [speaks]);
    if (KING_UP[recording]) assert.deepEqual(steps(f, KING, from, speaks), KING_UP[recording], "the King's own walk");
    assert.deepEqual(reach(f, from, LADDER), [climbs]);
    assert.equal(arrives(f, from, ABOVE), lands);
    assert.equal(blocked(f), false);
  });
}

/** "Guards! Guards!" showing upstairs. */
async function atArrest(t, player, glough, items = []) {
  const f = actor(t, player, 70, [core.ItemIdentifiers.GLOUGHS_JOURNAL, ...items]);
  const npc = h.spawn(f, GLOUGH, glough);
  await h.talk(f, npc);
  await until(f, "Guards! Guards!");
  standPlayer(f, player);
  return f;
}

// The player, Glough, "Come with me!"; then from its continue: the first step, the climb, the cell, the King's line.
// The guard, from the continue of "Come with me!" to the climb: he stands with the player a tile away.
const GUARD_STANDS = {
  "3c2b27ed ticks 6642-6664": [2477, 3462], "84756ca9 ticks 3420-3444": [2478, 3463],
  "6f2576e1 ticks 11147-11174": [2479, 3463], "9fc75a7e ticks 3313-3337": [2475, 3462],
};
const GUARD_WALKS = [[0, [2478, 3463]], [1, [2477, 3463]]]; // e8be9229 ticks 1955-1956
const ARREST = {
  "3c2b27ed ticks 6642-6664": [[2478, 3462, 1], [2479, 3462, 1], 3, 4, 8, 9, 16],
  "84756ca9 ticks 3420-3444": [[2479, 3463, 1], [2480, 3463, 1], 4, 4, 9, 10, 17],
  "6f2576e1 ticks 11147-11174": [[2480, 3463, 1], [2479, 3464, 1], 5, 5, 11, 12, 19],
  // West of the ladder, which keeps the player from walking (starts: 0).
  "9fc75a7e ticks 3313-3337": [[2475, 3463, 1], [2476, 3462, 1], 4, 0, 10, 11, 18],
  "e8be9229 ticks 1944-1977": [[2483, 3463, 1], [2484, 3463, 1], 8, 5, 14, 15, 22],
};
for (const [recording, [player, glough, comes, starts, climbs, lands, speaks]] of Object.entries(ARREST)) {
  test(`the arrest waits for the guard's walks and the player's (${recording})`, async (t) => {
    const f = await atArrest(t, player, glough);
    assert.equal(ticksTo(f, await go(f), "Come with me!"), comes);
    assert.equal(blocked(f), false);
    const from = await go(f);
    assert.equal(ticksTo(f, from, "Traveller please accept my apologies!"), speaks);
    if (starts) assert.equal(firstStep(f, from), starts);
    assert.deepEqual(reach(f, from, LADDER), [climbs]);
    assert.equal(arrives(f, from, CELL), lands);
    assert.deepEqual(steps(f, GUARD, from), GUARD_STANDS[recording] ? [] : GUARD_WALKS);
    const stood = f.npcPath.findLast(([, npc]) => npc === GUARD)[2];
    assert.deepEqual(stood.slice(0, 2), GUARD_STANDS[recording] ?? [2477, 3463]);
    assert.equal(blocked(f), false);
  });
}

/** "Jump in the back of the cart." showing. */
async function atCart(t, player, items = []) {
  const f = actor(t, player, 90, items);
  await h.talk(f, h.spawn(f, FEMI, [player[0] - 1, player[1] + (player[0] === 2458 ? 1 : 0), 0]));
  await until(f, "Jump in the back of the cart.");
  standPlayer(f, player);
  h.tick(f);
  return f;
}

// The player, then the climb and the landing; the first step is on the continue's own tick.
const CART = {
  "84756ca9 ticks 3826-3832": [[2461, 3381, 0], 5, 6],
  "3c2b27ed ticks 7055-7062": [[2461, 3382, 0], 6, 7],
  "e8be9229 ticks 2382-2389": [[2458, 3382, 0], 6, 7],
  "9fc75a7e ticks 3756-3763": [[2458, 3382, 0], 6, 7],
};
for (const [recording, [player, climbs, lands]] of Object.entries(CART)) {
  test(`Femi's cart waits for the player's walk (${recording})`, async (t) => {
    const f = await atCart(t, player);
    const from = await go(f);
    assert.equal(ticksTo(f, from, "Okay, traveller, you'd better get going."), lands);
    assert.equal(firstStep(f, from), 0);
    assert.deepEqual(reach(f, from, LADDER), [climbs]);
    assert.equal(arrives(f, from, IN_CART), lands);
    assert.equal(blocked(f), false);
  });
}

/** "Follow me." showing on the docks. */
async function atOffice(t, items = []) {
  const f = actor(t, [3001, 3044, 0], 80, items);
  await h.talk(f, h.spawn(f, FOREMAN, [3000, 3044, 0]));
  await until(f, "Hmm...in that case we'd better go to my office.");
  h.tick(f);
  return f;
}

// 6f2576e1 ticks 11401-11421, 84756ca9 3618-3638 and e8be9229 2165-2185.
test("the foreman's office: the fade, the walk in and his question on the recorded ticks", async (t) => {
  const f = await atOffice(t);
  const from = await go(f);
  assert.equal(ticksTo(f, from, "Tell me again why you're here."), 20);
  assert.equal(firstStep(f, from), 2);
  assert.equal(arrives(f, from, OFFICE), 5);
  assert.deepEqual(f.path.filter(([tick]) => tick >= from + 6 && tick <= from + 16).map(([, p]) => p.slice(0, 2)), [
    [2956, 3034], [2957, 3034], [2956, 3033], [2955, 3032], [2954, 3031], [2954, 3030], [2954, 3029], [2954, 3028],
    [2954, 3027], [2954, 3026], [2954, 3025]]);
  // One tile a tick from +8, seated at +14 (84756ca9 ticks 3626-3632, e8be9229 2173-2179).
  assert.deepEqual(f.npcPath.filter(([tick, npc]) => npc === FOREMAN && tick >= from + 7 && tick <= from + 14)
    .map(([tick, , to]) => [tick - from, to.slice(0, 2)]), [
    [7, [2954, 3031]], [8, [2954, 3030]], [9, [2954, 3029]], [10, [2954, 3028]], [11, [2954, 3027]],
    [12, [2954, 3026]], [13, [2954, 3025]], [14, [2954, 3024]]]);
  const [foreman] = near(f, FOREMAN, 3);
  assert.deepEqual([foreman.getLocation().getX(), foreman.getLocation().getY()], [2954, 3024]);
  assert.equal(foreman.isScriptedMovement(), false, "free to attack after a wrong answer");
  assert.equal(blocked(f), false);
});

// Clicks during these walks do nothing in the recordings: a walk (e8be9229 ticks 1167-1175 and 1968-1970), Talk-to on
// the King (84756ca9 tick 2602) and on the foreman (84756ca9 tick 3634, e8be9229 tick 2182), the ladder (84756ca9 tick
// 2698). Ours: no public recording shows a teleport or an item tried while the player is held.
const RUNES = ["LAW_RUNE", "AIR_RUNE", "AIR_RUNE", "AIR_RUNE", "FIRE_RUNE"];
const ESCAPES = {
  "the Varrock Teleport spell": [RUNES, (f) => {
    const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
    return f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
  }],
  "a Varrock teleport tablet": [["VARROCK_TELEPORT"], (f) => useItem(f, "VARROCK_TELEPORT", "Break")],
  "an Ectophial": [["ECTOPHIAL"], (f) => useItem(f, "ECTOPHIAL", "Empty")],
  "a walk click": [[], (f) => f.connection.dispatch([{ type: "move", worldX: at(f)[0] + 3, worldY: at(f)[1], modifierFlags: 0 }])],
  "whatever cancels a player's tasks": [[], (f) => {
    core.TaskManager.cancelTasks(f.player);
    core.TaskManager.cancelTasks(f.player.getIndex());
  }],
};
function useItem(f, name, option) {
  const itemId = core.ItemIdentifiers[name];
  return f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option }]);
}
/** Each held scene: how it starts, how many ticks it holds, where it ends. */
const SCENES = {
  "going down": { hold: 11, end: BELOW, start: (t, items) => atTrapdoor(t, [2467, 3496, 0], [2467, 3497, 0], items) },
  "the guard coming": { hold: 7, end: [2483, 3463, 1], start: (t, items) => atArrest(t, [2483, 3463, 1], [2484, 3463, 1], items) },
  "the escort": { hold: 9, end: CELL, start: async (t, items) => {
    const f = await atArrest(t, [2479, 3463, 1], [2480, 3463, 1], items);
    ticksTo(f, await go(f), "Come with me!");
    return f;
  } },
  "Femi's cart": { hold: 6, end: IN_CART, start: (t, items) => atCart(t, [2461, 3382, 0], items) },
  "the walk to the office": { hold: 19, end: SEAT, start: (t, items) => atOffice(t, items) },
};
async function begin(t, scene, names = []) {
  const f = await SCENES[scene].start(t, names.map((name) => core.ItemIdentifiers[name]));
  f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, MAGIC_LEVEL);
  f.player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, MAGIC_LEVEL, false);
  return f;
}
for (const [scene, { hold, end }] of Object.entries(SCENES)) {
  for (const [what, [names, use]] of Object.entries(ESCAPES)) {
    test(`${what} changes nothing during ${scene}`, async (t) => {
      const f = await begin(t, scene, names);
      const amounts = () => names.map((name) => f.player.getInventory().getAmount(core.ItemIdentifiers[name]));
      const carried = amounts();
      await go(f);
      for (let tick = 1; tick <= hold; tick++) {
        assert.equal(blocked(f), true, `held on tick ${tick}`);
        await use(f);
        h.tick(f);
      }
      h.ticks(f, 3);
      assert.deepEqual([at(f), amounts(), blocked(f)], [end, carried, scene === "going down"]);
      h.ticks(f, 8);
      assert.equal(blocked(f), false);
    });
  }

  const LEAVE = {
    "being moved": (f) => f.player.moveTo(new core.Location(...LUMBRIDGE)),
    "a death": (f) => f.player.setHitpoints(0),
  };
  for (const [how, leave] of Object.entries(LEAVE)) {
    test(`${how} during ${scene} ends it there and lets the player go`, async (t) => {
      for (let ticks = 0; ticks < hold; ticks += 2) {
        const f = await begin(t, scene);
        await go(f);
        h.ticks(f, ticks);
        leave(f);
        const before = stage(f);
        h.ticks(f, 30);
        assert.deepEqual([at(f), stage(f), h.shown(f)], [LUMBRIDGE, before, null], `${ticks}`);
        assert.equal(blocked(f), false);
        assert.ok(!f.player.getDialogueManager().getCurrent?.(), "no conversation is left waiting");
        assert.equal(core.World.getNpcs().search?.((npc) => npc?.getId?.() === GUARD) ?? null, null, "no guard is left");
        f.player.setHitpoints(10);
      }
    });
  }

  test(`a logout during ${scene} leaves nothing behind`, async (t) => {
    const f = await begin(t, scene);
    await go(f);
    h.ticks(f, 2);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    core.World.getPlayers().remove(f.player);
    const there = at(f);
    for (let i = 0; i < 20; i++) core.TaskManager.process();
    assert.deepEqual(at(f), there);
    assert.equal(blocked(f), false);
  });
}

test("a teleport out of the cell before the King comes leaves his talk behind", async (t) => {
  const f = await begin(t, "the escort");
  const from = await go(f);
  for (let i = 0; i < 20 && Number.isNaN(arrives(f, from, CELL)); i++) h.tick(f);
  h.ticks(f, 1);
  f.player.moveTo(new core.Location(...LUMBRIDGE));
  h.ticks(f, 15);
  assert.deepEqual([h.shown(f), stage(f)], [null, 70]);
});

/** Continues every line until the talk is over; returns what was said. */
async function talkOut(f) {
  const from = f.said.length;
  for (let i = 0, quiet = 0; i < 120 && quiet < 10; i++) {
    const line = h.shown(f);
    assert.notEqual(line?.who, "menu", line?.text);
    quiet = line ? 0 : quiet + 1;
    if (line) await h.continueLine(f);
    else h.tick(f);
  }
  return f.said.slice(from).map((line) => line.text);
}
const CHARLIE = 1428, CHARLIE_AT = [2464, 3495, 3], OUTSIDE = [2465, 3496, 3];

test("a player back in the cell without the King is freed through Charlie, and the quest moves on", async (t) => {
  const f = actor(t, CELL, 70); // logged in where they left, before the King spoke
  await h.talk(f, h.spawn(f, CHARLIE, CHARLIE_AT));
  await until(f, "Traveller please accept my apologies!");
  assert.equal(stage(f), 70);
  await until(f, "I'm afraid Glough has placed guards");
  assert.deepEqual([at(f), stage(f)], [OUTSIDE, 80], "out, and the stage moves with the King's line, as in his own talk");
  const said = await talkOut(f);
  assert.ok(said.includes("I'm sorry again Traveller!"));
  assert.deepEqual([stage(f), blocked(f), near(f, KING, 12).length], [80, false, 0], "the King leaves");
});

test("outside the cell Charlie's talk stops before the King, and another arrest still frees the player", async (t) => {
  // Not arrested yet, or let out by Charlie's talk while it left the stage at 70.
  const f = actor(t, OUTSIDE, 70);
  await h.talk(f, h.spawn(f, CHARLIE, CHARLIE_AT));
  await until(f, "It's Glough!");
  const said = await talkOut(f);
  assert.equal(said.at(-1), "Thanks Charlie!");
  assert.deepEqual([stage(f), near(f, KING, 12).length], [70, 0]);
  const again = await begin(t, "the escort");
  await go(again);
  ticksTo(again, again.tick, "Traveller please accept my apologies!");
  await talkOut(again);
  assert.deepEqual([at(again), stage(again), near(again, KING, 12).length], [OUTSIDE, 80, 0]);
});
