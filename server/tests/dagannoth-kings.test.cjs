// Run after `yarn build`: node --test tests/dagannoth-kings.test.cjs
// Dagannoth Kings: the ids against the cache's gamevals, the two lairs and the
// ladder, the three fights' styles, projectiles and speeds, the spinolyp magic
// and dive, and the ::teleports entry, each against the captures and Wiki facts
// in docs/dagannoth-kings.md.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Gamevals, GamevalKind } = require("../dist/game/cache/Gamevals");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { Location } = require("../dist/game/model/Location");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { TaskManager } = require("../dist/game/task/TaskManager");
const DagannothKings = require("../plugins/bosses/DagannothKings.plugin");
const Common = require("../plugins/bosses/dagannothkings/Common.DagannothKings");
const FightPrime = require("../plugins/bosses/dagannothkings/Fight.Prime.DagannothKings");
const FightSupreme = require("../plugins/bosses/dagannothkings/Fight.Supreme.DagannothKings");
const FightRex = require("../plugins/bosses/dagannothkings/Fight.Rex.DagannothKings");
const FightSpinolyp = require("../plugins/bosses/dagannothkings/Fight.Spinolyp.DagannothKings");
const Dive = require("../plugins/bosses/dagannothkings/Dive.Spinolyp.DagannothKings");
const Area = require("../plugins/bosses/dagannothkings/Area.DagannothKings");
const Entrance = require("../plugins/bosses/dagannothkings/Entrance.DagannothKings");
const Hud = require("../plugins/bosses/dagannothkings/Hud.DagannothKings");
const Teleports = require("../plugins/interface/TeleportInterface.entry");

const core = PluginManager.getCoreApi();
const areas = [];
const combatProviders = [];
const hitRollHandlers = [];
const canAttackHandlers = [];
const hitResolvedHandlers = [];
const deathHandlers = [];
const objectClicks = {};
const customEvents = [];
const customEventHandlers = {};
let slayerTask = null;
let slayerWaived = false;
let holdEchoEntry = false;
const api = new Proxy(
  {
    core,
    persistAttribute: () => {},
    registerArea: (area) => areas.push(area),
    registerNpcCombatMethodProvider: (ids, method, options) => combatProviders.push({ ids, method, options }),
    onCombatHitRoll: (handler) => hitRollHandlers.push(handler),
    onCanAttack: (handler) => canAttackHandlers.push(handler),
    onCombatHitResolved: (handler) => hitResolvedHandlers.push(handler),
    onNpcDeath: (handler) => deathHandlers.push(handler),
    onObjectClick: (ids, clickType, handler) => {
      for (const id of Array.isArray(ids) ? ids : [ids]) objectClicks[`${id}:${clickType}`] = handler;
    },
    onCustomEvent: (name, handler) => { (customEventHandlers[name] ??= []).push(handler); },
    emitCustomEvent: (name, payload) => {
      customEvents.push({ name, payload });
      if (name === "slayer:current-task") payload.task = slayerTask;
      if (name === "slayer:task-waived") payload.waived = slayerWaived;
      if (name === "echo-boss:entry" && holdEchoEntry) payload.handled = true;
    },
  },
  { get: (target, key) => target[key] ?? (() => {}) }
);

let gamevals = null;
const runTicks = (n = 1) => { for (let i = 0; i < n; i++) TaskManager.process(); };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  new NpcDefinitionLoader().load();
  gamevals = new Gamevals();
  DagannothKings.register(api);
});

function fakeNpc(id, x = 2906, y = 4448) {
  return {
    getId: () => id,
    getLocation: () => new Location(x, y, 0),
    getSize: () => 3,
    getHitpoints: () => 255,
    getDefinition: () => ({ getHitpoints: () => 255 }),
    isRegistered: () => true,
    isNpc: () => true,
    getPlayersWithinDistance: () => [],
    getPrivateArea: () => null,
  };
}

// ------------------------------------------------------------------ the cache

test("the ids are the cache's dagannoth gamevals", () => {
  const npc = gamevals.namesOf(GamevalKind.NPC);
  assert.equal(npc.get(Common.SUPREME_ID), "dagcave_ranged_boss");
  assert.equal(npc.get(Common.PRIME_ID), "dagcave_magic_boss");
  assert.equal(npc.get(Common.REX_ID), "dagcave_melee_boss");
  const seq = gamevals.namesOf(GamevalKind.SEQ);
  assert.equal(seq.get(Common.ANIM.defend), "dagannoth_meganoth_defend");
  assert.equal(seq.get(Common.ANIM.rexMelee), "dagannoth_meganoth_attack_melee");
  assert.equal(seq.get(Common.ANIM.primeMagic), "dagannoth_meganoth_attack_mage");
  assert.equal(seq.get(Common.ANIM.supremeRange), "dagannoth_meganoth_attack_range");
  assert.equal(seq.get(Common.ANIM.death), "dagannoth_meganoth_death");
  assert.equal(seq.get(Common.ANIM.spinolypAttack), "dagannoth_water_creature_attack");
  assert.equal(seq.get(Common.ANIM.spinolypDefend), "dagannoth_water_creature_defend");
  assert.equal(seq.get(Common.ANIM.spinolypDeath), "dagannoth_water_creature_death");
  assert.equal(seq.get(Common.ANIM.spinolypEmerge), "dagannoth_water_creature_spring_up");
  const spotanim = gamevals.namesOf(GamevalKind.SPOTANIM);
  assert.equal(spotanim.get(Common.PROJECTILE.prime), "waterwave_travel");
  assert.equal(spotanim.get(Common.PROJECTILE.supreme), "dagannoth_spine_spotanim_travel");
  for (const name of [Common.SPINOLYP.ranged.projectile, Common.SPINOLYP.magic.projectile,
    Common.SPINOLYP.magic.hit.spotanim, Common.SPINOLYP.magic.miss.spotanim]) {
    assert.equal(spotanim.get(Common.cacheId("spotanim", name)), name);
  }
  assert.equal(spotanim.get(Common.PROJECTILE.primeImpact), "dagannoth_whirlpool");
  const loc = gamevals.namesOf(GamevalKind.LOC);
  assert.equal(loc.get(Common.LADDER_ID), "dagexp_bossroomladder_down");
  assert.equal(loc.get(Common.EXIT_LADDER_ID), "dagexp_bossroomladder_up");
  assert.equal(core.NpcIdentifiers.DAGANNOTH_SUPREME, Common.SUPREME_ID);
  assert.equal(core.NpcIdentifiers.DAGANNOTH_PRIME, Common.PRIME_ID);
  assert.equal(core.NpcIdentifiers.DAGANNOTH_REX, Common.REX_ID);
  assert.equal(DagannothKings.members, true);
});

test("their stats and combat definitions match the captures", () => {
  assert.equal(CacheDefinitions.getNpc(Common.SUPREME_ID).hitpoints, 255);
  assert.equal(CacheDefinitions.getNpc(Common.SUPREME_ID).size, 3);
  const defs = require("../data/definitions/npc-combat-defs.json").npcs;
  assert.deepEqual(defs[String(Common.PRIME_ID)].anims, { attack: 2854, block: 2852, death: 2856 });
  assert.deepEqual(defs[String(Common.SUPREME_ID)].anims, { attack: 2855, block: 2852, death: 2856 });
  assert.deepEqual(defs[String(Common.REX_ID)].anims, { attack: 2853, block: 2852, death: 2856 });
  // Wiki: 150-tick (90s) respawn. rsprox captures (rec 89 tick 5348): loot and removal 2 ticks after the death animation.
  for (const id of Common.KING_IDS) {
    assert.equal(defs[String(id)].respawn, 150);
    assert.equal(defs[String(id)].deathTicks, 2);
  }
  assert.equal(defs[String(Common.PRIME_ID)].projectile, 162);
  assert.equal(defs[String(Common.SUPREME_ID)].projectile, 475);
  // Wiki: spinolyps respawn in 10 ticks (6s).
  for (const id of Common.SPINOLYP_IDS) {
    assert.equal(defs[String(id)].respawn, 10);
  }
  // Max hits come from the engine (monsters-complete), matching the data record.
  const NpcDefinition = require("../dist/game/definition/NpcDefinition").NpcDefinition;
  assert.equal(NpcDefinition.forId(Common.SUPREME_ID).getMaxHit(), 30);
  assert.equal(NpcDefinition.forId(Common.PRIME_ID).getMaxHit(), 50);
  assert.equal(NpcDefinition.forId(Common.REX_ID).getMaxHit(), 26);
  assert.deepEqual(Common.DATA.combat.maxHit, { supreme: 30, prime: 50, rex: 26, spinolyp: 10 });
});

test("both lairs, the landing tiles and the teleport agree with the logs", () => {
  assert.deepEqual([...Common.DATA.lairs.public.spawnTile], [2900, 4449, 0]);
  assert.deepEqual([...Common.DATA.lairs.task.spawnTile], [2900, 4385, 0]);
  assert.ok(Common.inPublicLair(new Location(2900, 4449, 0)));
  assert.ok(!Common.inPublicLair(new Location(2900, 4385, 0)));
  assert.ok(Common.inTaskLair(new Location(2900, 4385, 0)));
  assert.ok(!Common.inTaskLair(new Location(2900, 4449, 0)));
  const free = ([x, y, z]) => !RegionManager.blocked(new Location(x, y, z), null);
  assert.ok(free(Common.TELEPORT_TILE), "teleport landing blocked");
  assert.ok(free(Common.PUBLIC_SPAWN), "public spawn blocked");
  assert.ok(free(Common.TASK_SPAWN), "task spawn blocked");
  assert.ok(free(Common.OUTSIDE_TILE), "ladder tile blocked");
  assert.deepEqual(Common.OUTSIDE_TILE, [1910, 4367, 0]);
  const exitTile = [1912, 4367, 0];
  assert.ok(free(exitTile), "recorded Climb-up landing blocked");
  assert.deepEqual(Common.EXIT_TILE, exitTile);
  const entry = Teleports._test.Destinations.byKey("dagannoth-kings");
  assert.ok(entry?.tabs.includes(Teleports._test.TAB.BOSSES), "missing ::teleports entry");
  assert.deepEqual(entry.tile, [1908, 4367, 0]);
});

// ------------------------------------------------------------------ the fights

test("each king fights its own style at its own range and speed", () => {
  assert.equal(combatProviders.length, 4);
  const byId = new Map();
  for (const { ids, method } of combatProviders) for (const id of ids) byId.set(id, method);
  const prime = new (byId.get(Common.PRIME_ID))();
  assert.equal(prime.type(), core.CombatType.MAGIC);
  assert.equal(prime.attackDistance(), Common.PRIME_DISTANCE);
  assert.equal(prime.attackSpeed(), 4);
  const supreme = new (byId.get(Common.SUPREME_ID))();
  assert.equal(supreme.type(), core.CombatType.RANGED);
  assert.equal(supreme.attackDistance(), Common.SUPREME_DISTANCE);
  assert.equal(supreme.attackSpeed(), 4);
  const rex = new (byId.get(Common.REX_ID))();
  assert.equal(rex.type(), core.CombatType.MELEE);
  assert.equal(rex.attackDistance(), 1);
  assert.equal(rex.attackSpeed(), 4);
  // Captured spinolyp shots land from up to 15 tiles away (rsprox 1856/1863/3433).
  const spinolyp = new (byId.get(Common.SPINOLYP_IDS[0]))();
  assert.equal(spinolyp.attackDistance(), 15);
  assert.equal(spinolyp.attackSpeed(), 4);
  assert.ok(Common.SPINOLYP_IDS.every((id) => byId.has(id)), "every spinolyp form needs the method");
  // Spinolyps share a room and attack on the same tick, so each needs its own method
  // instance (this.style lives on it between start and the landing hit).
  const spinolypRegistration = combatProviders.find(({ ids }) => ids.includes(Common.SPINOLYP_IDS[0]));
  assert.deepEqual(spinolypRegistration.options, { singleton: false });
  for (const { ids, options } of combatProviders) {
    if (ids.some((id) => Common.KING_IDS.includes(id))) assert.equal(options, undefined);
  }
});

test("Prime splashes his 3x3 around the target", () => {
  const at = (x, y) => new Location(x, y, 0);
  const seen = new Map();
  const fetched = [];
  const npc = {
    ...fakeNpc(Common.PRIME_ID, 2911, 4451),
    getPlayersWithinDistance: (radius) => {
      fetched.push(radius);
      return [...seen.values()];
    },
    getPrivateArea: () => null,
  };
  const target = { getLocation: () => at(2900, 4449), getHitpoints: () => 99, getPrivateArea: () => null };
  const nextTo = { getLocation: () => at(2901, 4449), getHitpoints: () => 99, getPrivateArea: () => null };
  const far = { getLocation: () => at(2905, 4449), getHitpoints: () => 99, getPrivateArea: () => null };
  for (const [name, player] of [["target", target], ["nextTo", nextTo], ["far", far]]) seen.set(name, player);
  // Fetching covers the target's splash zone, not just the king's own tile: the
  // target can stand a full attack range away (bug: fetching only radius 1 here
  // used to miss everyone except players hugging the boss).
  const victims = Common.playersAround(npc, target.getLocation(), Common.PRIME_SPLASH_RADIUS, Common.PRIME_DISTANCE + Common.PRIME_SPLASH_RADIUS);
  assert.deepEqual(fetched, [Common.PRIME_DISTANCE + Common.PRIME_SPLASH_RADIUS]);
  assert.ok(victims.includes(target));
  assert.ok(victims.includes(nextTo));
  assert.ok(!victims.includes(far));
});

test("Prime's and Supreme's hits land with their projectiles (#1862)", (t) => {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const sent = [];
  t.mock.method(core.Projectile.prototype, "sendProjectile", function () { sent.push(this); });
  t.mock.method(Hud, "engaged", () => {});
  const byId = new Map();
  for (const { ids, method } of combatProviders) for (const id of ids) byId.set(id, method);
  for (const id of [Common.PRIME_ID, Common.SUPREME_ID]) {
    const npc = core.NPC.create(id, new Location(2911, 4451, 0));
    npc.getPlayersWithinDistance = () => [];
    for (const tiles of [1, 9]) {
      const at = core.Projectile.centreOf(npc);
      const player = new Player(null, new Location(at.getX() - tiles, at.getY(), 0));
      player.getPacketSender = () => new Proxy({}, { get: () => () => {} });
      const method = new (byId.get(id))();
      method.start(npc, player);
      const shot = sent.at(-1);
      // The legacy shape (0/20, 43/31) is sent as 51 -> 46 + 10 a tile.
      assert.deepEqual([shot.delay, shot.speed, shot.startHeight, shot.endHeight], [0, 20, 43, 31]);
      const end = 46 + 10 * shot.start.getDistance(shot.end);
      assert.equal(method.hits(npc, player)[0].getDelay(), Math.ceil(end / 30), `${id} at ${tiles} tiles`);
    }
  }
});

const spinolypClass = () => combatProviders.find(({ ids }) => ids.includes(Common.SPINOLYP_IDS[0])).method;

/** One spinolyp attack on a real player `tiles` east of it: what it sent and the hit it queued. */
function spinolypShot(t, id, tiles, { accurate = true, pick = 0 } = {}) {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
  const shots = [];
  const sounds = [];
  const mocks = [
    t.mock.method(core.Projectile.prototype, "sendProjectile", function () { shots.push(this); }),
    t.mock.method(core.Sounds, "playAreaSound", (sound) => sounds.push([sound.soundId, sound.x, sound.delay, sound.radius])),
    t.mock.method(core.Misc, "randomInclusive", () => pick),
    t.mock.method(PendingHit.prototype, "isAccurate", () => accurate),
  ];
  try {
    const npc = core.NPC.create(id, new Location(2900, 4440, 0));
    const player = new Player(null, new Location(2900 + tiles, 4440, 0));
    player.getPacketSender = () => new Proxy({}, { get: () => () => {} });
    const method = new (spinolypClass())();
    method.start(npc, player);
    const [hit] = method.hits(npc, player);
    return { npc, player, method, hit, shot: shots[0], sounds, style: method.type() };
  } finally {
    for (const mock of mocks) mock.mock.restore();
  }
}

test("each spinolyp form attacks in its own style (rsprox: 5947 spines, 5961 Water Strike, 5963 both)", (t) => {
  const { RANGED, MAGIC } = core.CombatType;
  const styles = (id) => [0, 1].map((pick) => spinolypShot(t, id, 5, { pick }).style);
  assert.deepEqual(styles(5947), [RANGED, RANGED]);
  assert.deepEqual(styles(5961), [MAGIC, MAGIC]);
  assert.deepEqual(styles(5963), [RANGED, MAGIC]);
});

test("a spinolyp's spines and Water Strike fly and land as recorded", (t) => {
  const timing = (shot) => [shot.projectileId, shot.delay, shot.speed, shot.angle, shot.progress, shot.startHeight, shot.endHeight];
  // [tiles, end cycle, ticks to the hitsplat], as in the captures' distance table.
  for (const [tiles, end, ticks] of [[1, 51, 1], [2, 56, 1], [3, 61, 2], [8, 86, 2], [9, 91, 3], [10, 96, 3]]) {
    const spines = spinolypShot(t, 5947, tiles);
    assert.deepEqual(timing(spines.shot), [294, 10, end, 25, 50, 27.5, 27.5]);
    assert.equal(spines.hit.getDelay(), ticks, `spines at ${tiles}`);
    assert.deepEqual(spines.sounds, [[1623, 2900, 0, 10]], "the launch sound, at the spinolyp");
    assert.equal(spines.player.getGraphic() ?? null, null, "spines have no impact graphic");
    const water = spinolypShot(t, 5961, tiles);
    assert.deepEqual(timing(water.shot), [94, 51, end, 16, 64, 43, 31]);
    assert.equal(water.hit.getDelay(), ticks, `Water Strike at ${tiles}`);
    assert.deepEqual(water.sounds, [[212, 2900 + tiles, end, 10]], "only the impact, at the player");
    const graphic = water.player.getGraphic();
    assert.deepEqual([graphic.getId(), graphic.getDelay(), graphic.getHeight()], [95, end, 124]);
    for (const { player, hit } of [spines, water]) {
      assert.deepEqual([player.getAnimation().getId(), player.getAnimation().getDelay()], [player.getBlockAnim(), end]);
      assert.equal(hit.getQueuedImpact().block, true, "not played again at the landing");
      assert.equal(hit.getHits().length, 1);
    }
  }
});

test("a spinolyp's Water Strike that splashes shows no hitsplat; spines that miss show their 0", (t) => {
  const splash = spinolypShot(t, 5961, 6, { accurate: false });
  const graphic = splash.player.getGraphic();
  assert.deepEqual([graphic.getId(), graphic.getDelay(), graphic.getHeight()], [85, 76, 124]);
  assert.deepEqual(splash.sounds, [[227, 2906, 76, 10]]);
  assert.deepEqual(splash.hit.getHits(), []);
  assert.equal(splash.hit.silentImpact, true);
  const missed = spinolypShot(t, 5947, 6, { accurate: false });
  assert.equal(missed.hit.getHits().length, 1);
  assert.notEqual(missed.hit.silentImpact, true);
});

test("only a spinolyp's spines poison, by the shot that lands", (t) => {
  t.mock.method(Dive, "afterOwnAttack", () => {});
  const [poison] = customEventHandlers["combat:npc-poison"];
  const handled = ({ npc, player, method, hit }) => {
    method.handleAfterHitEffects(hit);
    const event = { attacker: npc, target: player, handled: false };
    poison(event);
    return event.handled;
  };
  assert.equal(handled(spinolypShot(t, 5947, 5)), false);
  assert.equal(handled(spinolypShot(t, 5961, 5)), true);
  // A 5963 that has cast spines since still lands its Water Strike as magic.
  const mixed = spinolypShot(t, 5963, 5, { pick: 1 });
  mixed.method.style = core.CombatType.RANGED;
  assert.equal(handled(mixed), true);
  const king = { attacker: fakeNpc(Common.PRIME_ID), handled: false };
  poison(king);
  assert.equal(king.handled, false);
});

test("Rex only reaches edge-adjacent tiles", () => {
  const base = new Location(2913, 4445, 0);
  assert.equal(Common.edgeDistance(base, 3, new Location(2912, 4445, 0)), 1);
  assert.equal(Common.edgeDistance(base, 3, new Location(2916, 4444, 0)), 1);
  assert.ok(Common.edgeDistance(base, 3, new Location(2910, 4445, 0)) > 1);
});

test("aggression follows the Wiki ranges from the south-west tile", () => {
  assert.equal(areas.length, 1);
  assert.equal(areas[0].isMulti(), true);
  const area = areas[0];
  const playerAt = (x, y) => ({ getLocation: () => new Location(x, y, 0) });
  const kingAt = (id, x, y) => ({ getId: () => id, getLocation: () => new Location(x, y, 0) });
  // Rex: 5 tiles.
  assert.equal(area.npcAggression(playerAt(2908, 4445), kingAt(Common.REX_ID, 2913, 4445)), true);
  assert.equal(area.npcAggression(playerAt(2907, 4445), kingAt(Common.REX_ID, 2913, 4445)), false);
  // Prime/Supreme: 7 tiles.
  assert.equal(area.npcAggression(playerAt(2904, 4445), kingAt(Common.PRIME_ID, 2911, 4451)), true);
  assert.equal(area.npcAggression(playerAt(2903, 4445), kingAt(Common.PRIME_ID, 2911, 4451)), false);
  assert.equal(area.npcAggression(playerAt(2899, 4448), kingAt(Common.SUPREME_ID, 2906, 4448)), true);
  assert.equal(area.npcAggression(playerAt(2898, 4448), kingAt(Common.SUPREME_ID, 2906, 4448)), false);
  // Non-kings are left to the engine.
  assert.equal(area.npcAggression(playerAt(2899, 4448), { getId: () => 5947, getLocation: () => new Location(2906, 4448, 0) }), null);
  assert.equal(area.npcAggressionTolerance(playerAt(2899, 4448), kingAt(Common.REX_ID, 2913, 4445)), true);
  assert.equal(area.npcAggressionTolerance(playerAt(2899, 4448), { getId: () => 5947 }), null);
});

test("spinolyp magic rolls ranged defence and drains prayer", () => {
  const method = new ((() => {
    for (const { ids, method } of combatProviders) if (ids.includes(Common.SPINOLYP_IDS[0])) return method;
    throw new Error("spinolyp method missing");
  })())();
  assert.equal(method.accuracyDefenceType(core.CombatType.MAGIC), core.CombatType.RANGED);
  const drained = [];
  const player = {
    isPlayer: () => true,
    getHitpoints: () => 99,
    getEquipment: () => ({ getItems: () => [] }),
    getSkillManager: () => ({ decreaseCurrentLevel: (skill, amount) => drained.push(amount) }),
  };
  method.handleAfterHitEffects({ getCombatType: () => core.CombatType.MAGIC, getTarget: () => player, isAccurate: () => true, getTotalDamage: () => 6 });
  assert.deepEqual(drained, [1]);
  // Ranged hits never drain.
  drained.length = 0;
  method.handleAfterHitEffects({ getCombatType: () => core.CombatType.RANGED, getTarget: () => player, isAccurate: () => true, getTotalDamage: () => 6 });
  assert.deepEqual(drained, []);
  // Misses never drain either.
  method.handleAfterHitEffects({ getCombatType: () => core.CombatType.MAGIC, getTarget: () => player, isAccurate: () => false, getTotalDamage: () => 0 });
  assert.deepEqual(drained, []);
});

test("spinolyps dive and re-emerge, and water cannot be attacked", () => {
  assert.deepEqual([...Common.DIVE_PAIRS], Common.SPINOLYP_IDS.map((id, index) => [id, Common.WATER_IDS[index]]));
  // Under for 35/45/50 ticks by surfaced form (rsprox 1856/1863/3433 paired dives).
  assert.equal(Dive.submergedTicksFor(5947), 35);
  assert.equal(Dive.submergedTicksFor(5961), 45);
  assert.equal(Dive.submergedTicksFor(5963), 50);
  assert.equal(Dive.submergedTicksFor(5948), 45, "a water form reads its paired surfaced form's wait");
  const moved = [];
  const anims = [];
  const transformed = [];
  const npc = {
    ...fakeNpc(5947, 2904, 4439),
    getHitpoints: () => 100,
    getMovementQueue: () => ({ reset: () => {} }),
    getCombat: () => ({ reset: () => {} }),
    performAnimation: (anim) => anims.push(anim),
    moveTo: (tile) => moved.push(tile),
    setNpcTransformationId: (id) => transformed.push(id),
  };
  Dive.dive(npc);
  runTicks(2);
  assert.deepEqual(transformed, [Common.WATER_IDS[0]]);
  runTicks(20);
  assert.deepEqual(transformed, [Common.WATER_IDS[0]], "still under at 22 ticks");
  runTicks(20);
  assert.deepEqual(transformed, [Common.WATER_IDS[0], 5947], "emerged by 42 ticks (35 under)");
  assert.equal(moved.length, 0, "no emerge hop: the captures show a bare transformation in place");
  assert.equal(anims.length, 0, "no dive or emerge sequence in the captures");
  // Submerged water refuses attacks with the live line.
  const said = [];
  const denyEvent = {
    attacker: { isPlayer: () => true, sendMessage: (line) => said.push(line) },
    target: { isNpc: () => true, getId: () => Common.WATER_IDS[0] },
    allow: null,
  };
  for (const handler of canAttackHandlers) handler(denyEvent);
  assert.equal(denyEvent.allow, false);
  assert.equal(denyEvent.message, "You can't attack this npc.", "the core says it on the player's attack");
  assert.deepEqual(said, [], "not the check itself");
  // Surfaced spinolyps attack like anything else.
  const allowEvent = {
    attacker: { isPlayer: () => true, sendMessage: () => {} },
    target: { isNpc: () => true, getId: () => 5947 },
    allow: null,
  };
  for (const handler of canAttackHandlers) handler(allowEvent);
  assert.equal(allowEvent.allow, null);
});

test("a spinolyp spawned as water emerges on the same cycle", () => {
  let id = 5948; // 5961's water form: 45 ticks under.
  const transformed = [];
  const npc = {
    ...fakeNpc(5948, 2904, 4439),
    getId: () => id,
    getHitpoints: () => 30,
    setNpcTransformationId: (next) => { transformed.push(next); id = next; },
  };
  Dive.ensureCycling(npc);
  Dive.ensureCycling(npc); // the lair processes it every tick; scheduling is once.
  runTicks(44);
  assert.deepEqual(transformed, []);
  runTicks(3);
  assert.deepEqual(transformed, [5961]);
});

test("the ladder takes players down, gates the task lair, and peeks", () => {
  // The interaction carries the multiloc id 3831 (verified live: entry, gate and
  // Peek all fired on it). A name hook cannot work here - the server-side definition
  // has no name or options; those live on the resolved children, client-side only.
  assert.deepEqual(
    Object.keys(objectClicks).sort(),
    [`${Common.EXIT_LADDER_ID}:1`, `${Common.LADDER_ID}:1`, `${Common.LADDER_ID}:2`, `${Common.LADDER_ID}:3`, `${Common.LADDER_ID}:4`].sort()
  );
  const moved = [];
  const player = {
    getLocation: () => new Location(1910, 4367, 0),
    moveTo: (tile) => moved.push(tile),
    sendMessage: () => {},
  };
  const atLadder = { x: 1911, y: 4367 };
  assert.equal(Entrance.goPublic({ player, location: atLadder, objectId: Common.LADDER_ID }), true);
  assert.deepEqual([moved[0].getX(), moved[0].getY()], [2900, 4449]);
  assert.ok(!customEvents.some(({ name }) => name === "quest:is-complete"), "the public Waterbirth route does not require Fremennik Trials");
  // Slayer option without a task is refused; with one it lands in the task lair.
  const said = [];
  const taskPlayer = { ...player, sendMessage: (line) => said.push(line) };
  slayerTask = null;
  assert.equal(Entrance.goTask({ player: taskPlayer, location: atLadder, objectId: Common.LADDER_ID }), true);
  assert.equal(moved.length, 1);
  assert.ok(said.join(" ").toLowerCase().includes("slayer task"));
  slayerTask = { name: "dagannoth kings" };
  assert.equal(Entrance.goTask({ player: taskPlayer, location: atLadder, objectId: Common.LADDER_ID }), true);
  assert.deepEqual([moved[1].getX(), moved[1].getY()], [2900, 4385]);
  slayerTask = null;
  // The Slayer Master relic waives the task requirement.
  slayerWaived = true;
  assert.equal(Entrance.goTask({ player: taskPlayer, location: atLadder, objectId: Common.LADDER_ID }), true);
  assert.deepEqual([moved[2].getX(), moved[2].getY()], [2900, 4385], "a waived task lands in the task lair");
  slayerWaived = false;
  // Wrong ladder or far away: untouched.
  assert.equal(Entrance.goPublic({ player, location: { x: 3000, y: 3000 }, objectId: Common.LADDER_ID }), false);
  // Peek counts the public lair.
  const seen = [];
  assert.equal(Entrance.peek({ player: { sendMessage: (line) => seen.push(line) }, location: atLadder, objectId: Common.LADDER_ID }), true);
  assert.deepEqual(seen, ["You peek down the ladder and see no adventurers inside."]);
});

// RSProx 227/1856: the two Climb-up clicks land on the same tick (3814 and 3821).
for (const [lair, y] of [["public", 4449], ["Slayer", 4385]]) {
  test(`Climb-up from the ${lair} lair lands immediately and silently east of the ladder`, () => {
    const moves = [];
    const messages = [];
    const animations = [];
    const player = {
      getLocation: () => new Location(2900, y, 0),
      getPrivateArea: () => null,
      moveTo: (tile) => moves.push([tile.getX(), tile.getY(), tile.getZ()]),
      sendMessage: (message) => messages.push(message),
      performAnimation: (animation) => animations.push(animation),
    };
    const click = objectClicks[`${Common.EXIT_LADDER_ID}:1`];
    assert.equal(click({ player, location: { x: 2899, y, z: 0 }, objectId: Common.EXIT_LADDER_ID }), true);
    assert.deepEqual(messages, []);
    assert.deepEqual(animations, []);
    assert.deepEqual(moves, [[1912, 4367, 0]]);
  });
}

test("Climb-up in a private lair keeps the original outside tile", () => {
  // The Echo room uses the ordinary cache map at the public lair's coordinates.
  const privateArea = new core.PrivateArea();
  const location = { x: 2899, y: 4449, z: 0 };
  const ladder = MapObjects.get(Common.EXIT_LADDER_ID, new Location(location.x, location.y, location.z), privateArea);
  assert.ok(ladder, "the cache ladder must resolve in the private lair");
  const moves = [];
  const player = {
    getLocation: () => new Location(2900, 4449, 0),
    getPrivateArea: () => privateArea,
    moveTo: (tile) => moves.push([tile.getX(), tile.getY(), tile.getZ()]),
  };
  const objectId = ladder.getId();
  assert.equal(objectClicks[`${objectId}:1`]({ player, location, objectId }), true);
  assert.deepEqual(moves, [[1910, 4367, 0]]);
});

test("Standard and Slayer still land immediately when entering from the exit tile", () => {
  const moves = [];
  const messages = [];
  const animations = [];
  const player = {
    getLocation: () => new Location(1912, 4367, 0),
    moveTo: (tile) => moves.push([tile.getX(), tile.getY(), tile.getZ()]),
    sendMessage: (message) => messages.push(message),
    performAnimation: (animation) => animations.push(animation),
  };
  const event = { player, location: { x: 1911, y: 4367, z: 0 }, objectId: Common.LADDER_ID };
  assert.equal(objectClicks[`${Common.LADDER_ID}:1`](event), true);
  assert.deepEqual(moves, [[2900, 4449, 0]]);
  slayerTask = { name: "dagannoths" };
  try {
    assert.equal(objectClicks[`${Common.LADDER_ID}:2`](event), true);
    assert.deepEqual(moves, [[2900, 4449, 0], [2900, 4385, 0]]);
    assert.deepEqual(messages, []);
    assert.deepEqual(animations, []);
  } finally {
    slayerTask = null;
  }
});

test("normal kings show no boss HUD (rsprox.net 1856, 3433)", () => {
  const player = { isPlayer: () => true, getHitpoints: () => 99 };
  const npc = { ...fakeNpc(Common.PRIME_ID, 2911, 4451), getCurrentDefinition: () => ({ getHitpoints: () => 255 }) };
  customEvents.length = 0;
  Hud.engaged(npc, player);
  assert.ok(!customEvents.some((event) => event.name.startsWith("boss-hud:")));
});

test("the Echo kings' boss HUD follows each king, at its own maximum (rsprox.net 89)", () => {
  const player = { isPlayer: () => true, getHitpoints: () => 99 };
  const npc = { ...fakeNpc(Common.PRIME_ID, 2911, 4451), __echoKings: {}, getMaxHitpoints: () => 1800,
    getCurrentDefinition: () => ({ getHitpoints: () => 255 }) };
  Hud.engaged(npc, player);
  assert.ok(customEvents.some((event) => event.name === "boss-hud:show" && event.payload.npcId === Common.PRIME_ID && event.payload.maximum === 1800));
  Hud.died({ npc });
  assert.ok(customEvents.some((event) => event.name === "boss-hud:hide"));
  customEvents.length = 0;
  Hud.engaged(npc, player);
  Hud.hideForLeaver(player);
  assert.ok(customEvents.some((event) => event.name === "boss-hud:hide"));
  assert.ok(!customEvents.some((event) => event.name === "boss-hud:show" && event.payload.npcId === Common.SUPREME_ID));
});

test("a king death only hides HUDs in its own private instance", () => {
  const firstArea = {}, secondArea = {};
  const first = { isPlayer: () => true, getHitpoints: () => 99, getPrivateArea: () => firstArea };
  const second = { isPlayer: () => true, getHitpoints: () => 99, getPrivateArea: () => secondArea };
  const npc = { ...fakeNpc(Common.PRIME_ID, 2911, 4451), __echoKings: {}, getPrivateArea: () => firstArea, getCurrentDefinition: () => ({ getHitpoints: () => 1800 }) };
  Hud.engaged(npc, first);
  Hud.engaged({ ...npc, getPrivateArea: () => secondArea }, second);
  customEvents.length = 0;
  Hud.died({ npc });
  assert.deepEqual(customEvents.filter(event => event.name === "boss-hud:hide").map(event => event.payload.player), [first]);
  Hud.hideForLeaver(second);
});

test("the echo orb menu's later No on the Slayer entrance asks for the dagannoth task again", () => {
  const moved = [];
  const said = [];
  const player = { getLocation: () => new Location(1910, 4367, 0), moveTo: (tile) => moved.push(tile), sendMessage: (line) => said.push(line) };
  const atLadder = { x: 1911, y: 4367 };
  holdEchoEntry = true;
  try {
    slayerTask = { name: "dagannoth kings" };
    Entrance.goTask({ player, location: atLadder, objectId: Common.LADDER_ID });
    const entry = customEvents.filter(({ name }) => name === "echo-boss:entry").at(-1).payload;
    assert.equal(entry.boss, "dagannoth-kings");
    assert.equal(moved.length, 0);
    slayerTask = null; // the task ends while the menu waits
    entry.enter();
    assert.equal(moved.length, 0, "No: not let down");
    assert.ok(said.join(" ").toLowerCase().includes("slayer task"));
    slayerTask = { name: "dagannoth kings" };
    entry.enter();
    assert.deepEqual([moved[0].getX(), moved[0].getY()], [2900, 4385]);
  } finally {
    holdEchoEntry = false;
    slayerTask = null;
  }
});
