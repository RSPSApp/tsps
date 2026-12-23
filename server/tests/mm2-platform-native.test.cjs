// Monkey Madness II, chapter III: the Airship Platform. Run with node --test tests/mm2-platform-native.test.cjs after
// a build. Clicks go through the real connection, registered plugins, the cache's map and world ticks.
const assert = require("node:assert/strict");
const { after, before, mock, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KRUK_GREEGREE = 19525;
const MSPEAK_AMULET = 4021;
const START = [2066, 5404, 1];
/** Stage 80: Garkor has sent the player to the platform. */
const PLATFORM_STAGE = 80;

before(async () => {
  h.key = "monkey_madness_ii";
  const world = require("../dist/game/definition/WorldDefinition");
  const read = world.readWorldConfig;
  const config = mock.method(world, "readWorldConfig", (...args) => {
    const current = read(...args);
    return { ...current, plugins: { ...current.plugins, WorldAdmin: false } };
  });
  try {
    await h.setup([[2693, 2784], [2070, 5390], [2070, 5430], [2098, 5390], [2098, 5430]], { definitions: true });
  } finally {
    config.mock.restore();
  }
});
after(() => h.teardown());

function actor(t, at, items = [], stage = PLATFORM_STAGE, attributes = {}) {
  const f = h.actor(t, { stage, at, done: [], items, attributes });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 99, false).setCurrentLevels(h.core.Skill.AGILITY, 99, false);
  h.core.World.wakeRegions(); // as at login
  ticks(2);
  return f;
}

function ticks(count) {
  for (let i = 0; i < count; i++) h.core.World.process();
}

function position(f) {
  const loc = f.player.getLocation();
  return [loc.getX(), loc.getY(), loc.getZ()];
}

async function click(f, id, x, y, action, count = 8) {
  await f.connection.dispatch([{ type: "object_option", id, x, y, action }]);
  ticks(count);
}

const amount = (f, id) => f.player.getInventory().getAmount(id);
const said = (f, text) => f.messages.some((message) => message.text === text);

/** The rowboat's guard, by a player in Kruk's form. */
async function askGuard(t, stage, attributes) {
  const f = actor(t, [2694, 2784, 0], [], stage, attributes);
  f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(MSPEAK_AMULET, 1));
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(KRUK_GREEGREE, 1));
  const guard = h.spawn(f, 6811, [2693, 2784, 0]);
  return { f, guard };
}

test("the boat lands beside the ladder where the walkway starts", async (t) => {
  const { f, guard } = await askGuard(t, PLATFORM_STAGE);
  await h.converse(f, () => h.talk(f, guard), ["What's going on here?", "Construction platform?", "Can I visit the platform?"]);
  ticks(1);
  assert.deepEqual(position(f), START);
  assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false);
});

const { ROUTES, SIGHT_AHEAD, routeTiles } = require("../plugins/quests/monkeymadnessii/Platform.MonkeyMadnessII")._test;

/** The platform's own guards, from npc-spawns.json. */
function spawnGuards(t) {
  const rows = require("../data/definitions/npc-spawns.json").filter((row) => ROUTES[row.id]);
  const f = { npcs: [] };
  t.after(() => { for (const npc of f.npcs) h.core.World.getNpcs().remove(npc); });
  return rows.map((row) => h.spawn(f, row.id, [row.x, row.y, row.level]));
}

test("a guard throws a player it walks up to back to the start and spoils only the filled satchels", async (t) => {
  const [guard] = spawnGuards(t).filter((npc) => npc.getId() === 7122); // walks south from (2068,5402)
  const { SATCHEL: EMPTY, SATCHEL_2: FILLED } = h.core.ItemIdentifiers;
  const planted = { "quest.monkey_madness_ii.planted": 0b101 };
  const f = actor(t, [2068, 5388, 1], [EMPTY, FILLED, FILLED], PLATFORM_STAGE, planted);
  const shouts = [];
  t.mock.method(guard, "forceChat", (text) => shouts.push(text));
  for (let i = 0; i < 30 && position(f)[0] !== START[0]; i++) ticks(1);
  assert.deepEqual(position(f), START);
  // Two tiles ahead of him along the walkway, not further.
  assert.deepEqual([guard.getLocation().getX(), guard.getLocation().getY()], [2068, 5390]);
  assert.deepEqual(shouts, ["!"]);
  assert.ok(said(f, "You're caught by the guards and thrown from the platform into the sea."));
  assert.deepEqual([amount(f, EMPTY), amount(f, FILLED)], [3, 0]);
  assert.equal(f.player.getAttribute("quest.monkey_madness_ii.planted"), 0b101);
  assert.equal(h.stage(f), PLATFORM_STAGE);
  // The start is out of every guard's sight: he walks his whole round.
  f.messages.length = 0;
  ticks(120);
  assert.deepEqual(position(f), START);
  assert.equal(f.messages.length, 0);
});

test("a guard catches a player standing just past a bend in its walk", async (t) => {
  spawnGuards(t);
  const f = actor(t, [2068, 5410, 1]); // guard 7126 turns here
  for (let i = 0; i < 80 && position(f)[0] === 2068; i++) ticks(1);
  assert.deepEqual(position(f), START);
});

test("every tile the guards walk is watched", (t) => {
  const guards = spawnGuards(t);
  const tiles = guards.flatMap((guard) => routeTiles(ROUTES[guard.getId()]).map((tile) => [...tile, guard.getLocation().getZ()]));
  const f = actor(t, START);
  const missed = [];
  for (const tile of tiles) {
    f.player.moveTo(new h.core.Location(...tile));
    let turns = 0;
    do ticks(1); while (++turns < 90 && String(position(f)) === String(tile));
    if (turns === 90) missed.push(tile.join());
  }
  assert.deepEqual(missed, []);
});

test("a caught player stays at the start, whatever they had clicked", async (t) => {
  spawnGuards(t);
  const f = actor(t, [2068, 5387, 1]);
  f.player.setRunning(true);
  await click(f, 28621, 2075, 5396, "Investigate", 40);
  const caught = () => f.messages.filter((m) => m.text.startsWith("You're caught by the guards")).length;
  for (let i = 0; i < 60 && caught() === 0; i++) ticks(1);
  assert.equal(caught(), 1);
  ticks(60);
  assert.deepEqual(position(f), START);
  assert.equal(caught(), 1);
});

test("a guard does not see a player in a pocket beside the walkway", async (t) => {
  const guards = spawnGuards(t);
  const f = actor(t, [2066, 5395, 1]); // the map's safespot west of guard 7122's stretch
  ticks(120);
  assert.deepEqual(position(f), [2066, 5395, 1]);
  assert.equal(guards.length, 22);
});

/** NPCs run with a player nearby on their plane: one on each, in the Wiki map's safespots. */
const WATCHERS = [START, [2080, 5408, 2], [2075, 5407, 3]];
const watchers = (t) => WATCHERS.map((at) => actor(t, at));

const open = (x, y, z) => !h.core.RegionManager.blocked(new h.core.Location(x, y, z), null);

test("every guard walks its stretch of the walkway end to end and back", (t) => {
  const guards = spawnGuards(t);
  watchers(t);
  const visited = guards.map(() => new Set());
  for (let i = 0; i < 110; i++) {
    ticks(1);
    guards.forEach((npc, index) => visited[index].add(`${npc.getLocation().getX()},${npc.getLocation().getY()}`));
  }
  guards.forEach((npc, index) => {
    const tiles = routeTiles(ROUTES[npc.getId()]);
    for (const [x, y] of tiles) assert.ok(open(x, y, npc.getLocation().getZ()), `${npc.getId()} walks ${x},${y}`);
    assert.deepEqual([...visited[index]].sort(), tiles.map((tile) => tile.join(",")).sort(), `guard ${npc.getId()}`);
  });
});

// The legs the quest needs on each plane, between ladders (L), the crates, the barrel and the places for charges.
const LEGS = [
  ["the start to the first charge, both ladders up and the second charge", [2066, 5404, 1],
    [[2078, 5397, 1], [2084, 5430, 1], [2096, 5409, 1], [2088, 5419, 1]]],
  ["the ladder in the north-east to the barrel", [2097, 5422, 1], [[2090, 5430, 1]]],
  ["the ladder in the south to the crates", [2087, 5387, 1], [[2097, 5404, 1]]],
  ["the east ladder to the south ladder and the vines", [2097, 5408, 2], [[2087, 5386, 2], [2085, 5408, 2]]],
  ["the north ladder to the north-east ladder and the fourth charge", [2086, 5430, 2], [[2098, 5420, 2], [2096, 5412, 2]]],
  ["the vines to the third charge", [2080, 5408, 2], [[2080, 5430, 2]]],
  ["the east ladder to both gas cylinders", [2097, 5408, 3], [[2067, 5421, 3], [2097, 5394, 3]]],
];

test("every leg of the sabotage can be walked there and back without being seen", (t) => {
  const guards = spawnGuards(t);
  const players = watchers(t);
  // Watches the guards for a while: where each stands on every tick, and what it has in sight.
  const seen = [];
  const last = guards.map((npc) => npc.getLocation().clone());
  const facing = guards.map(() => [0, 0]);
  for (let tick = 0; tick < 1500; tick++) {
    ticks(1);
    const now = new Set();
    guards.forEach((npc, index) => {
      const at = npc.getLocation();
      const step = [at.getX() - last[index].getX(), at.getY() - last[index].getY()];
      if (step[0] || step[1]) facing[index] = step;
      last[index] = at.clone();
      for (let ahead = 0; ahead <= SIGHT_AHEAD; ahead++) {
        const [x, y] = [at.getX() + facing[index][0] * ahead, at.getY() + facing[index][1] * ahead];
        if (!open(x, y, at.getZ())) break;
        now.add([x, y, at.getZ()].join(","));
      }
    });
    seen.push(now);
  }
  assert.deepEqual(players.map(position), WATCHERS);
  const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  /** The tick a player who walks a tile at a time and waits in the pockets can first stand on `goal`, or null. */
  const arrival = (from, goal, begin) => {
    let here = new Set([from.join(",")]);
    for (let tick = begin; tick < seen.length; tick++) {
      const reach = new Set(here);
      for (const key of here) {
        const [x, y, z] = key.split(",").map(Number);
        for (const [dx, dy] of steps) if (open(x + dx, y + dy, z)) reach.add([x + dx, y + dy, z].join(","));
      }
      here = new Set([...reach].filter((key) => !seen[tick].has(key)));
      if (here.has(goal.join(","))) return tick - begin;
    }
    return null;
  };
  for (const [name, from, goals] of LEGS) {
    for (const goal of goals) {
      for (const tile of [from, goal]) assert.ok(open(...tile), `${name}: ${tile} is open`);
      for (const begin of [0, 37, 200, 701]) {
        for (const [a, b] of [[from, goal], [goal, from]]) {
          const took = arrival(a, b, begin);
          assert.ok(took !== null && took < 400, `${name}: ${a} to ${b} from tick ${begin}: ${took}`);
        }
      }
    }
  }
});

for (const y of [5408, 5409]) {
  test(`the vine on ${y} swings a player over the gap both ways`, async (t) => {
    const f = actor(t, [2078, 5409, 2]);
    const xp = () => f.player.getSkillManager().getExperience(h.core.Skill.AGILITY);
    const before = xp();
    await click(f, 28654, 2081, y, "Swing");
    assert.deepEqual(position(f), [2085, y, 2]);
    assert.ok(f.animations.some((animation) => animation.id === 750));
    assert.equal(xp() - before, 2);
    await click(f, 28654, 2081, y, "Swing");
    assert.deepEqual(position(f), [2080, y, 2]);
    assert.equal(xp() - before, 4);
  });
}

const PLANTED = "quest.monkey_madness_ii.planted";

test("the ladder at the start leads to the boat and the platform stays open until every charge is planted", async (t) => {
  const f = actor(t, [2067, 5404, 1], [], PLATFORM_STAGE, { [PLANTED]: 0b011111 });
  await click(f, 28620, 2065, 5404, "Climb-down");
  assert.deepEqual(position(f), [2694, 2784, 0]);
  assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false);
  assert.equal(h.stage(f), PLATFORM_STAGE);
});

test("with the sixth charge planted the ladder ends the sabotage, and the boat takes nobody back", async (t) => {
  const f = actor(t, [2097, 5394, 3], [h.core.ItemIdentifiers.SATCHEL_2], PLATFORM_STAGE, { [PLANTED]: 0b011111 });
  await click(f, 28626, 2096, 5393, "Investigate");
  assert.ok(said(f, "You have placed explosives on enough compromised locations to take down the entire platform."));
  assert.equal(h.stage(f), PLATFORM_STAGE);
  f.player.moveTo(new h.core.Location(...START));
  f.player.getPacketSender().sendInterfaceRemoval();
  ticks(2);
  await click(f, 28620, 2065, 5404, "Climb-down");
  assert.deepEqual(position(f), [2694, 2784, 0]);
  assert.deepEqual(h.shown(f)?.text, "You narrowly escape the explosions as you row away from the platform.");
  assert.equal(h.stage(f), 82);

  const { f: again, guard } = await askGuard(t, 82, { [PLANTED]: 0b111111 });
  const lines = await h.converse(again, () => h.talk(again, guard), ["I would like to go back to the construction platform."]);
  assert.ok(lines.some((line) => /off limits until further notice/.test(line)), lines.join(" / "));
  assert.deepEqual(position(again), [2694, 2784, 0]);
});

test("a player with all charges planted who left another way can take the boat back", async (t) => {
  const { f, guard } = await askGuard(t, PLATFORM_STAGE, { [PLANTED]: 0b111111 });
  await h.converse(f, () => h.talk(f, guard), ["What's going on here?", "Construction platform?", "Can I visit the platform?"]);
  ticks(1);
  assert.deepEqual(position(f), START);
});

const inspect = (f, id) => f.connection.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0,
  slot: f.player.getInventory().getSlotForItemId(id), itemId: id,
  buttonNum: [2, 3, 4, 6, 7][h.core.CacheDefinitions.getItem(id).inventoryActions.indexOf("Inspect")] }]).then(() => ticks(1));

test("the crate gives a satchel a search and the barrel fills every empty one", async (t) => {
  const { SATCHEL: EMPTY, SATCHEL_2: FILLED } = h.core.ItemIdentifiers;
  const f = actor(t, [2097, 5404, 1]);
  for (let i = 0; i < 2; i++) await click(f, 28652, 2097, 5405, "Search", 3);
  assert.equal(amount(f, EMPTY), 2);
  assert.equal(f.messages.filter((message) => message.text === "You find a satchel in the crates.").length, 2);
  await inspect(f, EMPTY);
  assert.equal(h.shown(f)?.text, "The satchel is empty.");

  f.player.moveTo(new h.core.Location(2090, 5430, 1));
  ticks(2);
  await click(f, 28653, 2089, 5431, "Search", 3);
  assert.deepEqual([amount(f, EMPTY), amount(f, FILLED)], [0, 2]);
  assert.ok(said(f, "You pack some explosives into the satchel."));
  await click(f, 28653, 2089, 5431, "Search", 3);
  assert.ok(said(f, "You need something to pack the explosives into."));
  await inspect(f, FILLED);
  assert.equal(h.shown(f)?.text, "The satchel is primed with explosives.");

  const full = actor(t, [2097, 5404, 1], Array(28).fill(EMPTY));
  await click(full, 28652, 2097, 5405, "Search", 3);
  assert.equal(amount(full, EMPTY), 28);
  assert.ok(said(full, "You don't have enough inventory space."));
});

test("a weak point says what it is, takes a satchel used on it, and no second one", async (t) => {
  const { SATCHEL_2: FILLED } = h.core.ItemIdentifiers;
  const f = actor(t, [2097, 5394, 3]);
  const investigate = () => click(f, 28626, 2096, 5393, "Investigate", 3);
  await investigate();
  assert.equal(h.shown(f)?.text, "The cylinder is full of explosive gas, a small explosion could ignite it.");
  f.player.getInventory().adds(FILLED, 2);
  const use = () => f.connection.dispatch([{ type: "item_on_object", widgetId: 149 << 16, objectId: 28626, x: 2096, y: 5393,
    itemId: FILLED, slot: f.player.getInventory().getSlotForItemId(FILLED) }]).then(() => ticks(3));
  await use();
  assert.ok(said(f, "You carefully strap down the satchel of explosives."));
  assert.equal(amount(f, FILLED), 1);
  await use();
  assert.ok(said(f, "You have already strapped a satchel here."));
  assert.equal(amount(f, FILLED), 1);
  f.player.getInventory().deleteNumber(FILLED, 1);
  await investigate();
  assert.equal(h.shown(f)?.text, "You have strapped explosives onto the gas cylinder.");
});

test("a support without a satchel gives the player's hint", async (t) => {
  for (const [id, x, y, from] of [[28621, 2075, 5396, [2078, 5397, 1]], [28622, 2090, 5418, [2088, 5419, 1]]]) {
    const f = actor(t, from);
    await click(f, id, x, y, "Investigate", 6);
    assert.match(h.shown(f)?.text ?? "", /^There must be some kind of explosive somewhere on this platform/);
  }
});
