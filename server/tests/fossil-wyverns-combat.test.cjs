// Fossil Island wyverns fought on the real map with the real NPC definitions and plugins, ticked the way
// tests/safespot-combat.test.cjs ticks a fight: graphics, the spit's four splats, landing ticks, the
// breath's shield and prayer lines, and the icy-breath freeze that stops the player attacking.
// Live values are the reviewer's reading of rsprox 3038/3040 (rev 231) and 1843/1857 (rev 227); see
// docs/fossil-wyverns.md.
//
// Run after `yarn build`: node --test tests/fossil-wyverns-combat.test.cjs
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");
const core = PluginManager.getCoreApi();
const IcyBreath = require("../plugins/bosses/wyvern/IcyBreath.Wyvern");

const SPAWNS = require("../data/definitions/npc-spawns.json");
const ID = {
  spitting: core.NpcIdentifiers.SPITTING_WYVERN,
  taloned: core.NpcIdentifiers.TALONED_WYVERN,
  ancient: core.NpcIdentifiers.ANCIENT_WYVERN,
  skeletal: core.NpcIdentifiers.SKELETAL_WYVERN,
};
const SHIELD_SLOT = 5;
const ROLL = { ranged: 0.1, breath: 0.99 };

/** The first spawn of `id` in npc-spawns.json: the tile the server spawns it on. */
function spawnOf(id) {
  const spawn = (Array.isArray(SPAWNS) ? SPAWNS : Object.values(SPAWNS)).find((entry) => entry.id === id);
  return new core.Location(spawn.x, spawn.y, spawn.level ?? 0);
}

before(async () => {
  await CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
  for (const id of Object.values(ID)) {
    const at = spawnOf(id);
    core.RegionManager.loadMapFiles(at.getX(), at.getY());
  }
  require("../plugins/bosses/FossilWyverns.plugin").register(PluginManager.createApi("FossilWyverns"));
  require("../plugins/bosses/SkeletalWyvern.plugin").register(PluginManager.createApi("SkeletalWyvern"));
});

/** A walkable tile `gap` tiles from the npc's spawn, along any straight line. */
function standFor(npcAt, size, gap) {
  for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
    const x = dx > 0 ? npcAt.getX() + size - 1 + gap : dx < 0 ? npcAt.getX() - gap : npcAt.getX();
    const y = dy > 0 ? npcAt.getY() + size - 1 + gap : dy < 0 ? npcAt.getY() - gap : npcAt.getY();
    if ((core.RegionManager.getClipping(x, y, 0, null) & 0x1280100) === 0) return new core.Location(x, y, 0);
  }
  throw new Error("no open tile");
}

/**
 * The wyvern on its real spawn tile, a player `gap` tiles away. `random` pins Math.random (a number,
 * or a function), so the attack choice and the rolls are fixed.
 */
function scene(t, { npc: npcId, gap = 3, random = ROLL.breath, magic = 99, shield = -1, prayer = false } = {}) {
  let cycle = 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const tasks = [];
  t.mock.method(core.TaskManager, "submit", (task) => { task.setRunning(true); if (task.isImmediate()) task.execute(); tasks.push(task); });
  t.mock.method(Math, "random", typeof random === "function" ? random : () => random);

  const npcAt = spawnOf(npcId);
  const npc = core.NPC.create(npcId, npcAt);
  npc.isRegistered = () => true;
  npc.setNeedsPlacement(false);
  npc.setHitpoints(5000);
  npc.getMovementQueue().setBlockMovement(true);

  const player = new Player(null);
  player.setUsername("fossil-wyverns");
  const sent = [];
  const sender = new Proxy({}, { get: (_, name) => (...args) => { sent.push([cycle, name, ...args]); return sender; } });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true, processPackets: () => {} });
  const messages = [];
  t.mock.method(player, "sendMessage", (text) => messages.push([cycle, text]));
  player.setLocation(standFor(npcAt, npc.getSize(), gap));
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.setAutoRetaliate?.(false);
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setMaxLevel(skill, 99);
    player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  for (const skill of [core.Skill.MAGIC, core.Skill.DEFENCE]) {
    player.getSkillManager().setMaxLevel(skill, magic);
    player.getSkillManager().setCurrentLevel(skill, magic, false);
  }
  if (shield > 0) player.getEquipment().setItem(SHIELD_SLOT, new core.Item(shield, 1));
  if (prayer) {
    const PrayerHandler = PluginManager.createApi("FossilWyvernsTest").getPrayerHandler();
    t.mock.method(PrayerHandler, "isActivated", (p, prayerId) => p === player && prayerId === PrayerHandler.PROTECT_FROM_MAGIC);
  }

  const npcAnimations = [], npcGraphics = [], playerGraphics = [], projectiles = [], splats = [];
  const animate = npc.performAnimation.bind(npc);
  t.mock.method(npc, "performAnimation", (animation) => { npcAnimations.push([cycle, animation.getId()]); animate(animation); });
  t.mock.method(npc, "performGraphic", (graphic) => npcGraphics.push([cycle, graphic.id, graphic.height, graphic.delay]));
  t.mock.method(player, "performGraphic", (graphic) => graphic && playerGraphics.push([cycle, graphic.id, graphic.height, graphic.delay]));
  t.mock.method(core.Projectile.prototype, "sendProjectile", function () { projectiles.push([cycle, this]); });
  const addTickHit = player.addTickHit.bind(player);
  t.mock.method(player, "addTickHit", (hit) => { splats.push([cycle, hit.getDamage()]); return addTickHit(hit); });

  function tick() {
    cycle++;
    for (let i = tasks.length - 1; i >= 0; i--) {
      const task = tasks[i];
      if (!task.tick()) tasks.splice(i, 1);
    }
    npc.process();
    const combat = player.getCombat(), movement = player.getMovementQueue();
    combat.getHitQueue().process(cycle);
    player.getTimers().process();
    movement.beginCycle();
    if (combat.hasPendingWork()) combat.preMovementProcess();
    if (movement.hasPendingWork()) movement.process();
    if (combat.hasPendingWork()) combat.postMovementProcess();
  }
  t.after(() => {
    core.World.unregisterNpcPosition(npc);
    core.World.unregisterPlayerPosition(player);
  });
  /** Ticks until the wyvern's first attack; returns that attack's cycle. */
  function firstAttack() {
    npc.getCombat().attack(player);
    for (let i = 0; i < 10 && npcAnimations.length === 0; i++) tick();
    assert.ok(npcAnimations.length > 0, "the wyvern attacked");
    return npcAnimations[0][0];
  }
  return {
    player, npc, sent, messages, npcAnimations, npcGraphics, playerGraphics, projectiles, splats, tick, firstAttack,
    ticks: (count) => { for (let i = 0; i < count; i++) tick(); },
    spam: () => sent.filter(([, name, type]) => name === "sendTypedMessage" && type === core.ChatType.SPAM).map(([at, , , text]) => [at, text]),
    sounds: () => sent.filter(([, name]) => name === "sendSoundEffect").map(([at, , id, , delay]) => [at, id, delay]),
  };
}

test("breath, small wyvern: seq 7657, spotanim 501 h240 d1 on the wyvern, no projectile, impact 502 sent at once", (t) => {
  const s = scene(t, { npc: ID.taloned, random: ROLL.breath });
  const at = s.firstAttack();
  assert.deepEqual(s.npcAnimations[0], [at, 7657]);
  assert.deepEqual(s.npcGraphics, [[at, 501, 240, 1]]);
  assert.equal(s.projectiles.length, 0, "the breath is not a projectile");
  assert.equal(s.playerGraphics.length, 1);
  const [impactAt, impactId, , impactDelay] = s.playerGraphics[0];
  assert.deepEqual([impactAt, impactId], [at, 502]);
  assert.ok(impactDelay >= 61 && impactDelay <= 81, `impact delay ${impactDelay}`);
  assert.deepEqual(s.sounds().filter(([cycle]) => cycle === at).map(([, id, delay]) => [id, delay]), [[586, 0], [170, 0]]);
});

test("breath, Ancient: spotanim 1392 at height 320 on the wyvern, never a projectile", (t) => {
  const s = scene(t, { npc: ID.ancient, random: ROLL.breath });
  const at = s.firstAttack();
  assert.deepEqual(s.npcGraphics, [[at, 1392, 320, 1]]);
  assert.equal(s.projectiles.length, 0);
});

test("typeless ranged: seq 7657 and projectile 500 (start 51, end 66-71, angle 0, heights 60 -> 31)", (t) => {
  const s = scene(t, { npc: ID.taloned, random: ROLL.ranged, gap: 3 });
  const at = s.firstAttack();
  assert.deepEqual(s.npcAnimations[0], [at, 7657]);
  assert.equal(s.npcGraphics.length, 0);
  assert.equal(s.projectiles.length, 1);
  const [sentAt, projectile] = s.projectiles[0];
  assert.equal(sentAt, at);
  assert.equal(projectile.projectileId, 500);
  const timing = projectile.getTiming();
  assert.equal(timing.startCycleOffset, 51);
  assert.ok(timing.endCycleOffset >= 66 && timing.endCycleOffset <= 71, `end ${timing.endCycleOffset}`);
  assert.deepEqual([projectile.startHeight, projectile.endHeight, projectile.angle], [60, 31, 0]);
  assert.ok(!s.projectiles.some(([, p]) => p.projectileId === 1392), "1392 is never a projectile");
});

test("Ancient's typeless shot leaves from height 80", (t) => {
  const s = scene(t, { npc: ID.ancient, random: ROLL.ranged, gap: 3 });
  s.firstAttack();
  assert.deepEqual([s.projectiles[0][1].projectileId, s.projectiles[0][1].startHeight], [500, 80]);
});

test("spit: seq 7653, spotanim 1393 d1, projectile 1394; landed, four equal splats 4 ticks after the attack", (t) => {
  // The first roll (0.1) picks the spit; every later roll is pinned, so the accuracy roll lands against
  // Defence 1 and the splat value is fixed: 0.6 -> 1, 0.95 -> 2. Four equal splats are one value.
  for (const [random, value] of [[0.6, 1], [0.95, 2]]) {
    const s = scene(t, { npc: ID.spitting, random: (() => { let first = true; return () => { if (first) { first = false; return ROLL.ranged; } return random; }; })(), magic: 1, gap: 3 });
    const at = s.firstAttack();
    assert.deepEqual(s.npcAnimations[0], [at, 7653]);
    assert.deepEqual(s.npcGraphics, [[at, 1393, 0, 1]]);
    const [, projectile] = s.projectiles[0];
    assert.equal(projectile.projectileId, 1394);
    const timing = projectile.getTiming();
    assert.equal(timing.startCycleOffset, 120);
    assert.ok(timing.endCycleOffset >= 135 && timing.endCycleOffset <= 145, `end ${timing.endCycleOffset}`);
    assert.deepEqual([projectile.startHeight, projectile.endHeight, projectile.angle], [0, 0, 0]);
    s.ticks(6);
    const landed = s.splats.filter(([cycle]) => cycle <= at + 6);
    assert.deepEqual(landed, [[at + 4, value], [at + 4, value], [at + 4, value], [at + 4, value]]);
  }
});

test("spit: a miss is one 0", (t) => {
  // 0.1 picks the spit; every later roll 0 makes the accuracy roll fail (0 > 0 is false).
  let first = true;
  const s = scene(t, { npc: ID.spitting, random: () => { if (first) { first = false; return ROLL.ranged; } return 0; }, gap: 3 });
  const at = s.firstAttack();
  s.ticks(6);
  assert.deepEqual(s.splats.filter(([cycle]) => cycle <= at + 6), [[at + 4, 0]]);
});

test("spit: Protect from Missiles blocks all four splats", (t) => {
  let first = true;
  const s = scene(t, { npc: ID.spitting, random: () => { if (first) { first = false; return ROLL.ranged; } return 0.95; }, magic: 1, gap: 3 });
  const PrayerHandler = PluginManager.createApi("FossilWyvernsTest").getPrayerHandler();
  t.mock.method(PrayerHandler, "isActivated", (p, prayerId) => p === s.player && prayerId === PrayerHandler.PROTECT_FROM_MISSILES);
  const at = s.firstAttack();
  s.ticks(6);
  const landed = s.splats.filter(([cycle]) => cycle <= at + 6);
  assert.equal(landed.length, 4);
  assert.ok(landed.every(([, damage]) => damage === 0), JSON.stringify(landed));
});

test("a bare breath that freezes: 'You've been frozen!' a tick later, the damage after, the target dropped", (t) => {
  // Magic and Defence 1: the wyvern's Magic roll beats the player's Magic defence roll.
  const s = scene(t, { npc: ID.taloned, random: ROLL.breath, magic: 1 });
  const at = s.firstAttack();
  s.player.getCombat().attack(s.npc);
  assert.equal(s.player.getCombat().getTarget(), s.npc);
  s.ticks(3);
  assert.deepEqual(s.messages.filter(([, text]) => text === IcyBreath.MESSAGES.frozen), [[at + 1, IcyBreath.MESSAGES.frozen]]);
  assert.ok(s.player.getTimers().has(core.TimerKey.FREEZE));
  assert.equal(s.player.getCombat().getTarget(), null, "the freeze drops the player's target");
  const breath = s.splats.find(([cycle]) => cycle > at);
  assert.ok(breath && breath[0] > at + 1, `the damage lands after the freeze (${breath?.[0]} vs ${at + 1})`);
  assert.deepEqual(s.spam(), [], "no shield or prayer line on a bare breath");
});

test("a frozen player can't attack: 'You're frozen and can't move!', no target; after the thaw they can", (t) => {
  const s = scene(t, { npc: ID.taloned, random: ROLL.breath, magic: 1 });
  const at = s.firstAttack();
  s.ticks(2);
  s.npc.getCombat().reset(); // stop further breaths
  assert.ok(IcyBreath.frozenByBreath(PluginManager.createApi("FossilWyvernsTest"), s.player));
  assert.equal(core.CombatFactory.canAttackPermission(s.player, s.npc, true, core.CombatFactory.getMethod(s.player)), CanAttackResponse.CANT_ATTACK_IN_AREA);
  s.player.getCombat().attack(s.npc);
  s.tick();
  assert.equal(s.player.getCombat().getTarget(), null);
  assert.ok(s.messages.some(([cycle, text]) => cycle === s.messages.at(-1)[0] && text === IcyBreath.MESSAGES.frozenAttack));
  // Thawed: 11 ticks from the freeze at at + 1.
  while (s.player.getTimers().has(core.TimerKey.FREEZE)) s.tick();
  assert.ok(core.World.getProcessCycle() <= at + 1 + IcyBreath.FREEZE_TICKS + 1);
  s.player.getCombat().attack(s.npc);
  s.tick();
  assert.equal(s.player.getCombat().getTarget(), s.npc, "attacks again once thawed");
});

test("an ice spell's freeze still lets the player attack: only the breath's freeze refuses", (t) => {
  const s = scene(t, { npc: ID.taloned, random: ROLL.ranged });
  core.CombatFactory.freezeTicks(s.player, 10, null, null, "ice");
  assert.ok(s.player.getTimers().has(core.TimerKey.FREEZE));
  assert.equal(core.CombatFactory.canAttackPermission(s.player, s.npc, true), CanAttackResponse.CAN_ATTACK);
});

test("a high Magic defence resists the bare freeze; Protect from Magic gets no 1 in 7 of its own", (t) => {
  // Magic and Defence 99: the wyvern's roll (Magic 90) can't beat the player's at an equal pin.
  const bare = scene(t, { npc: ID.taloned, random: ROLL.breath, magic: 99 });
  bare.firstAttack();
  bare.ticks(3);
  assert.ok(!bare.player.getTimers().has(core.TimerKey.FREEZE));

  // With the prayer and a low Magic defence the roll is the same Magic roll: frozen.
  const prayed = scene(t, { npc: ID.taloned, random: ROLL.breath, magic: 1, prayer: true });
  prayed.firstAttack();
  prayed.ticks(3);
  assert.ok(prayed.player.getTimers().has(core.TimerKey.FREEZE), "the prayer is no 1 in 7");
});

test("shield and prayer lines are spam messages on the breath's tick; a shield freezes 1 in 7", (t) => {
  const shieldId = core.ItemIdentifiers.ELEMENTAL_SHIELD;
  // 0.99 also rolls 6 of 0-6 for the shield: no freeze, whatever the Magic defence.
  const shield = scene(t, { npc: ID.taloned, random: ROLL.breath, magic: 1, shield: shieldId });
  const at = shield.firstAttack();
  shield.ticks(3);
  assert.deepEqual(shield.spam(), [[at, IcyBreath.MESSAGES.shield]]);
  assert.ok(!shield.player.getTimers().has(core.TimerKey.FREEZE));

  const prayer = scene(t, { npc: ID.taloned, random: ROLL.breath, magic: 99, prayer: true });
  const prayerAt = prayer.firstAttack();
  assert.deepEqual(prayer.spam(), [[prayerAt, IcyBreath.MESSAGES.prayer]]);
});

test("a breath shield freezes on a 0 of 0-6, 1 time in 7", (t) => {
  let first = true;
  const s = scene(t, { npc: ID.taloned, random: () => { if (first) { first = false; return ROLL.breath; } return 0; }, magic: 99, shield: core.ItemIdentifiers.ELEMENTAL_SHIELD });
  s.firstAttack();
  s.ticks(3);
  assert.ok(s.player.getTimers().has(core.TimerKey.FREEZE), "frozen through the shield, whatever the Magic defence");
  const api = PluginManager.createApi("FossilWyvernsTest");
  t.mock.method(Math, "random", () => 0);
  const rolls = Array.from({ length: 7 }, (_, i) => {
    t.mock.method(Math, "random", () => (i + 0.5) / 7);
    return IcyBreath.rollsFreeze(api, s.npc, s.player, "Elemental shield");
  });
  assert.deepEqual(rolls, [true, false, false, false, false, false, false]);
});

test("the spit's splats come 4 ticks out for an end up to 145, 5 for 150 (captured)", () => {
  const { landingTicks } = require("../plugins/bosses/FossilWyverns.plugin")._test;
  assert.deepEqual([135, 140, 145, 150].map(landingTicks), [4, 4, 4, 5]);
});

test("the ancient wyvern shield never freezes", (t) => {
  const s = scene(t, { npc: ID.taloned, random: () => 0.99, magic: 1, shield: core.ItemIdentifiers.ANCIENT_WYVERN_SHIELD });
  s.firstAttack();
  s.ticks(3);
  assert.ok(!s.player.getTimers().has(core.TimerKey.FREEZE));
});

test("skeletal wyverns share the freeze rule: a frozen player can't attack", (t) => {
  // 0.99 out of melee range within 5 tiles: the breath.
  const s = scene(t, { npc: ID.skeletal, random: ROLL.breath, magic: 1, gap: 3 });
  const at = s.firstAttack();
  s.ticks(2);
  assert.deepEqual(s.messages.filter(([, text]) => text === IcyBreath.MESSAGES.frozen), [[at + 1, IcyBreath.MESSAGES.frozen]]);
  s.npc.getCombat().reset();
  s.player.getCombat().attack(s.npc);
  s.tick();
  assert.equal(s.player.getCombat().getTarget(), null);
  assert.ok(s.messages.some(([, text]) => text === IcyBreath.MESSAGES.frozenAttack));
});

for (const [species, npc, gaps] of [["Taloned", ID.taloned, [1, 2, 3, 4, 5, 6]], ["Ancient", ID.ancient, [1, 2, 3, 4]]]) {
  for (const gap of gaps) {
    test(`breath timing: ${species} gap ${gap}, five cycles per tile, damage at +2`, (t) => {
      const s = scene(t, { npc, gap, random: ROLL.breath });
      const at = s.firstAttack();
      const distance = core.Projectile.flightDistance(core.Projectile.centreOf(s.npc), s.player.getLocation(), s.player);
      assert.equal(s.playerGraphics[0][3], 51 + 5 * distance);
      s.npc.getCombat().reset();
      s.ticks(3);
      assert.equal(s.splats[0]?.[0], at + 2);
    });
  }
}

for (const npc of [ID.taloned, ID.skeletal]) {
  test(`teleport between breath windup and impact (${npc}) skips freeze and damage through arrival`, (t) => {
    const s = scene(t, { npc, random: ROLL.breath, magic: 1 });
    s.firstAttack();
    s.npc.getCombat().reset();
    const destination = new core.Location(3222, 3218, 0);
    core.TeleportHandler.teleport(s.player, destination, core.TeleportType.NORMAL, false);
    assert.equal(s.player.isUntargetable(), true);
    s.tick();
    assert.equal(s.player.getTimers().has(core.TimerKey.FREEZE), false, "no freeze during teleport");
    assert.ok(!s.messages.some(([, text]) => text === IcyBreath.MESSAGES.frozen));
    s.ticks(3);
    assert.ok(s.player.getLocation().equals(destination), "real teleport task arrived");
    assert.equal(s.player.isUntargetable(), false);
    assert.equal(s.player.getTimers().has(core.TimerKey.FREEZE), false, "no freeze on arrival");
    assert.deepEqual(s.splats, [], "pending breath damage was discarded");
  });
}

test("placement between breath windup and freeze skips the stale freeze", (t) => {
  const s = scene(t, { npc: ID.taloned, random: ROLL.breath, magic: 1 });
  s.firstAttack();
  s.npc.getCombat().reset();
  s.player.moveTo(s.player.getLocation().transform(1, 0));
  assert.equal(s.player.isUntargetable(), false);
  assert.equal(s.player.isNeedsPlacement(), true);
  s.tick();
  assert.equal(s.player.getTimers().has(core.TimerKey.FREEZE), false);
  assert.ok(!s.messages.some(([, text]) => text === IcyBreath.MESSAGES.frozen));
});

test("owned cannon keeps firing and dealing damage while its owner is breath-frozen", (t) => {
  const s = scene(t, { npc: ID.skeletal, random: ROLL.breath, magic: 1 });
  const api = PluginManager.createApi("FrozenCannonTest");
  const Cannon = require("../plugins/items/dwarfcannon/Common.DwarfCannon");
  const Setup = require("../plugins/items/dwarfcannon/Setup.DwarfCannon");
  const Ammo = require("../plugins/items/dwarfcannon/Ammo.DwarfCannon");
  const Firing = require("../plugins/items/dwarfcannon/Firing.DwarfCannon");
  Cannon.init(api);
  const rollAccuracy = core.AccuracyFormulasDpsCalc.rollAccuracy.bind(core.AccuracyFormulasDpsCalc);
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", (attacker, target, ...args) =>
    attacker === s.player && target === s.npc ? true : rollAccuracy(attacker, target, ...args));
  core.RegionManager.loadMapFiles(3260, 3260);
  s.player.setLocation(new core.Location(3260, 3260, 0));
  core.World.unregisterNpcPosition(s.npc);
  s.npc.setLocation(new core.Location(3260, 3262, 0));
  s.npc.setSpawnPosition(s.npc.getLocation());
  delete s.npc.isRegistered;
  s.npc.setRegistered(false);
  assert.equal(core.World.getNpcs().add(s.npc, true), true);
  t.after(() => {
    const cannon = Cannon.cannonOf(s.player);
    if (cannon) Cannon.forget(cannon);
    core.World.getNpcs().remove(s.npc);
  });
  for (const id of Cannon.KINDS.plain.parts) s.player.getInventory().add(new core.Item(id, 1), false);
  s.player.getInventory().add(new core.Item(core.ItemIdentifiers.STEEL_CANNONBALL, 30), false);
  Setup.setUp({ player: s.player, itemId: core.ItemIdentifiers.CANNON_BASE });
  s.ticks(11);
  const cannon = Cannon.cannonOf(s.player);
  assert.ok(cannon, "setup created the owner's cannon");
  assert.equal(cannon.stage, 4);
  assert.equal(cannon.steel, 30);
  s.player.setLocation(new core.Location(3264, 3262, 0));
  assert.equal(Firing.canTarget(s.player, s.npc), true);
  const at = s.firstAttack();
  Ammo.fire({ player: s.player, object: cannon.object });
  s.tick();
  s.npc.getCombat().reset();
  assert.ok(IcyBreath.frozenByBreath(api, s.player));
  const before = s.npc.getHitpoints();
  s.ticks(8);
  assert.ok(IcyBreath.frozenByBreath(api, s.player), "owner still frozen when the cannon hits");
  assert.ok(cannon.steel < 30, "actual firing task consumed ammo during freeze");
  assert.ok(s.projectiles.some(([cycle, p]) => cycle > at && p.lockon === s.npc), "cannon sent a projectile at the wyvern");
  assert.ok(s.npc.getHitpoints() < before, "cannon hit dealt damage during freeze");
  assert.equal(core.CombatFactory.canAttackByPolicy(s.player, s.npc), CanAttackResponse.CAN_ATTACK);
  assert.equal(Firing.canTarget(s.player, s.npc), true);
  assert.ok(!s.messages.some(([, text]) => text === IcyBreath.MESSAGES.frozenAttack), "cannon policy checks stay silent");
});
