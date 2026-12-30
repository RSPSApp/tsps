// Run after `yarn build`: node --test tests/boss-fighter-colosseum.test.cjs
//
// The rules the boss_fighter plays the Fortis Colosseum by (Colosseum, SolHeredit and Stand.BotScripts), over plain data. The twelve
// waves themselves, ten seeds of them, are in boss-fighter-bosses.test.cjs.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { chooseModifier, finish, turnOf, volleyOf } = require("../plugins/bots/bot-scripts/boss-fighter/Colosseum.BotScripts");
const { speared, slammed, plan } = require("../plugins/bots/bot-scripts/boss-fighter/SolHeredit.BotScripts");
const Stand = require("../plugins/bots/bot-scripts/boss-fighter/Stand.BotScripts");
const { DataServer } = require("../plugins/player-sdk/data/DataServer.PlayerSdk");

const { colosseum } = DataServer.bossFight("Sol Heredit");
const monsters = Object.values(colosseum.monsters);
const kind = (name) => monsters.find((monster) => monster.kind === name);
const open = Stand.mapOf({ blocked: () => false, clear: () => true });
const body = (rest) => ({ x: 10, y: 10, size: 1, uses: "ranged", range: 15, every: 5, waits: 0, hits: 40, ...rest });

test("it takes the modifier that costs it least, counting the tier it would be", () => {
  const none = () => 0;
  assert.equal(chooseModifier(["bees", "volatility", "quartet"], none), 1);
  assert.equal(chooseModifier(["doom", "solarflare", "totemic"], none), 0);
  assert.equal(chooseModifier(["volatility", "red-flag", "bees"], (name) => (name === "volatility" ? 1 : 0)), 0);
  assert.equal(chooseModifier(["myopia", "red-flag", "bees"], (name) => (name === "myopia" ? 2 : 0)), 1, "a third tier of Myopia costs more than a first of Red Flag");
});

test("an enemy's turn is counted from its last blow, or from its coming", () => {
  const javelin = kind("javelin");
  const record = { since: 100, due: null };
  const npc = { x: 5, y: 5, animation: -1, animationTick: 0 };
  assert.equal(turnOf(record, npc, javelin, 100), javelin.first - 1);
  Object.assign(npc, { animation: javelin.blows[0], animationTick: 110 });
  assert.equal(turnOf(record, npc, javelin, 110), javelin.every - 1);
  assert.equal(turnOf(record, npc, javelin, 114), 0);
});

test("a Manticore's orbs are read off it, in the order it throws them", () => {
  const manticore = kind("manticore");
  const { volley } = manticore;
  const orb = (style) => Number(Object.keys(volley.orbs).find((id) => volley.orbs[id] === style));
  const record = { since: 100, orbs: [], spottedAt: null };
  const npc = {
    animation: volley.charges, animationTick: 110,
    graphics: [{ id: orb("ranged"), slot: 1, tick: 110 }, { id: orb("magic"), slot: 2, tick: 111 }, { id: orb("melee"), slot: 3, tick: 112 }],
  };
  const charging = volleyOf(record, npc, manticore, 112, true, []);
  assert.deepEqual(charging.orbs, ["ranged", "magic", "melee"]);
  assert.equal(charging.waits, 110 + volley.after - 113);
  const throwing = volleyOf(record, { ...npc, animation: volley.throws, animationTick: 116 }, manticore, 116, true, []);
  assert.deepEqual(throwing.volley, ["magic", "melee"], "the first is on its way, the others follow a tick apart");
});

test("the prayer goes against the hardest style that comes next tick, and against a loaded one all but beside it", () => {
  const me = { x: 20, y: 10 };
  assert.equal(Stand.nextBlow(open, [body({}), body({ uses: "magic", hits: 56, x: 12 })], me).style, "magic");
  assert.equal(Stand.nextBlow(open, [body({}), body({ uses: "magic", hits: 56, x: 12, waits: 2 })], me).style, "ranged");
  assert.equal(Stand.nextBlow(open, [body({ waits: 3 })], me).style, null);
  const jaguar = { uses: "melee", range: 1, size: 2, hits: 141 };
  // The way is full, and the game may let it through all the same.
  const between = body({ x: 21, y: 10, waits: 4 });
  assert.equal(Stand.nextBlow(open, [body({ ...jaguar, x: 22 }), between], me).style, "melee");
  assert.equal(Stand.nextBlow(open, [body({ ...jaguar, x: 40 })], me).style, null, "one far off is no reason to pray");
});

test("it stays out of sight of two that strike in different styles at once", () => {
  // A wall along x = 15 up to y = 12: from below nothing behind it sees the player.
  const map = Stand.mapOf({ blocked: ({ x, y }) => x === 15 && y <= 12, clear: (from, to) => (from.x > 15) === (to.x > 15) || (from.y > 12 && to.y > 12) });
  const foes = [body({ x: 5, y: 13, still: false, hitpoints: 200, order: 1 }), body({ x: 5, y: 16, uses: "magic", hits: 56, hitpoints: 200, order: 1 })];
  const to = Stand.choose(map, { x: 17, y: 13 }, foes, { reach: 10, waits: 4, every: 5 });
  assert.ok(to && to.y <= 12 && to.x > 15, JSON.stringify(to));
});

test("a spear and a shield of Sol Heredit are stood out of", () => {
  const { sol } = colosseum;
  const him = { x: 1820, y: 3105 };
  const around = [];
  for (let x = him.x - 8; x <= him.x + 12; x++) for (let y = him.y - 8; y <= him.y + 12; y++) around.push([x, y]);
  for (const [name, hits] of [["spear", speared], ["shield", slammed]]) for (const second of [false, true]) {
    const hit = around.filter(([x, y]) => hits(sol, him, x, y, second));
    assert.ok(hit.length > 0 && hit.length < around.length, `${name} ${second}: ${hit.length} of ${around.length}`);
  }
  const me = { x: him.x - 1, y: him.y + 2 };
  const landing = 2;
  const cost = (ahead, x, y) => (ahead === landing - 1 && speared(sol, him, x, y, false) ? 60 : 0);
  const next = plan(sol, { ...him, size: 5 }, me, { waits: 3, cost, blocked: () => false });
  assert.ok(next.attack || !speared(sol, him, next.x, next.y, false), JSON.stringify(next));
});

test("the graphics on an NPC are a client's to read, each with its slot and tick", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  s.sdk.client.read.getPlayer(); // the client's mirror starts at its first read
  const npc = s.core.PluginManager.spawnNpc({ id: 3106, x: 3224, y: 3218, z: 0, wanderRadius: 0 }, "ColosseumTest");
  const look = () => s.sdk.client.read.getNearbyNpcs({ radius: 10 }).find(({ id }) => id === 3106);
  await s.ticks(3);
  assert.deepEqual(look()?.graphics, []);
  npc.performGraphic(new s.core.Graphic(2681));
  await s.ticks(1);
  const [seen] = look().graphics;
  assert.equal(seen?.id, 2681);
  assert.ok(Number.isInteger(seen.tick) && Number.isInteger(seen.slot), JSON.stringify(seen));
});

test("the tiles his swings take are those of the fight, corners of the arena included", () => {
  const { spear, shield, ARENA } = require("../plugins/minigames/colosseum/SolPatterns.Colosseum");
  const { sol } = colosseum;
  const took = (tiles, x, y) => tiles.some((tile) => tile.x === x && tile.y === y);
  const wrong = [];
  for (let hx = ARENA.minX; hx <= ARENA.maxX - 4; hx++) for (let hy = ARENA.minY; hy <= ARENA.maxY - 4; hy++) for (const second of [false, true]) {
    const him = { x: hx, y: hy };
    const slam = shield(him, second);
    for (let x = ARENA.minX; x <= ARENA.maxX; x++) for (let y = ARENA.minY; y <= ARENA.maxY; y++) {
      if (speared(sol, him, x, y, second) !== took(spear(him, { x, y }, second), x, y)) wrong.push(`spear ${second} ${hx},${hy}: ${x},${y}`);
      if (slammed(sol, him, x, y, second) !== took(slam, x, y)) wrong.push(`shield ${second} ${hx},${hy}: ${x},${y}`);
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} tiles`);
});

/** Plays the end of a win against a chest whose buttons do what `press` says, for so many ticks. */
function atTheChest(press, { chat = [], ticks = 40 } = {}) {
  const { chest, minimus } = colosseum;
  const world = { open: false, items: [{ id: 1, amount: 3 }, { id: 2, amount: 2 }], clicks: [], tick: 100, chat };
  const name = (uid) => Object.keys(chest).find((key) => uid === ((chest.interface << 16) | chest[key]));
  const sdk = { client: {
    read: {
      isInterfaceOpen: () => world.open, getWidgetItems: (id) => (id === chest.inventory ? world.items : []), getChat: () => world.chat,
      getNearbyLocs: () => [{ id: chest.object, x: 1, y: 1 }], getNearbyNpcs: () => [{ id: minimus.npc, index: 7 }],
    },
    write: {
      interactLoc: () => { world.open = true; }, closeModal: () => { world.open = false; },
      clickComponent: (uid) => { world.clicks.push(name(uid)); press(name(uid), world); }, interactNpc: () => { world.left = world.items.length; },
    },
  } };
  const fight = { DONE: "done", KILLED: "killed", clickDue: (visit, kind, tick) => tick - (visit.clicked[kind] ?? -9) >= 3 && ((visit.clicked[kind] = tick), true) };
  const visit = { clicked: {} };
  const ctx = { sdk, state: { kills: 0 }, params: { kills: 1 }, log() {} };
  for (; world.tick < 100 + ticks && world.left === undefined; world.tick++) finish(ctx, { name: "Sol Heredit", colosseum }, visit, world.tick, fight);
  return world;
}

test("it leaves the arena only once the chest shows empty", () => {
  const paid = atTheChest((_, world) => { world.items = []; });
  assert.deepEqual([paid.clicks, paid.left], [["bankAll"], 0]);
  const slowly = atTheChest((_, world) => { world.items = world.items.slice(1); });
  assert.deepEqual([slowly.clicks, slowly.left], [["bankAll", "bankAll"], 0], "the rest is sent after it");
  const bag = atTheChest((button, world) => { if (button === "takeAll") world.items = []; });
  assert.deepEqual([bag.clicks, bag.left], [["bankAll", "takeAll"], 0], "a full bank: into the bag");
});

test("with no room for the rewards anywhere it stops beside the chest and says so", () => {
  let left;
  assert.throws(() => atTheChest((_, world) => { left = world; }), /still in the chest/);
  assert.deepEqual([left.clicks, left.left, left.items.length], [["bankAll", "takeAll"], undefined, 2]);
});
