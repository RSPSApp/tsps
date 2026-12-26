// Run after `yarn build`: node --test tests/take-from-scenery.test.cjs
//
// Barrels, nets, a sack, bushes, plants and a machine that did nothing when clicked (docs/free-item-scenery.md,
// docs/picking.md, docs/thieving.md). Real engine: every plugin loaded, the cache map, a real Player clicking with the
// client's packets, and World.process's order of tasks, packets and steps. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const APPLE = 1955, ROTTEN = 1984, TAR = 1939, SEAWEED = 401, PICKAXE = 1265, KNIFE = 946, BERRY = 30937, PINEAPPLE = 2114, WIRE = 10981, KING_WORM = 2162, REDBERRIES = 1951, CADAVA = 753;
const ITEMS = { [APPLE]: "apple", [ROTTEN]: "rotten apple", [TAR]: "swamp tar", [SEAWEED]: "seaweed", [PICKAXE]: "pickaxe",
  [KNIFE]: "knife", [BERRY]: "berry", [PINEAPPLE]: "pineapple", [WIRE]: "wire", [KING_WORM]: "king worm", [REDBERRIES]: "redberries", [CADAVA]: "cadava berries" };
/** loc, its tile, a tile beside it, the emptied loc, what it gives. */
const APPLES = { name: "the Lady Zay's apples", loc: 16885, at: [2216, 3796, 2], by: [2216, 3797, 2], empty: 16886, item: "apple" };
const BARRELS = [APPLES,
  { name: "the Lady Zay's rotten apples", loc: 16884, at: [2220, 3795, 2], by: [2220, 3796, 2], empty: 16886, item: "rotten apple" },
  { name: "the Lady Zay's tar", loc: 16860, at: [2215, 3796, 2], by: [2215, 3797, 2], empty: 16688, item: "swamp tar" }];
const NETS = [[[2354, 3702, 0], [2354, 3701, 0]], [[2356, 3700, 0], [2355, 3700, 0]]]
  .map(([at, by]) => ({ name: `the net at ${at}`, loc: 13609, at, by, empty: 13608, item: "seaweed" }));
const PICKAXES = { name: "Cam Torum's pickaxes", loc: 51495, at: [1504, 9546, 1], by: [1504, 9545, 1], item: "pickaxe" };
const SACK = { name: "the sack by the Mage Arena", loc: 14743, at: [3093, 3956, 0], by: [3094, 3956, 0], item: "knife" };
const KING_WORM_SPOT = { name: "Molch Island's king worm", loc: 34648, at: [1365, 3632, 0], by: [1365, 3633, 0], item: "king worm" };
const OTHER_SACK = { loc: 14743, at: [3025, 3632, 0], by: [3026, 3632, 0] };
const CAERULA = [[1698, 3290, 1698, 3289], [1696, 3285, 1696, 3286], [1702, 3288, 1702, 3287], [1707, 3277, 1707, 3278], [1713, 3282, 1713, 3281],
  [1717, 3278, 1717, 3277]].map(([x, y, bx, by]) => ({ name: `the caerula bush at ${x},${y}`, loc: 56449, at: [x, y, 0], by: [bx, by, 0], item: "berry" }));
const PLANTS = [[2804, 2807, 2804, 2806], [2694, 2774, 2694, 2773], [2750, 2761, 2750, 2760], [2775, 2748, 2775, 2747], [2726, 2728, 2725, 2728],
  [2780, 2713, 2780, 2712]].map(([x, y, bx, by]) => ({ name: `the pineapple plant at ${x},${y}`, loc: 4827, at: [x, y, 0], by: [bx, by, 0], empty: 1413, item: "pineapple" }));
const WILD_BUSHES = [
  { name: "a redberry bush", locs: [23628, 23629, 23630], at: [3277, 3371, 0], by: [3277, 3370, 0], item: "redberries" },
  { name: "a cadava bush", locs: [23625, 23626, 23627], at: [3271, 3367, 0], by: [3271, 3366, 0], item: "cadava berries" }];
const SPOOL = { name: "the wire machine", loc: 22730, at: [2716, 5274, 0], by: [2715, 5274, 0], empty: 22731, item: "wire" };
const BARE = "There are no pineapples left on this plant.";
const EMPTIED = "The barrel became empty.";
const NO_ROOM = "You haven't got room to hold that.";

let core;
let next = 9500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const locAt = ({ loc, empty, at }) => core.MapObjects.getObjectsAt(new core.Location(...at), null).map((object) => object.getId())
  .find((id) => id === loc || id === empty);

/** A player with an empty pack beside the loc; `f.seen` has every tick's lines, `f.of(kind)` those of a kind. */
function actor(t, { at: tile, by }, { save, items = [], thieving = 99 } = {}) {
  core.RegionManager.loadMapFiles(tile[0], tile[1]);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("takefrom" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(-1, 0));
  if (save) save.applyToPlayer(p);
  p.setLocation(new core.Location(...by));
  p.needsPlacement = false;
  for (const id of items) p.getInventory().adds(id, 1);
  p.getSkillManager().setCurrentLevel(core.Skill.THIEVING, thieving, false);
  const c = new ClientConnection(channel);
  c.player = p;
  const f = { p, c, clock: 0, seen: [] };
  const note = (kind, value) => f.seen.push([f.clock, kind, value]);
  const sender = p.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendMessage", (text) => { note("message", text); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, text) => { note("message", text); return typed(type, text); });
  f.of = (kind) => f.seen.filter((line) => line[1] === kind).map((line) => line[2]);
  f.ticksOf = (value) => f.seen.filter((line) => line[2] === value).map((line) => line[0]);
  f.note = note;
  t.after(() => leave(f));
  worldTick([f], 2);
  f.seen.length = 0;
  f.clock = 0;
  return f;
}

function leave(f) {
  if (!f.p.isRegistered()) return;
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  f.p.setRegistered(false);
  core.TaskManager.cancelTasks(f.p.getIndex());
  core.TaskManager.cancelTasks(f.p);
}

const count = (f, id) => f.p.getInventory().getAmount(Number(id));

function worldTick(fs, times = 1) {
  for (let n = 0; n < times; n++) {
    const had = fs.map((f) => Object.keys(ITEMS).map((id) => count(f, id)));
    core.World.processCycle++;
    for (const f of fs) f.clock++;
    core.TaskManager.process();
    for (const f of fs) {
      if (!f.p.isRegistered()) continue;
      f.c.processTurnPackets();
      f.p.getTimers().process();
      f.p.getMovementQueue().process();
      core.TaskManager.processWalkTo(f.p.getIndex());
      f.p.getCombat().getHitQueue().process(core.World.processCycle);
    }
    fs.forEach((f, i) => Object.keys(ITEMS).forEach((id, j) => {
      for (let gained = count(f, id) - had[i][j]; gained > 0; gained--) f.note("item", ITEMS[id]);
    }));
  }
}

const press = (f, { loc, at }) => f.c.dispatch([{ type: "object_option", id: loc, x: at[0], y: at[1], clickType: 1 }]);
const walk = (f, [x, y]) => f.c.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);
const rolls = (t, value) => t.mock.method(Math, "random", () => value);
const box = (f) => f.p.getDialogueManager().getCurrent()?.getText?.() ?? null;

/** One click and the ticks after it. */
async function once(f, thing, ticks = 4) {
  await press(f, thing);
  worldTick([f], ticks);
}

/** A click on every tick. */
async function spam(f, thing, ticks) {
  for (let i = 0; i < ticks; i++) {
    await press(f, thing);
    worldTick([f]);
  }
}

function fill(f, free = 0) {
  while (f.p.getInventory().getFreeSlots() > free) f.p.getInventory().adds(core.ItemIdentifiers.LOGS, 1);
}


const inPack = (f, items) => assert.deepEqual(Object.fromEntries(Object.keys(ITEMS).filter((id) => count(f, id)).map((id) => [ITEMS[id], count(f, id)])), items);
/** Until every emptied loc is back, for the next test. */
const refill = (f, ticks) => worldTick([f], ticks);

for (const barrel of BARRELS) {
  test(`${barrel.name}: one a click, and two in three times the barrel stays full`, async (t) => {
    const f = actor(t, barrel);
    rolls(t, 1 / 3);
    await once(f, barrel);
    assert.deepEqual(f.seen, [[1, "item", barrel.item]], "on the tick after the click, without a line");
    await press(f, barrel);
    await press(f, barrel);
    worldTick([f], 3);
    assert.equal(f.of("item").length, 2, "a double click is one take");
    f.seen.length = 0;
    f.clock = 0;
    await spam(f, barrel, 4);
    assert.deepEqual(f.ticksOf(barrel.item), [1, 2, 3, 4]);
    assert.equal(locAt(barrel), barrel.loc);
  });

  test(`${barrel.name}: a take that empties it, for everybody, for 39 ticks`, async (t) => {
    const [f, g] = [actor(t, barrel), actor(t, barrel)];
    rolls(t, 0.333);
    await press(f, barrel);
    await press(g, barrel);
    worldTick([f, g]);
    assert.deepEqual(f.seen, [[1, "message", EMPTIED], [1, "item", barrel.item]]);
    assert.deepEqual(g.seen, [], "the second player's click finds it empty");
    for (let tick = 2; tick < 40; tick++) {
      await press(g, barrel);
      worldTick([f, g]);
      assert.equal(locAt(barrel), barrel.empty, `empty on tick ${tick}`);
    }
    inPack(g, {});
    worldTick([f, g]);
    assert.equal(locAt(barrel), barrel.loc, "back 39 ticks after the take");
    await press(g, barrel);
    worldTick([f, g]);
    inPack(g, { [barrel.item]: 1 });
    refill(f, 40);
  });
}

test("a barrel is emptied by about one take in three", async (t) => {
  const f = actor(t, APPLES);
  let emptied = 0;
  for (let takes = 0; takes < 600; takes++) {
    await press(f, APPLES);
    worldTick([f]);
    f.p.getInventory().deleteNumber(APPLE, 1);
    if (locAt(APPLES) !== APPLES.empty) continue;
    emptied++;
    worldTick([f], 39);
  }
  assert.ok(emptied > 200 - 58 && emptied < 200 + 58, `${emptied} of 600`); // five standard deviations
});

for (const net of NETS) {
  test(`${net.name}: seaweed every 4 ticks, for whoever is first`, async (t) => {
    const [f, g] = [actor(t, net), actor(t, net)];
    for (let i = 0; i < 9; i++) {
      if (locAt(net) === net.loc) { // the client offers no Take-from on the emptied net
        await press(f, net);
        await press(g, net);
      }
      worldTick([f, g]);
    }
    assert.deepEqual(f.seen, [[1, "item", "seaweed"], [5, "item", "seaweed"], [9, "item", "seaweed"]]);
    assert.deepEqual(g.seen, []);
    refill(f, 4);
    assert.equal(locAt(net), net.loc);
  });
}

test("Molch Island's king worm: one a click, the scenery stays, and both players can take it (Wiki: King worm (scenery))", async (t) => {
  const [f, g] = [actor(t, KING_WORM_SPOT), actor(t, KING_WORM_SPOT)];
  await press(f, KING_WORM_SPOT);
  await press(g, KING_WORM_SPOT);
  worldTick([f, g], 3);
  assert.deepEqual(f.seen, [[2, "item", "king worm"]], "after live's arrive delay and the pickup animation");
  assert.deepEqual(g.seen, [[2, "item", "king worm"]]);
  assert.equal(locAt(KING_WORM_SPOT), KING_WORM_SPOT.loc, "the king worm scenery is never used up");
  f.seen.length = 0;
  f.clock = 0;
  await once(f, KING_WORM_SPOT);
  assert.deepEqual(f.of("item"), ["king worm"], "and it can be taken again");
  fill(f);
  f.seen.length = 0;
  await once(f, KING_WORM_SPOT);
  assert.deepEqual(f.of("message"), [NO_ROOM]);
  assert.deepEqual(f.of("item"), []);
  assert.equal(locAt(KING_WORM_SPOT), KING_WORM_SPOT.loc);
});

test("Cam Torum's pickaxes: one, in a box, and no second one while a pickaxe is worn or carried", async (t) => {
  const again = "You already have a pickaxe. Best leave these ones here in case someone else needs one.";
  const f = actor(t, PICKAXES);
  await press(f, PICKAXES);
  await press(f, PICKAXES);
  worldTick([f]);
  assert.equal(box(f), "You take a pickaxe from the barrel.");
  inPack(f, { pickaxe: 1 });
  await spam(f, PICKAXES, 4);
  assert.equal(box(f), again);
  inPack(f, { pickaxe: 1 });
  assert.equal(locAt(PICKAXES), PICKAXES.loc, "the barrel stays full");
  f.p.getInventory().deleteNumber(PICKAXE, 1);
  await once(f, PICKAXES);
  inPack(f, { pickaxe: 1 });

  const dragon = actor(t, PICKAXES, { items: [core.ItemIdentifiers.DRAGON_PICKAXE] });
  await once(dragon, PICKAXES);
  assert.equal(box(dragon), again);
  const worn = actor(t, PICKAXES);
  worn.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.RUNE_PICKAXE, 1));
  await once(worn, PICKAXES);
  assert.equal(box(worn), again);
  inPack(worn, {});
  const full = actor(t, PICKAXES);
  fill(full);
  await once(full, PICKAXES);
  assert.equal(box(full), "You need one free inventory space to take a pickaxe.");
  inPack(full, {});
});

test("the sack by the Mage Arena: a knife for a player without one; every other sack is empty", async (t) => {
  const nothing = "You search the sack but find nothing.";
  const f = actor(t, SACK);
  await press(f, SACK);
  await press(f, SACK);
  worldTick([f]);
  assert.deepEqual(f.seen, [[1, "message", "You search the sack and find a knife."], [1, "item", "knife"]]);
  await spam(f, SACK, 2);
  assert.deepEqual(f.of("message").slice(1), [nothing, nothing]);
  inPack(f, { knife: 1 });
  fill(f);
  await once(f, SACK);
  assert.equal(f.of("message").at(-1), nothing, "with a knife in a full pack");
  f.p.getInventory().deleteNumber(KNIFE, 1);
  fill(f);
  await once(f, SACK);
  assert.equal(f.of("message").at(-1), "You search the sack and find a knife but you don't have room to take it.");
  inPack(f, {});
  f.p.getInventory().deleteNumber(core.ItemIdentifiers.LOGS, 1);
  await once(f, SACK);
  inPack(f, { knife: 1 });

  const g = actor(t, OTHER_SACK);
  await spam(g, OTHER_SACK, 3);
  assert.deepEqual(g.seen, [1, 2, 3].map((tick) => [tick, "message", nothing]));
});

for (const bush of CAERULA) {
  test(`${bush.name}: a berry a tick later, for both players at it, and never bare`, async (t) => {
    const [f, g] = [actor(t, bush), actor(t, bush)];
    for (let i = 0; i < 4; i++) {
      await press(f, bush);
      await press(f, bush);
      await press(g, bush);
      worldTick([f, g]);
      assert.equal(locAt(bush), bush.loc);
    }
    for (const each of [f, g]) assert.deepEqual(each.seen, [2, 3, 4].map((tick) => [tick, "item", "berry"]));
  });
}

for (const plant of PLANTS) {
  test(`${plant.name}: its one pineapple, back after five minutes`, async (t) => {
    const picked = [];
    PM.createApi("TakeFromTest").onCustomEvent("world:picked", (event) => picked.push(event.player));
    const [f, g] = [actor(t, plant), actor(t, plant)];
    await press(f, plant);
    await press(f, plant);
    await press(g, plant);
    worldTick([f, g], 2);
    assert.deepEqual(f.of("item"), ["pineapple"]);
    assert.deepEqual(g.of("item"), [], "the plant had one");
    assert.equal(picked.includes(f.p), false, "not the leagues' pineapple on Karamja");
    assert.equal(locAt(plant), plant.empty);
    f.seen.length = 0;
    await once(f, { loc: plant.empty, at: plant.at }, 2);
    assert.deepEqual(f.of("message"), [BARE]);
    assert.deepEqual(f.of("item"), []);
    worldTick([f, g], 495);
    assert.equal(locAt(plant), plant.empty, "still bare just before");
    worldTick([f, g], 4);
    assert.equal(locAt(plant), plant.loc);
    await once(g, plant);
    assert.deepEqual(g.of("item"), ["pineapple"]);
    refill(g, 502);
  });
}

test("a pineapple plant of Karamja is full again five minutes after its last pick, and not a stage at a time before", async (t) => {
  const plant = { loc: 1408, at: [2760, 3157, 0], by: [2760, 3156, 0] };
  const stage = () => core.MapObjects.getObjectsAt(new core.Location(...plant.at), null).map((object) => object.getId()).find((id) => id >= 1408 && id <= 1413);
  const [f, g] = [actor(t, plant), actor(t, plant)];
  await once(f, plant, 2);
  assert.equal(stage(), 1409);
  worldTick([f, g], 300);
  assert.equal(stage(), 1409, "300 ticks on it still has four");
  await once(g, { ...plant, loc: 1409 }, 2);
  assert.equal(stage(), 1410);
  worldTick([f, g], 495);
  assert.equal(stage(), 1410, "just before the five minutes since the last pick");
  worldTick([f, g], 6);
  assert.equal(stage(), 1408, "full in one step");
  for (let id = 1408; id < 1413; id++) await once(f, { ...plant, loc: id }, 2);
  assert.equal(stage(), 1413, "bare");
  worldTick([f, g], 495);
  assert.equal(stage(), 1413);
  worldTick([f, g], 6);
  assert.equal(stage(), 1408);
  assert.deepEqual([f.of("item").length, g.of("item").length], [6, 1]);
});

test("a click on a part-picked pineapple plant as it grows back takes nothing, and leaves one plant that still fills up", async (t) => {
  // One plant a stage, for two players who click on the same tick: the pick lands a tick after the click.
  const plants = [[2752, 3170, 2752, 3169], [2753, 3163, 2753, 3162], [2760, 3157, 2760, 3156], [2752, 3154, 2752, 3153]]
    .map(([x, y, bx, by], n) => ({ at: [x, y, 0], by: [bx, by, 0], picks: n + 1 }));
  const stands = ({ at }) => core.MapObjects.getObjectsAt(new core.Location(...at), null).map((object) => object.getId()).filter((id) => id >= 1408 && id <= 1413);
  const all = plants.flatMap((plant) => plant.pickers = [actor(t, plant), actor(t, plant)]);
  const pick = async (who, plant) => { for (const f of who) await press(f, { loc: stands(plant).at(-1), at: plant.at }); };
  const had = ({ pickers }) => pickers[0].of("item").length + pickers[1].of("item").length;
  // The plant grows back on tick 500; a click that comes on it is still one on the part-picked plant.
  for (const [clicked, taken] of [[498, 1], [499, 0], [500, 0], [501, 1]]) {
    for (let n = 1; n <= 4; n++) {
      // The plants with more to pick start first, so that the last pick of all four is on the same tick.
      for (const plant of plants) if (plant.picks > 4 - n) await pick([plant.pickers[0]], plant);
      worldTick(all, 2);
    }
    assert.deepEqual(plants.map(stands), [[1409], [1410], [1411], [1412]]);
    worldTick(all, clicked - 1);
    const before = plants.map(had);
    for (const plant of plants) await pick(plant.pickers, plant);
    worldTick(all, 2);
    assert.deepEqual(plants.map((plant, n) => had(plant) - before[n]), [taken, taken, taken, taken], `a click on tick ${clicked}`);
    assert.deepEqual(plants.map(stands), clicked === 498 ? [[1410], [1411], [1412], [1413]] : plants.map(() => [1408 + taken]));
    worldTick(all, 500);
    assert.deepEqual(plants.map(stands), plants.map(() => [1408]), `full again after a click on tick ${clicked}`);
  }
  for (let n = 0; n < 5; n++) {
    for (const plant of plants) await pick([plant.pickers[0]], plant);
    worldTick(all, 2);
  }
  assert.deepEqual(plants.map(stands), plants.map(() => [1413]), "five each, as before");
  worldTick(all, 500);
  assert.deepEqual(plants.map(stands), plants.map(() => [1408]));
});

for (const bush of WILD_BUSHES) {
  test(`${bush.name}: a click on its last berry as it fills up takes nothing, and leaves one bush; an emptied one is full again in one step`, async (t) => {
    const [full, one, none] = bush.locs;
    const [f, g] = [actor(t, bush), actor(t, bush)];
    const stands = () => core.MapObjects.getObjectsAt(new core.Location(...bush.at), null).map((object) => object.getId()).filter((id) => bush.locs.includes(id));
    const had = () => f.of("item").length + g.of("item").length;
    const pick = async (who) => { for (const each of who) await press(each, { loc: stands().at(-1), at: bush.at }); worldTick([f, g], 2); };
    // The bush is full again on tick 199; a click that comes on it is still one on the one-berry bush.
    for (const [clicked, taken, left] of [[197, 1, none], [198, 0, full], [199, 0, full], [200, 1, one]]) {
      await pick([f]);
      assert.deepEqual(stands(), [one]);
      worldTick([f, g], clicked - 1);
      const before = had();
      await pick([f, g]);
      assert.equal(had() - before, taken, `a click on tick ${clicked}`);
      assert.deepEqual(stands(), [left], `after a click on tick ${clicked}`);
      worldTick([f, g], 400);
      assert.deepEqual(stands(), [full], `full again after a click on tick ${clicked}`);
    }
    /** The first tick on which the bush is no longer `id`. */
    const leaves = (id) => {
      for (let n = 0; stands()[0] === id; n++) { assert.ok(n < 400, `still ${id}`); worldTick([f, g], 1); }
      return core.World.getProcessCycle();
    };
    await pick([f]);
    await press(g, { loc: one, at: bush.at });
    const emptied = leaves(one);
    assert.deepEqual(stands(), [none], "two berries, as before");
    const filled = leaves(none);
    assert.deepEqual(stands(), [full], "both berries at once");
    assert.equal(filled - emptied, 199, "as three cadava bushes on rsprox.com e5a183a5aba34df6ae6c1ceb6ee0b4d3 (2838 to 3037, 2848 to 3047, 2864 to 3063)");
    assert.deepEqual([...new Set([...f.of("item"), ...g.of("item")])], [bush.item]);
  });
}

test("a full pack: the line, nothing given and nothing emptied; with room it can be had", async (t) => {
  rolls(t, 0);
  for (const thing of [...BARRELS, NETS[0], CAERULA[0], PLANTS[0], SPOOL]) {
    const f = actor(t, thing);
    fill(f);
    await once(f, thing);
    assert.equal(f.of("message").length, 1, `${thing.name}: one line`);
    assert.deepEqual(f.of("item"), []);
    assert.equal(locAt(thing), thing.loc, `${thing.name} is still full`);
    f.p.getInventory().deleteNumber(core.ItemIdentifiers.LOGS, 1);
    await once(f, thing);
    assert.deepEqual(f.of("item"), [thing.item], thing.name);
    refill(f, thing === PLANTS[0] ? 502 : 40);
    assert.equal(locAt(thing), thing.loc);
  }
});

test("swamp tar goes on the stack in a full pack", async (t) => {
  rolls(t, 0.9);
  const f = actor(t, BARRELS[2], { items: [TAR] });
  fill(f);
  await once(f, BARRELS[2]);
  inPack(f, { "swamp tar": 2 });
  assert.deepEqual(f.of("message"), []);
});

test("a stack of swamp tar at its limit takes no more: the line, and the barrel stays full", async (t) => {
  rolls(t, 0);
  const most = 2147483647;
  for (const packed of [false, true]) {
    const f = actor(t, BARRELS[2], { items: [TAR] });
    f.p.getInventory().adds(core.ItemIdentifiers.SWAMP_TAR, most - 1);
    if (packed) fill(f);
    await once(f, BARRELS[2]);
    assert.deepEqual(f.of("message"), ["You haven't got room to hold that."], packed ? "a full pack" : "free slots");
    assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.SWAMP_TAR), most);
    assert.equal(locAt(BARRELS[2]), BARRELS[2].loc, "nothing was emptied");
  }
});

test("logged out before a pick or a grab comes in: nothing is given or used up, and after the next login it can be had", async (t) => {
  rolls(t, 0);
  for (const thing of [CAERULA[0], PLANTS[0], SPOOL]) {
    const f = actor(t, thing);
    await press(f, thing);
    worldTick([f]);
    assert.deepEqual(f.of("item"), [], `${thing.name}: not yet`);
    const save = PlayerSave.fromPlayer(f.p);
    save.attributes = JSON.parse(JSON.stringify(save.attributes));
    leave(f);
    worldTick([f], 3);
    inPack(f, {});
    assert.equal(locAt(thing), thing.loc, thing.name);
    const back = actor(t, thing, { save });
    await once(back, thing);
    assert.deepEqual(back.of("item"), [thing.item], thing.name);
    refill(back, thing === PLANTS[0] ? 502 : 40);
  }
});

const hitpoints = (f) => f.p.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS);
const experience = (f) => f.p.getSkillManager().getExperience(core.Skill.THIEVING);

test("the wire machine: a wire and 22 Thieving experience, ten ticks a wire however often it is clicked", async (t) => {
  const f = actor(t, SPOOL);
  rolls(t, 0);
  const had = experience(f);
  for (let i = 0; i < 24; i++) {
    if (locAt(SPOOL) === SPOOL.loc) {
      await press(f, SPOOL);
      await press(f, SPOOL);
    }
    worldTick([f]);
  }
  assert.deepEqual(f.seen, [[2, "item", "wire"], [12, "item", "wire"], [22, "item", "wire"]]);
  assert.equal(experience(f) - had, 66);
  refill(f, 10);
});

test("the wire machine: the Wiki's chart, 44 Thieving and the elite diary's second wire", async (t) => {
  const { successChance } = require("../plugins/skills/thieving/WireMachine.Thieving")._test;
  assert.equal(successChance(44), 139 / 256);
  assert.equal(successChance(99), 251 / 256); // the Wiki's 98.0%
  const low = actor(t, SPOOL, { thieving: 43 });
  await once(low, SPOOL);
  assert.deepEqual(low.seen, [[1, "message", "You need a Thieving level of at least 44 to do this."]]);
  const roll = rolls(t, 138 / 256);
  const able = actor(t, SPOOL, { thieving: 44 });
  await once(able, SPOOL);
  assert.deepEqual(able.of("item"), ["wire"]);
  refill(able, 10);
  roll.mock.restore();
  rolls(t, 0);
  PM.createApi("TakeFromTest").onCustomEvent("diary:is-complete", (event) => {
    if (event.player === elite.p && event.diary === "lumbridge" && event.tier === "elite") event.complete = true;
  });
  const elite = actor(t, SPOOL);
  await once(elite, SPOOL);
  assert.deepEqual(elite.of("item"), ["wire", "wire"]);
  refill(elite, 10);
  fill(elite, 1);
  await once(elite, SPOOL);
  assert.equal(count(elite, WIRE), 3, "one fits");
  const under = core.ItemOnGroundManager.getGroundItem(elite.p.getUsername(), WIRE, elite.p.getLocation(), null);
  assert.ok(under, "the other lies under the player");
  refill(elite, 10);
});

test("the wire machine: a failure takes 5 hitpoints and stuns for 7 ticks; the wire stays for others", async (t) => {
  const [f, g] = [actor(t, SPOOL), actor(t, SPOOL)];
  const roll = rolls(t, 0.999);
  const had = hitpoints(f), xp = experience(f);
  await press(f, SPOOL);
  worldTick([f, g], 2);
  assert.deepEqual(f.seen, [[2, "message", "You catch your hand in the mechanism."]]);
  assert.equal(had - hitpoints(f), 5);
  assert.equal(experience(f), xp);
  assert.equal(locAt(SPOOL), SPOOL.loc);
  roll.mock.restore();
  rolls(t, 0);
  await walk(f, [2715, 5276]);
  for (let i = 0; i < 5; i++) {
    await press(f, SPOOL);
    worldTick([f, g]);
  }
  assert.deepEqual(f.of("item"), [], "no grab while stunned");
  assert.equal(f.p.getLocation().getY(), 5274, "and no step");
  await press(g, SPOOL);
  worldTick([f, g], 2);
  assert.deepEqual(g.of("item"), ["wire"]);
  worldTick([f, g], 10);
  await press(f, SPOOL);
  worldTick([f, g], 2);
  assert.deepEqual(f.of("item"), ["wire"], "after the stun");
  refill(f, 10);
});

test("the wire machine: its roll can be decided by others, as the league's Trickster relic does", async (t) => {
  const [f, g] = [actor(t, SPOOL), actor(t, SPOOL)];
  rolls(t, 0.999);
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => {
    if (name === "thieving:roll" && event.player === f.p) event.success = true;
    return emit(name, event);
  });
  await press(f, SPOOL);
  worldTick([f, g], 2);
  assert.deepEqual([f.of("item"), f.of("message")], [["wire"], []], "never caught");
  refill(f, 10);
  await press(g, SPOOL);
  worldTick([f, g], 2);
  assert.deepEqual([g.of("item"), g.of("message")], [[], ["You catch your hand in the mechanism."]], "only for that player");
});

test("the wire machine: two hands in one tick, one wire; a hit or walking off doesn't lose it; a failure can kill", async (t) => {
  const [f, g] = [actor(t, SPOOL), actor(t, SPOOL)];
  const roll = rolls(t, 0);
  await press(f, SPOOL);
  await press(g, SPOOL);
  worldTick([f, g]);
  f.p.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(1, core.HitMask.RED)]);
  await walk(f, [2715, 5276]);
  worldTick([f, g], 2);
  assert.deepEqual([...f.of("item"), ...g.of("item")], ["wire"]);
  refill(f, 10);
  roll.mock.restore();
  rolls(t, 0.999);
  g.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 5, false);
  await press(g, SPOOL);
  worldTick([f, g], 2);
  assert.equal(hitpoints(g), 0);
});
