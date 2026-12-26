// Run after `yarn build`: node --test tests/blue-moon-parity.test.cjs
// Blue Moon parity with rsprox 1693 (rev 226, normal world), with 3276 (rev 234, Grid Master) and
// 1104 (rev 237, Leagues VI) as corroboration; timelines from scripts/rsprox-blue-moon.mjs:
// - the cold never wears off on its own (held 69, 68 and 76 ticks), while Eclipse's blinding falls 2 every 5;
// - Weapon Freeze sets pmoon_boss_current_focus to the target block, lighting the glyph under it;
// - Frost Storm's Moonfire (51053) and the blocks' floor locs (52981/52983/52985) are solid (clipType 1)
//   and block the arena's map while they stand. Real engine: every plugin loaded, a real Player, the
//   real collision map under Cam Torum.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

let core, Blue, Cycle, Common, Curses, Fight, index = 8990;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  // The real map under Cam Torum (the Moons' arenas) and the loc definitions it is built from.
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const moon of ["blue", "eclipse"]) {
    const [x, y] = require("../plugins/bosses/data/moons-of-peril.json").moons[moon].tile;
    core.RegionManager.loadMapFiles(x, y);
  }
  Blue = require("../plugins/bosses/moonsofperil/BlueMoon.MoonsOfPeril")._test;
  Cycle = require("../plugins/bosses/moonsofperil/Cycle.MoonsOfPeril");
  Common = require("../plugins/bosses/moonsofperil/Common.MoonsOfPeril");
  Curses = require("../plugins/bosses/moonsofperil/Curses.MoonsOfPeril");
  ({ Fight } = require("../plugins/bosses/moonsofperil/Fight.MoonsOfPeril"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A fighter in a Moon's arena, standing at an offset from it; the arena's own loop is held. */
function enter(t, moon = "blue", offset = [0, -2]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++); player.setUsername("parity" + player.getIndex()); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(Common.tileAt(moon, offset));
  const varbits = [];
  const sender = player.getPacketSender();
  const original = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => { varbits.push([id, value]); return original(id, value); });
  const arena = Cycle.arenaOf(moon);
  if (!t.__held?.has(arena)) {
    t.mock.method(arena, "process", () => {});
    (t.__held ??= new Set()).add(arena);
  }
  const fight = new Fight(arena, player);
  arena.fights.set(player, fight);
  t.after(() => { fight.stopSpecial(); arena.fights.delete(player); arena.setHidden(false); player.setRegistered(false); });
  const last = (name) => varbits.filter(([id]) => id === Common.data.varbits[name]).at(-1)?.[1];
  return { player, arena, fight, last };
}

/** A glyph segment of the Moon's loop, for Fight.process. */
const glyphSegment = (arena) => ({ segment: arena.segments.find((s) => !s.special), offset: 0 });

const blocked = (moon, offset) => core.RegionManager.blocked(Common.tileAt(moon, offset), null);

/** Can a player step from one offset to the next (the route finder's check)? */
function canStep(moon, [x1, y1], [x2, y2]) {
  const from = Common.tileAt(moon, [x1, y1]);
  const to = Common.tileAt(moon, [x2, y2]);
  return core.RegionManager.canMove(from.getX(), from.getY(), to.getX(), to.getY(), from.getZ(), 1, 1, null);
}

test("the Blue Moon's cold never wears off on its own (rsprox 1693; 3276 and 1104 corroborate)", (t) => {
  const { arena, fight, last } = enter(t);
  Curses.add(fight, 16);
  // rsprox 1104 holds 10 from tick 24211 to 24287, 76 ticks.
  for (let tick = 0; tick < 76; tick++) fight.process(glyphSegment(arena));
  assert.equal(fight.condition, 16);
  assert.equal(last("condition"), 16);
});

test("the cold builds to the lock across attacks and the lock leaves 2 (rsprox 1693 ticks 2684-2703)", (t) => {
  const { player, arena, fight } = enter(t);
  const messages = [];
  t.mock.method(player, "sendMessage", (message) => { messages.push(message); });
  // As in 1693: one full attack (2, 4, 10 at ticks 2684-2686), a gap, then the next attack's first
  // two hits (2, 4 at ticks 2702-2703) take the cold past the lock to 22.
  for (const stack of [2, 4, 10]) Curses.add(fight, stack);
  for (let tick = 0; tick < 6; tick++) fight.process(glyphSegment(arena));
  Curses.add(fight, 2);
  Curses.add(fight, 4);
  assert.equal(fight.condition, 22);
  const hit = { getHits: () => [{ setDamage() {} }], updateTotalDamage() {}, getTotalDamage: () => 0 };
  assert.equal(Curses.onPlayerHit(fight, hit), 0, "the attack is cancelled");
  assert.ok(messages.some((m) => m.includes("Your joints lock up")));
  assert.equal(fight.condition, 2, "22 -> 2, as rsprox 1693 tick 2703");
});

test("the Eclipse Moon's blinding still falls by 2 every 5 ticks", (t) => {
  const { arena, fight } = enter(t, "eclipse", [0, -2]);
  Curses.add(fight, 20);
  for (let tick = 0; tick < 25; tick++) fight.process(glyphSegment(arena));
  assert.equal(fight.condition, 10);
});

test("Weapon Freeze sets the focus to the target block, lighting the glyph under it", (t) => {
  for (const target of [0, 1, 2]) {
    const { fight, last } = enter(t);
    const random = Math.random;
    Math.random = () => (target + 0.5) / 3;
    try {
      fight.setFocus(4);
      fight.startSpecial(Blue.freeze, 0);
    } finally {
      Math.random = random;
    }
    assert.equal(fight.state.target, target);
    assert.equal(last("focus"), target, `block ${target + 1}`);
    // Its floor loc is a multiloc on current_focus: the lit glyph (51042) for this focus.
    const blocking = Common.data.specials.freeze.blocks[target].blocking;
    const def = require("../dist/game/cache/CacheDefinitions").CacheDefinitions.getObject(blocking);
    assert.equal(def.varbitID ?? def.transformVarbit, Common.data.varbits.focus);
    assert.equal(def.transforms[target], 51042);
    fight.stopSpecial();
  }
});

test("a fighter who walks in during Weapon Freeze sees the target's glyph too", (t) => {
  const { fight, last } = enter(t);
  fight.startSpecial(Blue.freeze, 21);
  assert.equal(last("focus"), fight.state.target);
});

/**
 * The arena's real loop over a special, `joinAt` ticks into it for the fighter: [offset, focus] for each focus the
 * client is sent, up to the next part's.
 */
function focusesOver(t, moon, special, { joinAt = 0, each = () => {} } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++); player.setUsername("focus" + player.getIndex()); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(Common.tileAt(moon, [0, -2]));
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.DRAGON_DAGGER, 1));
  const arena = Cycle.arenaOf(moon);
  const fight = new Fight(arena, player);
  t.after(() => { fight.stopSpecial(); arena.fights.delete(player); arena.setHidden(false); player.setRegistered(false); });
  const seen = [];
  let offset = 0;
  const sender = player.getPacketSender();
  const send = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => {
    if (id === Common.data.varbits.focus) seen.push([offset, value]);
    return send(id, value);
  });
  const segment = arena.segments.findIndex((s) => s.special === special);
  arena.jumpTo(segment);
  if (joinAt === 0) arena.fights.set(player, fight);
  for (; offset <= arena.segments[segment].ticks; offset++) {
    core.World.processCycle++;
    player.setHitpoints(99);
    core.TaskManager.process();
    assert.equal(arena.position().offset, offset % arena.segments[segment].ticks);
    if (joinAt > 0 && offset === joinAt) {
      arena.fights.set(player, fight);
      fight.begin();
    }
    each(fight, offset);
  }
  return { seen, fight };
}

/** Punches the marked block until it gives the weapon back. */
function breakBlock(fight) {
  const part = { setDamage() {}, setSplatTypes() {} };
  const punch = { getHits: () => [part], getAttacker: () => fight.player, updateTotalDamage() {} };
  while (!fight.state.retrieved) Blue.hitBlock(fight.state.blocks[fight.state.target], punch);
}

test("Weapon Freeze: the focus is 4 again at 56, two ticks before the next glyph (1693 t2711-2769)", (t) => {
  let target;
  const left = focusesOver(t, "blue", "freeze", { each: (fight) => { target ??= fight.state.target; } });
  assert.deepEqual(left.seen, [[0, 4], [0, target], [56, 4], [58, 5]]);
});

test("Weapon Freeze: breaking the block early leaves the focus on it until 56 (1104 t24214-24272)", (t) => {
  let target;
  const broken = focusesOver(t, "blue", "freeze", { each: (fight, offset) => {
    target ??= fight.state.target;
    if (offset === 21) breakBlock(fight);
  } });
  assert.deepEqual(broken.seen, [[0, 4], [0, target], [56, 4], [58, 5]]);
});

test("Weapon Freeze: a fighter who walks in part-way has the focus back at 56 too (1104 t26921-26960)", (t) => {
  let target;
  const late = focusesOver(t, "blue", "freeze", { joinAt: 22, each: (fight, offset) => { if (offset === 22) target = fight.state.target; } });
  assert.deepEqual(late.seen, [[22, 4], [22, target], [56, 4], [58, 5]]);
});

test("Blood Jaguar: the focus is 0 again at 45, eight ticks before the next glyph (1693 t2901-2954)", (t) => {
  let safe;
  const { seen } = focusesOver(t, "blood", "jaguars", { each: (fight) => { safe ??= fight.state.safe; } });
  assert.deepEqual(seen, [[0, 0], [0, safe], [45, 0], [53, 1]]);
  // In as the jaguars leave: no safe glyph any more.
  assert.deepEqual(focusesOver(t, "blood", "jaguars", { joinAt: 46 }).seen.filter(([, focus]) => focus !== 0), [[53, 1]]);
});

test("Frost Storm's Moonfire walls off the north and south edges until the storm ends", (t) => {
  const { arena, fight } = enter(t, "blue", [2, -1]);
  const { fireRows, fireColumns } = Common.data.specials.storm;
  const [south, north] = fireRows;
  const open = [];
  for (let x = fireColumns[0]; x <= fireColumns[1]; x++) if (!blocked("blue", [x, north])) open.push(x);
  assert.ok(open.length > 0, "the north fire row has open floor under it");
  assert.ok(blocked("blue", [-12, 2]), "the arena's map is loaded (its west wall blocks)");
  const x = open[0];
  assert.equal(canStep("blue", [x, north - 1], [x, north]), true, "open before the storm");

  fight.startSpecial(Blue.storm, 0);
  for (let offset = 0; offset <= 2; offset++) { Blue.storm.shared?.(arena, offset); fight.tickSpecial(Blue.storm, offset); }
  assert.equal(canStep("blue", [x, north - 1], [x, north]), false, "the fire blocks the step");
  assert.equal(blocked("blue", [x, north]), true);
  const southOpen = [];
  for (let sx = fireColumns[0]; sx <= fireColumns[1]; sx++) if (blocked("blue", [sx, south])) southOpen.push(sx);
  assert.equal(southOpen.length, fireColumns[1] - fireColumns[0] + 1, "every south fire tile blocks");

  fight.stopSpecial(true);
  assert.equal(canStep("blue", [x, north - 1], [x, north]), true, "open again once the fire goes");
});

test("a real walk to the far side of the fire stops at it (the route finder and the movement queue)", (t) => {
  const { player, fight } = enter(t, "blue", [2, 6]);
  const north = Common.data.specials.storm.fireRows[1];
  fight.startSpecial(Blue.storm, 0);
  for (let offset = 0; offset <= 2; offset++) fight.tickSpecial(Blue.storm, offset);
  const target = Common.tileAt("blue", [2, north + 1]);
  core.PathFinder.calculateWalkRoute(player, target.getX(), target.getY(), true);
  const rows = [];
  for (let tick = 0; tick < 12; tick++) {
    player.getMovementQueue().process();
    rows.push(Common.offsetOf("blue", player.getLocation())[1]);
  }
  assert.ok(rows.every((dy) => dy < north), `never on or past the fire: ${rows.join(",")}`);
  assert.equal(rows.at(-1), north - 1, "walked up to it");
});

test("two fighters share the arena's map: the fire stands until the last one's goes", (t) => {
  const a = enter(t, "blue", [2, -1]);
  const b = enter(t, "blue", [2, -1]);
  const north = Common.data.specials.storm.fireRows[1];
  const x = 2;
  const nativelyBlocked = blocked("blue", [x, north]);
  for (const { fight } of [a, b]) {
    fight.startSpecial(Blue.storm, 0);
    fight.tickSpecial(Blue.storm, 0);
    fight.tickSpecial(Blue.storm, 1);
  }
  assert.equal(blocked("blue", [x, north]), true);
  a.fight.stopSpecial(true);
  assert.equal(blocked("blue", [x, north]), true, "b's fire still stands");
  b.fight.stopSpecial(true);
  assert.equal(blocked("blue", [x, north]), nativelyBlocked, "back to the map's own clipping");
});

test("the storms still start at the arena's own edge with the fire up", (t) => {
  // Column -3's northmost open tile is (-3, +10), where the fire goes: a span read with the fire
  // standing would start its storms a tile inside it.
  const north = Common.data.specials.storm.fireRows[1];
  assert.equal(blocked("blue", [-3, north]), false);
  assert.equal(blocked("blue", [-3, north + 1]), true);
  const { fight } = enter(t, "blue", [2, -1]);
  const Pieces = require("../plugins/bosses/moonsofperil/Pieces.MoonsOfPeril");
  const spawned = [];
  t.mock.method(Pieces, "spawnNpc", (f, id, from) => { spawned.push(from); return null; });
  // 0.3: one storm a tick, in column -10 + 7 = -3, coming from the north.
  const random = Math.random;
  Math.random = () => 0.3;
  try {
    fight.startSpecial(Blue.storm, 0);
    for (let offset = 0; offset <= 3; offset++) fight.tickSpecial(Blue.storm, offset);
  } finally {
    Math.random = random;
  }
  fight.stopSpecial(true);
  assert.ok(spawned.length > 0, "storms spawned");
  for (const from of spawned) assert.deepEqual(from, [-3, north]);
});

test("the ice blocks stand on solid floor until the blocks go", (t) => {
  const { player, arena, fight } = enter(t, "blue", [0, -2]);
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.DRAGON_DAGGER, 1));
  const tiles = Common.data.specials.freeze.blocks.map((b) => b.tile);
  const before = tiles.map((tile) => blocked("blue", tile));
  fight.startSpecial(Blue.freeze, 0);
  for (let offset = 0; offset <= 2; offset++) { Blue.freeze.shared(arena, offset); fight.tickSpecial(Blue.freeze, offset); }
  for (const [x, y] of tiles) {
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) assert.equal(blocked("blue", [x + dx, y + dy]), true, `${x + dx},${y + dy}`);
  }
  fight.stopSpecial(true);
  assert.deepEqual(tiles.map((tile) => blocked("blue", tile)), before);
});
