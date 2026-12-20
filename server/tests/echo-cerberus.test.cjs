// From server/: node --test tests/echo-cerberus.test.cjs (after yarn build).
//
// The Leagues Echo Cerberus' fight (EchoFight.Cerberus.js) tick by tick, against the Wiki
// (Cerberus (Echo)) and the recorded fights (docs/echo-cerberus.md): her wake behind the fire wall,
// the eight-attack style cycles with the lava spray and the howl, the spray's lines and pools, the
// souls and her half-health summon. Real cache ids; Cerberus, the player and the packets are recorders.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const base = require("../dist/plugins/PluginManager").PluginManager.getCoreApi();

const Common = require("../plugins/bosses/cerberus/Common.Cerberus");
const Lair = require("../plugins/bosses/cerberus/Lair.Cerberus");
const EchoFight = require("../plugins/bosses/cerberus/EchoFight.Cerberus");

const log = [];
let current = null;
const record = (kind, value) => log.push({ kind, value, tick: current?.tickCount });
let ids;
let spawned = [];
let prayersOn = new Set();

before(async () => {
  await CachePipeline.initialize(process.cwd());
  class Projectile {
    constructor(start, end, lockon, id, delay, endCycle, startHeight, endHeight) {
      Object.assign(this, { from: [start.getX(), start.getY()], to: [end.getX(), end.getY()], id, delay, endCycle, startHeight, endHeight });
    }
    withSource() { return this; }
    withAngle(angle) { this.angle = angle; return this; }
    withProgress(progress) { this.progress = progress; return this; }
    sendProjectile() { record("projectile", this); }
  }
  class PendingHit { constructor(attacker, target, method, delay) { const type = method.type(); Object.assign(this, { type: Object.keys(base.CombatType).find((name) => base.CombatType[name] === type), delay }); } }
  const core = { ...base, Projectile, PendingHit, TaskManager: { submit() {} }, World: { getProcessCycle: () => 1000 + (current?.tickCount ?? 0) } };
  const prayers = { PROTECT_FROM_MAGIC: "magic", PROTECT_FROM_MISSILES: "ranged", PROTECT_FROM_MELEE: "melee", isActivated: (player, prayer) => prayersOn.has(prayer) };
  const api = new Proxy({
    core,
    getPrayerHandler: () => prayers,
    spawnNpc: (def) => {
      const npc = soulNpc(def);
      spawned.push(npc);
      return npc;
    },
    removeNpc: (npc) => { npc.removed = current?.tickCount; },
  }, { get: (target, name) => target[name] ?? (() => {}) });
  Common.init(api);
  ids = EchoFight.resolveIds();
});

function soulNpc(def) {
  const npc = {
    id: def.id, at: new base.Location(def.x, def.y, def.z), said: [], moves: 0, glides: 0,
    getId: () => npc.id, getLocation: () => npc.at,
    moveTo: (to) => { npc.at = to; npc.moves += 1; },
    teleportInView: (to) => { npc.at = to; npc.glides += 1; },
    performAnimation: (animation) => record("soul-seq", { id: npc.id, seq: animation.getId() }),
    forceChat: (text) => npc.said.push({ text, tick: current?.tickCount }),
    getMovementQueue: () => ({ setBlockMovement() {} }), setFlag() {},
  };
  return npc;
}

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

const NORTH = () => Common.data.arenas.find((arena) => arena.name === "north");

/** The north arena's Echo: Cerberus' south-west tile (1302, 1312), the player south of her past the fire wall. */
function scene({ playerAt = [1304, 1308], hp = 1620, random = seeded(3) } = {}) {
  log.length = 0;
  spawned = [];
  prayersOn = new Set();
  const area = { add() {} };
  const player = {
    at: new base.Location(playerAt[0], playerAt[1], 0), hp: 99,
    getLocation: () => player.at, getHitpoints: () => player.hp, isRegistered: () => true, getPrivateArea: () => area,
    performGraphic: (graphic) => record("player-graphic", { id: graphic.getId(), delay: graphic.getDelay() }),
    getPacketSender: () => ({
      sendGraphic: (graphic, at) => record("tile-graphic", { id: graphic.getId(), delay: graphic.getDelay(), x: at.getX(), y: at.getY() }),
      sendAreaSound: (id) => record("area-sound", id),
    }),
    getCombat: () => ({ getHitQueue: () => ({
      addPendingHit: (hit) => record("hit", hit),
      addPendingDamage: (damages) => record("damage", damages.map((damage) => damage.getDamage())[0]),
    }) }),
  };
  const npc = {
    at: new base.Location(1302, 1312, 0), hp, transform: Common.ids.npcs.sitting,
    getLocation: () => npc.at, getSize: () => 5, getHitpoints: () => npc.hp, getMaxHitpoints: () => 1620,
    performAnimation: (animation) => record("seq", animation.getId()),
    forceChat: (text) => record("say", text),
    setNpcTransformationId: (id) => { npc.transform = id; record("transform", id); },
    setMobileInteraction() {},
  };
  const arena = new Lair.Arena(NORTH());
  const session = { player, area, arena, retime: () => record("retime", true) };
  const fight = new EchoFight.EchoFight(session, npc, random);
  current = fight;
  return { fight, npc, player };
}

const run = (fight, ticks) => { for (let i = 0; i < ticks; i++) fight.tick(); };
const rows = (kind) => log.filter((row) => row.kind === kind);

/** Her actions in order: M/R/S for magic, ranged and bite, L for a spray, H for a howl (its first). */
function actions() {
  const out = [];
  for (const row of log) {
    if (row.kind === "seq" && row.value === ids.seqs.spray) out.push({ a: "L", tick: row.tick });
    else if (row.kind === "seq" && row.value === ids.seqs.howl && !out.some((o) => o.a === "H" && row.tick - o.tick <= 4 && row.tick > o.tick)) out.push({ a: "H", tick: row.tick });
    else if (row.kind === "seq" && row.value === ids.seqs.melee) out.push({ a: "S", tick: row.tick });
    else if (row.kind === "projectile" && row.value.id === ids.spotanims.magic) out.push({ a: "M", tick: row.tick });
    else if (row.kind === "projectile" && row.value.id === ids.spotanims.ranged) out.push({ a: "R", tick: row.tick });
  }
  return out;
}

test("her graphics are the Leagues VI recolours of the recorded Leagues V ones", () => {
  const names = base.CacheDefinitions.getSpotanimNames();
  for (const role of ["magic", "magicHit", "ranged", "rangedHit", "flame", "pool"]) {
    assert.match(names.get(ids.spotanims[role]), /^leagues_6_/, role);
  }
});

test("she sits until the player is past the fire wall, checked from 12 ticks and every 4, stands 3 ticks and attacks the tick after", () => {
  const { fight, player, npc } = scene({ playerAt: [1304, 1300] });
  run(fight, 13);
  assert.equal(rows("seq").length, 0, "still sitting with the player behind the fire");
  player.at = new base.Location(1304, 1308, 0);
  run(fight, 2);
  assert.equal(rows("seq").length, 0, "no check between the 4-tick checks");
  run(fight, 1);
  assert.equal(ids.seqs.wake, base.CacheDefinitions.getSeqId("cerberus_idle_to_stand"));
  assert.deepEqual(rows("seq").map((row) => [row.value, row.tick]), [[ids.seqs.wake, 16]]);
  run(fight, 3);
  assert.equal(npc.transform, Common.ids.npcs.attacking);
  assert.equal(rows("transform")[0].tick, 19);
  run(fight, 1);
  assert.deepEqual(actions(), [{ a: "M", tick: 20 }], "her first attack, magic");
  assert.equal(rows("retime").length, 1, "the Echo's time starts with it");
});

test("eight attacks a style, magic then ranged then melee: the fourth and eighth a spray, a howl after the eighth (Wiki)", () => {
  const { fight } = scene();
  run(fight, 12 + 3 + 1 + 240);
  const seq = actions().map((row) => row.a).join("");
  assert.equal(seq.slice(0, 28), "MMMLMMMLHRRRLRRRLHSSSLSSSLHM");
});

test("she attacks every 6 ticks (Wiki), 8 after a spray and 12 after a howl (recorded)", () => {
  const { fight } = scene();
  run(fight, 16 + 120);
  const list = actions();
  for (let i = 1; i < list.length; i++) {
    const gap = list[i].tick - list[i - 1].tick;
    const want = list[i - 1].a === "L" ? 8 : list[i - 1].a === "H" ? 12 : 6;
    assert.equal(gap, want, `${list[i - 1].a} -> ${list[i].a} at ${list[i].tick}`);
  }
});

test("magic: her fire-breath animation, the hellfire ball from her magic head, its hit and impact landing with it", () => {
  const { fight } = scene({ playerAt: [1304, 1308] });
  run(fight, 16);
  const shot = rows("projectile")[0].value;
  // From her magic head, south-west + (4, 0), to the player 4 tiles away: 60 + 30 a tile.
  assert.deepEqual([shot.from, shot.to, shot.delay, shot.endCycle, shot.angle, shot.progress], [[1306, 1312], [1304, 1308], 60, 180, 16, 32]);
  assert.equal(ids.seqs.magic, base.CacheDefinitions.getSeqId("cerberus_fire_breath"));
  assert.deepEqual(rows("seq").map((row) => [row.value, row.tick]), [[ids.seqs.wake, 12], [ids.seqs.magic, 16]], "wake, then her magic attack animation");
  assert.deepEqual({ ...rows("hit")[0].value }, { type: "MAGIC", delay: 6 });
  assert.deepEqual(rows("player-graphic")[0].value, { id: ids.spotanims.magicHit, delay: 180 });
});

test("ranged and the bite: the bone ball with her ranged animation, the bite landing at once from any distance", () => {
  assert.equal(ids.seqs.ranged, base.CacheDefinitions.getSeqId("cerberus_attack_range"));
  assert.equal(ids.seqs.melee, base.CacheDefinitions.getSeqId("cerberus_bite"));
  const { fight } = scene({ playerAt: [1308, 1313] });
  run(fight, 82);
  const ranged = log.find((row) => row.kind === "projectile" && row.value.id === ids.spotanims.ranged);
  assert.ok(ranged);
  assert.ok(rows("seq").some((row) => row.value === ids.seqs.ranged && row.tick === ranged.tick));
  assert.equal(ranged.value.delay, 30);
  // Recorded (2000490 tick 2348): the player east of her, her ranged head at her south-east corner.
  assert.deepEqual(ranged.value.from, [1306, 1312], "from her ranged head, turned toward the player");
  run(fight, 70);
  const bite = rows("seq").find((row) => row.value === ids.seqs.melee);
  assert.ok(bite, "she bites a player 2 tiles off her footprint");
  assert.ok(rows("hit").some((row) => row.tick === bite.tick && row.value.type === "MELEE" && row.value.delay === 0));
});

test("the spray: two lines from 5 tiles out back to the player's tile, flames, pools, 50 to a player on a line as it arrives", () => {
  const { fight, player } = scene({ playerAt: [1304, 1306 + 2] });
  run(fight, 16 + 18);
  const spray = rows("seq").find((row) => row.value === ids.seqs.spray);
  assert.equal(spray.tick, 34);
  assert.deepEqual(rows("say").map((row) => row.value), ["Grrrrrrrrr"]);
  const flames = rows("projectile").filter((row) => row.value.id === ids.spotanims.flame);
  assert.equal(flames.length, 2);
  for (const flame of flames) {
    const [tx, ty] = flame.value.to;
    assert.equal(Math.max(Math.abs(tx - 1304), Math.abs(ty - 1308)), 5, "5 tiles out");
    assert.ok(tx === 1304 || ty === 1308 || Math.abs(tx - 1304) === Math.abs(ty - 1308), "on one of the eight lines");
    assert.deepEqual([flame.value.delay, flame.value.endCycle, flame.value.angle, flame.value.progress], [20, 60, 100, 0]);
  }
  run(fight, 2);
  const flameTiles = rows("tile-graphic").filter((row) => row.value.id === ids.spotanims.flame);
  assert.equal(flameTiles.length, 12);
  assert.deepEqual(flameTiles.slice(0, 6).map((row) => row.value.delay), [0, 10, 20, 30, 40, 50]);
  assert.deepEqual(flameTiles.slice(0, 6).at(-1).value, { id: ids.spotanims.flame, delay: 50, x: 1304, y: 1308 }, "ending on the player's tile");
  run(fight, 2);
  assert.deepEqual(rows("damage").map((row) => [row.value, row.tick]), [[50, 38]], "the player, still on the spray's tile, is caught");
  run(fight, 1);
  assert.deepEqual(rows("damage").at(-1), { kind: "damage", value: 13, tick: 39 }, "then 13 a tick standing in it");
  player.at = new base.Location(1300, 1302, 0);
  run(fight, 2);
  assert.equal(rows("damage").length, 2, "nothing off the pools");
});

test("the pools are sent again every tick for 2 minutes (Wiki), and go out at her death", () => {
  const { fight, player, npc } = scene({ playerAt: [1304, 1308] });
  run(fight, 34 + 4);
  player.at = new base.Location(1290, 1296, 0);
  assert.equal(fight.pools.size, 11, "two lines of 6, sharing the player's tile");
  log.length = 0;
  run(fight, 1);
  assert.equal(rows("tile-graphic").filter((row) => row.value.id === ids.spotanims.pool && row.value.delay === 0).length, 11, "11 tiles (the player's shared), resent");
  npc.hp = 0;
  log.length = 0;
  run(fight, 2);
  assert.equal(rows("tile-graphic").filter((row) => row.value.id === ids.spotanims.pool).length, 0);
  assert.ok(fight.over);
  assert.equal(fight.diedAt, 1000 + 40);
});

test("a pool lasts 200 ticks", () => {
  const { fight } = scene({ playerAt: [1304, 1308] });
  run(fight, 38);
  const tile = [...fight.pools.values()].find((pool) => pool.laidAt === 36);
  assert.equal(tile.until, 236);
});

test("the howl: three howls 2 ticks apart, each a row of three souls, one of each style, attacking 14-34 ticks on, west first", () => {
  const { fight } = scene({ playerAt: [1304, 1308] });
  run(fight, 72);
  const howls = rows("seq").filter((row) => row.value === ids.seqs.howl);
  assert.deepEqual(howls.map((row) => row.tick), [68, 70, 72]);
  assert.deepEqual(rows("say").filter((row) => row.value === "Aaarrrooooooo").length, 3);
  assert.equal(spawned.length, 9);
  for (let wave = 0; wave < 3; wave++) {
    const row = spawned.slice(wave * 3, wave * 3 + 3);
    assert.deepEqual(row.map((npc) => npc.at.getX()).sort(), [1303, 1304, 1305]);
    assert.deepEqual(new Set(row.map((npc) => npc.id)), new Set([Common.ids.npcs.soulRanged, Common.ids.npcs.soulMagic, Common.ids.npcs.soulMelee]));
  }
  run(fight, 40);
  const shots = rows("projectile").filter((row) => [ids.spotanims.soulRanged, ids.spotanims.soulMagic, ids.spotanims.soulMelee].includes(row.value.id));
  assert.deepEqual(shots.map((row) => row.tick), [82, 84, 86, 90, 92, 94, 98, 100, 102]);
  assert.deepEqual(shots.map((row) => row.value.from[0]), [1303, 1304, 1305, 1303, 1304, 1305, 1303, 1304, 1305]);
  assert.deepEqual(shots.map((row) => row.value.from[1]), [1318, 1318, 1318, 1319, 1319, 1319, 1320, 1320, 1320], "each row stopped 6, 7, 8 tiles north of her south edge");
  // Unprayed, each hits 30 (Wiki).
  assert.ok(rows("damage").filter((row) => row.tick > 82).every((row) => row.value === 30 || row.value === 50 || row.value === 13));
  assert.equal(rows("damage").filter((row) => row.value === 30).length, 9);
});

test("a soul's attack does nothing to a player praying against its style as it attacks: no damage, no drain", () => {
  const { fight } = scene({ playerAt: [1304, 1308] });
  prayersOn = new Set(["magic", "ranged", "melee"]);
  run(fight, 16 + 54 + 40);
  assert.equal(rows("damage").filter((row) => row.value === 30).length, 0);
});

test("the souls walk back, mutter and go 41 ticks after attacking; after her death the ones yet to attack vanish in smoke", () => {
  const { fight, npc } = scene({ playerAt: [1304, 1308] });
  run(fight, 82);
  const first = spawned[0];
  assert.equal(first.at.getY(), 1318);
  npc.hp = 0;
  run(fight, 30);
  const puffs = rows("tile-graphic").filter((row) => row.value.id === ids.spotanims.soulGone);
  assert.equal(puffs.length, 8, "all but the first soul (which attacked at 82) vanish on their attack ticks");
  assert.equal(first.removed, undefined);
  run(fight, 40);
  assert.equal(first.removed, 82 + 41);
  assert.ok(first.said.length > 0 && first.said.every((line) => ["I obey.", "Join us.", "Steal your soul."].includes(line.text)));
  assert.ok(first.at.getY() > 1318, "walked back north");
});

test("below half health she howls once more, without changing style (Wiki)", () => {
  const { fight, npc } = scene({ playerAt: [1304, 1308] });
  run(fight, 16 + 6);
  npc.hp = 800;
  run(fight, 6 + 12 + 6 * 2 + 8);
  const seq = actions().map((row) => row.a).join("");
  assert.equal(seq.slice(0, 7), "MMHMLMM");
  run(fight, 50);
  assert.equal(actions().filter((row) => row.a === "H").length, 2, "only once, plus the regular howl");
});

test("a soul's shot already on its way still lands if she dies before it does", () => {
  const { fight, npc } = scene({ playerAt: [1304, 1308] });
  run(fight, 82);
  assert.equal(rows("damage").filter((row) => row.value === 30).length, 0, "the first soul's shot is in the air");
  npc.hp = 0;
  run(fight, 6);
  assert.equal(rows("damage").filter((row) => row.value === 30).length, 1, "it lands 4-5 ticks after the attack");
});

test("a player caught by a spray's line takes its 50, not the pool's 13 as well, that tick", () => {
  const { fight, player } = scene({ playerAt: [1304, 1308] });
  run(fight, 35);
  const line = fight.pools.size;
  assert.equal(line, 0);
  run(fight, 2);
  // On the tick the line lands, a tile laid the tick before is under them.
  const [laid] = [...fight.pools.values()].filter((pool) => pool.laidAt === 36);
  player.at = new base.Location(laid.x, laid.y, 0);
  run(fight, 1);
  assert.deepEqual(rows("damage").filter((row) => row.tick === 38).map((row) => row.value), [50]);
});

test("her wake check reads where the player stood the tick before: crossing on the check's own tick waits for the next", () => {
  const { fight, player } = scene({ playerAt: [1304, 1300] });
  run(fight, 11);
  player.at = new base.Location(1304, 1308, 0);
  run(fight, 1);
  assert.equal(rows("seq").length, 0, "not at 12");
  run(fight, 4);
  assert.deepEqual(rows("seq").map((row) => [row.value, row.tick]), [[ids.seqs.wake, 16]]);
});

test("a soul's prayer counts as the player's turn on its tick leaves it: a switch that tick blocks or lets it through", () => {
  const { fight } = scene({ playerAt: [1304, 1308] });
  run(fight, 82);
  // The first soul attacked on this tick's task; the player switches its prayer on in their turn.
  prayersOn = new Set(["magic", "ranged", "melee"]);
  fight.afterInput();
  run(fight, 2);
  // The second soul attacked with the prayers up; the player switches them off in their turn.
  prayersOn = new Set();
  fight.afterInput();
  run(fight, 5);
  assert.equal(rows("damage").filter((row) => row.value === 30).length, 1, "only the second soul's shot lands");
});

test("the souls glide a tile a tick in view, as live's teleports without the jump flag, never a plain move", () => {
  const { fight } = scene({ playerAt: [1304, 1308] });
  run(fight, 82 + 20);
  assert.equal(spawned.length, 9);
  for (const soul of spawned) {
    assert.equal(soul.moves, 0, "no plain moveTo, which drops the NPC from view for the tick");
    assert.ok(soul.glides >= 9, "walked to its row");
  }
});

const way = (to, from) => `${Math.sign(to[0] - from[0])},${Math.sign(to[1] - from[1])}`;

test("the spray's first line runs north if open, else east; the second any other open way, never behind the fire wall or into her", () => {
  // South of her against the wall (recorded at 1304,1307: east with north-west, east with west):
  // north lands in her, so east; the second is north-east, west or north-west.
  const seconds = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const { fight } = scene({ playerAt: [1304, 1307], random: seeded(seed) });
    run(fight, 40);
    const flames = rows("projectile").filter((row) => row.value.id === ids.spotanims.flame);
    assert.ok(flames.length >= 2);
    for (let i = 0; i + 1 < flames.length; i += 2) {
      assert.equal(way(flames[i].value.to, [1304, 1307]), "1,0", "east first");
      seconds.add(way(flames[i + 1].value.to, [1304, 1307]));
    }
  }
  assert.deepEqual([...seconds].sort(), ["-1,0", "-1,1", "1,1"], "west, north-west and north-east, at random");
  // East of her, where north is open (recorded at 1307,1314 and 1308,1313: north first).
  const { fight } = scene({ playerAt: [1308, 1313] });
  run(fight, 40);
  const flame = rows("projectile").find((row) => row.value.id === ids.spotanims.flame);
  assert.equal(way(flame.value.to, [1308, 1313]), "0,1", "north first");
});

test("her heads turn with her toward the player: recorded launch tiles south, west and east of her", () => {
  // [player, kind, recorded source] (2000490/2000319): magic from her side head, ranged the other.
  const cases = [
    [[1304, 1308], "magic", [1306, 1312]],
    [[1304, 1308], "ranged", [1302, 1312]],
    [[1299, 1313], "magic", [1302, 1312]],
    [[1301, 1313], "ranged", [1302, 1316]],
    [[1308, 1313], "ranged", [1306, 1312]],
  ];
  for (const [at, kind, from] of cases) {
    const { fight } = scene({ playerAt: at });
    fight.attack(kind);
    const shot = rows("projectile")[0].value;
    assert.deepEqual(shot.from, from, `${kind} with the player at ${at}`);
  }
});
