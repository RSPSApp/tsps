// From server/: node --test tests/echo-kalphite-queen.test.cjs (after yarn build).
//
// The Leagues Echo Kalphite Queen's fight (EchoFight.KalphiteQueen.js) tick by tick, against the
// recorded fights (docs/echo-kalphite-queen.md) and the Wiki (Kalphite Queen (Echo)): her attack
// cycle and styles, the piercing attack, the charge bar and both forms' lightning, the molt into
// the airborne form and the end. Real cache ids; the Queen, the player and the packets are recorders.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const base = require("../dist/plugins/PluginManager").PluginManager.getCoreApi();

const Encounter = require("../plugins/bosses/kalphitequeen/Encounter.KalphiteQueen");
const EchoFight = require("../plugins/bosses/kalphitequeen/EchoFight.KalphiteQueen");

let core, ids, molting;
const log = [];
const record = (kind, value) => log.push({ kind, value, tick: current?.tickCount });
let current = null;

before(async () => {
  await CachePipeline.initialize(process.cwd());
  class Projectile {
    constructor(start, end, lockon, id, delay, endCycle, startHeight, endHeight) { Object.assign(this, { start, end, id, delay, endCycle, startHeight, endHeight }); }
    withSource() { return this; }
    withAngle(angle) { this.angle = angle; return this; }
    withProgress(progress) { this.progress = progress; return this; }
    sendProjectile() { record("projectile", this); }
    static ticksToLand(cycles) { return base.Projectile.ticksToLand(cycles); }
  }
  class PendingHit { constructor(attacker, target, method, config) { Object.assign(this, { method: method.type(), config }); } }
  // Protection prayers as the fake player has them on.
  const PrayerHandler = { PROTECT_FROM_MAGIC: "magic", isActivated: (player, prayer) => player.prayers?.has(prayer) ?? false };
  core = { ...base, Projectile, PendingHit, PrayerHandler, TaskManager: { submit() {} },
    ObjectManager: { register: (loc) => record("loc", loc.getId()), deregister: (loc) => record("loc-del", loc.getId()) } };
  // The encounter's hooks are no-ops here; it only has to know her forms and the molt.
  Encounter(new Proxy({ core, persistAttribute() {} }, { get: (target, key) => target[key] ?? (() => {}) }));
  EchoFight.init(core);
  ids = EchoFight.resolveIds();
});

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The Queen at the chamber's spawn (south-west 3476, 9498, middle 3478, 9500) and a player beside her. */
function scene({ form = "ground", playerAt = [3475, 9501], random = seeded(3) } = {}) {
  log.length = 0;
  const area = { add() {}, remove() {}, entities: [] };
  const player = {
    at: new base.Location(playerAt[0], playerAt[1], 0), hp: 99, prayer: 70, prayers: new Set(),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => (skill === base.Skill.PRAYER ? player.prayer : 99),
      decreaseCurrentLevel: (skill, amount, floor) => { if (skill === base.Skill.PRAYER) player.prayer = Math.max(floor, player.prayer - amount); },
    }),
    showHitsplat: (value, type) => record("splat", { value, type: type.mine }),
    getLocation: () => player.at, getHitpoints: () => player.hp, isRegistered: () => true, getPrivateArea: () => area,
    sendMessage: (text) => record("message", text),
    performGraphic: (graphic) => record("player-graphic", graphic.getId()),
    getPacketSender: () => ({
      sendGraphic: (graphic, at) => record("tile-graphic", { id: graphic.getId(), delay: graphic.getDelay(), x: at.getX(), y: at.getY() }),
      sendSoundEffect: (id) => record("sound", id),
      sendAreaSound: (id) => record("area-sound", id),
    }),
    getCombat: () => ({ getHitQueue: () => ({ addPendingHit: (hit) => record("hit", hit) }) }),
  };
  const npc = {
    at: new base.Location(3476, 9498, 0), hp: 561, transform: form === "air" ? base.NpcIdentifiers.KALPHITE_QUEEN_3 : -1,
    getId: () => (npc.transform >= 0 ? npc.transform : base.NpcIdentifiers.KALPHITE_QUEEN_2),
    getLocation: () => npc.at, getSize: () => 5, getHitpoints: () => npc.hp,
    getCurrentDefinition: () => ({ getMaxHit: () => 38 }),
    __echoKqMaxHits: [{ label: "melee", maxHit: 38 }, { label: "ranged", maxHit: 35 }, { label: "magic", maxHit: 49 }],
    performAnimation: (animation) => record("seq", animation.getId()),
    performGraphic: (graphic) => record("graphic", graphic.getId()),
    showHeadbar: (id, options) => record("headbar", { id, ...options }),
    removeHeadbar: (id) => record("headbar-off", id),
    forceChat: (text) => record("say", text),
    setMobileInteraction() {}, faceTile: (at) => record("face", [at.getX(), at.getY()]),
  };
  const session = { player, area, retime: () => record("retime", true) };
  const fight = new EchoFight.EchoFight(session, npc, random);
  current = fight;
  return { fight, npc, player, area };
}

const run = (fight, ticks) => { for (let i = 0; i < ticks; i++) fight.tick(); };
const at = (kind, tick) => log.filter((row) => row.kind === kind && (tick === undefined || row.tick === tick));
const attackSeqs = () => new Set([...ids.melee.map((row) => row.seq), ids.magic.ground.seq, ids.magic.air.seq, ids.ranged.seq, ids.punish.ground, ids.punish.air]);
const attacks = () => log.filter((row) => row.kind === "seq" && attackSeqs().has(row.value));

test("her Echo graphics are the Leagues VI recolours, and the emerging legs wear the Leagues VI model", () => {
  const names = base.CacheDefinitions.getSpotanimNames();
  const echo = [ids.magic.ground.spotanim, ids.magic.projectile, ids.magic.impact, ids.ranged.projectile, ids.punish.projectile,
    ids.special.lightning, ids.special.impact, ids.special.ground.spotanim, ids.special.air.spotanim, ids.molt.spotanim];
  for (const id of echo) assert.match(names.get(id), /^leagues_6_/, `spotanim ${id}`);
  // Leagues VI's Queen wears models 60359-60365; the legs loc 60362.
  assert.deepEqual(base.CacheDefinitions.getObject(ids.molt.legs).models.flat(), [60362]);
});

test("she comes to within 8 tiles for her first attack, then attacks from where she stands", () => {
  const { fight } = scene({ playerAt: [3474, 9493] });
  assert.equal(fight.reach(), 8);
  fight.engage();
  assert.equal(fight.reach(), 64);
});

test("her first attack starts the Echo's time and her charge bar: headbar 34 from 0 to 60 over 720 cycles", () => {
  const { fight } = scene();
  fight.engage();
  assert.equal(at("retime").length, 1);
  assert.deepEqual(at("headbar")[0].value, { id: 34, fill: 0, endFill: 60, duration: 720 });
  assert.equal(attacks().length, 1);
});

test("crawling, she attacks every 4 ticks, 5 after magic, with magic after one to three melee attacks and never twice in a row", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { fight } = scene({ random: seeded(seed) });
    fight.engage();
    run(fight, 22);
    const kinds = attacks().map((row) => ({ tick: row.tick, magic: row.value === ids.magic.ground.seq }));
    let run_ = 0;
    for (let i = 1; i < kinds.length; i++) {
      assert.equal(kinds[i].tick - kinds[i - 1].tick, kinds[i - 1].magic ? 5 : 4, `seed ${seed}: attack ${i}`);
    }
    for (const kind of kinds) {
      if (kind.magic) { assert.ok(run_ >= 1 && run_ <= 3, `seed ${seed}: ${run_} melee before magic`); run_ = 0; } else run_ += 1;
    }
    assert.ok(kinds.some((kind) => kind.magic), "at least one magic attack before the special (all 43 recorded cycles)");
  }
});

test("her melee bites (jaws) or claws, rolled normally; her magic always hits at up to 49 and lands 3 ticks later with its impact", () => {
  const { fight } = scene({ random: seeded(9) });
  fight.engage();
  run(fight, 22);
  const melee = log.filter((row) => row.kind === "seq" && ids.melee.some((entry) => entry.seq === row.value));
  assert.ok(melee.length > 0);
  const hits = at("hit").map((row) => row.value);
  assert.ok(hits.some((hit) => hit.method === base.CombatType.MELEE && hit.config === 0), "melee lands the tick she attacks, rolled for accuracy");
  const magic = hits.filter((hit) => hit.method === base.CombatType.MAGIC);
  assert.ok(magic.length > 0);
  for (const hit of magic) {
    assert.equal(hit.config.delay, 3);
    assert.equal(hit.config.rollAccuracy, false, "always accurate (Wiki)");
    assert.equal(hit.config.bypassProtectionPrayer, false, "Protect from Magic, read when it lands, stops it");
    assert.ok(hit.config.damage >= 0 && hit.config.damage <= 49);
  }
  const cast = attacks().find((row) => row.value === ids.magic.ground.seq);
  assert.ok(at("graphic", cast.tick).some((row) => row.value === ids.magic.ground.spotanim), "her glow on her as she casts");
  const projectile = at("projectile", cast.tick)[0].value;
  assert.deepEqual([projectile.id, projectile.delay, projectile.endCycle, projectile.angle, projectile.progress], [ids.magic.projectile, 60, 90, 10, 144]);
  assert.ok(at("player-graphic", cast.tick + 3).some((row) => row.value === ids.magic.impact), "the glow impact on the player as it lands");
});

test("an unprayed magic hit drains 10 Prayer as it lands, with the prayer-drain hitsplat; Protect from Magic stops it", () => {
  for (const [praying, prayer, drains] of [[false, 70, [10, 10]], [false, 14, [10, 4]], [false, 4, [4]], [true, 70, []]]) {
    const { fight, player } = scene({ random: seeded(9) });
    player.prayer = prayer;
    if (praying) player.prayers.add("magic");
    fight.engage();
    run(fight, 25);
    const casts = attacks().filter((row) => row.value === ids.magic.ground.seq);
    assert.equal(casts.length, 2, "two magic attacks in the run");
    // A drain splat only for Prayer actually taken: none once it is at 0.
    const expected = drains.map((value, index) => [casts[index].tick + 3, value, 59]);
    assert.deepEqual(at("splat").map((row) => [row.tick, row.value.value, row.value.type]), expected);
    assert.equal(player.prayer, prayer - drains.reduce((sum, value) => sum + value, 0));
  }
});

test("crawling, a player out of melee range gets the piercing attack, through prayer, with its message", () => {
  const { fight } = scene({ playerAt: [3474, 9493] });
  fight.engage();
  assert.deepEqual(attacks().map((row) => row.value), [ids.punish.ground]);
  assert.deepEqual(at("message").map((row) => row.value), ["<col=a53fff>The Queen punishes your distance with a piercing attack!"]);
  const hit = at("hit")[0].value;
  assert.equal(hit.config.bypassProtectionPrayer, true);
  const projectile = at("projectile")[0].value;
  // 7 tiles from her middle: 20 + 8 a tile = 76 cycles, as recorded, landing 2 ticks later.
  assert.deepEqual([projectile.id, projectile.delay, projectile.endCycle], [ids.punish.projectile, 30, 76]);
  assert.equal(hit.config.delay, 2);
});

test("airborne, she shoots spines from any distance up to 7 and pierces beyond it (Wiki)", () => {
  let { fight } = scene({ form: "air", playerAt: [3475, 9501] });
  fight.engage();
  assert.deepEqual(attacks().map((row) => row.value), [ids.ranged.seq]);
  let projectile = at("projectile")[0].value;
  assert.deepEqual([projectile.id, projectile.endCycle], [ids.ranged.projectile, 44], "3 tiles from her middle: 44 cycles, as recorded");
  assert.equal(at("hit")[0].value.config.delay, 1);
  ({ fight } = scene({ form: "air", playerAt: [3488, 9500] }));
  fight.engage();
  assert.deepEqual(attacks().map((row) => row.value), [ids.punish.air], "8 tiles beyond her footprint");
});

test("crawling special: Bzzzz! 24 ticks after her first attack, five casts 2 ticks apart, round her, under her, round, under, round", () => {
  const { fight } = scene({ random: seeded(4) });
  fight.engage();
  run(fight, 40);
  const say = at("say")[0];
  assert.deepEqual([say.value, say.tick], ["Bzzzz!", 24]);
  assert.equal(at("headbar-off", 24).length, 1, "the bar goes with the screech");
  const casts = log.filter((row) => row.kind === "seq" && row.value === ids.special.ground.seq).map((row) => row.tick);
  assert.deepEqual(casts, [24, 26, 28, 30, 32]);
  const strikes = [26, 28, 30, 32, 34].map((tick) => at("tile-graphic", tick).filter((row) => row.value.id === ids.special.lightning).map((row) => row.value));
  const rings = (tiles) => [...new Set(tiles.map((tile) => Math.max(Math.abs(tile.x - 3478), Math.abs(tile.y - 9500))))].sort();
  assert.deepEqual(strikes.map(rings), [[3, 4, 5, 6], [0, 1, 2], [3, 4, 5, 6], [0, 1, 2], [3, 4, 5, 6]]);
  for (const tile of strikes[0]) assert.equal(tile.delay, 3 * Math.max(Math.abs(tile.x - 3478), Math.abs(tile.y - 9500)), "3 cycles a ring");
  // Her next attack, and the bar again, 13 ticks after the screech.
  const next = attacks().find((row) => row.tick > 24);
  assert.equal(next.tick, 37);
  assert.equal(at("headbar", 37).length, 1);
});

test("the lightning strikes a player on its tiles for 12-33 through prayer, with the glow impact; one off them is untouched", () => {
  const { fight, player } = scene({ random: seeded(4) });
  fight.engage();
  run(fight, 25);
  // Standing 3 out from her middle, in the outer rings, as the first strike lands.
  log.length = 0;
  run(fight, 1);
  let hits = at("hit").map((row) => row.value).filter((hit) => hit.config?.bypassProtectionPrayer);
  assert.equal(hits.length, 1);
  assert.ok(hits[0].config.damage >= 12 && hits[0].config.damage <= 33);
  assert.ok(at("player-graphic").some((row) => row.value === ids.special.impact));
  // Under her as the inner strike comes would be hit; 3 out it misses the player.
  log.length = 0;
  run(fight, 2);
  hits = at("hit").map((row) => row.value).filter((hit) => hit.config?.bypassProtectionPrayer);
  assert.equal(hits.length, 0);
  player.at = new base.Location(3478, 9500, 0);
  log.length = 0;
  run(fight, 2);
  assert.equal(at("hit").filter((row) => row.value.config?.bypassProtectionPrayer).length, 0, "the outer rings miss her middle");
});

/** A worker or guardian of the chamber, recording the hits queued on it. */
function kalphite(name, x, y, size, hp) {
  const npc = { hp, hits: [], isNpc: () => true, getId: () => base.CacheDefinitions.getNpcId(name), getLocation: () => new base.Location(x, y, 0), getSize: () => size,
    getHitpoints: () => npc.hp, getCombat: () => ({ getHitQueue: () => ({ addPendingHit: (hit) => npc.hits.push({ hit, tick: current.tickCount }) }) }) };
  return npc;
}

test("her lightning kills a worker on a struck tile as it strikes, and a guardian the tick after; others are untouched", () => {
  const { fight, area } = scene({ random: seeded(4) });
  // The first strike (24 + 2) is round her, rings 3-6 from her middle (3478, 9500).
  const worker = kalphite("kalphite_worker_chamber", 3482, 9500, 2, 40);
  const guardian = kalphite("kalphite_lord_chamber", 3470, 9498, 4, 170);
  const clear = kalphite("kalphite_worker_chamber", 3490, 9500, 2, 40);
  area.entities = [worker, guardian, clear];
  fight.engage();
  run(fight, 27);
  assert.deepEqual(worker.hits.map((row) => [row.tick, row.hit.config.damage]), [[26, 40]]);
  assert.deepEqual(guardian.hits.map((row) => [row.tick, row.hit.config.damage]), [[27, 170]]);
  assert.equal(clear.hits.length, 0);
});

test("the molt's legs turn to the side of her the player is on: south 0, west 1, north 2, east 3", () => {
  const fp = EchoFight.footprint({ getLocation: () => new base.Location(3476, 9498, 0), getSize: () => 5 });
  const side = (x, y) => EchoFight.legsRotation(fp, new base.Location(x, y, 0));
  assert.deepEqual([side(3478, 9497), side(3475, 9500), side(3478, 9503), side(3481, 9500)], [0, 1, 2, 3]);
});

test("airborne special: six casts 3 ticks apart from 2 after the screech, each a shadowed line toward the player struck 2 ticks later", () => {
  const { fight } = scene({ form: "air", playerAt: [3478, 9503], random: seeded(6) });
  fight.engage();
  run(fight, 50);
  const say = at("say")[0];
  assert.equal(say.tick, 24);
  const casts = log.filter((row) => row.kind === "seq" && row.value === ids.special.air.seq).map((row) => row.tick);
  assert.deepEqual(casts, [26, 29, 32, 35, 38, 41]);
  for (const tick of casts) {
    const shadow = at("tile-graphic", tick).filter((row) => row.value.id === ids.special.shadow).map((row) => `${row.value.x},${row.value.y}`);
    const strike = at("tile-graphic", tick + 2).filter((row) => row.value.id === ids.special.lightning).map((row) => `${row.value.x},${row.value.y}`);
    assert.equal(shadow.length, 27, "nine rows of three toward a player due north");
    assert.deepEqual(strike.sort(), shadow.sort());
  }
  assert.deepEqual(at("face", 26)[0].value, [3478, 9508], "she faces 8 out along the line");
  assert.equal(attacks().find((row) => row.tick > 24).tick, 47, "she attacks again 23 ticks after the screech");
});

test("the lines and rings have the recorded shapes", () => {
  assert.equal(EchoFight.ringTiles(0, 0, 0, 2).length, 25);
  assert.equal(EchoFight.ringTiles(0, 0, 3, 6).length, 169 - 25);
  // North: rows 0-8, three wide.
  const north = EchoFight.lineTiles(0, 0, 0, 8).map((tile) => `${tile.x},${tile.y},${tile.delay / 3}`);
  assert.equal(north.length, 27);
  assert.ok(north.includes("-1,0,1") && north.includes("1,0,1") && north.includes("1,8,8"));
  // A diagonal: the step and the two tiles between it and the last.
  const diagonal = EchoFight.lineTiles(0, 0, -6, 6).map((tile) => `${tile.x},${tile.y}`).sort();
  for (const tile of ["0,0", "-1,0", "0,1", "-1,1", "-2,1", "-1,2", "-2,2", "-6,6", "-5,6", "-6,5"]) assert.ok(diagonal.includes(tile), tile);
  assert.equal(diagonal.length, 1 + 6 * 3);
  // Aim: 5 past the player, in the nearest of eight directions from her middle (241 of 243 recorded casts).
  assert.deepEqual(EchoFight.aimAt(0, 0, -1, 3), { x: -1, y: 8 });
  assert.deepEqual(EchoFight.aimAt(0, 0, -3, 0), { x: -8, y: 0 });
  assert.deepEqual(EchoFight.aimAt(0, 0, -4, 0), { x: -9, y: 0 });
  assert.deepEqual(EchoFight.aimAt(0, 0, -3, 2), { x: -8, y: 7 });
  assert.deepEqual(EchoFight.aimAt(0, 0, -1, 1), { x: -6, y: 6 });
  // Spines and piercing shots: 44-68 cycles land a tick later, 76-84 two, 108 three (all recorded flights).
  assert.deepEqual([44, 52, 60, 68, 76, 84, 108].map(EchoFight.landingTicks), [1, 1, 1, 1, 2, 2, 3]);
});

test("her molt: the Echo's emerging graphic and legs for 9 ticks, the bar off at 13 and the airborne form's first attack at 14", () => {
  const { fight, npc } = scene({ random: seeded(2) });
  fight.engage();
  run(fight, 6);
  npc.transform = base.NpcIdentifiers.KALPHITE_QUEEN_3;
  log.length = 0;
  const start = fight.tickCount;
  fight.molt();
  assert.ok(at("graphic").some((row) => row.value === ids.molt.spotanim));
  assert.deepEqual(at("loc").map((row) => row.value), [ids.molt.legs]);
  run(fight, 12);
  fight.engage();
  assert.equal(attacks().length, 0, "the engine bringing her in after the molt does not start her early");
  run(fight, 2);
  assert.equal(at("loc-del")[0].tick, start + 9);
  assert.equal(at("headbar-off")[0].tick, start + 13);
  const first = attacks()[0];
  assert.deepEqual([first.tick, first.value], [start + 14, ids.ranged.seq]);
  assert.equal(at("headbar").length, 1, "the bar fills again from it");
});

test("her last crawling hit stops a special under way: no more casts or strikes until the airborne form", () => {
  const { fight, npc } = scene({ random: seeded(4) });
  fight.engage();
  run(fight, 25);
  log.length = 0;
  // Stands in for the molt starting (Encounter's onNpcBeforeDeath).
  Object.defineProperty(fight, "molting", { get: () => true, configurable: true });
  run(fight, 10);
  assert.equal(log.filter((row) => row.kind === "seq" || row.kind === "tile-graphic").length, 0);
});

test("a crawling form at 0 hitpoints before her molt does not end the fight", () => {
  const { fight, npc } = scene();
  fight.engage();
  npc.hp = 0;
  fight.tick();
  assert.equal(fight.over, false);
});

test("once her airborne form is down she attacks no more, and the Echo's time ends on that tick", () => {
  const { fight, npc } = scene({ form: "air" });
  fight.engage();
  npc.hp = 0;
  log.length = 0;
  run(fight, 30);
  assert.equal(attacks().length, 0);
  assert.equal(fight.over, true);
  assert.ok(Number.isInteger(fight.diedAt));
});
