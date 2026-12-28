// Run after `yarn build`: node --test tests/moons-of-peril-specials-parity.test.cjs
// Three Moons specials against the live recordings (rsprox 1104 rev 237, 3276 rev 234, 1693 rev 226),
// on the real map under Cam Torum, with the route finder and the movement queue:
// - Searing Rays: the pathing blocker under the shield's ring (51049, 9x9, solid in the cache)
//   blocks the player, so they can't walk through the shield or cut inside its path.
// - Frost Storm: a storm's hit switches run off without stopping the player; run comes back
//   2 ticks later (Wiki, Blue Moon: "force you to walk for two ticks"; 3276's 7 and 6 ticks are
//   from a Grid Master world and not followed).
// - Blood Rain: a pool explodes 4 ticks after it lands and goes on the 5th (every rain pool in all
//   three recordings: loc anim 10967 at +4, LocDel at +5).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

let core, Eclipse, Blue, Blood, Cycle, Common, Pieces, Fight, index = 12600;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const moon of ["blue", "eclipse", "blood"]) {
    const [x, y] = require("../plugins/bosses/data/moons-of-peril.json").moons[moon].tile;
    core.RegionManager.loadMapFiles(x, y);
  }
  Eclipse = require("../plugins/bosses/moonsofperil/EclipseMoon.MoonsOfPeril")._test;
  Blue = require("../plugins/bosses/moonsofperil/BlueMoon.MoonsOfPeril")._test;
  Blood = require("../plugins/bosses/moonsofperil/BloodMoon.MoonsOfPeril");
  Cycle = require("../plugins/bosses/moonsofperil/Cycle.MoonsOfPeril");
  Common = require("../plugins/bosses/moonsofperil/Common.MoonsOfPeril");
  Pieces = require("../plugins/bosses/moonsofperil/Pieces.MoonsOfPeril");
  ({ Fight } = require("../plugins/bosses/moonsofperil/Fight.MoonsOfPeril"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A fighter in a Moon's arena at an offset from it; the arena's own loop is held. */
function enter(t, moon, offset) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++); player.setUsername("moonspec" + player.getIndex()); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(Common.tileAt(moon, offset));
  const arena = Cycle.arenaOf(moon);
  if (!t.__held?.has(arena)) {
    t.mock.method(arena, "process", () => {});
    (t.__held ??= new Set()).add(arena);
  }
  const fight = new Fight(arena, player);
  arena.fights.set(player, fight);
  t.after(() => { Pieces.clear(fight); fight.stopSpecial(); arena.fights.delete(player); arena.setHidden(false); player.setRegistered(false); });
  return { player, arena, fight };
}

const blocked = (moon, offset) => core.RegionManager.blocked(Common.tileAt(moon, offset), null);
const here = (moon, player) => Common.offsetOf(moon, player.getLocation());
const walkTo = (player, moon, offset) => {
  const to = Common.tileAt(moon, offset);
  core.PathFinder.calculateWalkRoute(player, to.getX(), to.getY(), true);
};

// ------------------------------------------------------------------ Searing Rays

const rays = () => Common.data.specials.rays;
/** The blocker's 9x9 from (-2, -2): the shield's whole ring. */
const insideRing = ([x, y]) => x >= -2 && x <= 6 && y >= -2 && y <= 6;

test("Searing Rays: the pathing blocker closes the shield's ring while the shield stands", (t) => {
  const before = new Map();
  for (let x = -2; x <= 6; x++) for (let y = -2; y <= 6; y++) before.set(`${x},${y}`, blocked("eclipse", [x, y]));
  const { fight } = enter(t, "eclipse", rays().throwTile);
  fight.startSpecial(Eclipse.rays, 0);
  for (let offset = 0; offset <= rays().throwAt; offset++) fight.tickSpecial(Eclipse.rays, offset);
  for (let x = -2; x <= 6; x++) for (let y = -2; y <= 6; y++) assert.equal(blocked("eclipse", [x, y]), true, `(${x}, ${y}) is blocked`);
  assert.equal(blocked("eclipse", [-3, -3]), before.get("-3,-3") ?? false, "outside the ring is as the map has it");
  fight.stopSpecial(true);
  for (let x = -2; x <= 6; x++) for (let y = -2; y <= 6; y++) assert.equal(blocked("eclipse", [x, y]), before.get(`${x},${y}`), `(${x}, ${y}) is back to the map's own clipping`);
});

test("Searing Rays: a real walk across the ring goes round it, not through the shield", (t) => {
  const { player, fight } = enter(t, "eclipse", rays().throwTile);
  fight.startSpecial(Eclipse.rays, 0);
  for (let offset = 0; offset <= rays().throwAt; offset++) fight.tickSpecial(Eclipse.rays, offset);
  player.setLocation(Common.tileAt("eclipse", rays().throwTile));
  const shield = fight.state.shield.at;
  // Straight north from (+5, -3) would cross the shield at (+5, -2) and the ring behind it.
  walkTo(player, "eclipse", [5, 7]);
  const steps = [];
  for (let tick = 0; tick < 30; tick++) {
    player.getMovementQueue().process();
    steps.push(here("eclipse", player));
  }
  assert.ok(steps.every((at) => !insideRing(at)), `never inside the ring: ${steps.map((s) => s.join(",")).join(" ")}`);
  assert.deepEqual(steps.at(-1), [5, 7], "got there the long way");
  assert.deepEqual(shield, rays().start);
});

test("Searing Rays: the shield still walks its ring over the blocked tiles", (t) => {
  const { fight } = enter(t, "eclipse", rays().throwTile);
  fight.startSpecial(Eclipse.rays, 0);
  const s = rays();
  const at = [];
  for (let offset = 0; offset < s.despawnAt; offset++) {
    fight.tickSpecial(Eclipse.rays, offset);
    fight.state.shield.npc.getMovementQueue().process();
    at.push(Common.offsetOf("eclipse", fight.state.shield.npc.getLocation()));
  }
  const corners = [s.legsFrom + s.legSteps, s.legsFrom + s.legEvery + s.legSteps, s.legsFrom + 2 * s.legEvery + s.legSteps, s.legsFrom + 3 * s.legEvery + s.legSteps];
  assert.deepEqual(corners.map((offset) => at[offset - 1]), [[-2, -2], [-2, 5], [5, 5], [5, -2]]);
});

// ------------------------------------------------------------------ Frost Storm

const storm = () => Common.data.specials.storm;

/** A storm standing on the player's tile, walking north; it hits on the next storm tick. */
function stormOn(fight, player) {
  const npc = Pieces.spawnNpc(fight, storm().npc, here("blue", player));
  npc.getMovementQueue().setBlockMovement(false);
  npc.setScriptedMovement?.(true);
  npc.setFlag(core.NPC.WALK_THROUGH_ENTITIES_FLAG, true);
  npc.setFlag("movement:ignore-clipping", true);
  fight.state.storms.push({ npc, to: [here("blue", player)[0], storm().north], step: 1 });
}

/** Storm ticks after the storms stop spawning, so only the test's own storm is about. */
function stormFight(t, running) {
  const f = enter(t, "blue", storm().throwTile);
  const s = storm();
  t.mock.method(f.fight, "hurt", () => 1);
  f.fight.startSpecial(Blue.storm, s.stormsUntil + 1);
  f.player.setRunning(running);
  const runStatus = [];
  const sender = f.player.getPacketSender();
  const send = sender.sendRunStatus.bind(sender);
  t.mock.method(sender, "sendRunStatus", () => { runStatus.push(f.player.isRunningReturn()); return send(); });
  let offset = s.stormsUntil + 1;
  /**
   * One game tick, in the server's order: the tasks, the arena's special (the arena is itself a
   * task, so a task it starts runs from the next tick), then the player's movement. The tiles moved.
   */
  const tick = () => {
    const from = f.player.getLocation().clone();
    core.TaskManager.process();
    f.fight.tickSpecial(Blue.storm, offset++);
    f.player.getMovementQueue().process();
    return from.getDistance?.(f.player.getLocation()) ?? Math.max(Math.abs(from.getX() - f.player.getLocation().getX()), Math.abs(from.getY() - f.player.getLocation().getY()));
  };
  return { ...f, tick, runStatus };
}

test("Frost Storm: a storm's hit switches run off and the player keeps walking; run is back 2 ticks later", (t) => {
  const { player, fight, tick, runStatus } = stormFight(t, true);
  const [x, y] = here("blue", player);
  walkTo(player, "blue", [x - 12, y]);
  assert.equal(tick(), 2, "running before the storm");
  stormOn(fight, player);
  const moved = [];
  const running = [];
  for (let i = 0; i < 8; i++) {
    moved.push(tick());
    running.push(player.isRunningReturn());
  }
  // The hit tick: run goes off and the player walks a tile; walking until run is back.
  assert.deepEqual(running, [false, false, true, true, true, true, true, true]);
  // (The 6th tick reaches the west wall, so only the first 5 are checked.)
  assert.deepEqual(moved.slice(0, 5), [1, 1, 2, 2, 2], "never stopped: a tile a tick, then running again");
  assert.deepEqual(runStatus, [false, true], "the orb goes off and comes back on");
});

test("Frost Storm: a player walking already stays walking after the storm", (t) => {
  const { player, fight, tick } = stormFight(t, false);
  const [x, y] = here("blue", player);
  walkTo(player, "blue", [x - 12, y]);
  tick();
  stormOn(fight, player);
  for (let i = 0; i < 10; i++) assert.equal(tick(), 1);
  assert.equal(player.isRunningReturn(), false);
});

test("Frost Storm: a second hit while walking keeps run off for 2 ticks from that hit", (t) => {
  const { player, fight, tick } = stormFight(t, true);
  const [x, y] = here("blue", player);
  walkTo(player, "blue", [x - 12, y]);
  stormOn(fight, player);
  tick(); // the first hit's walk is still on, so the second hit lands during it
  stormOn(fight, player);
  const running = [];
  for (let i = 0; i < 7; i++) { tick(); running.push(player.isRunningReturn()); }
  assert.deepEqual(running, [false, false, true, true, true, true, true]);
});

// ------------------------------------------------------------------ Blood Rain

const rain = () => Common.data.specials.rain;

test("Blood Rain: a pool explodes 4 ticks after it lands and is gone on the 5th (rsprox 1104, 3276, 1693)", (t) => {
  const { player, arena, fight } = enter(t, "blood", [2, 2]);
  const segment = arena.segments.find((s) => s.special === "rain");
  t.mock.method(arena, "phase", () => segment.start);
  const special = arena.specialFor().special;
  const s = rain();
  t.mock.method(Math, "random", () => 0);
  const target = [s.area[0], s.area[2]];
  player.setLocation(Common.tileAt("blood", target));
  const hits = [];
  const anims = [];
  const removed = [];
  let offset = s.poolsFrom;
  t.mock.method(fight, "hurt", (amount) => { hits.push(offset - s.poolsFrom); return amount; });
  t.mock.method(fight, "heal", () => {});
  t.mock.method(Common, "locAnim", (_player, _loc, id) => anims.push([offset - s.poolsFrom, id]));
  const remove = Pieces.removeLoc;
  t.mock.method(Pieces, "removeLoc", (f, loc) => { if (f === fight) removed.push(offset - s.poolsFrom); return remove(f, loc); });
  fight.startSpecial(special, s.poolsFrom);
  // Only the first tick's rain: the later waves fall elsewhere.
  for (; offset <= s.poolsFrom + 5; offset++) {
    fight.tickSpecial(special, offset);
    if (offset === s.poolsFrom) t.mock.method(Math, "random", () => 0.99);
  }
  const first = fight.state.rain;
  assert.deepEqual(hits, [4], "the explosion lands 4 ticks after the pool");
  assert.ok(anims.some(([at, id]) => at === 4 && id === s.despawnAnim), `despawn animation at +4: ${JSON.stringify(anims)}`);
  assert.ok(!anims.some(([at, id]) => at < 4 && id === s.despawnAnim), "not before");
  assert.equal(removed[0], 5, "removed on the 5th tick");
  assert.ok(first.every((pool) => pool.age < s.goneAge));
});

test("Blood Rain: the ring of Moonfire (51054, solid in the cache) blocks walking, as the Blue Moon's does", (t) => {
  const { arena, fight } = enter(t, "blood", [2, 2]);
  const segment = arena.segments.find((s) => s.special === "rain");
  t.mock.method(arena, "phase", () => segment.start);
  const special = arena.specialFor().special;
  const s = rain();
  const [min, max] = s.fireRing;
  const edge = [[2, min], [2, max], [min, 2], [max, 2]];
  const before = edge.map((tile) => blocked("blood", tile));
  t.mock.method(fight, "hurt", (amount) => amount);
  t.mock.method(fight, "heal", () => {});
  fight.startSpecial(special, s.fireAt);
  fight.tickSpecial(special, s.fireAt);
  assert.deepEqual(before, [false, false, false, false], "open before the fire");
  assert.deepEqual(edge.map((tile) => blocked("blood", tile)), [true, true, true, true]);
});
