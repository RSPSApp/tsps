// Run after `yarn build`: node --test tests/echo-dagannoth-kings.test.cjs
// The Echo Dagannoth Kings' fight (EchoFight.DagannothKings.js) against the Leagues V Echo recordings
// and the Wiki (Dagannoth Kings (Echo)): the 5-tick attack cycle from the spawn, the shots' flight and
// their hit and miss looks, the shared pool, the prayer rotation every 250 damage, the water creatures'
// poison, the floor, the enrage at 350 and the deaths. The cache resolves the data's gameval names;
// the kings, player and engine pieces are stand-ins recording what the fight does, driven tick by tick.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Common = require("../plugins/bosses/dagannothkings/Common.DagannothKings");
const EchoFight = require("../plugins/bosses/dagannothkings/EchoFight.DagannothKings");

const core = PluginManager.getCoreApi();
const ECHO = Common.DATA.echo;
const ICON = ECHO.prayers.headIcon;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

/** A fight on stand-ins: `log` holds [tick, kind, ...] for everything it sends. */
function setup({ random = () => 0.5, playerAt = [2900, 4449], blocked = () => false } = {}) {
  const log = [];
  let tick = 0;
  const area = {};
  const location = (x, y, z = 0) => new core.Location(x, y, z);
  const P = core.PrayerHandler;
  function king(role, [x, y]) {
    const npc = {
      role, hp: 1800, prayers: {}, headIcon: -1, nextAttack: 0, attacks: [], reach: true, flags: new Set(),
      getLocation: () => location(x, y), getSize: () => 3, getHitpoints() { return this.hp; }, getMaxHitpoints: () => 1800,
      setHitpoints(hp) { this.hp = hp; log.push([tick, "hp", role, hp]); }, setFlag(flag) { this.flags.add(flag); },
      setPrayerActive(id, on) { this.prayers[id] = on; }, setHeadIcon(icon) { this.headIcon = icon; }, getHeadIcon() { return this.headIcon; },
      showHealthBar() { log.push([tick, "bar", role]); }, isRegistered: () => true, getPrivateArea: () => area,
      getCombat: () => ({
        extendAttackDelay: (ticks) => { npc.nextAttack = Math.max(npc.nextAttack, tick + ticks); },
        setAttackDelay: (ticks) => { npc.nextAttack = tick + ticks; }, reset() {},
      }),
    };
    return npc;
  }
  const kings = { prime: king("prime", ECHO.spawns.prime), supreme: king("supreme", ECHO.spawns.supreme), rex: king("rex", ECHO.spawns.rex) };
  const player = {
    at: location(...playerAt), hp: 99,
    isRegistered: () => true, getHitpoints() { return this.hp; }, getPrivateArea: () => area, getLocation() { return this.at; },
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (hits) => hits.forEach((hit) => log.push([tick, "hurt", hit.getDamage(), hit.getHitmask(), hit.getSource?.() ?? null])) }) }),
    getPacketSender: () => ({
      sendGraphic: (g, at) => log.push([tick, "map", g.getId(), at.getX(), at.getY(), g.getDelay?.()]),
      sendSoundEffect: (id) => log.push([tick, "sound", id]),
      sendAreaSound: (id, x, y, z, loops, delay) => log.push([tick, "area-sound", id, x, y, delay]),
      sendCameraShake: (slot, randomAmplitude) => log.push([tick, "shake", slot, randomAmplitude]),
      sendCameraReset: () => log.push([tick, "camreset"]),
      getVarbit: () => 0,
    }),
  };
  class Projectile {
    constructor(from, to, lockon, id, delay, end, startHeight, endHeight) { this.p = { from, to, lockon, id, delay, end, startHeight, endHeight }; }
    withAngle(a) { this.p.angle = a; return this; }
    withProgress(p) { this.p.progress = p; return this; }
    withSource() { return this; }
    sendProjectile() { const p = this.p; log.push([tick, "proj", p.id, p.from.getX(), p.from.getY(), p.to.getX(), p.to.getY(), p.angle, p.end]); }
    static centreOf(npc) { return npc.getLocation().transform(1, 1); }
    static ticksToLand(end) { return Math.max(1, Math.ceil(end / 30)); }
  }
  class PendingHit {
    constructor(attacker, target, method, config) { this.config = config; this.parts = [{ setHitmask: (m) => { this.parts[0].mask = m; } }]; }
    getHits() { return this.parts; }
  }
  const objects = [];
  const fakeCore = {
    ...core,
    Projectile, PendingHit,
    World: { getProcessCycle: () => tick },
    GameObject: class { constructor(id, at) { this.id = id; this.at = at; } },
    ObjectManager: { register: (o) => { objects.push(o); log.push([tick, "loc", o.id, o.at.getX(), o.at.getY()]); }, deregister: (o) => { objects.splice(objects.indexOf(o), 1); log.push([tick, "loc-del", o.at.getX(), o.at.getY()]); } },
    RegionManager: { blocked: (at) => blocked(at) },
    CombatFactory: { poisonEntity: (who, severity) => log.push([tick, "poisoned", severity]) },
    Animation: class { constructor(id) { this.id = id; } getId() { return this.id; } },
    PrayerHandler: P,
  };
  Common.init({ core: fakeCore });
  const creatures = ECHO.creatures.homes.map(([x, y], i) => ({
    id: -1, transformed: null, getLocation: () => location(x, y), isRegistered: () => true,
    setNpcTransformationId(id) { this.transformed = id; log.push([tick, "surface", x, y, id]); },
    setPositionToFace() {}, performAnimation: (a) => log.push([tick, "spit", x, y, a.getId()]),
  }));
  const session = { player, area, kings, completed: 0, onComplete() { this.completed++; log.push([tick, "complete"]); } };
  const fight = new EchoFight.EchoFight(session, random);
  creatures.forEach((c, i) => fight.addCreature(c, i % 2 === 0));
  fight.start();
  /** Each tick: the fight's task first, then each king whose attack timer has run out and who can reach attacks. */
  const run = (until) => {
    while (tick < until) {
      tick++;
      fight.process();
      for (const k of Object.values(kings)) {
        if (fight.over || k.hp <= 0 || !k.reach || tick < k.nextAttack) continue;
        k.attacks.push(tick);
        k.nextAttack = tick + ECHO.cycle.ticks;
      }
    }
  };
  const damage = (k, amount) => {
    fight.onHitQueued({ getTotalDamage: () => amount });
    k.hp -= amount;
    fight.onDamageApplied(k, { getHealthLost: () => amount });
  };
  return { fight, kings, player, log, run, damage, objects, creatures, now: () => tick, at: (x, y) => { player.at = location(x, y); } };
}

const id = (kind, name) => Common.cacheId(kind, name);

test("the gameval names in the data are the cache's: Leagues VI's version where it has one, the recordings' otherwise", () => {
  const { attacks, prayers, creatures, volley, poison } = ECHO;
  Common.init({ core });
  assert.deepEqual([attacks.prime.projectile, attacks.supreme.projectile, attacks.prime.hit.spotanim, attacks.prime.miss.spotanim, attacks.supreme.miss.spotanim]
    .map((name) => id("spotanim", name)), [3691, 3690, 3693, 3692, 85]);
  assert.deepEqual([volley.projectile.spotanim, poison.splash, volley.shadow, prayers.transfer.spotanim, creatures.surface.spotanim]
    .map((name) => id("spotanim", name)), [3034, 3035, 2380, 3651, 68]);
  assert.equal(id("loc", poison.loc), 55813);
  assert.deepEqual([id("npc", creatures.npc), id("npc", creatures.submerged)], [14140, 14141]);
  assert.equal(id("seq", creatures.attackSeq), 2868);
});

test("the kings attack on one 5-tick cycle from the spawn: Prime at 4, Supreme at 5, Rex at 6", () => {
  const { kings, run } = setup();
  run(20);
  assert.deepEqual(kings.prime.attacks, [4, 9, 14, 19]);
  assert.deepEqual(kings.supreme.attacks, [5, 10, 15, 20]);
  assert.deepEqual(kings.rex.attacks, [6, 11, 16]);
});

test("Rex, out of reach on his tick, waits for his tick of a later cycle (as recorded: his first swing at 16)", () => {
  const { kings, run } = setup();
  kings.rex.reach = false;
  run(13);
  kings.rex.reach = true;
  run(22);
  assert.deepEqual(kings.rex.attacks, [16, 21], "not 13, the tick he arrives");
});

test("Prime and Rex pray against all three styles from the start; Supreme is open", () => {
  const { kings } = setup();
  const P = core.PrayerHandler;
  for (const role of ["prime", "rex"]) {
    assert.equal(kings[role].headIcon, ICON);
    assert.ok(kings[role].prayers[P.PROTECT_FROM_MELEE] && kings[role].prayers[P.PROTECT_FROM_MISSILES] && kings[role].prayers[P.PROTECT_FROM_MAGIC]);
  }
  assert.equal(kings.supreme.headIcon, -1);
  assert.equal(kings.prime.flags.has("combat:no-regen"), true, "the shared pool doesn't regenerate per king");
});

test("a shot's flight is 46 cycles and 5 a tile from the king's south-west tile, and its hit lands with it", () => {
  const { kings } = setup();
  const target = { getLocation: () => new core.Location(2912, 4446, 0) };
  assert.equal(EchoFight.flightCycles(kings.prime, target, ECHO.attacks.prime.arc), 71, "Prime at 5 tiles");
  assert.equal(EchoFight.flightCycles(kings.supreme, target, ECHO.attacks.supreme.arc), 76, "Supreme at 6 tiles");
  const far = { getLocation: () => new core.Location(2900, 4449, 0) };
  assert.equal(EchoFight.flightCycles(kings.prime, far, ECHO.attacks.prime.arc), 101, "Prime at 11 tiles");
});

test("a hit and a miss look and sound different, sent as the king attacks with the flight's delay", () => {
  Common.init({ core: { ...core, PendingHit: class { constructor(a, t, m, delay) { this.delay = delay; } isAccurate() { return this.accurate; } } } });
  for (const [role, accurate, spotanim, height, sound] of [
    ["prime", true, 3693, 0, 1072], ["prime", false, 3692, 124, 227], ["supreme", true, null, 0, 214], ["supreme", false, 85, 124, 227]]) {
    const graphics = [], sounds = [];
    const target = {
      getLocation: () => new core.Location(2912, 4446, 0), performGraphic: (g) => graphics.push([g.getId(), g.getHeight?.(), g.getDelay?.()]),
      getPacketSender: () => ({ sendAreaSound: (id, x, y, z, loops, delay) => sounds.push([id, delay]) }),
    };
    const npc = { getLocation: () => new core.Location(...ECHO.spawns[role]) };
    const proto = Common.core.PendingHit.prototype;
    proto.accurate = accurate;
    const [hit] = EchoFight.shotHit(npc, target, role, {});
    const cycles = role === "prime" ? 71 : 76;
    assert.equal(hit.delay, Math.floor(cycles / 30), `${role}: the hitsplat after the flight's whole ticks`);
    assert.deepEqual(sounds, [[sound, cycles]], `${role} ${accurate ? "hit" : "miss"}: its sound`);
    assert.deepEqual(graphics.map((g) => g[0]), spotanim === null ? [] : [spotanim], `${role} ${accurate ? "hit" : "miss"}: its spotanim`);
    if (spotanim !== null) assert.equal(graphics[0][2], cycles);
  }
});

test("from the entry tile the hitsplats land: Rex's on his swing, Prime's and Supreme's after their flights' whole ticks", () => {
  const far = { getLocation: () => new core.Location(2900, 4449, 0) };
  const { kings } = setup();
  assert.equal(EchoFight.landTicks(EchoFight.flightCycles(kings.prime, far, ECHO.attacks.prime.arc)), 3, "Prime, 101 cycles: 3 ticks after his cast");
  assert.equal(EchoFight.landTicks(EchoFight.flightCycles(kings.supreme, far, ECHO.attacks.supreme.arc)), 2, "Supreme, 76 cycles: 2 ticks after his");
  Common.init({ core: { ...core, PendingHit: class { constructor(a, t, m, delay) { this.delay = delay; } } } });
  const Rex = require("../plugins/bosses/dagannothkings/Fight.Rex.DagannothKings").methodClass();
  const [blow] = new Rex().hits({ __echoKings: {} }, far);
  assert.equal(blow.delay, 0, "the Echo Rex's blow lands on the tick he swings");
});

test("damage to any king comes off all three, and the other two show it", () => {
  const { kings, damage, log } = setup();
  damage(kings.rex, 37);
  assert.deepEqual([kings.prime.hp, kings.supreme.hp, kings.rex.hp], [1763, 1763, 1763]);
  assert.deepEqual(log.filter((e) => e[1] === "bar").map((e) => e[2]).sort(), ["prime", "supreme"]);
});

test("250 dealt moves the prayers on at the next cycle's start: Supreme prays, Rex is open; the creatures spit a tick later", () => {
  const { kings, damage, run, log, player } = setup();
  run(6);
  damage(kings.supreme, 250);
  run(8);
  assert.equal(kings.rex.headIcon, ICON, "nothing changes before Prime's next tick");
  run(9);
  assert.deepEqual([kings.prime.headIcon, kings.supreme.headIcon, kings.rex.headIcon], [ICON, ICON, -1]);
  const transfer = log.filter((e) => e[1] === "proj" && e[2] === 3651);
  assert.deepEqual(transfer.map((e) => [e[0], e[3], e[4], e[5], e[6]]), [[9, 2907, 4449, 2914, 4446]], "a sphere from Supreme to Rex");
  assert.deepEqual(log.filter((e) => e[1] === "sound" && e[0] === 9).map((e) => e[2]), [619, 10044], "the cave rumbles");
  const shakes = log.filter((e) => e[1] === "shake");
  assert.deepEqual(shakes.map((e) => e[2]), [0, 1, 2], "all three axes");
  assert.ok(shakes.every((e) => e[3] >= 2 && e[3] <= 5), "2-5 on each");
  run(10);
  const globs = log.filter((e) => e[1] === "proj" && e[2] === 3034);
  assert.ok(globs.every((e) => e[0] === 10), "the volley comes the tick after");
  assert.ok(globs.length >= ECHO.volley.first[0] && globs.length <= ECHO.volley.first[1]);
  const aimed = globs.filter((e) => e[5] === player.at.getX() && e[6] === player.at.getY() && e[7] === 50);
  assert.equal(aimed.length, 1, "one glob at the player's tile, on the steeper arc");
  assert.ok(globs.every((e) => e[8] === 110));
  assert.equal(log.filter((e) => e[1] === "map" && e[2] === 2380 && e[0] === 10).length, globs.length, "a shadow where each will land");
  assert.ok(log.some((e) => e[1] === "surface"), "a creature under the water surfaces to spit");
  run(13);
  assert.equal(log.filter((e) => e[1] === "loc").length, 0);
  run(14);
  assert.ok(log.filter((e) => e[1] === "loc" && e[0] === 14 && e[2] === 55813).length > 0, "the poison lands 4 ticks on");
});

test("the next change counts 250 from the last one: damage past the 250 doesn't carry over", () => {
  const { kings, damage, run } = setup();
  const open = () => ["prime", "supreme", "rex"].filter((role) => kings[role].headIcon !== ICON);
  run(6);
  damage(kings.supreme, 400);
  run(9);
  assert.deepEqual(open(), ["rex"], "the first change, at 400 dealt");
  damage(kings.rex, 200);
  run(19);
  assert.deepEqual(open(), ["rex"], "600 dealt is past 500, but only 200 since the change");
  damage(kings.rex, 50);
  run(23);
  assert.deepEqual(open(), ["rex"], "not before Prime's next tick");
  run(24);
  assert.deepEqual(open(), ["prime"], "250 since the change: the prayers move on at Prime's tick");
});

test("the open king goes Supreme, Rex, Prime, then round again, up to six changes", () => {
  assert.equal(ECHO.prayers.rotations, 6);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(EchoFight.unprotectedAfter), ["supreme", "rex", "prime", "supreme", "rex", "prime"]);
});

test("at 350 the kings enrage: no prayers, then poison every 4th tick from right after Rex's blow (Wiki)", () => {
  const { kings, damage, run, log } = setup();
  run(6);
  damage(kings.prime, 1450);
  assert.equal(kings.prime.hp, 350);
  assert.deepEqual([kings.prime.headIcon, kings.supreme.headIcon, kings.rex.headIcon], [-1, -1, -1]);
  const transfer = log.filter((e) => e[1] === "proj" && e[2] === 3651);
  assert.equal(transfer.length, 2, "from the open king to the two who prayed");
  assert.equal(log.filter((e) => e[1] === "shake").length, 3);
  run(30);
  const volleys = [...new Set(log.filter((e) => e[1] === "proj" && e[2] === 3034).map((e) => e[0]))];
  assert.deepEqual(volleys, [7, 11, 15, 19, 23, 27], "Rex swings on 6: the tick after, then every 4th");
});

test("an enrage between Rex's blows waits for the next one, then every 4th tick", () => {
  const { kings, damage, run, log } = setup();
  run(8);
  damage(kings.supreme, 1450);
  run(30);
  const volleys = [...new Set(log.filter((e) => e[1] === "proj" && e[2] === 3034).map((e) => e[0]))];
  assert.deepEqual(volleys, [12, 16, 20, 24, 28], "Rex swings on 11: from 12");
});

test("standing on poison: 6-7 a tick as a poison splat, and poisoned", () => {
  const { fight, run, log, at } = setup();
  fight.land(2905, 4450);
  at(2905, 4450);
  run(3);
  const hurts = log.filter((e) => e[1] === "hurt");
  assert.equal(hurts.length, 3);
  assert.ok(hurts.every((e) => e[2] >= 6 && e[2] <= 7 && e[3] === core.HitMask.GREEN && e[4] === null), "6-7 poison splats, no one's attack");
  assert.ok(log.some((e) => e[1] === "poisoned" && e[2] === 10));
  at(2906, 4450);
  run(5);
  assert.equal(log.filter((e) => e[1] === "hurt").length, 3, "off the poison, nothing");
});

test("the pool runs out: the king struck dies, the poison goes, the other two die a tick later, and it completes 3 on", () => {
  const { fight, kings, damage, run, log, now } = setup();
  fight.land(2905, 4450);
  run(5);
  damage(kings.supreme, 1800);
  const end = now();
  assert.equal(kings.supreme.hp, 0);
  assert.deepEqual([kings.prime.hp, kings.rex.hp], [1800, 1800], "the other two stand this tick");
  assert.ok(log.some((e) => e[1] === "loc-del" && e[0] === end), "the poison clears as the pool runs out");
  run(end + 1);
  assert.deepEqual([kings.prime.hp, kings.rex.hp], [0, 0]);
  run(end + 2);
  assert.equal(log.filter((e) => e[1] === "complete").length, 0);
  run(end + 10);
  assert.deepEqual(log.filter((e) => e[1] === "complete").map((e) => e[0]), [end + 3]);
});

test("an NPC's health bar goes out with no hitsplat (the two kings not struck show the pool)", () => {
  const { createNpcSyncState, encodeNpcSync } = require("../dist/net/protocol/ClientProtocol");
  const local = { x: 2900, y: 4449, level: 0 };
  const view = (extra) => [{ ...local, index: 7, typeId: 2266, rotation: 0, walkDirection: -1, runDirection: -1, ...extra }];
  const plain = encodeNpcSync(1, local, view({}), createNpcSyncState());
  const health = encodeNpcSync(1, local, view({ health: { current: 900, max: 1800 } }), createNpcSyncState());
  assert.ok(health.length > plain.length, "the hit block is written for a health bar alone");
});
