// Run after `yarn build`: node --test tests/mahogany-homes-teleport-question-and-saw.test.cjs
// A teleport's question stays up through work in a client's house, and the crystal saw's boost counts for a Build there. Real map, packets and ticks.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.tick = (f) => { h.worldTick(f); h.PM.emitPlayerProcess({ player: f.player }); };
before(() => h.setup([[47, 52], [50, 50]]));
after(h.teardown);

const HOME = "falador_south", CONTRACT = "construction:contract", REPAIR = 3, BUILD = 4, SPELLBOOK = 218;
const TILES = { 2: [3035, 3346], 3: [3036, 3342] };
const PLANKS = ["PLANK", "OAK_PLANK", "TEAK_PLANK", "MAHOGANY_PLANK"];
const Homes = () => require("../plugins/skills/construction/MahoganyHomes.Construction").HOMES;
const loc = (spot) => Homes().find(({ key }) => key === HOME).hotspots.find(({ index }) => index === spot).loc;
const click = (spot, clickType) => ({ type: "object_option", id: loc(spot), x: TILES[spot][0], y: TILES[spot][1], clickType });
const state = (f, spot) => f.player.getAttribute(CONTRACT).states[spot];

function worker(t, at, states, { tier = 0, level = 50, items = [] } = {}) {
  const f = h.actor(t, { at }), { Item, ItemIdentifiers: I, Skill } = h.core;
  f.player.setNeedsPlacement(false);
  f.player.setAttribute(CONTRACT, { home: HOME, tier, states: { ...states } });
  f.player.getSkillManager().setMaxLevels(Skill.CONSTRUCTION, level, false).setCurrentLevel(Skill.CONSTRUCTION, level, false);
  for (const id of ["HAMMER", "SAW", ...Array(6).fill(PLANKS[tier]), ...items]) f.player.getInventory().add(new Item(I[id], 1), false);
  h.ticks(f, 2);
  return f;
}

function spell(name) {
  for (let child = 0; child < 400; child++) {
    if (h.core.CacheDefinitions.getSpellName((SPELLBOOK << 16) | child, -1)?.toLowerCase() === name) {
      return { type: "widget_action", widgetId: (SPELLBOOK << 16) | child, groupId: SPELLBOOK, childId: child, buttonNum: 1 };
    }
  }
  return assert.fail(`no spell ${name}`);
}

/** Repairs the sink (or does another job) from `at`, casting Ghorrock Teleport before tick `castAt`. Says whether its question is still up once all is done. */
async function questionAfter(t, at, castAt, [spot, option, was, result] = [2, REPAIR, 1, 2]) {
  const { MagicSpellbook } = require("../dist/game/model/MagicSpellbook");
  const f = worker(t, at, { 1: 1, [spot]: was }), { Skill, Item } = h.core;
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 99, false).setCurrentLevel(Skill.MAGIC, 99, false);
  for (const rune of [555, 563]) f.player.getInventory().add(new Item(rune, 100), false);
  f.player.setSpellbook(MagicSpellbook.ANCIENT);
  await f.connection.dispatch([click(spot, option)]);
  let asked = false;
  for (let tick = 1; tick <= 14; tick++) {
    if (tick === castAt) await f.connection.dispatch([spell("ghorrock teleport")]);
    h.tick(f);
    asked ||= h.shown(f)?.who === "menu";
  }
  assert.equal(state(f, spot), result, "the work is done, as on main");
  assert.ok(asked, "the spell asked");
  return h.shown(f)?.who === "menu";
}

test("a teleport's question stays up through a Repair walked up to, as on main", async (t) => {
  const open = {};
  // One step away: tick 1 steps, 2 arrives, 3 works. Further off: asked while still walking.
  for (const [name, at, castAt] of [["cast as they arrive", [3037, 3346, 0], 2], ["cast in the tick of the work", [3037, 3346, 0], 3], ["cast on the way", [3037, 3343, 0], 2]]) {
    open[name] = await questionAfter(t, at, castAt);
  }
  assert.deepEqual(open, { "cast as they arrive": true, "cast in the tick of the work": true, "cast on the way": true });
});

test("a teleport's question stays up through a Build walked up to", async (t) => {
  for (const castAt of [2, 3, 4]) assert.equal(await questionAfter(t, [3035, 3345, 0], castAt, [3, BUILD, 4, 5]), true, `cast at ${castAt}`);
});

test("control: the question stays up after a Repair from beside the piece", async (t) => {
  assert.equal(await questionAfter(t, [3035, 3345, 0], 2), true);
});

// Wiki, Mahogany Homes (oldid 15439205): "Building new furniture level requirements are also boostable, including the
// boost from the crystal saw." Main refuses it too.
async function buildAt(t, level, items) {
  const f = worker(t, [3036, 3344, 0], { 1: 1, 3: 4 }, { tier: 2, level, items });
  await f.connection.dispatch([click(3, BUILD)]);
  h.ticks(f, 3);
  return { built: state(f, 3) === 7, said: f.messages.map(({ text }) => text).filter((text) => /Construction level/.test(text)) };
}

test("the crystal saw's boost counts for a Build in a client's house", async (t) => {
  assert.deepEqual(await buildAt(t, 47, ["CRYSTAL_SAW"]), { built: true, said: [] });
});

test("control: at the level an Adept piece is built, and three short of it without the crystal saw it is not", async (t) => {
  assert.equal((await buildAt(t, 50, [])).built, true);
  assert.equal((await buildAt(t, 47, [])).built, false);
});

const charges = (f) => require("../plugins/items/CrystalSaw.plugin")._test.chargesLeft(f.player);

test("the crystal saw's boost is three levels, from the pack only, and costs a charge only where it is needed", async (t) => {
  const build = async (level, act) => {
    const f = worker(t, [3036, 3344, 0], { 1: 1, 3: 4 }, { tier: 2, level, items: ["CRYSTAL_SAW"] }), before = charges(f);
    await act?.(f);
    await f.connection.dispatch([click(3, BUILD)]);
    h.ticks(f, 3);
    return [state(f, 3) === 7, before - charges(f), f.messages.some(({ text }) => text === "You need a Construction level of 50 to build that.")];
  };
  const saw = h.core.ItemIdentifiers.CRYSTAL_SAW;
  const away = {
    "in the bank": ({ player }) => { player.getInventory().delete(saw, 1); player.getBank(0).add(new h.core.Item(saw, 1), false); },
    dropped: ({ player }) => {
      player.getInventory().delete(saw, 1);
      h.core.ItemOnGroundManager.registers(player, new h.core.Item(saw, 1));
    },
  };
  assert.deepEqual(await build(50), [true, 0, false], "at the level no charge goes");
  assert.deepEqual(await build(49), [true, 1, false]);
  assert.deepEqual(await build(47), [true, 1, false]);
  assert.deepEqual(await build(46), [false, 0, true], "four short");
  for (const [name, act] of Object.entries(away)) assert.deepEqual(await build(47, act), [false, 0, true], name);
  const { CHARGES_USED_ATTRIBUTE } = require("../plugins/items/CrystalSaw.plugin")._test;
  assert.deepEqual((await build(47, ({ player }) => player.setAttribute(CHARGES_USED_ATTRIBUTE, 28))).slice(0, 1), [false], "without a charge");
});

test("a Repair asks no level and takes no charge", async (t) => {
  const f = worker(t, [3035, 3345, 0], { 1: 1, 2: 1 }, { tier: 2, level: 1, items: ["CRYSTAL_SAW"] }), before = charges(f);
  await f.connection.dispatch([click(2, REPAIR)]);
  h.ticks(f, 3);
  assert.deepEqual([state(f, 2), charges(f)], [2, before]);
});
