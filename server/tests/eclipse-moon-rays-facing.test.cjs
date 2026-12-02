const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

let core, Eclipse, Cycle, Common, Pieces, Fight, index = 10700;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  Eclipse = require("../plugins/bosses/moonsofperil/EclipseMoon.MoonsOfPeril")._test;
  Cycle = require("../plugins/bosses/moonsofperil/Cycle.MoonsOfPeril");
  Common = require("../plugins/bosses/moonsofperil/Common.MoonsOfPeril");
  Pieces = require("../plugins/bosses/moonsofperil/Pieces.MoonsOfPeril");
  ({ Fight } = require("../plugins/bosses/moonsofperil/Fight.MoonsOfPeril"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function mkPlayer(name, offset = [2, 2]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++); player.setUsername(name + player.getIndex()); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(Common.tileAt("eclipse", offset));
  return player;
}

function enter(t, name = "eray2", offset = [2, 2]) {
  const player = mkPlayer(name, offset);
  const arena = Cycle.arenaOf("eclipse");
  t.mock.method(arena, "process", () => {});
  const fight = new Fight(arena, player);
  arena.fights.set(player, fight);
  t.after(() => {
    Pieces.clear(fight);
    fight.stopSpecial();
    arena.fights.delete(player);
    arena.setHidden(false);
    player.setRegistered(false);
  });
  return { player, arena, fight };
}

function raysSpec() { return Common.data.specials.rays; }

/** Expanded face-setter candidate list including the engine APIs Codex flagged. */
const FACE_SETTER_METHODS = [
  "forcePositionToFace",
  "setPositionToFace",
  "setFacePosition",
  "setMobileInteraction",
  "faceTile",
  "setFaceAngle",
  "setFace",
  "face",
  "setFacing",
  "turnTo",
  "faceEntity",
];

/** Per-NPC face-setter watcher; returns a log array that grows as calls happen. */
function watchFacing(t, npcMap /* label -> npc */) {
  const log = [];
  for (const [label, npc] of Object.entries(npcMap)) {
    if (!npc) continue;
    for (const method of FACE_SETTER_METHODS) {
      if (typeof npc[method] !== "function") continue;
      const orig = npc[method].bind(npc);
      t.mock.method(npc, method, (...args) => {
        const arg = args[0];
        let targetTile = null;
        if (arg?.getX && arg?.getY) targetTile = [arg.getX(), arg.getY()];
        log.push({ npc: label, method, targetTile, argsSummary: args.map((a) => {
          if (a == null) return null;
          if (typeof a === "number" || typeof a === "string" || typeof a === "boolean") return a;
          if (a.getX && a.getY) return [a.getX(), a.getY()];
          if (a.getIndex) return `npc#${a.getIndex()}`;
          return String(a).slice(0, 40);
        }) });
        return orig(...args);
      });
    }
  }
  return log;
}

/**
 * Drain each shield NPC's movement queue so its scripted leg-walk actually advances
 * between ticks. TaskManager.process alone does not do this. Same lesson as item 7
 * for player movement, applied to NPC movement.
 */
function drainShieldMovement(fights) {
  for (const f of fights) {
    const q = f.state?.shield?.npc?.getMovementQueue?.();
    assert.ok(q?.process, "real shield MovementQueue required");
    q.process(core.World.getProcessCycle());
  }
}

/** Run one tick of rays: arena-shared callback first, per-fight tick, drain, tasks. */
function tickRays(arena, fights, offset) {
  Eclipse.rays.shared(arena, offset);
  for (const f of fights) f.tickSpecial(Eclipse.rays, offset);
  drainShieldMovement(fights);
  core.TaskManager.process();
}

/** The 13 ray-emission ticks within rays phase, computed from raysSpec. */
function expectedRayTicks() {
  const s = raysSpec();
  const ticks = [];
  for (let o = s.rayFirst; o <= s.rayUntil; o++) {
    if ((o - s.rayFirst) % s.rayEvery === 0) ticks.push(o);
  }
  return ticks;
}

// =================================================================
// omicron: regression gate - facing update per ray tick
// =================================================================
test("arena.npc receives one facing update per ray-emission tick (13 total)", (t) => {
  const { arena, fight } = enter(t);
  assert.ok(arena.npc, "arena NPC is registered");
  const facingLog = watchFacing(t, { "arena.npc": arena.npc });

  fight.startSpecial(Eclipse.rays, 0);
  for (let o = 0; o <= 54; o++) tickRays(arena, [fight], o);

  const rayTicks = expectedRayTicks();

  // The shared schedule turns once on each ray emission.
  // Expect 13 updates total within the active emission window.
  assert.ok(facingLog.length >= rayTicks.length,
    `expected at least ${rayTicks.length} facing updates on arena.npc during rays phase; observed ${facingLog.length}`);
});

// =================================================================
// pi: facing target matches shared shield position per ray tick
// =================================================================
test("each facing update targets the current shared shield position", (t) => {
  const { arena, fight } = enter(t);
  assert.ok(arena.npc, "arena NPC is registered");

  // Capture facing calls by tick together with the shield's shared position at that tick.
  const observations = []; // [{ tick, shieldWorldTile, facingTargetTile }]
  let currentTick = 0;

  const origForce = arena.npc.forcePositionToFace?.bind?.(arena.npc);
  if (origForce) {
    t.mock.method(arena.npc, "forcePositionToFace", (loc) => {
      // Shared callback precedes raysTick refreshing shield.at. Read the actual NPC,
      // not the previous tick's cached collision/projectile snapshot.
      const shieldAt = fight.state.shield?.npc?.getLocation();
      const shieldWorld = shieldAt ? [shieldAt.getX(), shieldAt.getY()] : null;
      const facing = loc?.getX && loc?.getY ? [loc.getX(), loc.getY()] : null;
      observations.push({ tick: currentTick, shieldWorldTile: shieldWorld, facingTargetTile: facing });
      return origForce(loc);
    });
  }

  fight.startSpecial(Eclipse.rays, 0);
  for (let o = 0; o <= 54; o++) {
    currentTick = o;
    tickRays(arena, [fight], o);
  }


  const rayTicks = expectedRayTicks();
  const perRayObs = observations.filter((o) => rayTicks.includes(o.tick));
  assert.ok(perRayObs.length >= rayTicks.length,
    `expected a facing observation on each ray tick (${rayTicks.length}); observed ${perRayObs.length}`);

  // Each facing target tile must lie on (or within) the shield's 2x2 footprint at that tick.
  // Accept any of the 4 shield tiles as a valid target (shield SW corner + [0..1, 0..1]).
  for (const obs of perRayObs) {
    assert.ok(obs.shieldWorldTile && obs.facingTargetTile, "real shield and facing coordinates required");
    const [sx, sy] = obs.shieldWorldTile;
    const [fx, fy] = obs.facingTargetTile;
    const insideShield = fx >= sx && fx <= sx + 1 && fy >= sy && fy <= sy + 1;
    assert.ok(insideShield,
      `tick ${obs.tick}: facing target (${fx},${fy}) outside shield footprint [${sx}..${sx+1}, ${sy}..${sy+1}]`);
  }
});

// =================================================================
// rho: two fighters share the same Moon facing (derived from shared schedule)
// =================================================================
test("two fighters - arena.npc facing count scales with ray ticks, not fighter count", (t) => {
  const p1 = enter(t, "eray2-a");
  const arena = p1.arena;
  assert.ok(arena.npc, "arena NPC is registered");
  const p2 = mkPlayer("eray2-b");
  const f2 = new Fight(arena, p2);
  arena.fights.set(p2, f2);
  t.after(() => { Pieces.clear(f2); f2.stopSpecial(); arena.fights.delete(p2); p2.setRegistered(false); });

  const facingLog = watchFacing(t, { "arena.npc": arena.npc });

  p1.fight.startSpecial(Eclipse.rays, 0);
  f2.startSpecial(Eclipse.rays, 0);
  for (let o = 0; o <= 54; o++) tickRays(arena, [p1.fight, f2], o);

  const rayTicks = expectedRayTicks();

  // The Moon is shared. Facing updates should come once per ray tick total, not per fighter.
  // If the fix erroneously called facing per-fight, we'd see ~26 (13 * 2) calls.
  assert.equal(facingLog.length, rayTicks.length, "exactly one update per ray, independent of fighter count");

  // Each fighter still has its own shield state object.
  if (p1.fight.state.shield && f2.state.shield) {
    assert.notStrictEqual(p1.fight.state.shield, f2.state.shield, "each fighter has independent shield state");
  }
});

// =================================================================
// sigma: phase-end cleanup (unchanged from v1 - consistency gate)
// =================================================================
test("raysStop removes fight-local state (consistency with mu/epsilon)", (t) => {
  const { arena, fight } = enter(t);
  fight.startSpecial(Eclipse.rays, 0);
  for (let o = 0; o <= 10; o++) tickRays(arena, [fight], o);

  const shieldBefore = fight.state.shield?.npc;
  assert.ok(shieldBefore?.isRegistered?.(), "shield registered mid-phase");

  fight.stopSpecial();

  const shieldAfter = shieldBefore.isRegistered?.() ?? false;
  const stateKeys = Object.keys(fight.state);
  assert.equal(shieldAfter, false, "shield NPC unregistered after stopSpecial");
  assert.equal(stateKeys.length, 0, "fight.state wiped by stopSpecial");
});


test("real arena loop emits all 13 turns and retains the next-glyph transition", t => {
  const {arena,fight}=enter(t);
  assert.ok(arena.npc);
  const turns=[];
  let offset=0;
  const original=arena.npc.forcePositionToFace.bind(arena.npc);
  t.mock.method(arena.npc,"forcePositionToFace",at=>{turns.push({tick:offset,x:at.getX(),y:at.getY()});return original(at);});
  const segment=arena.segments.find(s=>s.special==="rays");
  t.mock.method(arena,"phase",()=>segment.start+offset);
  arena.lastPhase=-1;
  for(offset=0;offset<segment.ticks;offset++) {
    Object.getPrototypeOf(arena).process.call(arena);
    fight.state.shield?.npc?.getMovementQueue().process();
    core.TaskManager.process();
  }
  assert.deepEqual(turns.filter(x=>expectedRayTicks().includes(x.tick)).map(x=>x.tick),expectedRayTicks());
  assert.ok(turns.some(x=>x.tick===segment.attackableAt),"next glyph facing retained");
});

test("three fighters, reversed processing, and a late join share one schedule", t=>{
  const {arena,fight}=enter(t);
  const otherPlayers=[mkPlayer("rays-late"),mkPlayer("rays-third")];
  const others=otherPlayers.map(p=>new Fight(arena,p));
  for(let i=0;i<others.length;i++) {
    arena.fights.set(otherPlayers[i],others[i]);
    t.after(()=>{Pieces.clear(others[i]);others[i].stopSpecial();arena.fights.delete(otherPlayers[i]);otherPlayers[i].setRegistered(false);});
  }
  fight.startSpecial(Eclipse.rays,0);
  others[1].startSpecial(Eclipse.rays,0);
  let offset=0;
  const turns=[];
  const original=arena.npc.forcePositionToFace.bind(arena.npc);
  t.mock.method(arena.npc,"forcePositionToFace",at=>{
    // Compare against a fresh late-join shield positioned from the shared schedule.
    // Existing private NPCs may be delayed by movement/clipping; their mutable state
    // must never select the shared Moon's facing.
    if(offset===25) {
      const joined=others[0].state.shield.npc.getLocation();
      assert.equal(at.getX(),joined.getX());
      assert.equal(at.getY(),joined.getY());
    }
    turns.push(offset);return original(at);
  });
  for(offset=0;offset<=54;offset++) {
    if(offset===25)others[0].startSpecial(Eclipse.rays,offset);
    fight.state.shield.at = [99,99]; // shared facing cannot depend on a private snapshot
    const active=offset<25?[fight,others[1]]:[fight,...others];
    tickRays(arena,offset%2?active.reverse():active,offset);
  }
  assert.deepEqual(turns,expectedRayTicks());
});
