// From server/: node --test tests/warped-creatures.test.cjs (after yarn build).
//
// The warped creatures of the Poison Waste Dungeon (docs/slayer.md, Warped creatures) in a whole world: every plugin
// loaded, real players and packets, World.process ticks, hits through the engine's own queue. Where they stand, how the
// terrorbirds fight and what the crystal chime does were read off rsprox 1694 (ticks 3918-4240) and the Wiki.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { Projectile } = require("../dist/game/model/Projectile");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { ArceuusThralls } = require("../dist/game/content/combat/magic/ArceuusThralls");
const Data = require("../plugins/skills/slayer/Data.Slayer");
const Warped = require("../plugins/skills/slayer/WarpedCreatures.Slayer");
const SPAWNS = require("../data/definitions/npc-spawns.json");

const TORTOISE = 12490, BIRD = 12491, QUEST_BIRDS = [12499, 12500, 12501];
const GREATER_GHOST = 10880;
const SHOT = 2561, SHOOTS = 10439, BITES = 10453;
/** Open floor in a chamber on the upper level: nothing in the way for 10 tiles east. */
const FLOOR = { x: 1496, y: 4263, z: 1 };

let core, api, count = 0;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  api = PM.createApi("WarpedCreaturesTest");
  for (const y of [4240, 4300]) for (const x of [1480, 1520]) core.RegionManager.loadMapFiles(x, y);
  core.RegionManager.loadMapFiles(2322, 3101);
});
after(() => PM.emitServerShutdown({}));

const quest = () => QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "the_path_of_glouphrie");
const at = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY(), mobile.getLocation().getZ()];
const slayerXp = (player) => player.getSkillManager().getExperience(core.Skill.SLAYER);

function join(t, tile, { stage = 50, items = [], worn = {} } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`warped${++count}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...tile));
  assert.ok(core.World.getPlayers().add(player));
  player.needsPlacement = false;
  player.setRegistered(true);
  player.setArea(AreaManager.get(player.getLocation()));
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  for (const skill of ["HITPOINTS", "SLAYER", "ATTACK", "STRENGTH", "DEFENCE", "PRAYER", "MAGIC"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
  }
  quest().setStage(player, stage);
  items.forEach((id, slot) => player.getInventory().setItem(slot, new core.Item(id, 1)));
  for (const [slot, id] of Object.entries(worn)) player.getEquipment().setItem(Number(slot), new core.Item(id, 1));
  player.setAutoRetaliate(false);
  // As a login does: the NPCs around the player take their turns and see them.
  World.wakeRegions();
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.World.getPlayers().remove(player);
    player.setRegistered(false);
  });
  return { player, send: async (packet) => { await connection.dispatch([packet]); connection.processTurnPackets(); } };
}

function spawn(t, id, x, y, z = FLOOR.z, more = {}) {
  const npc = api.spawnNpc({ id, x, y, z, wanderRadius: 0, ...more });
  npc.__skipDefaultRespawn = true;
  t.after(() => { if (npc.isRegistered()) api.removeNpc(npc); });
  return npc;
}

function ticks(n, each = () => {}) {
  for (let i = 0; i < n; i++) { core.World.process(); if (each(i) === false) return; }
}

/** Kills `npc` in one real hit of the player's, and lets it die. */
function kill(player, npc) {
  const hit = new core.PendingHit(player, npc, core.CombatFactory.MELEE_COMBAT, { delay: 0, rollAccuracy: false });
  hit.setTotalDamage(npc.getHitpoints());
  core.CombatFactory.addPendingHit(hit);
  ticks(16, () => npc.isRegistered());
}

/** The styles an NPC attacks with, in order, from the animations it plays. */
function attacksOf(t, npc) {
  const seen = [];
  const real = npc.performAnimation.bind(npc);
  t.mock.method(npc, "performAnimation", (animation) => {
    if (animation?.getId?.() === SHOOTS) seen.push("shoots");
    if (animation?.getId?.() === BITES) seen.push("bites");
    return real(animation);
  });
  return seen;
}

test("36 terrorbirds and 15 tortoises live in the dungeon, all on open floor in multicombat", () => {
  const here = SPAWNS.filter((s) => s.name === "Warped Terrorbird" || s.name === "Warped Tortoise");
  assert.equal(here.filter((s) => s.id === TORTOISE).length, 15);
  assert.equal(here.filter((s) => s.id >= 12491 && s.id <= 12498).length, 36);
  assert.equal(here.length, 51, "and none of the quest's own birds");
  assert.equal(new Set(here.map((s) => `${s.x},${s.y},${s.level}`)).size, 51);
  for (const s of here) {
    const tile = new core.Location(s.x, s.y, s.level);
    assert.equal(core.RegionManager.blocked(tile, null), false, `${s.name} at ${s.x},${s.y},${s.level}`);
    assert.ok(AreaManager.inMulti({ getLocation: () => tile, isNpc: () => false, isPlayer: () => false, getArea: () => AreaManager.get(tile), getSize: () => 1 }), `multicombat at ${s.x},${s.y},${s.level}`);
  }
});

test("killing the dungeon's birds does nothing for The Path of Glouphrie; its own three finish the fight", (t) => {
  const { player } = join(t, [1510, 4330, 1], { stage: 44, items: [core.ItemIdentifiers.CRYSTAL_CHIME] });
  for (const id of [12491, 12492, 12493]) kill(player, spawn(t, id, 1520, 4330));
  assert.equal(quest().getStage(player), 44, "three ordinary birds");
  const own = () => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === player && QUEST_BIRDS.includes(npc.getId()));
  assert.deepEqual(own().map((npc) => npc.getId()).sort(), QUEST_BIRDS);
  for (const bird of own()) kill(player, bird);
  assert.equal(quest().getStage(player), 46);
  ticks(4);
  assert.equal(Boolean(player.getPrivateArea()), true, "the final scene has begun by itself, in its copy of the guards' room");
});

test("without a crystal chime in the inventory a warped creature takes no damage; with one it dies, on task", async (t) => {
  const I = core.ItemIdentifiers;
  for (const id of [TORTOISE, BIRD]) {
    const { player, send } = join(t, [FLOOR.x, FLOOR.y, FLOOR.z], { worn: { [core.Equipment.WEAPON_SLOT]: I.ABYSSAL_WHIP } });
    const task = [...Data.get().taskById.values()].find((entry) => entry.displayName === "Warped Creatures");
    for (const [name, value] of [["slayer_target", task.id], ["slayer_count", 50], ["slayer_count_original", 50]]) {
      player.getPacketSender().sendConfig(core.CacheDefinitions.getVarpId(name), value);
    }
    const left = () => player.getPacketSender().getVarp(core.CacheDefinitions.getVarpId("slayer_count"));
    const npc = spawn(t, id, FLOOR.x + 1, FLOOR.y);
    npc.setFlag("combat:no-regen");
    ArceuusThralls.summon(player, GREATER_GHOST, 6, 3, 10);
    ticks(2);
    const full = npc.getHitpoints(), before = slayerXp(player);
    await send({ type: "npc_option", index: npc.getIndex(), clickType: 2 });
    ticks(40, () => { player.setHitpoints(99); });
    assert.equal(player.getCombat().getTarget(), npc, "the player is fighting it");
    assert.equal(npc.getHitpoints(), full, "no chime, no damage, from the player or their thrall");
    player.getInventory().setItem(0, new core.Item(I.CRYSTAL_CHIME, 1));
    // Ordinary rolls have taken over 300 ticks for the tortoise's 200 hitpoints; the wait ends as it dies.
    ticks(1000, () => { player.setHitpoints(99); return npc.isRegistered(); });
    assert.equal(npc.isRegistered(), false, "it dies");
    assert.equal(slayerXp(player) - before, id === TORTOISE ? 200 : 150);
    assert.equal(left(), 49);
  }
});

test("a terrorbird shoots from 8 tiles away, and under Protect from Missiles comes in to bite", (t) => {
  const { player } = join(t, [FLOOR.x, FLOOR.y, FLOOR.z]);
  const bird = spawn(t, BIRD, FLOOR.x + 8, FLOOR.y);
  const attacks = attacksOf(t, bird), shots = [];
  const real = Projectile.createProjectile;
  t.mock.method(Projectile, "createProjectile", (...args) => { shots.push(args.slice(2)); return real.apply(Projectile, args); });
  ticks(12, () => attacks.length === 0);
  assert.deepEqual(attacks, ["shoots"], "found the player at 8 tiles by itself");
  assert.deepEqual(at(bird), [FLOOR.x + 8, FLOOR.y, 1], "from where it stood");
  assert.deepEqual(shots[0], [SHOT, 31, 46 + 80, 24, 34]);
  ticks(40, () => { player.setHitpoints(99); });
  assert.ok(attacks.length > 8 && attacks.every((style) => style === "shoots"), "unprayed it keeps shooting");
  assert.deepEqual(at(bird), [FLOOR.x + 8, FLOOR.y, 1], "from the same tile");
  core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_FROM_MISSILES);
  const from = attacks.length;
  ticks(30, () => { player.setHitpoints(99); });
  assert.equal(attacks[from], "shoots", "one more shot, which the prayer stops");
  assert.ok(attacks.length > from + 2);
  assert.ok(attacks.slice(from + 1).every((style) => style === "bites"), attacks.join());
  assert.deepEqual(at(bird), [FLOOR.x + 1, FLOOR.y, 1]);
  core.PrayerHandler.deactivatePrayer(player, core.PrayerHandler.PROTECT_FROM_MISSILES);
  core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_FROM_MELEE);
  const next = attacks.length;
  ticks(12, () => { player.setHitpoints(99); });
  assert.ok(attacks.length > next && attacks.slice(next).every((style) => style === "shoots"), "Protect from Melee: it shoots point blank");
});

test("a terrorbird the prayer stops comes in for a player 10 tiles from its spawn, and shoots first in its next fight", (t) => {
  const { player } = join(t, [FLOOR.x, FLOOR.y, FLOOR.z]);
  const bird = spawn(t, BIRD, FLOOR.x + 10, FLOOR.y);
  const attacks = attacksOf(t, bird);
  core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_FROM_MISSILES);
  ticks(1);
  bird.moveTo(new core.Location(FLOOR.x + 6, FLOOR.y, 1));
  bird.getCombat().attack(player);
  ticks(30, () => { player.setHitpoints(99); });
  assert.equal(attacks[0], "shoots");
  assert.ok(attacks.length > 2 && attacks.slice(1).every((style) => style === "bites"), attacks.join());
  bird.getCombat().reset();
  bird.moveTo(new core.Location(FLOOR.x + 6, FLOOR.y, 1));
  bird.getCombat().attack(player);
  const next = attacks.length;
  ticks(8, () => attacks.length === next);
  assert.equal(attacks[next], "shoots");
});

test("shots hit as hard as the bird's Ranged level allows and bites as its Strength does, whatever the prayer and the ears", (t) => {
  const ids = core.NpcIdentifiers, { MUTATED_TERRORBIRD, WARPED_TERRORBIRD_9 } = ids;
  const { PROTECT_FROM_MELEE, PROTECT_FROM_MISSILES } = core.PrayerHandler;
  // The Wiki gives one max hit; 119 shots of the quest's birds at bare ears never did more than 8 (rsprox.com 2325d95e).
  const birds = [[BIRD, { shot: 5, bite: 10 }], [WARPED_TERRORBIRD_9, { shot: 8, bite: 16 }], [MUTATED_TERRORBIRD, { shot: 8, bite: 16 }]];
  // A whole fight, every attack accurate and rolled at its top: what each style takes off a player who stands still.
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  t.mock.method(Math, "random", () => 0.999999);
  const odds = Warped.DATA.biteChance;
  t.after(() => { Warped.DATA.biteChance = odds; });
  const fight = (id, distance, { prayer = null, ears = false, biteChance = odds } = {}) => {
    Warped.DATA.biteChance = biteChance;
    const { player } = join(t, [FLOOR.x, FLOOR.y, FLOOR.z], { worn: ears ? { [core.Equipment.HEAD_SLOT]: core.ItemIdentifiers.EARMUFFS } : {} });
    if (prayer !== null) core.PrayerHandler.activatePrayerPrayerId(player, prayer);
    const bird = spawn(t, id, FLOOR.x + distance, FLOOR.y);
    assert.equal(bird.getCurrentDefinition().getMaxHit(), birds.find(([bird]) => bird === id)[1].bite, "what other readers of the Wiki's number see");
    bird.getCombat().attack(player);
    const taken = { [core.CombatType.RANGED]: new Set(), [core.CombatType.MELEE]: new Set() };
    const real = core.CombatFactory.executeHit;
    const watch = t.mock.method(core.CombatFactory, "executeHit", function (hit) {
      const result = real.apply(this, arguments);
      if (hit.getAttacker() === bird) taken[hit.getCombatType()].add(hit.getTotalDamage());
      return result;
    });
    let lost = 0;
    ticks(40, () => {
      lost = Math.max(lost, 99 - player.getHitpoints());
      player.setHitpoints(99);
      player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, false);
    });
    watch.mock.restore();
    api.removeNpc(bird);
    core.World.getPlayers().remove(player);
    // The first bite can land with the shot before it, so a tick can take more than the larger of the two.
    assert.ok(lost >= Math.max(...taken[core.CombatType.RANGED], ...taken[core.CombatType.MELEE]), "it comes off the player's hitpoints");
    return { shots: [...taken[core.CombatType.RANGED]], bites: [...taken[core.CombatType.MELEE]] };
  };
  for (const [id, { shot, bite }] of birds) {
    for (const ears of [false, true]) {
      const max = ears ? Math.floor(shot / 2) : shot;
      assert.deepEqual(fight(id, 5, { ears }), { shots: [max], bites: [] }, `${id} from afar, ears ${ears}`);
      assert.deepEqual(fight(id, 1, { ears, biteChance: 1 }), { shots: [], bites: [bite] }, `${id} next to the player, ears ${ears}`);
      assert.deepEqual(fight(id, 1, { ears, prayer: PROTECT_FROM_MELEE }), { shots: [max], bites: [] }, `${id} under Protect from Melee, ears ${ears}`);
      // The first shot, of which only bare ears let some through; then it comes in to bite.
      assert.deepEqual(fight(id, 5, { ears, prayer: PROTECT_FROM_MISSILES }), { shots: [ears ? 0 : 1], bites: [bite] }, `${id} under Protect from Missiles, ears ${ears}`);
    }
  }
});

test("terrorbirds never grow used to a player; tortoises leave everyone alone", (t) => {
  const { player } = join(t, [FLOOR.x, FLOOR.y, FLOOR.z]);
  assert.equal(PM.emitNpcAggressionTolerance(player, spawn(t, BIRD, FLOOR.x + 8, FLOOR.y)), true);
  const tortoise = spawn(t, TORTOISE, FLOOR.x + 2, FLOOR.y);
  assert.notEqual(PM.emitNpcAggressionTolerance(player, tortoise), true);
  assert.equal(tortoise.getCurrentDefinition().isAggressive(), false);
});

test("ringing the crystal chime strikes it", async (t) => {
  const { player, send } = join(t, [FLOOR.x, FLOOR.y, FLOOR.z], { items: [core.ItemIdentifiers.CRYSTAL_CHIME, core.ItemIdentifiers.BONES] });
  const animations = [];
  t.mock.method(player, "performAnimation", (animation) => { animations.push(animation.getId()); });
  await send({ type: "inventory_action", itemId: core.ItemIdentifiers.CRYSTAL_CHIME, slot: 0, widgetId: 149 << 16, option: "Ring", optionIndex: 4 });
  ticks(1);
  assert.deepEqual(animations, [10433]);
  await send({ type: "inventory_action", itemId: core.ItemIdentifiers.BONES, slot: 1, widgetId: 149 << 16, option: "Bury", optionIndex: 2 });
  ticks(4);
  assert.equal(player.getInventory().contains(core.ItemIdentifiers.BONES), false, "other items keep their own options");
  assert.equal(animations.filter((id) => id === 10433).length, 1);
});

test("the sewer's exit leads back to its entrance", async (t) => {
  const { player, send } = join(t, [1473, 4238, 0]);
  await send({ type: "object_option", id: 49756, x: 1472, y: 4238, clickType: 1, action: "Exit" });
  ticks(6, () => at(player)[0] < 2000);
  assert.deepEqual(at(player), [2321, 3101, 0]);
});

test("the gate to the quest's last chamber opens from both sides, during the quest and after it", async (t) => {
  // rsprox 1694 tick 4073: a blocker on the gate's tile, its open leaf (49892) past the edge, synth 69.
  const gate = { type: "object_option", id: 49889, x: 1506, y: 4319, clickType: 1, action: "Open" };
  const leaf = () => core.MapObjects.get(49892, new core.Location(1507, 4319, 1), null) != null;
  const sounds = t.mock.method(core.Sounds, "sendSound", () => {});
  for (const stage of [44, 46, 50]) {
    // Where the quest's fight takes place, and where a player who logged out in there comes back.
    const { player, send } = join(t, [1510, 4322, 1], { stage });
    const walk = (n) => ticks(n, () => { player.setHitpoints(99); });
    walk(1);
    sounds.mock.resetCalls();
    await send(gate);
    let opened = false;
    ticks(12, () => { player.setHitpoints(99); opened ||= leaf(); return !(opened && at(player)[0] === 1506); });
    assert.equal(opened, true, `stage ${stage}: the gate opens`);
    assert.deepEqual(at(player), [1506, 4319, 1], `stage ${stage}: out into the corridor`);
    assert.equal(sounds.mock.calls.filter(({ arguments: [to, sound] }) => to === player && sound.getId() === 69).length, 1);
    walk(3);
    assert.equal(leaf(), false, "the gate shuts behind them");
    // On into the corridor: nothing puts them back inside, and the quest's birds leave them alone there.
    await send({ type: "move", worldX: 1504, worldY: 4319, modifierFlags: 0, run: false });
    walk(5);
    const birds = [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === player && QUEST_BIRDS.includes(npc.getId()));
    assert.equal(birds.length, stage === 44 ? 3 : 0);
    const attacks = birds.map((npc) => attacksOf(t, npc));
    walk(20);
    assert.deepEqual(at(player), [1504, 4319, 1]);
    assert.deepEqual(attacks.flat(), [], "the corridor is out of the birds' reach");
    await send(gate);
    walk(8);
    assert.deepEqual(at(player), [1507, 4319, 1], `stage ${stage}: and back in`);
  }
});
