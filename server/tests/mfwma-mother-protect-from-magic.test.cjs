// Run after `yarn build`: node --test tests/mfwma-mother-protect-from-magic.test.cjs
// Wiki (Mother; Protection prayers): Mother protects against the last style used until the Fire of Domination is
// out, then only against Magic ("Once he has switched to Protect From Magic, you have successfully put out the fire").
// The fight here starts with the fire out, but spawned his Protect from Melee form praying nothing. Real engine: every
// plugin loaded, a real Player logging in at stage 170, the Mother the quest spawns, and real hits through the queue.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { World } = require("../dist/game/World");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { CombatMethod } = require("../dist/game/content/combat/method/CombatMethod");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { PrayerHandler } = require("../dist/game/content/PrayerHandler");

let core, next = 9670;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const mfwma = () => require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === "making_friends_with_my_arm");
const method = (type) => new (class extends CombatMethod { type() { return type; } hits() { return []; } })();

function loggedInAt(t, stage, x, y, z) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("mfwma" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(x, y, z)); p.needsPlacement = false;
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  t.after(() => { core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  mfwma().setStage(p, stage);
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  return p;
}

function spawned(id, owner) {
  const npc = [...World.getNpcs()].find((n) => n?.getId?.() === id && n.isRegistered?.() !== false && n.getOwner?.() === owner
    && n.getLocation().getDistance(owner.getLocation()) <= 12);
  assert.ok(npc, `the quest spawned NPC ${id}`);
  return npc;
}

/** A 10 hit of `type` from the player, queued and played until it lands; the damage dealt. */
function dealt(t, attacker, npc, type) {
  let cycle = 1000;
  t.mock.method(World, "getProcessCycle", () => cycle);
  npc.setHitpoints(200);
  CombatFactory.addPendingHit(new PendingHit(attacker, npc, method(type), { delay: 1, damage: 10, rollAccuracy: false }));
  const hp = npc.getHitpoints();
  for (let i = 0; i <= 3; i++) npc.getCombat().getHitQueue().process(cycle++);
  t.mock.restoreAll();
  return hp - npc.getHitpoints();
}

test("with the fire out Mother is his Protect from Magic form: magic does nothing, melee and ranged land", (t) => {
  const p = loggedInAt(t, 170, 2873, 3934, 0);
  const mother = spawned(8430, p);
  assert.equal(PrayerHandler.isActivated(mother, PrayerHandler.PROTECT_FROM_MAGIC), true);
  assert.equal(!!PrayerHandler.isActivated(mother, PrayerHandler.PROTECT_FROM_MELEE), false);
  assert.equal(dealt(t, p, mother, CombatType.MAGIC), 0, "magic blocked");
  assert.equal(dealt(t, p, mother, CombatType.MELEE), 10);
  assert.equal(dealt(t, p, mother, CombatType.RANGED), 10);
});

// Wiki (Mother; the quest's page): with the Fire of Domination lit he is immune to any damage. Don't Know What's death leads up to him, and
// Quest Helper shows the buckets, the water and the fire only while he is there. Putting it out: weiss-shore-cave.test.cjs.
test("Mother waits in his hall while the fire burns, unhurt by anything", (t) => {
  const p = loggedInAt(t, 160, 2868, 3933, 0);
  const lit = spawned(8428, p);
  for (const type of [CombatType.MELEE, CombatType.RANGED, CombatType.MAGIC]) assert.equal(dealt(t, p, lit, type), 0);
});

test("killing that Mother finishes the fight", (t) => {
  const p = loggedInAt(t, 170, 2873, 3934, 0);
  const mother = spawned(8430, p);
  const at = mother.getLocation();
  PM.emitNpcDeath({ npc: mother, npcId: mother.getId(), killer: p, location: { x: at.getX(), y: at.getY(), z: at.getZ() } });
  assert.equal(mfwma().getStage(p), 175);
});

// ---- The fights' own mechanics (Wiki, Making Friends with My Arm / Mother) -----------------------------

/** Ticks the engine's tasks and the player's hit queue, as their own turn would. */
function ticks(p, count) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    p.getCombat().getHitQueue().process(core.World.processCycle);
  }
}

const graphics = (p) => p.__graphics ?? (p.__graphics = []);
function recordGraphics(t, p) {
  const send = p.getPacketSender().sendGraphic.bind(p.getPacketSender());
  t.mock.method(p.getPacketSender(), "sendGraphic", (graphic, where) => {
    graphics(p).push({ id: graphic.getId(), cycle: core.World.processCycle, x: where.getX(), y: where.getY() });
    return send(graphic, where);
  });
}

// Wiki: "When doing the attacks that hit through protection prayers, two boulders are thrown: one where the player is standing ... If
// you successfully dodge the one that is thrown where you are standing then you will not take damage from it, so he can be beaten by
// running around the arena". The throw marks the tile it is aimed at (my2arm_snowball) and lands there (my2arm_snowhit).
test("Mother's aimed boulder is marked on the player's tile before it lands, and moving off dodges it", (t) => {
  const p = loggedInAt(t, 170, 2873, 3934, 0);
  const mother = spawned(8430, p);
  mother.getCombat().reset();
  recordGraphics(t, p);
  const hitpoints = p.getHitpoints();
  for (let i = 0; i < 400 && !graphics(p).some((g) => g.id === 1615); i++) ticks(p, 1);
  const mark = graphics(p).find((g) => g.id === 1615);
  assert.ok(mark, "the boulder is telegraphed");
  assert.deepEqual([mark.x, mark.y], [2873, 3934], "on the tile the player stands on");
  p.setLocation(new core.Location(2873, 3933, 0));
  ticks(p, 4);
  const impact = graphics(p).find((g) => g.id === 1616);
  assert.ok(impact, "it lands");
  assert.deepEqual([impact.x, impact.y], [2873, 3934], "where it was aimed, not where the player went");
  assert.equal(p.getHitpoints(), hitpoints, "a dodged boulder does nothing");
});

test("a player who stays on the marked tile is hit by the boulder, protection prayer or not", (t) => {
  const p = loggedInAt(t, 170, 2873, 3934, 0);
  const mother = spawned(8430, p);
  mother.getCombat().reset();
  recordGraphics(t, p);
  p.setPrayerActive(PrayerHandler.PROTECT_FROM_MISSILES, true);
  const hitpoints = p.getHitpoints();
  for (let i = 0; i < 400 && !graphics(p).some((g) => g.id === 1616); i++) ticks(p, 1);
  assert.ok(graphics(p).some((g) => g.id === 1616), "it lands");
  ticks(p, 2);
  assert.ok(p.getHitpoints() < hitpoints, "through Protect from Missiles (Wiki)");
});

// Wiki (Mother): "his melee attack will drain your prayer and stun you". It is her ordinary melee, not a special of its own.
test("Mother's melee that lands drains prayer and stuns, whatever the damage", (t) => {
  const p = loggedInAt(t, 170, 2873, 3934, 0);
  const mother = spawned(8430, p);
  const prayer = p.getSkillManager().getCurrentLevel(core.Skill.PRAYER);
  CombatFactory.addPendingHit(new PendingHit(mother, p, method(CombatType.MELEE), { delay: 0, damage: 0, rollAccuracy: false }));
  ticks(p, 2);
  assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.PRAYER), prayer - 10, "10 prayer points");
  assert.equal(p.getTimers().has(core.TimerKey.STUN), true, "stunned");
  const drained = p.getSkillManager().getCurrentLevel(core.Skill.PRAYER);
  CombatFactory.addPendingHit(new PendingHit(mother, p, method(CombatType.RANGED), { delay: 0, damage: 0, rollAccuracy: false }));
  ticks(p, 2);
  assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.PRAYER), drained, "her ranged attack drains nothing");
});

// The Wiki's dodge is stepping off the mark; a stunned player cannot, so a stun landing while a boulder is in the air calls
// it off (Ours).
test("a boulder in the air when Mother's melee stuns the player does not land", (t) => {
  const p = loggedInAt(t, 170, 2873, 3934, 0);
  const mother = spawned(8430, p);
  mother.getCombat().reset();
  recordGraphics(t, p);
  const hitpoints = p.getHitpoints();
  for (let i = 0; i < 400 && !graphics(p).some((g) => g.id === 1615); i++) ticks(p, 1);
  assert.ok(graphics(p).some((g) => g.id === 1615), "a boulder is thrown");
  CombatFactory.addPendingHit(new PendingHit(mother, p, method(CombatType.MELEE), { delay: 0, damage: 0, rollAccuracy: false }));
  ticks(p, 4);
  assert.equal(p.getTimers().has(core.TimerKey.STUN), true, "stunned on the mark");
  assert.deepEqual(graphics(p).filter((g) => g.id === 1616), [], "the boulder never lands");
  assert.equal(p.getHitpoints(), hitpoints);
});

// Ours: the specials are thrown only in the fight rooms and only within 10 tiles of the boss's footprint.
test("a boulder is thrown only within reach of the boss", (t) => {
  const p = loggedInAt(t, 155, 2836, 10350, 0); // the Weiss prison, across it from Don't Know What
  const dkw = [...World.getNpcs()].find((n) => n?.getId?.() === 8439 && n.getOwner?.() === p);
  assert.ok(dkw, "the quest spawned Don't Know What for the player");
  recordGraphics(t, p);
  ticks(p, 40);
  assert.deepEqual(graphics(p).filter((g) => g.id === 1615), [], "no boulder from across the prison");
  p.setLocation(new core.Location(2850, 10335, 0));
  ticks(p, 13);
  assert.ok(graphics(p).some((g) => g.id === 1615), "within reach he throws");
});

test("leaving Mother's hall for the town ends the boulders", (t) => {
  const p = loggedInAt(t, 170, 2873, 3934, 0);
  spawned(8430, p);
  recordGraphics(t, p);
  ticks(p, 1);
  p.setLocation(new core.Location(2873, 3946, 0)); // Weiss town, just north of the hall
  ticks(p, 40);
  assert.deepEqual(graphics(p).filter((g) => g.id === 1615), [], "no boulder outside the hall");
});

// Wiki: "You cannot teleport out of this fight until the Fire of Domination is extinguished" - the fight, not the town.
test("the teleport lock is the two fight rooms only", (t) => {
  const p = loggedInAt(t, 165, 2851, 3933, 0); // Weiss town, west of Mother's hall
  const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
  const away = new core.Location(3222, 3218, 0);
  assert.equal(TeleportHandler.destinationAllowed(p, away), true, "the town lets a teleport start");
  p.setLocation(new core.Location(2869, 3935, 0));
  assert.equal(TeleportHandler.destinationAllowed(p, away), false, "the hall does not while the fire burns");
});

test("a change of Mother's protection turns the same NPC, keeping the player's target", (t) => {
  const p = loggedInAt(t, 160, 2873, 3934, 0);
  const mother = spawned(8428, p);
  p.getCombat().setTarget(mother);
  assert.equal(dealt(t, p, mother, CombatType.RANGED), 0, "the fire burns: the hit does nothing");
  assert.equal(mother.getId(), 8429, "his Protect from Missiles form");
  assert.equal(PrayerHandler.isActivated(mother, PrayerHandler.PROTECT_FROM_MISSILES), true, "praying it");
  assert.equal(!!PrayerHandler.isActivated(mother, PrayerHandler.PROTECT_FROM_MELEE), false);
  assert.equal(p.getCombat().getTarget(), mother, "still the same troll");
  assert.equal(mother.getHitpoints(), 200, "hitpoints kept");
});
