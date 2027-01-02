// Run after `yarn build`: node --test tests/dwarf-cannon.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, afterEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { World } = require("../dist/game/World");
const { HitQueue } = require("../dist/game/content/combat/hit/HitQueue");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");

const Cannon = require("../plugins/items/dwarfcannon/Common.DwarfCannon");
const Data = require("../plugins/items/dwarfcannon/Data.DwarfCannon");
const Setup = require("../plugins/items/dwarfcannon/Setup.DwarfCannon");
const Ammo = require("../plugins/items/dwarfcannon/Ammo.DwarfCannon");
const Firing = require("../plugins/items/dwarfcannon/Firing.DwarfCannon");
const Decay = require("../plugins/items/dwarfcannon/Decay.DwarfCannon");
const Nulodion = require("../plugins/items/dwarfcannon/Nulodion.DwarfCannon");
const Ornament = require("../plugins/items/dwarfcannon/Ornament.DwarfCannon");
const Restrictions = require("../plugins/items/dwarfcannon/Restrictions.DwarfCannon");
const SlayerEquipment = require("../plugins/skills/slayer/Equipment.Slayer");

/** A cache floor decoration (type 22) that blocks walking: the TzHaar sulphur vent. */
const SULPHUR_VENT = 11851;
let core;
let Items;
/** Open ground with a wall row five tiles south (the line-of-sight test uses it). */
let CENTRE;
const npcs = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  Items = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3260, 3260);
  core.RegionManager.loadMapFiles(3165, 3490);
  CENTRE = new core.Location(3260, 3260, 0);
  Cannon.init({ core, emitCustomEvent: () => {} });
  const api = PluginManager.createApi("DwarfCannonTest");
  api.onCombatHitResolved(Firing.payExperience);
  require("../plugins/combat/FlatArmour.plugin").register(PluginManager.createApi("CannonFlatArmour"));
  SlayerEquipment.init(api);
  api.onNpcHitModify(SlayerEquipment.npcHit);
});

afterEach(() => {
  for (const cannon of [...Cannon.cannons.values()]) Cannon.forget(cannon);
  for (const npc of npcs.splice(0)) World.getNpcs().remove(npc);
});

/** A real player whose packets are recorded per tick. */
function gunner({ at = CENTRE, parts = Cannon.KINDS.plain.parts, steel = 2641, granite = 0 } = {}) {
  const p = new Player(null);
  p.setUsername(`gunner${Math.random()}`);
  p.setLocation(at.clone());
  const ticks = [[]];
  const log = (entry) => ticks[ticks.length - 1].push(entry);
  const varbits = new Map();
  const varps = new Map();
  const sender = new Proxy({}, {
    get: (target, key) => {
      if (key === "sendVarbit") return (id, value) => (varbits.set(id, value), log(`varbit ${id}=${value}`), sender);
      if (key === "sendConfig") return (id, value) => (varps.set(id, value), log(`varp ${id}=${value}`), sender);
      if (key === "sendMessage") return (text) => (log(text), sender);
      if (key === "sendTypedMessage") return (type, text) => (log(type === core.ChatType.SPAM ? `spam ${text}` : text), sender);
      if (key === "sendEnterAmountPrompt") return (title) => (log(`prompt ${title}`), sender);
      if (key === "sendSound") return (id) => (log(`synth ${id}`), sender);
      if (key === "sendClientScript") return (id, ...args) => (log(`script ${id} ${args.join(" ")}`), sender);
      return () => sender;
    },
  });
  p.getPacketSender = () => sender;
  p.sendMessage = (text) => log(text);
  p.performAnimation = (animation) => log(`anim ${animation.getId()}`);
  p.isRegistered = () => true;
  for (const part of parts) p.getInventory().add(new core.Item(part, 1), false);
  if (steel) p.getInventory().add(new core.Item(Items.STEEL_CANNONBALL, steel), false);
  if (granite) p.getInventory().add(new core.Item(Items.GRANITE_CANNONBALL, granite), false);
  return Object.assign(p, { ticks, varbits, varps, log, nextTick: () => ticks.push([]) });
}

/** Runs world ticks after the current one: tasks, then hits landing (as World.process orders them). */
function runTicks(p, count) {
  for (let i = 0; i < count; i++) {
    p.nextTick();
    World.processCycle = (World.processCycle + 1) & 0x7fffffff;
    core.TaskManager.process();
    HitQueue.processAll(World.processCycle);
  }
  return p.ticks;
}

/** Records the cannon's loc animations and area sounds in the owner's log. */
function watch(p) {
  const animate = Cannon.animate;
  const areaSound = Cannon.areaSound;
  Cannon.animate = (cannon, id) => p.log(`loc anim ${id}`);
  Cannon.areaSound = (at, id) => p.log(`sound ${id}`);
  return () => {
    Cannon.animate = animate;
    Cannon.areaSound = areaSound;
  };
}

function locAt(location) {
  return (MapObjects.mapObjects.get(MapObjects.getHash(location.getX(), location.getY(), location.getZ())) ?? []).map((o) => o.getId());
}

function spawnNpc(id, x, y) {
  const npc = new core.NPC(id, new core.Location(x, y, 0));
  World.getNpcs().add(npc, true);
  npcs.push(npc);
  return npc;
}

/** A cannon fully set up at CENTRE for `p`, loaded as on the furnace tick + 1. */
function built(p) {
  Setup.setUp({ player: p, itemId: Items.CANNON_BASE });
  runTicks(p, 11);
  return Cannon.cannonOf(p);
}

test("setting up: the captured ticks, messages, sounds, locs and vars, then 30 balls", () => {
  const p = gunner();
  const stop = watch(p);
  try {
    Setup.setUp({ player: p, itemId: Items.CANNON_BASE });
    assert.deepEqual(p.ticks[0], ["varbit 12393=1"]);
    runTicks(p, 11);
    const at = (tick) => p.ticks[tick];
    const sw = CENTRE.transform(-1, -1);
    // Tick 2: the base, the player runs off to the tile south of the south-west corner.
    assert.ok(at(2).includes("varbit 12393=0") && at(2).includes("spam You place the cannon base on the ground."));
    assert.ok(at(2).includes("anim 827") && at(2).includes("sound 2876"));
    assert.ok(at(2).includes(`varp 4=${Cannon.packCoord(sw)}`) && at(2).includes("varp 2=1"));
    // The buff bar shows the cannon's ammo only while mcannon_world is the client's world (301) modulo 128.
    assert.ok(at(2).includes("varbit 1968=45"), "mcannon_world matches the client's world");
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [sw.getX(), sw.getY() - 1]);
    assert.ok(at(4).includes("spam You add the stand.") && at(4).includes("varp 2=2"), "the stand 2 ticks later");
    assert.ok(at(7).includes("spam You add the barrels."), "the barrels 3 ticks later");
    assert.ok(at(10).includes("spam You add the furnace.") && at(10).includes("varp 2=4"), "the furnace 3 ticks later");
    assert.ok(at(11).includes("You load the cannon with 30 cannonballs.") && at(11).includes("varp 3=30"), "loaded the tick after");
    // Each part starts the buff bar's decay timer from its tick, the value mcannon_setuptime takes.
    const furnace = Cannon.cannonOf(p).setupTime;
    assert.deepEqual(p.ticks.map((entries) => entries.filter((x) => x.startsWith("script 5931"))).flatMap((x, tick) => x.map((y) => [tick, y])),
      [[2, -8], [4, -6], [7, -3], [10, 0]].map(([tick, offset]) => [tick, `script 5931 341 ${furnace + offset}`]));
    assert.ok(locAt(sw).includes(core.ObjectIdentifiers.DWARF_MULTICANNON));
    assert.equal(p.getInventory().getAmount(Items.STEEL_CANNONBALL), 2611);
    for (const part of Cannon.KINDS.plain.parts) assert.equal(p.getInventory().contains(part), false);
  } finally {
    stop();
  }
});

test("setting up is refused: a second cannon, missing or mixed parts, no room, a restricted area", () => {
  const p = gunner();
  built(p);
  const again = gunner({ at: CENTRE.transform(6, 0) });
  again.setUsername(p.getUsername());
  Setup.setUp({ player: again, itemId: Items.CANNON_BASE });
  assert.ok(again.ticks[0].includes(Setup.MESSAGE.ONE_ONLY));
  const mixed = gunner({ at: CENTRE.transform(6, 0), parts: [Items.CANNON_BASE, Items.CANNON_STAND_OR_, Items.CANNON_BARRELS, Items.CANNON_FURNACE] });
  Setup.setUp({ player: mixed, itemId: Items.CANNON_BASE });
  assert.ok(mixed.ticks[0].includes(Setup.MESSAGE.PARTS));
  const cramped = gunner({ at: CENTRE.transform(-6, -6) });
  Setup.setUp({ player: cramped, itemId: Items.CANNON_BASE });
  assert.ok(cramped.ticks[0].includes(Setup.MESSAGE.SPACE), "next to the wall row");
  const exchange = gunner({ at: new core.Location(3165, 3490, 0) });
  Setup.setUp({ player: exchange, itemId: Items.CANNON_BASE });
  assert.ok(exchange.ticks[0].includes("The Grand Exchange staff prefer not to have heavy artillery operated around their premises."));
});

test("setting up is refused when a blocking floor decoration fills a footprint tile, as it blocks walking", () => {
  const vent = new core.GameObject(SULPHUR_VENT, CENTRE.transform(1, 1), 22, 0, null);
  assert.equal(core.RegionManager.getClipping(CENTRE.getX() + 1, CENTRE.getY() + 1, 0, null), 0, "open ground before");
  core.RegionManager.addObjectClipping(vent);
  try {
    assert.equal(core.RegionManager.getClipping(CENTRE.getX() + 1, CENTRE.getY() + 1, 0, null), 0x40000, "only the floor decoration");
    assert.equal(core.RegionManager.blocked(vent.getLocation(), null), true, "core movement can't step there");
    const p = gunner();
    Setup.setUp({ player: p, itemId: Items.CANNON_BASE });
    assert.deepEqual(p.ticks[0], [Setup.MESSAGE.SPACE]);
  } finally {
    core.RegionManager.removeObjectClipping(vent);
  }
  assert.equal(Setup.refusal(gunner(), "plain"), null, "the same spot is fine once the decoration is gone");
});

test("firing: the flag the next tick, then a turn a tick; a target is shot before the turn, the hit lands next tick", () => {
  const p = gunner();
  const cannon = built(p);
  const bat = spawnNpc(core.NpcIdentifiers.GIANT_BAT, 3260, 3262);
  const stop = watch(p);
  const { rollAccuracy } = core.AccuracyFormulasDpsCalc;
  const random = Math.random;
  core.AccuracyFormulasDpsCalc.rollAccuracy = (_attacker, _target, _style, defenceType, rangedDefenceType) => {
    assert.equal(defenceType, core.CombatType.RANGED);
    assert.equal(rangedDefenceType, "heavy", "cannonballs use heavy defence regardless of the held weapon");
    return true;
  };
  Math.random = () => 0.5;
  try {
    const start = p.ticks.length - 1;
    const hitpointsXp = p.getSkillManager().getExperience(core.Skill.HITPOINTS);
    Ammo.fire({ player: p, object: cannon.object });
    runTicks(p, 3);
    assert.ok(p.ticks[start + 1].includes(`varp 1=${Data.FIRING_FLAG}`), "the firing flag the next tick");
    // Facing north at the bat: fire (506), then turn to NE (515), in one tick.
    const shot = p.ticks[start + 2];
    assert.deepEqual(shot.filter((x) => x.startsWith("loc anim") || x.startsWith("sound")), ["loc anim 506", "sound 1667", "sound 2877", "loc anim 515"]);
    assert.ok(shot.includes("varp 3=29"));
    assert.equal(bat.getHitpoints(), 32 - 15, "15 damage, the tick after the shot");
    assert.equal(p.getSkillManager().getExperience(core.Skill.RANGED), 30, "2 Ranged XP per damage");
    assert.equal(p.getSkillManager().getExperience(core.Skill.HITPOINTS), hitpointsXp, "no Hitpoints XP");
    const turns = [];
    runTicks(p, 7).slice(start + 3, start + 10).forEach((t) => turns.push(...t.filter((x) => x.startsWith("loc anim"))));
    assert.deepEqual(turns, ["loc anim 516", "loc anim 517", "loc anim 518", "loc anim 519", "loc anim 520", "loc anim 521", "loc anim 514"], "E, SE, S, SW, W, NW, N");
    assert.ok(p.ticks[start + 10].includes("loc anim 506"), "round again, it fires north at the bat once more");
  } finally {
    core.AccuracyFormulasDpsCalc.rollAccuracy = rollAccuracy;
    Math.random = random;
    stop();
  }
});

// Wiki (Harpie Bug Swarm): a lit bug lantern must be worn to damage them, so the cannon's 0 hit pays no Ranged XP;
// the XP follows the damage that lands, not the roll.
test("a cannonball zeroed on landing (a harpie bug swarm, no lantern) pays no Ranged XP", () => {
  const p = gunner();
  const cannon = built(p);
  const swarm = spawnNpc(core.NpcIdentifiers.HARPIE_BUG_SWARM, 3260, 3262);
  const bat = spawnNpc(core.NpcIdentifiers.GIANT_BAT, 3262, 3262);
  const { rollAccuracy } = core.AccuracyFormulasDpsCalc;
  const random = Math.random;
  core.AccuracyFormulasDpsCalc.rollAccuracy = () => true;
  Math.random = () => 0.5;
  try {
    const hitpoints = swarm.getHitpoints();
    Firing.shoot(cannon, p, swarm);
    assert.equal(p.getSkillManager().getExperience(core.Skill.RANGED), 0, "nothing paid on the roll");
    runTicks(p, 2);
    assert.equal(swarm.getHitpoints(), hitpoints, "no damage without a lit bug lantern");
    assert.equal(p.getSkillManager().getExperience(core.Skill.RANGED), 0, "no XP for the zeroed hit");
    Firing.shoot(cannon, p, bat);
    runTicks(p, 2);
    assert.equal(p.getSkillManager().getExperience(core.Skill.RANGED), 15 * Data.RANGED_XP_PER_DAMAGE, "the bat's 15 still pays");
  } finally {
    core.AccuracyFormulasDpsCalc.rollAccuracy = rollAccuracy;
    Math.random = random;
  }
});

test("targeting: singles only what fights you; never through walls or at cannon-immune monsters", () => {
  const p = gunner();
  const cannon = built(p);
  const bat = spawnNpc(core.NpcIdentifiers.GIANT_BAT, 3260, 3262);
  assert.equal(Firing.targetFor(cannon, p), bat);
  const other = spawnNpc(core.NpcIdentifiers.GIANT_BAT, 3270, 3270);
  bat.getCombat().setUnderAttack(other);
  assert.equal(Firing.canTarget(p, bat), false, "fighting someone else, in singles");
  bat.getCombat().setUnderAttack(p);
  assert.equal(Firing.canTarget(p, bat), true, "fighting the owner");
  cannon.direction = 4;
  const behindWall = spawnNpc(core.NpcIdentifiers.GIANT_BAT, 3260, 3253);
  assert.equal(Data.inZone(4, 0, -7), true);
  assert.notEqual(Firing.targetFor(cannon, p), behindWall, "the wall row blocks the shot");
  const kurask = core.NpcDefinition.forId(core.NpcIdentifiers.KURASK);
  assert.ok(Data.NO_CANNON_NPCS.includes(kurask.getName()), "Kurask by its cache name");
  assert.ok(Data.NO_CANNON_NPCS.includes(core.NpcDefinition.forId(9293).getName()), "Basilisk Knight by its cache name");
});

test("the Mage Arena's battle mages and Kolodion are never targeted (Wiki)", () => {
  const p = gunner();
  const cannon = built(p);
  for (const [id, x, y] of [[core.NpcIdentifiers.BATTLE_MAGE, 3260, 3262], [core.NpcIdentifiers.BATTLE_MAGE_3, 3261, 3262], [core.NpcIdentifiers.KOLODION_7, 3259, 3262]]) {
    const npc = spawnNpc(id, x, y);
    assert.equal(Firing.canTarget(p, npc), false, `${npc.getDefinition().getName()} ${id}`);
  }
  assert.equal(Firing.targetFor(cannon, p), null);
});

test("accuracy: a powered staff uses whichever of Ranged and melee is higher; other magic stays melee (Wiki)", () => {
  const p = gunner();
  built(p);
  const bat = spawnNpc(core.NpcIdentifiers.GIANT_BAT, 3260, 3262);
  const { getMethod } = core.CombatFactory;
  const { specialRolls, rollAccuracy } = core.AccuracyFormulasDpsCalc;
  const rolls = { [core.CombatType.MELEE]: 100, [core.CombatType.RANGED]: 100 };
  let used = null;
  core.AccuracyFormulasDpsCalc.specialRolls = (_a, _t, style) => ({ attack: rolls[style], defence: 1 });
  core.AccuracyFormulasDpsCalc.rollAccuracy = (_a, _t, style) => ((used = style), true);
  const styleWith = (method) => {
    core.CombatFactory.getMethod = () => method;
    used = null;
    Firing.shoot(Cannon.cannonOf(p), p, bat);
    return used;
  };
  const powered = { type: () => core.CombatType.MAGIC, poweredStaff: true };
  const autocast = { type: () => core.CombatType.MAGIC };
  try {
    rolls[core.CombatType.MELEE] = 100;
    rolls[core.CombatType.RANGED] = 9000;
    assert.equal(styleWith(powered), core.CombatType.RANGED, "powered staff, Ranged higher");
    rolls[core.CombatType.MELEE] = 9000;
    rolls[core.CombatType.RANGED] = 100;
    assert.equal(styleWith(powered), core.CombatType.MELEE, "powered staff, melee higher");
    rolls[core.CombatType.MELEE] = 100;
    rolls[core.CombatType.RANGED] = 9000;
    assert.equal(styleWith(autocast), core.CombatType.MELEE, "any other magic staff counts as melee");
    assert.equal(styleWith({ type: () => core.CombatType.RANGED }), core.CombatType.RANGED, "a ranged weapon");
  } finally {
    core.CombatFactory.getMethod = getMethod;
    core.AccuracyFormulasDpsCalc.specialRolls = specialRolls;
    core.AccuracyFormulasDpsCalc.rollAccuracy = rollAccuracy;
  }
});

test("accuracy: an uncharged powered staff counts as any other staff, a charged one as powered", () => {
  require("../plugins/items/Trident.plugin").register(PluginManager.createApi("TridentCannonTest"));
  const p = gunner();
  built(p);
  const bat = spawnNpc(core.NpcIdentifiers.GIANT_BAT, 3260, 3262);
  const { specialRolls, rollAccuracy } = core.AccuracyFormulasDpsCalc;
  let used = null;
  core.AccuracyFormulasDpsCalc.specialRolls = (_a, _t, style) => ({ attack: style === core.CombatType.RANGED ? 9000 : 100, defence: 1 });
  core.AccuracyFormulasDpsCalc.rollAccuracy = (_a, _t, style) => ((used = style), true);
  const styleWearing = (staff) => {
    p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, staff);
    assert.equal(core.CombatFactory.getMethod(p).poweredStaff, true, "the trident's own method");
    used = null;
    Firing.shoot(Cannon.cannonOf(p), p, bat);
    return used;
  };
  try {
    assert.equal(styleWearing(new core.Item(Items.TRIDENT_OF_THE_SEAS, 1, { "trident-charges": 100 })), core.CombatType.RANGED,
      "charged: the higher Ranged roll");
    assert.equal(styleWearing(new core.Item(Items.UNCHARGED_TRIDENT, 1)), core.CombatType.MELEE, "uncharged: melee, as any staff");
  } finally {
    core.AccuracyFormulasDpsCalc.specialRolls = specialRolls;
    core.AccuracyFormulasDpsCalc.rollAccuracy = rollAccuracy;
    p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  }
});

test("the captured shots fall in their directions' zones (at the NPC's south-west tile)", () => {
  assert.equal(Data.inZone(Data.DIRECTIONS.indexOf("n"), 0, 2), true, "an ent 2 north (shot 1)");
  assert.equal(Data.inZone(Data.DIRECTIONS.indexOf("sw"), -3, -3), true, "an ent 3 south-west (shot 2)");
});

test("ammo: granite goes in first and steel waits for it; Empty gives the captured message", () => {
  const p = gunner({ steel: 100, granite: 5 });
  const cannon = built(p);
  assert.equal(cannon.granite, 5);
  assert.equal(cannon.steel, 0, "no steel while granite is in");
  cannon.granite = 0;
  cannon.steel = 28;
  cannon.firing = true;
  Ammo.empty({ player: p, object: cannon.object });
  const now = p.ticks[p.ticks.length - 1];
  assert.ok(now.includes("You unload your cannon and receive Steel cannonball x 28.") && now.includes("varp 3=0"));
  runTicks(p, 1);
  assert.ok(p.ticks[p.ticks.length - 1].includes("varp 1=0"), "firing stops the tick after");
});

test("Load X: asks once (captured prompt and message), then loads that many", () => {
  const p = gunner();
  const cannon = built(p);
  cannon.steel = 0;
  Ammo.loadX({ player: p, object: cannon.object });
  assert.ok(p.ticks[p.ticks.length - 1].includes("prompt Set load-x cannonballs (1 - 30):"));
  p.getEnteredAmountAction().execute(10);
  assert.equal(p.varbits.get(Data.VARBIT.LOAD_X), 10);
  assert.ok(p.ticks[p.ticks.length - 1].includes("You will now load 10 cannonballs when using Load-x."));
  Ammo.loadX({ player: p, object: cannon.object });
  assert.equal(cannon.steel, 10);
  assert.ok(p.ticks[p.ticks.length - 1].includes("You load the cannon with 10 cannonballs."));
});

test("Pick-up: the captured message, vars cleared, parts and balls back, the loc gone", () => {
  const p = gunner();
  const cannon = built(p);
  const sw = cannon.sw;
  Decay.pickUp({ player: p, object: cannon.object });
  const now = p.ticks[p.ticks.length - 1];
  assert.ok(now.includes("spam You pick up the cannon. It's really heavy.") && now.includes("synth 2581"));
  assert.ok(now.includes("varp 3551=-1") && now.includes("varp 2=0") && now.includes("varp 3=0"));
  for (const part of Cannon.KINDS.plain.parts) assert.ok(p.getInventory().contains(part));
  assert.equal(p.getInventory().getAmount(Items.STEEL_CANNONBALL), 2641);
  assert.equal(locAt(sw).includes(core.ObjectIdentifiers.DWARF_MULTICANNON), false);
  assert.equal(Cannon.cannonOf(p), null);
});

test("someone else's cannon: 'This isn't your cannon.'", () => {
  const p = gunner();
  const cannon = built(p);
  const stranger = gunner({ at: CENTRE.transform(4, 0) });
  assert.equal(Ammo.fire({ player: stranger, object: cannon.object }), true);
  assert.ok(stranger.ticks[0].includes(Ammo.MESSAGE.NOT_YOURS));
});

test("decay: broken at 2,490 ticks, Repair; gone 1,000 ticks on, and Nulodion gives it back", () => {
  const p = gunner();
  const cannon = built(p);
  const initialSetupTime = cannon.setupTime;
  cannon.age = 2489;
  runTicks(p, 1);
  assert.equal(cannon.broken, true);
  assert.ok(locAt(cannon.sw).includes(core.ObjectIdentifiers.BROKEN_MULTICANNON_2));
  assert.ok(p.ticks[p.ticks.length - 1].includes("<col=ef1020>Your cannon has broken!"));
  assert.ok(p.ticks[p.ticks.length - 1].includes("varbit 13672=1"));
  Decay.repair({ player: p, object: cannon.object });
  const repairStart = p.ticks[p.ticks.length - 1];
  assert.ok(repairStart.includes("varbit 12393=1") && repairStart.includes("anim 6845") && repairStart.includes("synth 1770"));
  assert.equal(cannon.broken, true, "still broken until the next tick");
  runTicks(p, 1);
  const repaired = p.ticks[p.ticks.length - 1];
  assert.equal(cannon.broken, false);
  assert.ok(cannon.setupTime > initialSetupTime, "mcannon_setuptime advances on repair");
  assert.ok(repaired.includes("varbit 12393=0"));
  assert.ok(repaired.includes(`varbit 2180=${cannon.setupTime}`));
  assert.ok(repaired.includes("varbit 13672=0"));
  assert.ok(repaired.includes("spam You repair your cannon, restoring it to working order."));
  assert.ok(locAt(cannon.sw).includes(core.ObjectIdentifiers.DWARF_MULTICANNON));
  cannon.age = 3489;
  runTicks(p, 1);
  assert.equal(Cannon.cannonOf(p), null);
  assert.deepEqual(p.getAttribute(Cannon.LOST_ATTRIBUTE), { kind: "plain", stage: 4, steel: 30, granite: 0 });
  const ask = (text) => Nulodion.answerCondition({ npcId: core.NpcIdentifiers.NULODION, player: p, text });
  assert.equal(ask("If the player's cannon is still set-up somewhere:"), false);
  assert.equal(ask("If the player has lost their cannon by world-hopping or letting it despawn:"), true);
  assert.equal(ask("If the player still has their cannon:"), false);
  Nulodion.giveCannon({ npcId: core.NpcIdentifiers.NULODION, player: p, kind: "message", text: Nulodion.GIVES_CANNON });
  for (const part of Cannon.KINDS.plain.parts) assert.ok(p.getInventory().contains(part));
  assert.equal(p.getAttribute(Cannon.LOST_ATTRIBUTE), null);
});

test("Nulodion gives back every cannon lost before the visit, as many as there is room for", () => {
  // Wiki (Nulodion): "capable of recovering multiple cannons at once if the player has lost multiple cannons".
  const p = gunner();
  const lose = () => { built(p).age = Data.LOSE_TICKS - 1; runTicks(p, 1); assert.equal(Cannon.cannonOf(p), null); };
  const ask = () => {
    const event = { npcId: core.NpcIdentifiers.NULODION, player: p, kind: "message", text: Nulodion.GIVES_CANNON };
    Nulodion.giveCannon(event);
    return event;
  };
  lose();
  for (const part of Cannon.KINDS.plain.parts) p.getInventory().add(new core.Item(part, 1), false);
  lose();
  const bases = () => p.getInventory().getAmount(Items.CANNON_BASE);
  assert.equal(bases(), 0);
  while (p.getInventory().getFreeSlots() > 3) p.getInventory().add(new core.Item(Items.SPADE, 1), false);
  assert.deepEqual([ask().end, bases(), Cannon.lostCannons(p).length], [true, 0, 2], "no room any more: he says nothing about giving one");
  p.getInventory().delete(Items.SPADE, 2);
  assert.equal(ask().end, undefined);
  assert.equal(bases(), 1, "room for one");
  assert.ok(p.getAttribute(Cannon.LOST_ATTRIBUTE), "the other waits");
  while (p.getInventory().getAmount(Items.SPADE) > 0) p.getInventory().delete(Items.SPADE, 1);
  ask();
  for (const part of Cannon.KINDS.plain.parts) assert.equal(p.getInventory().getAmount(part), 2);
  assert.equal(p.getAttribute(Cannon.LOST_ATTRIBUTE), null);
  assert.deepEqual(p.getAttribute(Cannon.RECOVERED_AMMO_ATTRIBUTE), { steel: 60, granite: 0 }, "the balls of both");
  ask();
  assert.equal(bases(), 2, "nothing is left to give");
  p.getInventory().delete(Items.STEEL_CANNONBALL, 1000);
  p.setLocation(CENTRE.clone());
  assert.equal(built(p).steel, 30, "one cannon holds 30");
  assert.deepEqual(p.getAttribute(Cannon.RECOVERED_AMMO_ATTRIBUTE), { steel: 30, granite: 0 }, "the rest wait for the next");
});

test("a damaged record of lost cannons gives what is sound in it, and later losses still join it", () => {
  const p = gunner({ parts: [], steel: 0 });
  const sound = { kind: "plain", stage: 4, steel: 7 };
  const ask = () => Nulodion.giveCannon({ npcId: core.NpcIdentifiers.NULODION, player: p, kind: "message", text: Nulodion.GIVES_CANNON });
  for (const [saved, cannons, steel] of [
    [{ ...sound, others: null }, 1, 7], [{ ...sound, others: 3 }, 1, 7], [{ ...sound, others: "x" }, 1, 7], [{ ...sound, others: { 0: sound } }, 1, 7],
    [{ ...sound, others: [null, 5, {}, { kind: "none", stage: 4 }, { kind: "plain", stage: "4" }, sound] }, 2, 14],
    [{ others: [sound] }, 1, 7], [{ ...sound, steel: "7", granite: NaN }, 1, 0], [{ ...sound, steel: 1e308 }, 1, 0],
    [{ ...sound, steel: 2147483647, others: [sound] }, 2, 2147483647], [[], 0, 0], [5, 0, 0], ["x", 0, 0],
    ...["constructor", "toString", "hasOwnProperty", "__proto__", ["plain"], { toString: 1 }]
      .flatMap((kind) => [[{ ...sound, others: [{ kind, stage: 4, steel: 7 }] }, 1, 7], [{ kind, stage: 4, others: [sound] }, 1, 7]]),
  ]) {
    p.setAttribute(Cannon.LOST_ATTRIBUTE, saved);
    p.setAttribute(Cannon.RECOVERED_AMMO_ATTRIBUTE, null);
    assert.equal(Cannon.lostCannons(p).length, cannons, JSON.stringify(saved));
    ask();
    assert.equal(p.getInventory().getAmount(Items.CANNON_BASE), cannons, JSON.stringify(saved));
    assert.equal(Cannon.recoveredAmmo(p).steel, steel, JSON.stringify(saved));
    p.getInventory().resetItems();
    // The next one lost joins what is sound, and comes back alone from a damaged state.
    p.setAttribute(Cannon.LOST_ATTRIBUTE, saved);
    p.setAttribute(Cannon.STATE_ATTRIBUTE, sound);
    Decay.reattach({ player: p });
    assert.equal(Cannon.lostCannons(p).length, cannons + 1, JSON.stringify(saved));
  }
  for (const kind of ["constructor", "__proto__", ["plain"], { toString: 1 }]) {
    p.setAttribute(Cannon.LOST_ATTRIBUTE, null);
    p.setAttribute(Cannon.STATE_ATTRIBUTE, { kind, stage: 4 });
    Decay.reattach({ player: p });
    assert.equal(Cannon.lostCannons(p).length, 0, JSON.stringify(kind));
  }
});

test("logging out mid-setup leaves the parts so far; the cannon stays up for its owner's return", () => {
  const p = gunner();
  Setup.setUp({ player: p, itemId: Items.CANNON_BASE });
  runTicks(p, 3);
  const cannon = Cannon.cannonOf(p);
  assert.equal(cannon.stage, 1);
  Decay.detach({ player: p });
  runTicks(p, 8);
  assert.equal(cannon.stage, 1, "no more parts without the owner");
  Decay.reattach({ player: p });
  assert.equal(cannon.player, p);
  assert.ok(p.ticks[p.ticks.length - 1].includes("varp 2=1"), "its vars again on login");
});

test("a part used on an unfinished cannon carries the setup on, as captured (local 1001565 ticks 8747-8756)", () => {
  Setup(PluginManager.createApi("DwarfCannonResumeTest"));
  const use = (player, itemId, cannon) => PluginManager.emitItemOnObject({
    player, object: cannon.object, objectId: cannon.object.getId(), item: new core.Item(itemId, 1), itemId,
    itemSlot: 0, interfaceType: 0, location: { x: cannon.sw.getX(), y: cannon.sw.getY(), z: 0 }, handled: false,
  });
  const p = gunner();
  Setup.setUp({ player: p, itemId: Items.CANNON_BASE });
  runTicks(p, 2);
  const cannon = Cannon.cannonOf(p);
  const beside = p.getLocation().clone();
  p.setLocation(CENTRE.transform(8, 0));
  runTicks(p, 8);
  assert.equal(cannon.stage, 1, "walked off: the setup stopped at the base");
  p.setLocation(beside);

  const stranger = gunner({ at: CENTRE.transform(3, 0), parts: [Items.CANNON_STAND] });
  assert.equal(use(stranger, Items.CANNON_STAND, cannon), true);
  assert.deepEqual(stranger.ticks[0], [Ammo.MESSAGE.NOT_YOURS]);
  assert.equal(use(p, Items.CANNON_STAND_OR_, cannon), false, "another kind's part falls through");

  const from = p.ticks.length;
  assert.equal(use(p, Items.CANNON_STAND, cannon), true);
  runTicks(p, 3);
  assert.equal(use(p, Items.CANNON_STAND, cannon), true, "a second use while a part is on its way");
  runTicks(p, 6);
  const at = (tick) => p.ticks[from - 1 + tick];
  assert.ok(at(2).includes("spam You add the stand.") && at(2).includes("varp 2=2") && at(2).includes("anim 827"), "the stand 2 ticks after the use");
  assert.ok(at(5).includes("spam You add the barrels.") && at(5).includes("varp 2=3"), "the barrels 3 ticks later");
  assert.ok(at(8).includes("spam You add the furnace.") && at(8).includes("varp 2=4"), "the furnace 3 ticks later");
  assert.ok(at(9).includes("You load the cannon with 30 cannonballs."), "loaded the tick after");
  assert.equal(p.ticks.slice(from).flat().filter((line) => line.startsWith("spam You add")).length, 3, "each part once");
  assert.equal(cannon.stage, 4);
  assert.ok(locAt(cannon.sw).includes(core.ObjectIdentifiers.DWARF_MULTICANNON));
  assert.equal(use(p, Items.CANNON_BASE, cannon), false, "a whole cannon takes no parts");
});

test("a cannon saved on a player but not in the world (a restart) is lost to Nulodion on login", () => {
  const p = gunner();
  p.setAttribute(Cannon.STATE_ATTRIBUTE, { kind: "ornament", x: 3259, y: 3259, z: 0, stage: 2, steel: 0, granite: 0 });
  Decay.reattach({ player: p });
  assert.deepEqual(p.getAttribute(Cannon.LOST_ATTRIBUTE), { kind: "ornament", stage: 2 });
  assert.ok(p.ticks[0].includes(Decay.LOST));
});

test("the ornament kit on each part, Dismantle back; an ornament cannon uses its own locs", () => {
  const p = gunner({ parts: [...Cannon.KINDS.plain.parts], steel: 0 });
  for (const part of Cannon.KINDS.plain.parts) {
    p.getInventory().add(new core.Item(Items.SHATTERED_CANNON_ORNAMENT_KIT, 1), false);
    Ornament.applyKit({ player: p, usedItemId: Items.SHATTERED_CANNON_ORNAMENT_KIT, usedWithItemId: part });
  }
  for (const part of Cannon.KINDS.ornament.parts) assert.ok(p.getInventory().contains(part));
  const slot = p.getInventory().getSlot(Items.CANNON_BASE_OR_);
  Ornament.dismantle({ player: p, itemId: Items.CANNON_BASE_OR_, slot });
  assert.ok(p.getInventory().contains(Items.CANNON_BASE) && p.getInventory().contains(Items.SHATTERED_CANNON_ORNAMENT_KIT));
  const q = gunner({ parts: Cannon.KINDS.ornament.parts });
  Setup.setUp({ player: q, itemId: Items.CANNON_BASE_OR_ });
  runTicks(q, 11);
  const cannon = Cannon.cannonOf(q);
  assert.equal(cannon.kind, "ornament");
  assert.ok(locAt(cannon.sw).includes(core.ObjectIdentifiers.DWARF_MULTICANNON_7));
});

test("restrictions: every Wiki area has its message; outlines are polygons; instances refuse", () => {
  const data = Restrictions.load();
  assert.equal(data.restrictions.length, 74);
  for (const r of data.restrictions) {
    assert.ok(r.name && r.message, r.name);
    for (const area of r.areas ?? []) assert.ok(area.points.length >= 3 && r.source, r.name);
  }
  assert.equal(Restrictions.restrictionAt(new core.Location(3165, 3490, 0)), "The Grand Exchange staff prefer not to have heavy artillery operated around their premises.");
  assert.equal(Restrictions.restrictionAt(new core.Location(3200, 10100, 0)), "You can't set up a cannon here.", "the Revenant Caves");
  // Wiki (Ynysdail Cavern): the whole cavern, from beside its exit to its far end; not the island above.
  for (const [x, y] of [[2292, 9914], [2243, 9832], [2298, 9918]]) {
    assert.equal(Restrictions.restrictionAt(new core.Location(x, y, 0)), "The ground is too damp to set up a cannon here.", `${x},${y}`);
  }
  assert.equal(Restrictions.restrictionAt(new core.Location(2219, 3477, 0)), null, "Ynysdail's surface");
  assert.equal(Restrictions.restrictionAt(CENTRE), null);
  assert.equal(Restrictions.restrictionAt(CENTRE, {}), data.default, "an instance");
});

test("every id the cannon uses is in the cache", () => {
  for (const kind of Object.values(Cannon.KINDS)) {
    for (const loc of [...kind.locs, kind.broken]) assert.ok(CacheDefinitions.getObject(loc)?.name, `loc ${loc}`);
    for (const part of kind.parts) assert.ok(CacheDefinitions.getItem(part)?.name, `item ${part}`);
  }
  assert.deepEqual(CacheDefinitions.getObject(core.ObjectIdentifiers.DWARF_MULTICANNON).actions.slice(0, 4), ["Fire", "Pick-up", "Empty", "Load X"]);
  assert.deepEqual(CacheDefinitions.getObject(core.ObjectIdentifiers.BROKEN_MULTICANNON_2).actions.slice(0, 2), ["Repair", "Pick-up"]);
  const { CacheIndexDat2 } = require("../dist/game/cache/codec/rs/cache/CacheIndex");
  const { ConfigType } = require("../dist/game/cache/codec/rs/cache/ConfigType");
  const { IndexType } = require("../dist/game/cache/codec/rs/cache/IndexType");
  const seqs = CacheIndexDat2.fromStore(IndexType.DAT2.configs, CachePipeline.getStore()).getArchive(ConfigType.DAT2.seqs);
  assert.equal(Data.SETUP_ANIMATION, 827);
  assert.equal(Data.REPAIR_ANIMATION, 6845);
  assert.ok(seqs.getFile(Data.SETUP_ANIMATION)?.data, `setup ${Data.SETUP_ANIMATION}`);
  assert.ok(seqs.getFile(Data.REPAIR_ANIMATION)?.data, `repair ${Data.REPAIR_ANIMATION}`);
  for (const kind of Object.values(Cannon.KINDS)) {
    for (let d = 0; d < 8; d++) {
      assert.ok(seqs.getFile(kind.fire + d)?.data, `fire ${kind.fire + d}`);
      assert.ok(seqs.getFile(kind.turn + d)?.data, `turn ${kind.turn + d}`);
    }
  }
  const sounds = CacheIndexDat2.fromStore(IndexType.DAT2.soundEffects, CachePipeline.getStore());
  assert.equal(Data.SOUND.REPAIR, 1770);
  for (const [name, id] of Object.entries(Data.SOUND)) {
    assert.ok(sounds.getArchive(id), `sound ${name} (${id})`);
  }
  for (const [key, id, baseVar, startBit, endBit] of [
    ["WORLD", 1968, 259, 0, 6],
    ["SETUP_TIME", 2180, 259, 7, 31],
    ["BROKEN", 13672, 2903, 21, 21],
    ["BUSY", 12393, 3077, 16, 16],
    ["LOAD_X", 17870, 4849, 1, 7],
  ]) {
    assert.equal(Data.VARBIT[key], id, `VARBIT.${key}`);
    const vb = CacheDefinitions.getVarbit(id);
    assert.ok(vb, `cache varbit ${id}`);
    assert.deepEqual({ baseVar: vb.baseVar, startBit: vb.startBit, endBit: vb.endBit }, { baseVar, startBit, endBit }, `varbit ${id}`);
  }
});

test("Combat Achievements raises capacity for setup, Fire, and Load X: medium35 hard45 elite60", () => {
  for (const [tier, capacity] of [[null, 30], ["Medium", 35], ["Hard", 45], ["Elite", 60]]) {
    Cannon.init({ core, emitCustomEvent: (name, request) => {
      if (name === "combat-achievements:tier") request.unlocked = request.tier === tier;
    } });
    const p = gunner();
    assert.equal(Cannon.capacity(p), capacity);
    const cannon = built(p);
    assert.equal(cannon.steel, capacity, "setup auto-load respects tier");
    cannon.steel = 0;
    Ammo.setLoadX(p, 999);
    assert.equal(p.getAttribute(Cannon.LOAD_X_ATTRIBUTE), capacity);
    Ammo.loadX({ player: p, object: cannon.object });
    assert.equal(cannon.steel, capacity, "Load X respects tier");
    cannon.steel = 0;
    Ammo.fire({ player: p, object: cannon.object });
    assert.equal(cannon.steel, capacity, "Fire respects tier");
    Cannon.forget(cannon);
  }
  Cannon.init({ core, emitCustomEvent() {} });
});

test("Nulodion's generated transcript sells the750k six-item set and validates at payment", () => {
  const p = gunner({ parts: [], steel: 0 });
  const inventory = p.getInventory();
  const event = { npcId: core.NpcIdentifiers.NULODION, player: p, kind: "message", text: Nulodion.SELLS_CANNON };
  const condition = (text) => Nulodion.answerCondition({ ...event, text });
  assert.equal(condition("If the player does not have at least 750,000 coins:"), true);
  Nulodion.sellCannon(event);
  assert.equal(inventory.getAmount(Items.CANNON_BASE), 0);
  inventory.add(new core.Item(Items.COINS, Nulodion.CANNON_PRICE), false);
  assert.equal(condition("If the player has at least 750,000 coins and enough inventory space:"), true);
  Nulodion.sellCannon(event);
  assert.equal(inventory.getAmount(Items.COINS), 0);
  for (const id of [...Cannon.KINDS.plain.parts, Items.AMMO_MOULD, Items.INSTRUCTION_MANUAL]) assert.equal(inventory.getAmount(id), 1);
  Nulodion.sellCannon(event);
  assert.equal(inventory.getAmount(Items.CANNON_BASE), 1, "no duplicate set without another payment");
  inventory.add(new core.Item(Items.COINS, Nulodion.CANNON_PRICE), false);
  for (let i = 0; i < 22; i++) inventory.add(new core.Item(Items.SPADE, 1), false);
  assert.equal(condition("If the player has less than six free inventory space:"), true);
  Nulodion.sellCannon(event);
  assert.equal(inventory.getAmount(Items.COINS), Nulodion.CANNON_PRICE, "no payment with insufficient space");
});

test("Nulodion revalidates replacement space and a still-deployed cannon", () => {
  const p = gunner();
  const cannon = built(p);
  p.setAttribute(Cannon.LOST_ATTRIBUTE, { kind: "plain", stage: 4 });
  const event = { npcId: core.NpcIdentifiers.NULODION, player: p, kind: "message", text: Nulodion.GIVES_CANNON };
  Nulodion.giveCannon(event);
  assert.ok(p.getAttribute(Cannon.LOST_ATTRIBUTE), "cannot reclaim while a cannon stands");
  Cannon.forget(cannon);
  for (let i = 0; i < 26; i++) p.getInventory().add(new core.Item(Items.SPADE, 1), false);
  Nulodion.giveCannon(event);
  assert.ok(p.getAttribute(Cannon.LOST_ATTRIBUTE), "cannot lose replacement to a full inventory");
});

test("firing zones match all49 tiles in the Wiki Cannon Double Shot.png diagram", () => {
  // Wiki https://oldschool.runescape.wiki/images/Cannon_Double_Shot.png, centred on the barrel.
  // Green=2 shots/revolution, grey=1, red/centre=0. Rows north to south.
  const expected = [
    [1, 1, 2, 1, 2, 1, 1],
    [1, 1, 2, 1, 2, 1, 1],
    [2, 2, 1, 0, 1, 2, 2],
    [1, 1, 0, 0, 0, 1, 1],
    [2, 2, 1, 0, 1, 2, 2],
    [1, 1, 2, 1, 2, 1, 1],
    [1, 1, 2, 1, 2, 1, 1],
  ];
  for (let row = 0; row < 7; row++) for (let col = 0; col < 7; col++) {
    const shots = Data.DIRECTIONS.filter((_, direction) => Data.inZone(direction, col - 3, 3 - row)).length;
    assert.equal(shots, expected[row][col], `Wiki tile ${col - 3},${3 - row}`);
  }
});

test("new restricted outlines use existing content bounds and the Wiki Hair of the Dog polygon", () => {
  for (const [name, x, y, z] of [
    ["Callisto's Den", 3359, 10335, 0], ["Vet'ion's Rest", 3295, 10203, 1],
    ["Silk Chasm", 3423, 10212, 2], ["Ancient Prison", 2856, 5225, 0],
    ["Scurrius' Lair", 3300, 9865, 0], ["Ungael", 2272, 4064, 0],
    ["Kraken Cove", 2270, 10010, 0], ["Hair of the Dog", 3495, 3475, 0],
  ]) {
    const restriction = Restrictions.load().restrictions.find((entry) => entry.name === name);
    assert.equal(Restrictions.restrictionAt(new core.Location(x, y, z)), restriction.message, name);
  }
  assert.equal(Restrictions.restrictionAt(new core.Location(3495, 3467, 0)), null, "outside the pub polygon");
  assert.equal(Restrictions.restrictionAt(new core.Location(3295, 10203, 0)), null, "Vet'ion plane is respected");
});

test("sailing boats reject cannon setup through the actual boarded boat state", () => {
  const p = gunner();
  const original = core.BoatManager.getBoatAboard;
  try {
    core.BoatManager.getBoatAboard = () => ({});
    assert.equal(Setup.refusal(p, 'plain'), Restrictions.load().default);
  } finally {
    core.BoatManager.getBoatAboard = original;
  }
});

test("Nulodion preserves decayed cannon ammunition, loaded in the next cannon exactly once", () => {
  const p = gunner({ steel: 0, granite: 12 });
  const cannon = built(p);
  cannon.age = Data.LOSE_TICKS - 1;
  runTicks(p, 1);
  Nulodion.giveCannon({ npcId: core.NpcIdentifiers.NULODION, player: p, kind: 'message', text: Nulodion.GIVES_CANNON });
  assert.deepEqual(p.getAttribute(Cannon.RECOVERED_AMMO_ATTRIBUTE), { steel: 0, granite: 12 });
  const restored = built(p);
  assert.equal(restored.granite, 12);
  assert.equal(restored.steel, 0);
  assert.equal(p.getAttribute(Cannon.RECOVERED_AMMO_ATTRIBUTE), null);
  assert.equal(p.getAttribute(Cannon.LOST_ATTRIBUTE), null);
  Decay.pickUp({ player: p, object: restored.object });
  assert.equal(p.getInventory().getAmount(Items.GRANITE_CANNONBALL), 12);
});

test("Wiki source polygons, source map regions and canonical content bounds cover the remaining proven areas", () => {
  for (const [name, x, y, z] of [
    ['Feldip Hills jungle hunter area', 2558, 2911, 0], ['Brutus arena', 3261, 3287, 0],
    ['Fight Arena interior', 2603, 3156, 0], ['Forthos Dungeon', 1840, 9900, 0],
    ['Lizardman Caves', 1307, 9951, 0], ['Mogre Camp', 2960, 9512, 1],
    ['Ruins of Tapoyauik', 1602, 9631, 0], ['Ruins of Tapoyauik', 1564, 9636, 0], ['Ruins of Tapoyauik', 1681, 9639, 0],
    ['Ruins of Tapoyauik', 1685, 9635, 1], ['Ruins of Tapoyauik', 1684, 9605, 2],
    ['Tonali Cavern', 1311, 9382, 0],
    ['Vanstrom Klause', 3575, 3352, 0], ['Uzer Mastaba', 3850, 4578, 0],
    ['Uzer Mastaba', 3892, 4714, 0], ['Abyssal Area', 3040, 4896, 0],
    ['Barbarian Assault', 1888, 5440, 0], ['Barbarian Assault', 2592, 5280, 0],
    ['Jiggig Dungeon', 2477, 9436, 2], ['Jiggig Dungeon', 2446, 9418, 0],
    ['Fossil Island bank chest island', 3765, 3899, 0], ['Scabaras Dungeon', 3410, 9239, 0],
    ['Scabaras Dungeon', 3372, 9248, 0], ['Scabaras Dungeon', 3445, 9248, 2],
    ['Shellbane Gryphon Cave', 3179, 8876, 0],
  ]) {
    const entry = Restrictions.load().restrictions.find((r) => r.name === name);
    assert.equal(Restrictions.restrictionAt(new core.Location(x, y, z)), entry.message, name);
  }
  assert.equal(Restrictions.restrictionAt(new core.Location(3733, 3893, 0)), null, 'Fossil Island mainland remains allowed');
  assert.equal(Restrictions.restrictionAt(new core.Location(3765, 3899, 1)), null, 'bank island is on the surface');
  assert.equal(Restrictions.restrictionAt(new core.Location(2617, 2911, 0)), null, 'outside the Wiki hunter polygon');
  assert.equal(Restrictions.restrictionAt(new core.Location(2988, 4896, 0)), null, 'outside the exact Abyssal Area source region');
});

test("Karuulm restriction covers the two wyrm rooms and Alchemical Hydra, preserving normal hydras and other floors", () => {
  const entry = Restrictions.load().restrictions.find((r) => r.name === 'Karuulm Slayer Dungeon');
  for (const [x, y] of [[1259, 10154], [1268, 10191], [1364, 10265]]) {
    assert.equal(Restrictions.restrictionAt(new core.Location(x, y, 0)), entry.message);
  }
  assert.equal(Restrictions.restrictionAt(new core.Location(1304, 10260, 0)), null, 'normal hydras allow cannons');
  assert.equal(Restrictions.restrictionAt(new core.Location(1308, 10253, 1)), null, 'drakes allow cannons');
});

test("Tower of Magic restriction applies only during Ascent of Arceuus, through the quest stage event", () => {
  let stage = 0;
  const player = gunner();
  const location = new core.Location(1589, 3819, 0);
  Cannon.init({ core, emitCustomEvent: (name, request) => {
    if (name === 'quest:get-stage' && request.key === 'the_ascent_of_arceuus' && request.player === player) request.stage = stage;
  } });
  try {
    assert.equal(Restrictions.restrictionAt(location, null, player), null);
    for (stage of [1, 5, 13]) assert.equal(Restrictions.restrictionAt(location, null, player), "You can't set up a cannon here.");
    stage = 14;
    assert.equal(Restrictions.restrictionAt(location, null, player), null, 'completed quest permits setup');
    assert.equal(Restrictions.restrictionAt(location.transform(0, 0, 2), null, player), null, 'unrelated plane');
  } finally { Cannon.init({ core, emitCustomEvent() {} }); }
});

test("cache-derived room restrictions match closed walkable components and cannot include another valid cannon room", () => {
  const rooms = [
    ['Elven rabbit cave', 3295, 12581, 0, 95, [3291, 12574, 3300, 12583]],
    ['Fight Arena interior', 2603, 3156, 0, 382, [2583, 3152, 2606, 3170]],
    ['Karuulm Slayer Dungeon', 1259, 10154, 0, 299, [1251, 10147, 1276, 10170]],
    ['Karuulm Slayer Dungeon', 1268, 10191, 0, 603, [1256, 10175, 1301, 10206]],
    ['Karuulm Slayer Dungeon', 1364, 10265, 0, 472, [1356, 10257, 1377, 10278]],
    ['Scabaras Dungeon', 3410, 9239, 0, 578, [3406, 9220, 3439, 9275]],
    ['Scabaras Dungeon', 3372, 9248, 0, 102, [3368, 9244, 3389, 9252]],
    ['Scabaras Dungeon', 3390, 9248, 0, 90, [3390, 9243, 3405, 9253]],
    ['Scabaras Dungeon', 3445, 9248, 2, 73, [3433, 9243, 3445, 9253]],
    ['Scabaras Dungeon', 3427, 9248, 2, 34, [3421, 9247, 3432, 9249]],
    ['Scabaras Dungeon', 3411, 9251, 2, 116, [3407, 9244, 3420, 9252]],
    ['Shellbane Gryphon Cave', 3179, 8876, 0, 275, [3167, 8865, 3190, 8882]],
  ];
  for (const [name, startX, startY, z, count, box] of rooms) {
    core.RegionManager.loadMapFiles(startX, startY);
    const queue = [[startX, startY]], seen = new Set([`${startX},${startY}`]);
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = queue[i];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
        if (seen.has(key) || !core.RegionManager.canMove(x, y, nx, ny, z, 1, 1, null)) continue;
        assert.ok(Math.abs(nx - startX) < 140 && Math.abs(ny - startY) < 140, `${name}: component must close naturally`);
        seen.add(key); queue.push([nx, ny]);
      }
    }
    assert.equal(queue.length, count, name);
    assert.deepEqual([Math.min(...queue.map(([x]) => x)), Math.min(...queue.map(([, y]) => y)), Math.max(...queue.map(([x]) => x)), Math.max(...queue.map(([, y]) => y))], box, name);
    const entry = Restrictions.load().restrictions.find((r) => r.name === name);
    for (const [x, y] of queue) assert.equal(Restrictions.restrictionAt(new core.Location(x, y, z)), entry.message, `${name}: ${x},${y}`);
    for (let x = box[0] + 1; x < box[2]; x++) for (let y = box[1] + 1; y < box[3]; y++) {
      if (seen.has(`${x},${y}`)) continue;
      assert.ok(Setup.footprint(new core.Location(x - 1, y - 1, z)).some((tile) => core.RegionManager.blocked(tile, null)), `${name}: no unrelated valid cannon centre at ${x},${y}`);
    }
  }
});

// Exercise pickup through the canonical handler with real setup and inventory state.
for (const headroom of [null, 30, 1, 0]) {
  test(`owner pickup conserves loaded ammo at stack headroom ${headroom}`, (t) => {
    const MAX = 0x7fffffff, p = gunner({steel: 30}), cannon = built(p), inv = p.getInventory();
    const def = core.ItemDefinition.forId(Items.STEEL_CANNONBALL);
    assert.equal(Items.STEEL_CANNONBALL, 2); assert.equal(def.getId(), 2);
    assert.equal(def.getName(), 'Steel cannonball'); assert.equal(def.isStackable(), true);
    assert.ok(cannon && cannon.stage === 4 && cannon.steel === 30 && cannon.granite === 0, 'real setup/loading producer');
    assert.equal(inv.getAmount(Items.STEEL_CANNONBALL), 0);
    const held = headroom === null ? 0 : MAX - headroom;
    if (held) inv.add(new core.Item(Items.STEEL_CANNONBALL, held), false);
    assert.equal(inv.getAmount(Items.STEEL_CANNONBALL), held);
    assert.ok(inv.getFreeSlots() >= 5, 'parts and fresh ammo slot fit; target is stack headroom');
    const ground = (id) => core.ItemOnGroundManager.ownedBy(p.getUsername()).filter(g =>
      g.getItem().getId() === id).reduce((n, g) => n + g.getItem().getAmount(), 0);
    const ids = [...Cannon.KINDS.plain.parts, Items.STEEL_CANNONBALL];
    t.after(() => { for (const g of core.ItemOnGroundManager.ownedBy(p.getUsername())) core.ItemOnGroundManager.deregister(g); });
    const before = ids.map(id => inv.getAmount(id) + ground(id) +
      (id === Items.STEEL_CANNONBALL ? cannon.steel : 1));
    const savedBefore = JSON.stringify(p.getAttribute(Cannon.STATE_ATTRIBUTE));
    Decay.pickUp({player: p, object: cannon.object});
    const live = Cannon.cannonOf(p);
    const after = ids.map(id => inv.getAmount(id) + ground(id) +
      (live ? (id === Items.STEEL_CANNONBALL ? live.steel : 1) : 0));
    assert.deepEqual(after, before, 'inventory + owned floor + active world cannon preserve every part and ammo');
    if (live) {
      assert.equal(live, cannon); assert.equal(live.steel, 30); assert.equal(live.granite, 0);
      assert.equal(JSON.stringify(p.getAttribute(Cannon.STATE_ATTRIBUTE)), savedBefore, 'refusal preserves saved cannon');
    } else {
      assert.equal(p.getAttribute(Cannon.STATE_ATTRIBUTE), null);
      for (const part of Cannon.KINDS.plain.parts) assert.equal(inv.getAmount(part) + ground(part), 1);
    }
    if (headroom === null || headroom >= 30) assert.equal(live, null, 'room controls complete pickup');
  });
}

test('owner pickup with no part slots refuses and preserves cannon and inventory', () => {
  const p = gunner({steel: 30}), cannon = built(p), inv = p.getInventory();
  while (inv.getFreeSlots() > 0) inv.add(new core.Item(Items.BRONZE_AXE, 1), false);
  const before = inv.getCopiedItems().map(i => [i.getId(), i.getAmount()]);
  Decay.pickUp({player: p, object: cannon.object});
  assert.equal(Cannon.cannonOf(p), cannon); assert.equal(cannon.steel, 30);
  assert.deepEqual(inv.getCopiedItems().map(i => [i.getId(), i.getAmount()]), before);
});

for (const freeSlots of [5, 6]) {
  test(`pickup accounts for parts and both ammunition stacks with ${freeSlots} free slots`, () => {
    const p = gunner({steel: 20}), cannon = built(p), inv = p.getInventory();
    assert.equal(cannon.steel, 20);
    inv.add(new core.Item(Items.GRANITE_CANNONBALL, 10), false);
    assert.equal(Ammo.loadFromInventory(cannon, 10), 10);
    assert.deepEqual([cannon.stage, cannon.steel, cannon.granite], [4, 20, 10]);
    while (inv.getFreeSlots() > freeSlots) inv.add(new core.Item(Items.BRONZE_AXE, 1), false);
    const before = inv.getCopiedItems().map(i => [i.getId(), i.getAmount()]);
    const saved = JSON.stringify(p.getAttribute(Cannon.STATE_ATTRIBUTE));
    Decay.pickUp({player: p, object: cannon.object});
    if (freeSlots === 5) {
      assert.equal(Cannon.cannonOf(p), cannon);
      assert.deepEqual([cannon.steel, cannon.granite], [20, 10]);
      assert.equal(JSON.stringify(p.getAttribute(Cannon.STATE_ATTRIBUTE)), saved);
      assert.deepEqual(inv.getCopiedItems().map(i => [i.getId(), i.getAmount()]), before);
    } else {
      assert.equal(Cannon.cannonOf(p), null);
      assert.equal(inv.getAmount(Items.STEEL_CANNONBALL), 20);
      assert.equal(inv.getAmount(Items.GRANITE_CANNONBALL), 10);
      for (const part of Cannon.KINDS.plain.parts) assert.equal(inv.getAmount(part), 1);
    }
  });
}

// Empty uses the owner's existing cannon; the tests account for every loaded ball.
for (const headroom of [null, 30, 1, 0]) {
  test(`owner Empty conserves loaded steel at stack headroom ${headroom}`, (t) => {
    const MAX = 0x7fffffff, p = gunner({steel: 30}), cannon = built(p), inv = p.getInventory();
    const id = Items.STEEL_CANNONBALL, def = core.ItemDefinition.forId(id);
    assert.equal(id, 2); assert.equal(def.getId(), 2); assert.equal(def.getName(), 'Steel cannonball');
    assert.equal(def.isStackable(), true);
    assert.ok(cannon && cannon.stage === 4 && cannon.steel === 30 && cannon.granite === 0, 'real setup and load');
    assert.equal(inv.getAmount(id), 0);
    const held = headroom === null ? 0 : MAX - headroom;
    if (held) inv.add(new core.Item(id, held), false);
    assert.equal(inv.getAmount(id), held); assert.ok(inv.getFreeSlots() > 0);
    const ground = () => core.ItemOnGroundManager.ownedBy(p.getUsername()).filter(g => g.getItem().getId() === id)
      .reduce((sum, g) => sum + g.getItem().getAmount(), 0);
    t.after(() => { for (const g of core.ItemOnGroundManager.ownedBy(p.getUsername())) core.ItemOnGroundManager.deregister(g); });
    const before = inv.getAmount(id) + ground() + cannon.steel;
    const saved = JSON.stringify(p.getAttribute(Cannon.STATE_ATTRIBUTE));
    cannon.firing = true;
    assert.equal(Ammo.empty({player: p, object: cannon.object}), true);
    assert.equal(Cannon.cannonOf(p), cannon);
    assert.equal(inv.getAmount(id) + ground() + cannon.steel, before, 'inventory + owner floor + cannon conserve steel');
    if (headroom === null || headroom >= 30) {
      assert.equal(cannon.steel, 0); assert.equal(inv.getAmount(id), held + 30);
      assert.equal(cannon.firing, false, 'successful unload stops firing');
    } else if (cannon.steel === 30) {
      assert.equal(JSON.stringify(p.getAttribute(Cannon.STATE_ATTRIBUTE)), saved, 'refusal retains saved contents');
      assert.equal(cannon.firing, true, 'refusal leaves firing unchanged');
    }
  });
}

test('Empty with no ammo slot refuses without changing the cannon or inventory', () => {
  const p = gunner({steel: 30}), cannon = built(p), inv = p.getInventory();
  assert.equal(cannon.steel, 30); assert.equal(inv.getAmount(Items.STEEL_CANNONBALL), 0);
  while (inv.getFreeSlots() > 0) inv.add(new core.Item(Items.BRONZE_AXE, 1), false);
  const before = inv.getCopiedItems().map(i => [i.getId(), i.getAmount()]);
  const saved = JSON.stringify(p.getAttribute(Cannon.STATE_ATTRIBUTE));
  cannon.firing = true;
  assert.equal(Ammo.empty({player: p, object: cannon.object}), true);
  assert.equal(Cannon.cannonOf(p), cannon); assert.equal(cannon.steel, 30); assert.equal(cannon.firing, true);
  assert.equal(JSON.stringify(p.getAttribute(Cannon.STATE_ATTRIBUTE)), saved);
  assert.deepEqual(inv.getCopiedItems().map(i => [i.getId(), i.getAmount()]), before);
});

test('Empty rejects a different player without changing the owner cannon', () => {
  const owner = gunner({steel: 30}), cannon = built(owner);
  const visitor = gunner({parts: [], steel: 0});
  const saved = JSON.stringify(owner.getAttribute(Cannon.STATE_ATTRIBUTE));
  assert.equal(cannon.steel, 30);
  assert.equal(Ammo.empty({player: visitor, object: cannon.object}), true);
  assert.equal(Cannon.cannonOf(owner), cannon); assert.equal(cannon.steel, 30);
  assert.equal(visitor.getInventory().getAmount(Items.STEEL_CANNONBALL), 0);
  assert.equal(JSON.stringify(owner.getAttribute(Cannon.STATE_ATTRIBUTE)), saved);
  assert.ok(visitor.ticks.flat().includes(Ammo.MESSAGE.NOT_YOURS));
});

for (const steelHeadroom of [1, 20]) {
  test(`Empty handles both ammunition types atomically at steel headroom ${steelHeadroom}`, () => {
    const p = gunner({steel: 20}), cannon = built(p), inv = p.getInventory();
    assert.equal(cannon.steel, 20);
    inv.add(new core.Item(Items.GRANITE_CANNONBALL, 10), false);
    assert.equal(Ammo.loadFromInventory(cannon, 10), 10);
    assert.deepEqual([cannon.steel, cannon.granite], [20, 10]);
    const held = 0x7fffffff - steelHeadroom;
    inv.add(new core.Item(Items.STEEL_CANNONBALL, held), false);
    assert.equal(inv.getAmount(Items.STEEL_CANNONBALL), held);
    assert.equal(inv.getAmount(Items.GRANITE_CANNONBALL), 0);
    assert.ok(inv.getFreeSlots() > 0);
    const saved = JSON.stringify(p.getAttribute(Cannon.STATE_ATTRIBUTE));
    Ammo.empty({player: p, object: cannon.object});
    assert.equal(Cannon.cannonOf(p), cannon);
    if (steelHeadroom === 1) {
      assert.deepEqual([cannon.steel, cannon.granite], [20, 10]);
      assert.equal(inv.getAmount(Items.STEEL_CANNONBALL), held);
      assert.equal(inv.getAmount(Items.GRANITE_CANNONBALL), 0);
      assert.equal(JSON.stringify(p.getAttribute(Cannon.STATE_ATTRIBUTE)), saved);
    } else {
      assert.deepEqual([cannon.steel, cannon.granite], [0, 0]);
      assert.equal(inv.getAmount(Items.STEEL_CANNONBALL), held + 20);
      assert.equal(inv.getAmount(Items.GRANITE_CANNONBALL), 10);
    }
  });
}

// Wiki (Turoth): "the dwarf multicannon is ineffective"; (Vyrewatch Sentinel): Cannons "Immune". The cannon targeted
// both, and on Turoth its cannonballs could even land with the owner's broad ammo worn.
test("a Turoth, a Vyrewatch Sentinel and the leafy superiors are never targeted (Wiki)", () => {
  const p = gunner();
  built(p);
  for (const [id, x, y] of [
    [core.NpcIdentifiers.TUROTH, 3260, 3262], [core.NpcIdentifiers.VYREWATCH_SENTINEL, 3261, 3262],
    // The superiors are "leafy" like Turoth and Kurask (Wiki: Spiked Turoth, King kurask).
    [core.NpcIdentifiers.SPIKED_TUROTH, 3258, 3262], [core.NpcIdentifiers.KING_KURASK, 3262, 3264],
  ]) {
    const npc = spawnNpc(id, x, y);
    npc.getCombat().setUnderAttack(p);
    assert.equal(Firing.canTarget(p, npc), false, `${npc.getDefinition().getName()} ${id}`);
  }
});

// Wiki (Dwarf multicannon, 18 March 2026): "The dwarf multicannon no longer fires at sea creatures." The cannon
// shot any of them in its zones that had an Attack option.
test("sea creatures are never targeted (Wiki)", () => {
  const p = gunner();
  const cannon = built(p);
  const shark = spawnNpc(core.NpcIdentifiers.BULL_SHARK, 3260, 3262);
  shark.getCombat().setUnderAttack(p);
  assert.ok(shark.getDefinition().getActions().includes("Attack"), "a sea creature has Attack");
  assert.equal(Firing.canTarget(p, shark), false);
  assert.equal(Firing.targetFor(cannon, p), null);
});


test("6782: a cannon's supplied roll gets flat armour once, with only 2 Ranged XP per damage", t => {
  const p = gunner();
  const cannon = built(p);
  const npc = spawnNpc(core.CacheDefinitions.getNpcId('frost_nagua'), 3260, 3262);
  npc.setHitpoints(100);
  const hpXp = p.getSkillManager().getExperience(core.Skill.HITPOINTS);
  t.mock.method(core.AccuracyFormulasDpsCalc, 'rollAccuracy', () => true);
  t.mock.method(Math, 'random', () => 1 / 31 + 0.001); // steel cannon roll 1
  Firing.shoot(cannon, p, npc);
  assert.equal(p.getSkillManager().getExperience(core.Skill.RANGED), 0, 'no ordinary swing-time XP');
  runTicks(p, 2);
  assert.equal(npc.getHitpoints(), 95, 'rolled1 plus4 armour, not overwritten or applied twice');
  assert.equal(p.getSkillManager().getExperience(core.Skill.RANGED), 10);
  assert.equal(p.getSkillManager().getExperience(core.Skill.HITPOINTS), hpXp);
});

test("6782: a cannon miss stays zero and never rolls the owner's worn weapon effects", t => {
  const p = gunner();
  const cannon = built(p);
  const npc = spawnNpc(core.CacheDefinitions.getNpcId('frost_nagua'), 3260, 3262);
  npc.setHitpoints(100);
  // These are the mutation points used by minimum-damage arrows and enchanted bolts.
  const weaponRoll = t.mock.method(core.CombatFactory, 'getHitDamage', () => { throw new Error('cannon rolled worn weapon'); });
  const weaponEffects = t.mock.method(PluginManager, 'emitCombatHitDamage', () => { throw new Error('cannon triggered worn weapon effect'); });
  t.mock.method(core.AccuracyFormulasDpsCalc, 'rollAccuracy', () => false);
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.RUNE_SCIMITAR));
  Firing.shoot(cannon, p, npc);
  assert.equal(npc.getCombat().getHitQueue().getPendingHitsFrom(p)[0].getAttackWeapon(), null, 'a cannonball names no weapon');
  runTicks(p, 2);
  assert.equal(weaponRoll.mock.calls.length, 0);
  assert.equal(weaponEffects.mock.calls.length, 0);
  assert.equal(npc.getHitpoints(), 100);
  assert.equal(p.getSkillManager().getExperience(core.Skill.RANGED), 0);
});

test("firing cannon break & repair matches rev 241 capture (rsprox.com 84ffdbe8 t541->t3031..t3039)", () => {
  const p = gunner();
  Setup.setUp({ player: p, itemId: Items.CANNON_BASE });
  runTicks(p, 10); // tick 10 adds the furnace and resets age to 0
  const cannon = Cannon.cannonOf(p);
  assert.equal(cannon.stage, 4);
  assert.equal(cannon.age, 0, "furnace resets decay age to 0 (matching mcannon_setuptime)");
  runTicks(p, 1); // tick 11 auto-loads 30 balls
  const stop = watch(p);
  try {
    Ammo.fire({ player: p, object: cannon.object });
    runTicks(p, 4); // t+1 varp 1, t+2 NE(515), t+3 E(516), t+4 SE(517); direction is now 3 (SE)
    assert.equal(cannon.direction, 3);
    assert.equal(cannon.firing, true);

    // 2,489 ticks after furnace it is still standing; on tick 2,490 it turns once more (S, 518), then resets north (514) and breaks.
    cannon.age = 2488;
    runTicks(p, 1);
    assert.equal(cannon.broken, false, "still intact at 2,489 ticks");
    runTicks(p, 1);
    const breakTick = p.ticks[p.ticks.length - 1];
    assert.deepEqual(
      breakTick.filter((x) => x.startsWith("loc anim") || x.startsWith("sound")),
      ["sound 2877", "loc anim 519", "loc anim 514"],
      "final turn followed by north reset before swapping to broken loc"
    );
    assert.ok(breakTick.includes("<col=ef1020>Your cannon has broken!"));
    assert.ok(breakTick.includes("varbit 13672=1"));
    assert.ok(breakTick.includes(`script 5931 342 ${World.getProcessCycle()}`), "the buff bar's broken timer starts");
    assert.equal(breakTick.includes("varp 1=0"), false, "varp 1 stays set while broken");
    assert.equal(cannon.direction, 0);
    assert.equal(cannon.firing, true);
    assert.ok(locAt(cannon.sw).includes(core.ObjectIdentifiers.BROKEN_MULTICANNON_2));

    // Silent while broken.
    runTicks(p, 1);
    assert.equal(p.ticks[p.ticks.length - 1].filter((x) => x.startsWith("loc anim")).length, 0);

    // Repair click: sets busy (12393=1), anim 6845 + synth 1770; duplicate click on the same tick is ignored.
    Decay.repair({ player: p, object: cannon.object });
    Decay.repair({ player: p, object: cannon.object });
    const clickTick = p.ticks[p.ticks.length - 1];
    assert.equal(clickTick.filter((x) => x === "varbit 12393=1").length, 1);
    assert.equal(clickTick.filter((x) => x === "anim 6845").length, 1);
    assert.equal(clickTick.filter((x) => x === "synth 1770").length, 1);
    assert.equal(cannon.broken, true);

    // +1 tick: clears busy (12393=0), restores loc 6, updates varbit 2180, clears varbit 13672=0, spam line; no turn yet on repair tick.
    runTicks(p, 1);
    const repairTick = p.ticks[p.ticks.length - 1];
    assert.equal(cannon.broken, false);
    assert.equal(cannon.age, 0);
    assert.ok(repairTick.includes("varbit 12393=0"));
    assert.ok(repairTick.includes(`varbit 2180=${cannon.setupTime}`));
    assert.ok(repairTick.includes("varbit 13672=0"));
    assert.ok(repairTick.includes(`script 5931 341 ${cannon.setupTime}`), "and its decay timer starts again");
    assert.ok(repairTick.includes("spam You repair your cannon, restoring it to working order."));
    assert.equal(repairTick.filter((x) => x.startsWith("loc anim")).length, 0, "no turn on the repair tick itself");
    assert.ok(locAt(cannon.sw).includes(core.ObjectIdentifiers.DWARF_MULTICANNON));

    // +2 ticks (next tick after repair): automatically resumes turning from north to NE (515) without re-sending varp 1.
    runTicks(p, 1);
    const resumeTick = p.ticks[p.ticks.length - 1];
    assert.deepEqual(resumeTick.filter((x) => x.startsWith("loc anim") || x.startsWith("sound")), ["sound 2877", "loc anim 515"]);
    assert.equal(resumeTick.includes(`varp 1=${Data.FIRING_FLAG}`), false, "varp 1 was never cleared");
  } finally {
    stop();
  }
});

test("varbit 13672 (mcannon_decayed) stays quiet on unbroken setup/pickup/decay, resends on broken login, clears on broken pickup and broken decay, and writes varp 2903 bit 21 via real PacketSender", () => {
  const p = gunner();
  const cannon = built(p);
  assert.equal(p.ticks.flat().some((x) => x.startsWith("varbit 13672=")), false, "setup never touches varbit 13672");

  // Unbroken pickup leaves varbit 13672 untouched.
  Decay.pickUp({ player: p, object: cannon.object });
  assert.equal(p.ticks[p.ticks.length - 1].some((x) => x.startsWith("varbit 13672=")), false, "unbroken pickup skips varbit 13672");

  // Unbroken synthetic decay leaves varbit 13672 untouched.
  const u = gunner();
  const unbroken = built(u);
  unbroken.age = 3489;
  runTicks(u, 1);
  assert.equal(Cannon.cannonOf(u), null);
  assert.equal(u.ticks[u.ticks.length - 1].some((x) => x.startsWith("varbit 13672=")), false, "unbroken decay skips varbit 13672");

  // Broken cannon: login resends varbit 13672=1; pickup during pending repair clears varbit 13672=0, clears busy, and aborts repair.
  const q = gunner();
  const broken = built(q);
  broken.age = 2489;
  runTicks(q, 1);
  assert.equal(broken.broken, true);
  Decay.detach({ player: q });
  q.nextTick();
  Decay.reattach({ player: q });
  assert.ok(q.ticks[q.ticks.length - 1].includes("varbit 13672=1"), "login resends broken varbit");

  q.nextTick();
  Decay.repair({ player: q, object: broken.object });
  Decay.pickUp({ player: q, object: broken.object });
  assert.ok(q.ticks[q.ticks.length - 1].includes("varbit 13672=0"), "broken pickup clears varbit 13672");
  runTicks(q, 1);
  assert.ok(q.ticks[q.ticks.length - 1].includes("varbit 12393=0"), "pending repair still clears busy");
  assert.equal(Cannon.cannonOf(q), null, "pending repair aborts cleanly after pickup");
  assert.equal(locAt(broken.sw).includes(core.ObjectIdentifiers.DWARF_MULTICANNON), false);

  // Broken cannon decaying to Nulodion (LOSE_TICKS) clears varbit 13672=0.
  const r = gunner();
  const decaying = built(r);
  decaying.age = 2489;
  runTicks(r, 1);
  assert.equal(decaying.broken, true);
  assert.ok(r.ticks[r.ticks.length - 1].includes("varbit 13672=1"));
  decaying.age = 3489;
  runTicks(r, 1);
  assert.equal(Cannon.cannonOf(r), null);
  assert.ok(r.ticks[r.ticks.length - 1].includes("varbit 13672=0"), "broken decay clears varbit 13672");
  assert.ok(r.ticks[r.ticks.length - 1].includes(Decay.LOST));
  assert.ok(r.getAttribute(Cannon.LOST_ATTRIBUTE));

  // Real PacketSender.sendVarbit: breaking flips varp 2903 bit 21 (+2097152) and never touches varp 1668 (mcannon_last_balltype).
  const realPlayer = new Player({ sendClientPacket() { return true; }, write() {} });
  realPlayer.setUsername(`realgunner${Math.random()}`);
  realPlayer.setLocation(CENTRE.clone());
  realPlayer.isRegistered = () => true;
  for (const part of Cannon.KINDS.plain.parts) realPlayer.getInventory().add(new core.Item(part, 1), false);
  realPlayer.getInventory().add(new core.Item(Items.STEEL_CANNONBALL, 30), false);
  Setup.setUp({ player: realPlayer, itemId: Items.CANNON_BASE });
  for (let i = 0; i < 11; i++) {
    World.processCycle = (World.processCycle + 1) & 0x7fffffff;
    core.TaskManager.process();
    HitQueue.processAll(World.processCycle);
  }
  const realCannon = Cannon.cannonOf(realPlayer);
  const realSender = realPlayer.getPacketSender();
  assert.equal(realSender.getVarp(2903), 0);
  assert.equal(realSender.getVarp(1668), 0);
  realCannon.age = 2489;
  World.processCycle = (World.processCycle + 1) & 0x7fffffff;
  core.TaskManager.process();
  assert.equal(realSender.getVarp(2903), 1 << 21, "varp 2903 bit 21 set on break");
  assert.equal(realSender.getVarbit(13672), 1);
  assert.equal(realSender.getVarp(1668), 0, "varp 1668 (varbit 13671) stays untouched");
  Decay.repair({ player: realPlayer, object: realCannon.object });
  assert.equal(realSender.getVarbit(12393), 1, "busy set on repair start");
  assert.equal(realSender.getVarp(3077), 1 << 16, "varp 3077 bit 16 set on repair start");
  World.processCycle = (World.processCycle + 1) & 0x7fffffff;
  core.TaskManager.process();
  assert.equal(realSender.getVarp(2903), 0, "varp 2903 bit 21 cleared on repair");
  assert.equal(realSender.getVarbit(13672), 0);
  assert.equal(realSender.getVarbit(12393), 0, "busy cleared on repair completion");
  assert.equal(realSender.getVarbit(2180), realCannon.setupTime);
  assert.equal(realSender.getVarp(1668), 0);
});

test("Decay.repair aborts and clears busy (varbit 12393) if the player teleports away, enters a private area, or dies during the 1-tick delay", () => {
  for (const [label, disrupt, recover] of [
    ["teleports away", (p) => p.setLocation(new core.Location(3222, 3218, 0)), (p, loc) => p.setLocation(loc)],
    ["enters a private area", (p) => { p.getPrivateArea = () => ({}); }, (p) => { p.getPrivateArea = () => null; }],
    ["dies (0 hitpoints)", (p) => p.setHitpoints(0), null],
  ]) {
    const p = gunner();
    const cannon = built(p);
    cannon.age = 2489;
    runTicks(p, 1);
    assert.equal(cannon.broken, true, label);
    const savedLoc = p.getLocation().clone();
    Decay.repair({ player: p, object: cannon.object });
    assert.ok(p.ticks[p.ticks.length - 1].includes("varbit 12393=1"), `${label}: busy set`);
    disrupt(p);
    runTicks(p, 1);
    assert.ok(p.ticks[p.ticks.length - 1].includes("varbit 12393=0"), `${label}: busy cleared on abort`);
    assert.equal(cannon.broken, true, `${label}: cannon stays broken`);
    assert.equal(cannon.repairPending, false, `${label}: repairPending cleared`);
    assert.ok(locAt(cannon.sw).includes(core.ObjectIdentifiers.BROKEN_MULTICANNON_2), `${label}: broken loc remains`);
    assert.equal(p.ticks[p.ticks.length - 1].includes("varbit 13672=0"), false, `${label}: broken varbit stays set`);

    if (recover) {
      recover(p, savedLoc);
      p.nextTick();
      Decay.repair({ player: p, object: cannon.object });
      runTicks(p, 1);
      assert.equal(cannon.broken, false, `${label}: subsequent valid repair succeeds`);
    }
    Cannon.forget(cannon);
  }
});

test("firing and turning area sounds play at cannon.sw (range 10), not cannon.centre", (t) => {
  const p = gunner();
  const cannon = built(p);
  spawnNpc(core.NpcIdentifiers.GIANT_BAT, 3260, 3262);
  const calls = [];
  t.mock.method(core.Sounds, "playAreaSound", (args) => calls.push(args));
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);

  Ammo.fire({ player: p, object: cannon.object });
  runTicks(p, 2);
  const fire = calls.find((c) => c.soundId === Data.SOUND.FIRE);
  const turn = calls.find((c) => c.soundId === Data.SOUND.TURN);
  assert.ok(fire && turn, "both fire (1667) and turn (2877) area sounds played");
  for (const sound of [fire, turn]) {
    assert.deepEqual(
      { x: sound.x, y: sound.y, level: sound.level, radius: sound.radius },
      { x: cannon.sw.getX(), y: cannon.sw.getY(), level: cannon.sw.getZ(), radius: 10 },
      `sound ${sound.soundId} at cannon.sw`
    );
  }
});

test("cannonball projectile flight scales as 25 + 5 * Chebyshev distance from centre to target south-west tile", (t) => {
  const p = gunner();
  const cannon = built(p);
  const sent = [];
  t.mock.method(core.Projectile.prototype, "sendProjectile", function () {
    sent.push(this.getTiming());
  });
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => false);

  const cases = [
    [core.NpcIdentifiers.GIANT_BAT, 3261, 3261, 30],     // d = 1 (diagonal) -> 25 + 5*1 = 30
    [core.NpcIdentifiers.GIANT_BAT, 3260, 3262, 35],     // d = 2 (straight N) -> 25 + 5*2 = 35
    [core.NpcIdentifiers.GIANT_BAT, 3257, 3257, 40],     // d = 3 (diagonal SW) -> 25 + 5*3 = 40
    [core.NpcIdentifiers.GREATER_DEMON, 3264, 3256, 45], // size 3, sw d = 4 -> 25 + 5*4 = 45
    [core.NpcIdentifiers.GREATER_DEMON, 3254, 3261, 55], // size 3, sw d = 6 -> 25 + 5*6 = 55
    [core.NpcIdentifiers.HELLHOUND, 3273, 3257, 90],     // size 2, sw d = 13 -> 25 + 5*13 = 90
  ];
  for (const [id, x, y, expectedEnd] of cases) {
    sent.length = 0;
    const npc = spawnNpc(id, x, y);
    Firing.shoot(cannon, p, npc);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].startCycleOffset, 0);
    assert.equal(sent[0].endCycleOffset, expectedEnd, `npc ${id} at (${x},${y}) -> endtime ${expectedEnd}`);
  }
});
