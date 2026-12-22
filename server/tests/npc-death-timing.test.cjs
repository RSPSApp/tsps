// Run after `yarn build`: node --test tests/npc-death-timing.test.cjs
// How long a dead NPC stays before its drops and removal (docs/npc-death-timing.md, issue #5507).
// rsprox captures: the killing hit on T, the death animation on T+1, drops and removal on T+1+n,
// with n per NPC (cow 4, man 2, moss giant 6). An NPC that stepped on T or T-1 waits until it has gone
// 3 ticks without a step: its animation on T+3 or T+2, its removal n ticks after that.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Location } = require("../dist/game/model/Location");
const { World } = require("../dist/game/World");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { CombatMethod } = require("../dist/game/content/combat/method/CombatMethod");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");

const CAPTURED = require("../data/definitions/npc-captured-death-ticks.json").npcs;
const COMBAT_DEFS = require("../data/definitions/npc-combat-defs.json").npcs;

const COW = 2790;
const MAN = 3106;
const MOSS_GIANT = 2090;
const VORKATH = 8061;
const DAGANNOTH_KINGS = [2265, 2266, 2267];
/** Uncaptured; shares the wolves' dog_update_wolf_death (6558), which every captured wolf waits 5 ticks on. */
const WHITE_WOLF = 107;
const WOLF_DEATH = 6558;
/** giant_update_basic_death: War Guild cyclopes wait 2 ticks on it, other giants 4. */
const GIANT_BASIC_DEATH = 4653;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  ObjectDefinition.init();
  RegionManager.init();
  RegionManager.loadMapFiles(3214, 3219);
});

test("captured NPCs wait their own captured ticks", () => {
  assert.equal(NpcDefinition.forId(COW).getDeathTicks(), 4);
  assert.equal(NpcDefinition.forId(MAN).getDeathTicks(), 2);
  assert.equal(NpcDefinition.forId(MOSS_GIANT).getDeathTicks(), 6);
  assert.deepEqual(
    [CAPTURED[COW].ticks, CAPTURED[MAN].ticks, CAPTURED[MOSS_GIANT].ticks],
    [4, 2, 6],
    "the captured file is where they come from",
  );
});

test("a hand-set deathTicks wins over the captures", () => {
  assert.equal(COMBAT_DEFS[VORKATH].deathTicks, 6);
  assert.equal(NpcDefinition.forId(VORKATH).getDeathTicks(), 6);
  for (const id of DAGANNOTH_KINGS) {
    assert.equal(CAPTURED[id].ticks, 2, `captured king ${id}`);
    assert.equal(NpcDefinition.forId(id).getDeathTicks(), 2, `king ${id}`);
  }
});

test("an uncaptured NPC takes the ticks every captured NPC with its death animation shares", () => {
  assert.equal(CAPTURED[WHITE_WOLF], undefined, "the white wolf has no capture of its own");
  const wolves = Object.values(CAPTURED).filter((row) => row.seq === WOLF_DEATH);
  assert.ok(wolves.length >= 2);
  assert.ok(wolves.every((row) => row.ticks === 5));
  assert.equal(NpcDefinition.forId(WHITE_WOLF).getDeathAnim(), WOLF_DEATH);
  assert.equal(NpcDefinition.forId(WHITE_WOLF).getDeathTicks(), 5);
});

test("a death animation captured NPCs disagree on lends nothing", () => {
  const timings = new Set(Object.values(CAPTURED).filter((row) => row.seq === GIANT_BASIC_DEATH).map((row) => row.ticks));
  assert.deepEqual([...timings].sort(), [2, 4]);
  const uncaptured = [...NpcDefinition.definitions].filter(
    ([id, definition]) => !CAPTURED[id] && !COMBAT_DEFS[id]?.deathTicks && definition.getDeathAnim() === GIANT_BASIC_DEATH,
  );
  assert.ok(uncaptured.length > 0, "an uncaptured NPC plays giant_update_basic_death");
  for (const [id, definition] of uncaptured) assert.equal(definition.getDeathTicks(), 2, `npc ${id}`);
});

test("a cow killed on tick T animates on T+1 and drops and leaves on T+5", (t) => {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(9800);
  player.setUsername("cowkiller");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new Location(3202, 3287, 0));
  t.after(() => player.setRegistered(false));

  const cow = new NPC(COW, new Location(3202, 3288, 0));
  cow.getCombat().addDamage(player, 8);
  const deaths = [];
  t.mock.method(PluginManager, "emitNpcDeath", (event) => deaths.push(event));
  const removals = World.getRemoveNPCQueue();
  const queued = removals.length;
  t.after(() => removals.splice(queued));

  // Tick T: the killing blow.
  cow.appendDeath();
  const seen = [];
  for (let tick = 1; tick <= 6; tick++) {
    TaskManager.process();
    seen.push({
      tick,
      animation: cow.getAnimation()?.getId() ?? null,
      dropped: deaths.length,
      removed: removals.includes(cow),
    });
  }
  const animatedOn = seen.find((s) => s.animation === NpcDefinition.forId(COW).getDeathAnim())?.tick;
  const droppedOn = seen.find((s) => s.dropped > 0)?.tick;
  const removedOn = seen.find((s) => s.removed)?.tick;
  assert.equal(animatedOn, 1, "death animation the tick after the hit");
  assert.equal(droppedOn, 5, "drops 4 ticks after the animation");
  assert.equal(removedOn, 5, "removed with the drops");
  assert.equal(deaths[0].killer, player);
});

/**
 * A man at 3214,3219 (Lumbridge) shot dead on tick T by a player at `at` who runs east a tile a tick when `runs`.
 * The man walks east for `steps` steps from tick T-2, or `attacks` the player. World ticks in their order: tasks,
 * then the NPC's turn, whose hit queue lands the killing hit before he moves.
 */
function shootMan({ steps = 0, attacks = false, at = [3214, 3226], runs = false, npcId = MAN, configure = () => {}, onTick = () => {} }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(9801);
  player.setUsername("manshooter");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new Location(at[0], at[1], 0));
  const man = new NPC(npcId, new Location(3214, 3219, 0));
  man.setRegistered(true);
  const removals = World.getRemoveNPCQueue();
  const queued = removals.length;
  for (let x = 3215; x < 3215 + steps; x++) man.getMovementQueue().addSteps(new Location(x, 3219, 0));
  configure(man, player);
  if (attacks) man.getCombat().attack(player);
  const ranged = new (class extends CombatMethod { type() { return CombatType.RANGED; } hits() { return []; } })();
  const deathAnim = NpcDefinition.forId(npcId).getDeathAnim();
  let diedOn = null;
  let animatedOn = null;
  let removedOn = null;
  for (let tick = -2; tick <= 8; tick++) {
    World.processCycle = (World.processCycle + 1) & 0x7fffffff;
    if (tick === -2) {
      CombatFactory.addPendingHit(new PendingHit(player, man, ranged, { delay: 1, damage: man.getHitpoints(), rollAccuracy: false }));
    }
    if (runs) player.setLocation(player.getLocation().transform(1, 0));
    onTick(tick, man, player);
    TaskManager.process();
    if (!removals.includes(man)) man.process();
    if (diedOn === null && man.getHitpoints() <= 0) diedOn = tick;
    if (animatedOn === null && man.getAnimation()?.getId() === deathAnim) animatedOn = tick;
    if (removedOn === null && removals.includes(man)) removedOn = tick;
  }
  // Gone before the next case, whose man would find this one in his way.
  removals.splice(queued);
  World.unregisterNpcPosition(man);
  man.setRegistered(false);
  TaskManager.cancelTasks(player);
  World.unregisterPlayerPosition(player);
  player.setRegistered(false);
  return { diedOn, animatedOn, removedOn, x: man.getLocation().getX() };
}

test("a man killed while moving waits until he has gone 3 ticks without a step", () => {
  // Live (rsprox, 511 deaths): the death animation on the later of T+1 and 3 ticks after the last step, which
  // can be on T itself: the killing hit stops neither a walk nor a chase on the tick it lands.
  // Wiki (Fight Caves Speed-Runner): "Mobs die 2 ticks slower if they are moving".
  const cases = [
    { name: "walking", steps: 10, walked: 3, animatedOn: 3 },
    { name: "last step on T-1", steps: 2, walked: 2, animatedOn: 2 },
    { name: "last step on T-2", steps: 1, walked: 1, animatedOn: 1 },
    { name: "standing", steps: 0, walked: 0, animatedOn: 1 },
    { name: "chasing", attacks: true, at: [3216, 3219], runs: true, walked: 3, animatedOn: 3 },
    { name: "fighting beside the player", attacks: true, at: [3215, 3219], walked: 0, animatedOn: 1 },
  ];
  for (const { name, walked, animatedOn, ...how } of cases) {
    const seen = shootMan(how);
    assert.equal(seen.diedOn, 0, `${name}: control, the shot kills him on T`);
    assert.equal(seen.x, 3214 + walked, `${name}: ${walked} steps taken, none after T`);
    assert.equal(seen.animatedOn, animatedOn, `${name}: death animation`);
    assert.equal(seen.removedOn, animatedOn + 2, `${name}: removed 2 ticks after the animation`);
  }
});

test("a plugin that plays the death itself keeps the animation on T+1, walking or not", () => {
  // onNpcBeforeDeath's animateAtOnce, as the Alchemical Hydra sets: its own death sequence starts on T.
  const hooks = PluginManager.npcBeforeDeathHooks;
  const hook = { pluginName: "test", profileName: "test", handlerName: "atOnce", handler: (event) => { event.animateAtOnce = true; } };
  hooks.push(hook);
  try {
    const seen = shootMan({ steps: 10 });
    assert.equal(seen.diedOn, 0, "control, the shot kills him on T");
    assert.equal(seen.x, 3217, "3 steps, the last on T");
    assert.equal(seen.animatedOn, 1, "death animation on T+1");
    assert.equal(seen.removedOn, 3, "removed 2 ticks after it");
  } finally {
    hooks.splice(hooks.indexOf(hook), 1);
  }
});


test("a dying chaser drops its old checkpoint when the target enters range, but close-in movement continues", () => {
  for (const closeIn of [false, true]) {
    const seen = shootMan({ attacks: true, at: [3222, 3219],
      configure(npc) {
        const method = new (class extends CombatMethod {
          type() { return CombatType.RANGED; }
          attackDistance() { return 4; }
          hits() { return []; }
        })();
        npc.getCombat().resolveMethodForCurrentCycle = () => method;
        if (closeIn) npc.setAttribute("combat:close-in-distance", 1);
      },
      onTick(tick, npc, player) { if (tick === 0) player.setLocation(new Location(3220, 3219, 0)); },
    });
    assert.equal(seen.diedOn, 0);
    assert.equal(seen.x, closeIn ? 3217 : 3216, "only an NPC that keeps closing while attacking takes a step on T");
    assert.equal(seen.animatedOn, closeIn ? 3 : 2);
  }
});

test("the actual Theatre room death hook opts out only its small/big wave nylocas", () => {
  const api = PluginManager.createApi("DeathTimingTheatre");
  const before = PluginManager.npcBeforeDeathHooks.length;
  require("../plugins/minigames/tob/Raid.TheatreOfBlood")(api);
  const { NylocasRoom } = require("../plugins/minigames/tob/Nylocas.TheatreOfBlood");
  const room = new NylocasRoom({ mode: "normal", size: 1 }, { key: "NYLOCAS" });
  room.onBuild();
  try {
    for (const [npcId, size] of [[8342, "small"], [8345, "big"], [8351, "big"]]) {
      const seen = shootMan({ steps: 10, npcId, configure(npc) {
        npc.setFlag("movement:ignore-clipping");
        npc.__tobRoom = room;
        npc.__nylo = { size, style: "ranged", immune: new Set() };
      } });
      assert.equal(seen.animatedOn, 1, `${npcId}: room-owned death starts without the movement wait`);
      assert.equal(seen.removedOn, 1 + NpcDefinition.forId(npcId).getDeathTicks());
    }
    // Vasilias/Prinkipas are bosses, and Verzik's 8381 is a different owner/tag from 8351.
    for (const [npcId, tag] of [[8355, "__boss"], [10804, "__boss"], [8381, "__verzikNylo"]]) {
      const seen = shootMan({ steps: 10, npcId, configure(npc) {
        npc.setFlag("movement:ignore-clipping");
        // These owner-spawned definitions get their hitpoints from their room, not the generic NPC constructor.
        npc.setMaxHitpoints(100); npc.setHitpoints(100);
        npc.__tobRoom = tag === "__boss" ? room : {};
        npc[tag] = { form: "ranged" };
      } });
      assert.equal(seen.removedOn, 3 + NpcDefinition.forId(npcId).getDeathTicks(),
        `${npcId}: no unsupported blanket Nylocas timing exception (bosses may have no generic death animation)`);
    }
  } finally { PluginManager.npcBeforeDeathHooks.splice(before); }
});

test("the Mysterious Figure's actual quest hook preserves its immediate death sequence while moving", () => {
  const api = PluginManager.createApi("DeathTimingFinale");
  const before = PluginManager.npcBeforeDeathHooks.length;
  require("../plugins/quests/dt2/Finale.DesertTreasureII")(new Proxy(api, {
    get(target, key) { return key === "registerArea" || key === "persistAttribute" ? () => {} : target[key]; },
  }), { I: api.core.ItemIdentifiers, N: api.core.NpcIdentifiers, S: {}, attrs: {} });
  try {
    const seen = shootMan({ steps: 10, npcId: 12301, configure(npc) { npc.__dt2FinalFigure = true; } });
    assert.equal(seen.animatedOn, 0, "the owner plays its death on the killing tick");
    assert.equal(seen.removedOn, 1 + NpcDefinition.forId(12301).getDeathTicks(), "engine keeps the pre-existing owner timeline");
    const ordinary = shootMan({ steps: 10, npcId: 12301 });
    assert.equal(ordinary.animatedOn, 3, "an unrelated same-ID NPC is not opted out");
  } finally { PluginManager.npcBeforeDeathHooks.splice(before); }
});

test("Damien's actual owned-scene hook animates before his scripted two-tick removal", () => {
  const api = PluginManager.createApi("DeathTimingDamien");
  const before = PluginManager.npcBeforeDeathHooks.length;
  let cut = null;
  const cutscenes = { get: () => cut, Scenes: { later(player, ticks, action) {
    TaskManager.submit(new (class extends api.core.Task {
      constructor() { super(ticks, player, false); }
      execute() { this.stop(); action(); }
    })());
  } } };
  require("../plugins/quests/quests/Manor.SinsOfTheFather")(api, {
    cutscenes, stageOf: () => 99, advance() {}, play() {}, fires: { stop() {} }, scent() {},
  });
  try {
    const seen = shootMan({ steps: 10, npcId: 9564, configure(npc, player) {
      npc.setOwner(player);
      cut = { data: { damien: npc }, removeActor(actor) { World.getRemoveNPCQueue().push(actor); } };
    } });
    assert.equal(seen.animatedOn, 1, "animation happens before the scene removes him");
    assert.equal(seen.removedOn, 2, "the actual scene callback keeps its two-tick contract");
    cut = null;
    assert.equal(shootMan({ steps: 10, npcId: 9564 }).animatedOn, 3, "an unowned Damien keeps ordinary timing");
  } finally { PluginManager.npcBeforeDeathHooks.splice(before); }
});

test("World.process clears the fatal in-range chase step before the NPC's movement turn", t => {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("deathworld");
  p.setLongUsername(PluginManager.getCoreApi().Misc.stringToLongBigInt("deathworld"));
  p.setAttribute("bot-skip-persistence", true);
  p.setAutoRetaliate(false);
  p.getSession().setPlayer(p);
  assert.equal(World.getPlayers().add(p), true);
  p.moveTo(new Location(3222, 3219, 0));
  p.setNeedsPlacement(false);
  const npc = new NPC(MAN, new Location(3214, 3219, 0));
  assert.equal(World.getNpcs().add(npc), true);
  npc.setNeedsPlacement(false);
  npc.setFlag("movement:ignore-clipping");
  const ranged = new (class extends CombatMethod {
    type() { return CombatType.RANGED; }
    attackDistance() { return 4; }
    hits() { return []; }
  })();
  npc.getCombat().resolveMethodForCurrentCycle = () => ranged;
  npc.getCombat().attack(p);
  const animations = [];
  const animate = npc.performAnimation.bind(npc);
  npc.performAnimation = animation => { animations.push(World.getProcessCycle()); return animate(animation); };
  t.after(() => {
    TaskManager.cancelTasks(npc); TaskManager.cancelTasks(p); TaskManager.cancelTasks(p.getIndex());
    if (npc.isRegistered()) World.getNpcs().remove(npc);
    if (p.isRegistered()) World.getPlayers().remove(p);
  });
  const start = World.getProcessCycle();
  CombatFactory.addPendingHit(new PendingHit(p, npc, ranged, { delay: 1, damage: npc.getHitpoints(), rollAccuracy: false }));
  for (let i = 0; i < 3; i++) {
    if (i === 2) p.setLocation(new Location(3220, 3219, 0));
    World.process();
  }
  assert.equal(npc.getHitpoints(), 0, "the actual hit queue kills him on the third world turn");
  assert.equal(npc.getLocation().getX(), 3216, "the old chase checkpoint did not move the dying NPC");
  World.process();
  assert.equal(animations.length, 0);
  World.process();
  assert.equal(animations.at(-1) - start, 5, "T+2 death animation after the last step on T-1");
});

// Rev 243 ad3d17b3bc2a41959eb0c3ca0f646ab4: animation to key drop and removal, not killing hit to removal.
for (const [npcId, key, animation, drop] of [
  [3969, "red", 19128, 19134],
  [3975, "orange", 19169, 19173],
  [3972, "yellow", 19233, 19238],
  [3982, "green", 19416, 19422],
]) {
  test(`Melzar's Maze: the ${key} key carrier emits its death event and disappears ${drop - animation} ticks after animating`, (t) => {
    const drops = [];
    let carrier, currentTick;
    t.mock.method(PluginManager, "emitNpcDeath", event => {
      if (event.npc === carrier) drops.push(currentTick);
    });
    const seen = shootMan({
      npcId,
      configure(npc) { carrier = npc; },
      onTick(tick) { currentTick = tick; },
    });
    assert.equal(seen.diedOn, 0);
    assert.equal(seen.animatedOn, 1);
    assert.equal(seen.removedOn - seen.animatedOn, drop - animation);
    assert.deepEqual(drops, [seen.removedOn]);
  });
}
