// Run after `yarn build`: node --test tests/abyssal-sire.test.cjs
// The Abyssal Sire (Wiki: Abyssal Sire, Unsired, The Overseer): the fight's hit rules, the
// miasma's damage, the Font's roll, the Overseer's wants and the chambers' own spawns; the walks,
// the lungs' deaths, the tentacles' reach and the timings of a live recording (rev 243, 3 kills).
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { Location } = require("../dist/game/model/Location");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const { HitMask } = require("../dist/game/content/combat/hit/HitMask");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const Common = require("../plugins/bosses/abyssalsire/Common.AbyssalSire");
const { Fight, PHASE, shadowSpellOf } = require("../plugins/bosses/abyssalsire/Fight.AbyssalSire");
const Miasma = require("../plugins/bosses/abyssalsire/Miasma.AbyssalSire");
const Font = require("../plugins/bosses/abyssalsire/Font.AbyssalSire");
const Overseer = require("../plugins/bosses/abyssalsire/Overseer.AbyssalSire");
const Lair = require("../plugins/bosses/abyssalsire/Lair.AbyssalSire");
const Lungs = require("../plugins/bosses/abyssalsire/Lungs.AbyssalSire");
const Tentacles = require("../plugins/bosses/abyssalsire/Tentacles.AbyssalSire");

const SHADOW_BARRAGE = { name: "Shadow Barrage" };
const ICE_BARRAGE = { name: "Ice Barrage" };
const ORPHAN = 13262;
const SPINE = 13274;
const CLAW = 13275;
const AXON = 13276;

const events = [];
const pending = [];
/** Tasks Common.later submitted, run by runTasks. */
const tasks = [];
const removed = [];
before(() => {
  Common.init({
    core: {
      Location,
      CombatType,
      CombatSpells: { SHADOW_RUSH: {}, SHADOW_BURST: {}, SHADOW_BLITZ: {}, SHADOW_BARRAGE, ICE_BARRAGE },
      ItemIdentifiers: { ABYSSAL_ORPHAN: ORPHAN },
      ItemDefinition: { forId: (id) => ({ getName: () => ({ [SPINE]: "Bludgeon spine", [CLAW]: "Bludgeon claw", [AXON]: "Bludgeon axon" })[id] }) },
      Animation: class { constructor(id) { this.id = id; } static DEFAULT_RESET_ANIMATION = new this(65535); },
      Graphic: class {
        constructor(id, delay) { this.id = id; this.delay = delay; }
        static delayed(id, delay) { return new this(id, delay); }
      },
      HitDamage: class { constructor(damage, mask) { this.damage = damage; this.mask = mask; } markMonsterHit() { return this; } getDamage() { return this.damage; } },
      HitMask: { BLUE: 0, RED: 1, GREEN: 2 },
      CombatFactory: { poisonEntity: (entity, severity) => events.push({ name: "poison", severity }) },
      Equipment,
      WeaponInterfaces: { HALBERD: "halberd" },
      Skill: { SLAYER: "slayer" },
      GameObject: class { constructor(id, tile) { this.id = id; this.tile = tile; } },
      ObjectManager: { register: (object) => events.push({ name: "loc", id: object.id }), deregister: () => {} },
      Task: class {
        constructor(delay) { this.delay = delay; this.wait = delay; }
        stop() { this.stopped = true; }
      },
      TaskManager: { submit: (task) => tasks.push(task) },
    },
    removeNpc: (npc) => removed.push(npc),
    emitCustomEvent: (name, payload) => {
      events.push({ name, payload });
      if (name === "pets:owns") payload.owns = payload.player.ownsOrphan === true;
    },
  });
});

function withRandom(value, action) {
  const random = Math.random;
  Math.random = typeof value === "function" ? value : () => value;
  try {
    return action();
  } finally {
    Math.random = random;
  }
}

function hitOf(damage, { attacker, type = CombatType.RANGED, spell = null } = {}) {
  const parts = [{ value: damage, getDamage() { return this.value; }, setDamage(value) { this.value = value; } }];
  return {
    total: damage,
    getAttacker: () => attacker,
    getCombatType: () => type,
    getSpell: () => spell,
    getHits: () => parts,
    getTotalDamage() { return this.total; },
    updateTotalDamage() { this.total = parts.reduce((sum, part) => sum + part.value, 0); },
  };
}

/** One world tick of the tasks Common.later submitted. */
function runTasks() {
  for (const task of [...tasks]) {
    if (task.stopped || --task.wait > 0) continue;
    task.execute();
  }
  for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i].stopped) tasks.splice(i, 1);
}

/** The fight's own ticks, its due events only (Fight.process without the world). */
function advance(fight, ticks = 1) {
  for (let i = 0; i < ticks; i++) {
    fight.tick++;
    const due = fight.events.filter((event) => event.tick <= fight.tick);
    fight.events = fight.events.filter((event) => event.tick > fight.tick);
    for (const event of due) event.action();
  }
}

function attributes() {
  const values = {};
  return { getAttribute: (key) => values[key], setAttribute: (key, value) => { values[key] = value; } };
}

/** A fight with its world calls stubbed: the Sire's hitpoints, the player's tile, what it sends. */
function fightWith({ hitpoints = 425, phase = PHASE.AWAKE, playerAt = [2969, 4779], sireAt = [2967, 4781], real = false } = {}) {
  const sire = {
    hp: hitpoints,
    at: new Location(sireAt[0], sireAt[1], 0),
    moves: [],
    forms: [],
    anims: [],
    getHitpoints() { return this.hp; },
    setHitpoints(value) { this.hp = value; },
    getMaxHitpoints: () => 425,
    getLocation() { return this.at; },
    getSize: () => 6,
    teleportInView(tile) { this.at = tile; this.moves.push({ tick: fight.tick, x: tile.getX(), y: tile.getY() }); },
    setNpcTransformationId(id) { this.forms.push({ tick: fight.tick, id }); },
    performAnimation(animation) { this.anims.push({ tick: fight.tick, id: animation.id }); },
    faced: [],
    setMobileInteraction(target) { this.faced.push({ tick: fight.tick, target }); },
    getMovementQueue: () => ({ reset() {}, setBlockMovement() {}, setScriptedRun() {} }),
    holdFaceTile(tile) { this.faced.push(tile ? { tick: fight.tick, x: tile.getX(), y: tile.getY() } : { tick: fight.tick, held: null }); },
  };
  const sent = [];
  const player = {
    ...attributes(),
    getLocation: () => new Location(playerAt[0], playerAt[1], 0),
    sendMessage: (text) => sent.push(text),
    getPacketSender: () => ({ sendSoundEffect: () => {}, sendAreaSound: () => {}, sendGraphic: () => {} }),
    getHitpoints: () => 99,
    isRegistered: () => true,
  };
  const lair = {
    sire, lungs: [], players: () => [player], contains: () => true, setTentacles: () => {},
    offset: ([dx, dy]) => new Location(sireAt[0] + dx, sireAt[1] + dy, 0),
  };
  const fight = new Fight(lair, player);
  fight.phase = phase;
  if (!real) {
    fight.stun = function () { this.stunned_ = true; this.stunnedUntil = this.tick + 46; };
    fight.toPhase3 = function () { this.phase3_ = true; };
    fight.explode = function () { this.exploded_ = true; };
  }
  return { fight, sire, player, sent, lair };
}

test("a hit's shadow spell is named by its CombatSpells constant; other spells are not shadow spells", () => {
  assert.equal(shadowSpellOf(hitOf(0, { spell: SHADOW_BARRAGE })), "SHADOW_BARRAGE");
  assert.equal(shadowSpellOf(hitOf(0, { spell: ICE_BARRAGE })), null);
  assert.equal(shadowSpellOf(hitOf(0)), null);
});

test("phase 1: 75 ranged or magic damage stuns it, and no hit takes it below 1", () => {
  const { fight, sire, player } = fightWith({ hitpoints: 50 });
  fight.hitSire(hitOf(40, { attacker: player }));
  assert.equal(fight.stunned_, undefined);
  const hit = hitOf(60, { attacker: player });
  fight.hitSire(hit);
  assert.equal(fight.stunned_, true, "40 + 60 is past 75");
  assert.equal(hit.getTotalDamage(), sire.hp - 1, "phase 1 can't kill it");
});

test("phase 1: Shadow Barrage always stuns, even on a splash", () => {
  const { fight, player } = fightWith();
  withRandom(0.99, () => fight.hitSire(hitOf(0, { attacker: player, type: CombatType.MAGIC, spell: SHADOW_BARRAGE })));
  assert.equal(fight.stunned_, true);
});

test("a shadow spell that wakes it stuns it once it is up, 10 ticks on, not with the waking hit", () => {
  const { fight, player } = fightWith();
  const hit = hitOf(0, { attacker: player, type: CombatType.MAGIC, spell: SHADOW_BARRAGE });
  withRandom(0, () => {
    fight.wake("SHADOW_BARRAGE");
    fight.hitSire(hit);
  });
  assert.equal(fight.stunned_, undefined);
  const stun = fight.events.find((event) => event.tick === 10);
  assert.ok(stun, "the stun waits out its waking");
  stun.action();
  assert.equal(fight.stunned_, true);
});

test("another player's hits do nothing to it", () => {
  const { fight } = fightWith();
  const hit = hitOf(30, { attacker: { other: true } });
  fight.hitSire(hit);
  assert.equal(hit.getTotalDamage(), 0);
});

test("walking between phases its damage is halved (Wiki: Poll 84)", () => {
  const { fight, player } = fightWith({ phase: PHASE.TO_PHASE_2 });
  const hit = hitOf(31, { attacker: player });
  fight.hitSire(hit);
  assert.equal(hit.getTotalDamage(), 15);
});

test("phase 2: below half it heads for phase 3 on its next tick; a ranged hit from afar pulls the player in next", () => {
  const near = fightWith({ phase: PHASE.PHASE_2, hitpoints: 220, playerAt: [2969, 4779] });
  near.fight.hitSire(hitOf(10, { attacker: near.player }));
  near.fight.hitSire(hitOf(1, { attacker: near.player }));
  assert.equal(near.fight.phase3_, undefined, "it answers the hit on its next tick (live: 3 of 3)");
  assert.equal(near.fight.events.length, 1, "once for both hits");
  advance(near.fight);
  assert.equal(near.fight.phase3_, true, "210 is below 212.5");
  assert.equal(near.fight.pullNext, false, "2 tiles away is in reach");
  const far = fightWith({ phase: PHASE.PHASE_2, playerAt: [2969, 4774] });
  far.fight.hitSire(hitOf(10, { attacker: far.player }));
  assert.equal(far.fight.pullNext, true, "7 tiles away");
});

for (const [name, phase, play, land] of [
  ["the pull", PHASE.PHASE_2, "pull", () => Common.data.phase2.teleport.busyTicks],
  ["the explosion", PHASE.PANIC, "explode", () => Common.data.phase3.teleportTicks],
]) test(`${name}: the player's teleport ends as they land, or they would stay folded away and lose every step for 67 ticks`, () => {
  const { fight, player } = fightWith({ phase, real: true });
  const log = [];
  const at = player.getLocation();
  Object.assign(player, {
    getMovementQueue: () => ({ reset() {} }), performGraphic() {}, moveTo: () => log.push([fight.tick, "moved"]),
    performAnimation: (animation) => log.push([fight.tick, animation.id]),
    getPacketSender: () => ({ sendVarbit() {}, sendSoundEffect() {}, sendAreaSound() {}, sendGraphic() {} }),
  });
  fight.besideSire = () => at;
  fight.blast = () => {};
  const start = fight.tick;
  fight[play]();
  advance(fight, land());
  assert.deepEqual(log.map(([tick, what]) => [tick - start, what]).sort((a, b) => a[0] - b[0] || String(a[1]).localeCompare(String(b[1]))),
    [[0, Common.data.anims.playerTeleported], [land(), 65535], [land(), "moved"]]);
});

test("phase 3: below 35% it explodes on its next tick, and can't die before it has", () => {
  const { fight, player } = fightWith({ phase: PHASE.PANIC, hitpoints: 150 });
  const hit = hitOf(200, { attacker: player });
  fight.hitSire(hit);
  assert.equal(fight.exploded_, undefined, "live: sire_apocalypse the tick after the hit, 3 of 3");
  advance(fight);
  assert.equal(fight.exploded_, true);
  assert.equal(hit.getTotalDamage(), 149);
});

test("a miasma pool hurts on its 3rd to 5th ticks, less each time, and poisons with its first", () => {
  const { fight, player } = fightWith({ playerAt: [3000, 3000] });
  const hurt = [];
  player.getCombat = () => ({ getHitQueue: () => ({ addPendingDamage: ([hit]) => hurt.push(hit.damage) }) });
  fight.playerHere = () => true;
  const miasma = new Miasma(fight);
  miasma.place(new Location(3000, 3000, 0));
  events.length = 0;
  withRandom(0.999, () => {
    for (let tick = 1; tick <= 6; tick++) {
      fight.tick = tick;
      miasma.tick();
    }
  });
  assert.deepEqual(hurt, [26, 17, 9]);
  assert.deepEqual(events.filter((event) => event.name === "poison").map((event) => event.severity), [36],
    "severity 36, a first hit of 8 (rsprox_transcripts/227/00240.txt:9300)");
});

test("the Font leaves the orphan out for a player who owns it, and repeats no bludgeon piece in a set", () => {
  const owner = { ...attributes(), ownsOrphan: true };
  for (let i = 0; i < 200; i++) assert.notEqual(Font.roll(owner), ORPHAN);
  const player = attributes();
  const pieces = [Font.rollPiece(player), Font.rollPiece(player), Font.rollPiece(player)];
  assert.deepEqual([...pieces].sort(), [SPINE, CLAW, AXON].sort(), "all three before any twice");
  assert.ok([SPINE, CLAW, AXON].includes(Font.rollPiece(player)), "a new set starts after the third");
});

test("the Overseer names the parts he still wants", () => {
  const player = { ...attributes() };
  assert.equal(Overseer.stillWanted(player), "a bludgeon spine, a bludgeon claw and a bludgeon axon");
  player.setAttribute(Common.PARTS_ATTRIBUTE, 1 | 4);
  assert.equal(Overseer.stillWanted(player), "a bludgeon claw");
});

test("each chamber's Sire, lungs and tentacles are its own, not the world file's", () => {
  Common.data.lairs.forEach((def, index) => Lair.lairs.push(new Lair.Lair(def, index)));
  try {
    const sw = Common.data.lairs[0];
    assert.ok(Lair.lairAt(new Location(sw.sire[0], sw.sire[1], 0)));
    assert.equal(Lair.lairAt(new Location(3040, 4783, 0)), null, "the Overseer's room is no chamber");
  } finally {
    Lair.lairs.length = 0;
  }
});

test("a stun, and a restun, tell the buff bar to start the Sire stun for the player", () => {
  const { fight, player } = fightWith();
  delete fight.stun;
  events.length = 0;
  fight.stun();
  fight.stun();
  const stuns = events.filter((event) => event.name === "abyssal-sire:stunned");
  assert.equal(stuns.length, 2);
  assert.equal(stuns[0].payload.player, player);
});

test("phase 1 to 2: mobilising 3 ticks after the last lung's hit, then 11 ticks on it walks out by non-jump teleports, 2 tiles a tick", () => {
  const { fight, sire, lair } = fightWith({ real: true, sireAt: [3107, 4791] });
  lair.lungs = [{ dead: true }];
  advance(fight); // the lung goes the tick after its killing hit (tick 0)
  fight.lungDied();
  advance(fight, 2);
  assert.deepEqual(sire.anims, [{ tick: 3, id: Common.data.anims.mobilising }]);
  assert.deepEqual(sire.forms, [{ tick: 3, id: Common.data.npcs.puppet }]);
  advance(fight, 30);
  assert.deepEqual(sire.moves, [
    { tick: 14, x: 3107, y: 4789 }, { tick: 15, x: 3107, y: 4787 }, { tick: 16, x: 3107, y: 4785 },
    { tick: 17, x: 3107, y: 4783 }, { tick: 18, x: 3107, y: 4781 },
  ], "live: the same five moves, 11 ticks after mobilising");
  assert.deepEqual(sire.forms.at(-1), { tick: 20, id: Common.data.npcs.wandering }, "stands up 2 ticks after its last step");
  assert.equal(fight.phase, PHASE.PHASE_2);
});

test("phase 2 to 3: puppet the tick after the hit, walking from the tick after, panic mode on arrival + 1, panicking 6 later", () => {
  const { fight, sire, player } = fightWith({ real: true, phase: PHASE.PHASE_2, hitpoints: 220, sireAt: [3107, 4791] });
  fight.lair.offset = ([dx, dy]) => new Location(3107 + dx, 4791 + dy, 0);
  sire.at = new Location(3107, 4781, 0);
  fight.minions.spawnAround = () => {};
  fight.hitSire(hitOf(10, { attacker: player }));
  advance(fight, 20);
  assert.deepEqual(sire.forms[0], { tick: 1, id: Common.data.npcs.puppet });
  assert.deepEqual(sire.moves.map((move) => move.tick), [2, 3, 4, 5]);
  assert.deepEqual(sire.moves.at(-1), { tick: 5, x: 3107, y: 4773 });
  assert.deepEqual(sire.anims, [{ tick: 6, id: Common.data.anims.panicMode }], "live: 145 hit, 146 puppet, 147-150 moves, 151 panic mode");
  assert.deepEqual(sire.forms.at(-1), { tick: 12, id: Common.data.npcs.panicking }, "live: panicking 6 ticks after panic mode");
  assert.deepEqual(sire.faced.at(-1), { tick: 12, x: 3111, y: 4763 }, "live: faces (3111, 4763), not the player");
  assert.ok(!sire.faced.some((face) => face.tick >= 1 && face.target === player), "it doesn't face the player from the puppet on");
});

test("phase 2 to 3: off its column it goes east or west to it first, then along it (live: 16 of 16)", () => {
  const { fight, sire } = fightWith({ real: true, phase: PHASE.PHASE_2, sireAt: [2977, 4855] });
  sire.at = new Location(2979, 4843, 0);
  fight.minions.spawnAround = () => {};
  fight.toPhase3();
  advance(fight, 20);
  assert.deepEqual(sire.moves.map(({ x, y }) => [x, y]), [[2977, 4843], [2977, 4841], [2977, 4839], [2977, 4837]]);
});

test("the sleeping Sire holds its panicking form's face tile, from its spawn until it wakes (live: 6 of 6 adds)", () => {
  const def = Common.data.lairs.find((lair) => lair.sire[0] === 3107 && lair.sire[1] === 4791);
  const lair = new Lair.Lair(def, 0);
  const npcs = [];
  Common.api.spawnNpc = ({ id, x, y }) => {
    const npc = { id, x, y, held: [], setFlag() {}, setMultiCombat() {}, setFace() {},
      getMovementQueue: () => ({ setBlockMovement() {} }),
      holdFaceTile(tile) { this.held.push(tile && [tile.getX(), tile.getY()]); } };
    npcs.push(npc);
    return npc;
  };
  Common.core.Direction = { SOUTH: "south" };
  try {
    lair.spawn();
  } finally {
    delete Common.api.spawnNpc;
    delete Common.core.Direction;
  }
  assert.deepEqual(lair.sire.held, [[3111, 4763]]);
  const { fight, sire, player } = fightWith();
  fight.wake();
  assert.deepEqual(sire.faced.map((face) => face.target ?? face.held), [null, player], "lets go of the tile, then faces the player");
});

test("phase 2: in melee reach it sometimes pools the player instead of swinging (Wiki: pools in all phases)", () => {
  const { fight, sire } = fightWith({ real: true, phase: PHASE.PHASE_2, playerAt: [2969, 4780], sireAt: [2967, 4781] });
  const placed = [];
  fight.miasma.place = (tile) => placed.push(tile);
  withRandom(0, () => fight.phase2Attack());
  assert.deepEqual(sire.anims.map((anim) => anim.id), [Common.data.anims.miasmaWandering]);
  advance(fight);
  assert.equal(placed.length, 1, "the pool a tick after the gesture");
  withRandom(0.5, () => fight.phase2Attack());
  assert.notEqual(sire.anims.at(-1).id, Common.data.anims.miasmaWandering, "otherwise one of its melee attacks");
});

test("a tentacle strikes a player standing in its footprint, not one a tile outside it", () => {
  const tentacle = { getLocation: () => new Location(3100, 4771, 0), getSize: () => 9, isRegistered: () => true, performAnimation() { this.struck = (this.struck ?? 0) + 1; } };
  for (const [x, y, struck] of [[3108, 4772, 1], [3109, 4772, undefined], [3104, 4770, undefined]]) {
    const { fight } = fightWith({ playerAt: [x, y] });
    fight.playerHere = () => true;
    fight.lair.tentacles = [{ npc: tentacle, state: "active" }];
    delete tentacle.struck;
    new Tentacles(fight).tick();
    assert.equal(tentacle.struck, struck, `player at ${x},${y}`);
  }
});

test("a lung destroyed by a demonbane hit shows a max hit, stays the killing tick, goes the next and its vent dies the one after", (t) => {
  t.mock.method(ItemDefinition, "forId", () => ({ getName: () => "Scorching bow" }));
  const lungId = Common.data.npcs.lung;
  const spawned = [];
  const lung = { tile: new Location(3122, 4779, 0), rotation: 2, vent: null, dead: false };
  const player = {
    xp: 0,
    getEquipment: () => ({ getItems: () => ({ [Equipment.WEAPON_SLOT]: { getId: () => 29591 } }) }),
    getCombat: () => ({ getSelectedSpell: () => null }),
    getSkillManager: () => ({ addExperiences: (skill, xp) => { player.xp += xp; } }),
  };
  const fight = { player, tick: 0, lair: { tentacles: [] }, lungDied() { this.died = (this.died ?? 0) + 1; } };
  const lair = { lungs: [lung], fight, spawnNpc: (id, tile) => { spawned.push(id); return { performAnimation() {} }; } };
  fight.lair.tentacles = [];
  const npc = { hp: 50, __sireLair: lair, getId: () => lungId, getHitpoints() { return this.hp; }, isRegistered: () => true };
  lung.npc = npc;
  const splat = new HitDamage(23, HitMask.RED).setRolledMaximum(41);
  const hit = {
    getAttacker: () => player, isAccurate: () => true, getHits: () => [splat],
    getTotalDamage: () => splat.getDamage(), updateTotalDamage() {}, getCombatType: () => CombatType.RANGED,
  };
  Lungs.lungHit({ npc, hit });
  assert.equal(splat.getDamage(), 50, "destroyed outright (Wiki)");
  assert.equal(splat.isMaxHit(), true, "live: hitsplat 43, 11 of 11");
  tasks.length = 0;
  removed.length = 0;
  events.length = 0;
  const death = { npc, preventDeath: false };
  Lungs.lungDeath(death);
  assert.equal(death.preventDeath, true);
  assert.deepEqual(removed, [], "still there on the killing tick, so its hitsplat is sent");
  runTasks();
  assert.deepEqual(removed, [npc], "gone the tick after");
  assert.equal(player.xp, 50);
  assert.equal(fight.died, 1);
  assert.deepEqual(spawned, []);
  runTasks();
  assert.deepEqual(spawned, [Common.data.npcs.lungDying], "the dying vent a tick after that");
  assert.deepEqual(events.filter((event) => event.name === "loc").map((event) => event.id), [Common.data.locs.ventDying]);
  for (let i = 0; i < 7; i++) runTasks();
  assert.deepEqual(events.filter((event) => event.name === "loc").map((event) => event.id), [Common.data.locs.ventDying, Common.data.locs.ventDead]);
});

test("a respiratory system takes no melee but a halberd's (Wiki: Respiratory system)", (t) => {
  // isHalberd reads the worn weapon's name; no cache pipeline is active in this harness.
  t.mock.method(ItemDefinition, "forId", (id) => ({ getName: () => ({ 23987: "Crystal halberd" })[id] ?? "Bronze sword" }));
  const lungId = Common.data.npcs.lung;
  const lung = { tile: new Location(3122, 4779, 0), rotation: 2, vent: null, dead: false };
  const player = {
    getWeapon: () => "longsword",
    getEquipment: () => ({ getItems: () => ({ [Equipment.WEAPON_SLOT]: { getId: () => 123 } }) }),
    getCombat: () => ({ getSelectedSpell: () => null }),
  };
  const fight = { player, tick: 0, lair: { tentacles: [] } };
  const lair = { lungs: [lung], fight };
  const npc = { __sireLair: lair, getId: () => lungId, getHitpoints: () => 50, isRegistered: () => true };
  lung.npc = npc;
  const meleeHit = (damage) => {
    const splat = new HitDamage(damage, HitMask.RED).setRolledMaximum(41);
    return {
      splat,
      hit: {
        getAttacker: () => player, isAccurate: () => true, getHits: () => [splat],
        getTotalDamage: () => splat.getDamage(), updateTotalDamage() {}, getCombatType: () => CombatType.MELEE,
      },
    };
  };
  const sword = meleeHit(30);
  Lungs.lungHit({ npc, hit: sword.hit });
  assert.equal(sword.splat.getDamage(), 0, "a sword's melee lands for nothing");
  player.getWeapon = () => "halberd";
  const halberd = meleeHit(3);
  Lungs.lungHit({ npc, hit: halberd.hit });
  assert.equal(halberd.splat.getDamage(), 21, "a halberd's melee hits, raised to half its rolled maximum");
  // A crystal halberd has no HALBERD weapon interface; its name still reaches the lung.
  player.getWeapon = () => "unarmed";
  player.getEquipment = () => ({ getItems: () => ({ [Equipment.WEAPON_SLOT]: { getId: () => 23987 } }) });
  const crystal = meleeHit(3);
  Lungs.lungHit({ npc, hit: crystal.hit });
  assert.equal(crystal.splat.getDamage(), 21, "a crystal halberd's melee hits by name");
});

test("the chamber refuses other melee on a respiratory system before it swings (Wiki: Respiratory system)", (t) => {
  t.mock.method(ItemDefinition, "forId", (id) => ({ getName: () => ({ 23987: "Crystal halberd" })[id] ?? "Bronze sword" }));
  const lungId = Common.data.npcs.lung;
  const player = {
    isPlayer: () => true, getAsPlayer() { return this; },
    getWeapon: () => "longsword",
    getEquipment: () => ({ getItems: () => ({ [Equipment.WEAPON_SLOT]: { getId: () => 123 } }) }),
  };
  const lung = { getId: () => lungId };
  const melee = { type: () => CombatType.MELEE };
  const ranged = { type: () => CombatType.RANGED };
  assert.equal(Lungs.deniesLungMelee(player, lung, melee), false, "a sword's melee is refused");
  assert.equal(Lungs.deniesLungMelee(player, lung, ranged), null, "ranged is untouched");
  assert.equal(Lungs.deniesLungMelee(player, { getId: () => Common.data.npcs.awake }, melee), null, "other NPCs are untouched");
  player.getWeapon = () => "unarmed";
  player.getEquipment = () => ({ getItems: () => ({ [Equipment.WEAPON_SLOT]: { getId: () => 23987 } }) });
  assert.equal(Lungs.deniesLungMelee(player, lung, melee), null, "a crystal halberd is allowed by name");
});
