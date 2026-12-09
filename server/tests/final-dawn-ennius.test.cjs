// The Final Dawn: Ennius Tullus (14331) on the real crypt map, ticked by World.process().
// Sources are in plugins/quests/finaldawn/Ennius.TheFinalDawn.js (RSProx recordings 3128 and 1162, the
// OSRS Wiki). Revert check: without the plugin's registration the fight tests fail.
const assert = require("node:assert/strict");
process.env.DISABLE_PLAYER_BOTS = "1";
const { test, before } = require("node:test");
const path = require("node:path");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");

let core;
let Ennius;
let serial = 0;

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  core = PluginManager.getCoreApi();
  Ennius = require("../plugins/quests/finaldawn/Ennius.TheFinalDawn");
  Ennius(PluginManager.createApi("EnniusFinalDawnTest"));
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1335, 9353);
});

// The recorded ids (3128), checked against the rev 242 gamevals: vmq4_crypt_ennius_boss, human_sword_slash,
// vmq4_ennius_lines_special, vmq4_ennius_cast, vmq4_arkan_blade_special, the fire marker, explosion and
// protection spotanims.
const BOSS_ID = 14331;
const SEQ = { MELEE: 390, STRIKE: 12275, BLAST: 12277, SMITE: 12297 };
const SPOT = { MARKER: 3307, EXPLOSION: 3310, SAFE: 3311 };
const CRYPT_ARENA = { minX: 1332, maxX: 1339, minY: 9350, maxY: 9357 };
const PROTECT_FROM_MELEE = 18;
const PIETY = 26;

/** A crypt fight as the quest starts it (3128 tick 2617): the player at 1334,9353, Ennius at 1337,9353. */
function arena(t, { special = "blast", radius = 2, playerTile = [1334, 9353], prayers = [PROTECT_FROM_MELEE] } = {}) {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const channel = { kind: "test", binaryTransport: true, isOpen: () => true, send: () => true,
    close() {}, onData() {}, onClose() {}, onError() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername(`ennius${serial++}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(playerTile[0], playerTile[1], 2));
  player.setNeedsPlacement(false);
  player.setAutoRetaliate(false);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE,
    core.Skill.MAGIC, core.Skill.RANGED, core.Skill.PRAYER]) {
    player.getSkillManager().setMaxLevel(skill, 99).setCurrentLevels(skill, 99, false);
  }
  for (const prayer of prayers) player.getPrayerActive()[prayer] = true;
  t.mock.method(player, "onAdd", () => {});
  t.mock.method(player, "onRemove", () => {});
  assert.equal(core.World.getPlayers().add(player), true);
  const npc = NPC.create(BOSS_ID, new core.Location(1337, 9353, 2));
  assert.equal(core.World.getNpcs().add(npc), true);
  npc.setNeedsPlacement(false);
  core.World.refreshActiveRegions();

  const log = { anims: [], graphics: [], messages: [], varbits: [], hits: [] };
  const cycle = () => core.World.getProcessCycle();
  const realAnimate = npc.performAnimation.bind(npc);
  t.mock.method(npc, "performAnimation", (animation) => { log.anims.push([cycle(), animation.getId()]); realAnimate(animation); });
  t.mock.method(player, "sendMessage", (text) => log.messages.push([cycle(), text]));
  const sender = player.getPacketSender();
  const realGraphic = sender.sendGraphic.bind(sender);
  t.mock.method(sender, "sendGraphic", (graphic, at) => {
    log.graphics.push({ cycle: cycle(), id: graphic.id, delay: graphic.delay, x: at.getX(), y: at.getY() });
    return realGraphic(graphic, at);
  });
  const realVarbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => { log.varbits.push([cycle(), id, value]); return realVarbit(id, value); });
  const queue = player.getCombat().getHitQueue();
  const realDamage = queue.addPendingDamage.bind(queue);
  t.mock.method(queue, "addPendingDamage", (damages) => {
    for (const d of damages) log.hits.push([cycle(), d.getDamage(), d.getSplatType?.(true) ?? null, "damage"]);
    return realDamage(damages);
  });
  const realHit = queue.addPendingHit.bind(queue);
  t.mock.method(queue, "addPendingHit", (hit, at) => {
    log.hits.push([cycle(), hit.getTotalDamage(), null, hit.getAttacker() === npc ? "boss" : "other"]);
    return realHit(hit, at);
  });

  const realPick = Ennius._test.chance.pick;
  Ennius._test.chance.pick = (list) => {
    if (typeof list[0] === "number") return radius;
    const want = typeof special === "function" ? special(list) : special;
    return list.includes(want) ? want : list[0];
  };

  t.after(() => {
    Ennius._test.chance.pick = realPick;
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(npc);
    if (npc.isRegistered()) core.World.getNpcs().remove(npc);
    core.World.getPlayers().remove(player);
    core.World.refreshActiveRegions();
  });

  npc.getCombat().attack(player);
  npc.getCombat().setAttackDelay(4);
  const start = cycle();
  const tick = (n = 1) => { for (let i = 0; i < n; i++) { core.World.process(); session.flushPackets(); } };
  const at = (c) => c - start;
  return { player, npc, log, tick, at, start, cycle };
}

const animsOf = (s, ids) => s.log.anims.filter(([, id]) => ids.includes(id)).map(([c, id]) => [s.at(c), id]);

test("he swings every 3 ticks from 4 after he appears, four times before his first special and three between (3128 2621-2690)", (t) => {
  const s = arena(t, { special: (list) => (list.includes("blast") ? "blast" : "strike"), radius: 4 });
  s.tick(15);
  assert.equal(s.player.getHitpoints(), 99, "Protect from Melee blocks his swings before the enrage");
  s.tick(25);
  const seen = animsOf(s, [SEQ.MELEE, SEQ.BLAST, SEQ.STRIKE]);
  assert.deepEqual(seen.slice(0, 9), [
    [4, SEQ.MELEE], [7, SEQ.MELEE], [10, SEQ.MELEE], [13, SEQ.MELEE], [16, SEQ.BLAST],
    [24, SEQ.MELEE], [27, SEQ.MELEE], [30, SEQ.MELEE], [34, SEQ.STRIKE],
  ], "melee 3 ticks apart, a Blast after 4 then 3 swings, his next swing 8 after the Blast, never a Blast twice running");
});

test("a Blast lights a safe ring around him; off it, 20-30 lands 4 ticks later and sets the player alight (3128 2633-2678)", (t) => {
  const s = arena(t, { special: "blast", radius: 2 });
  s.tick(17); // the Blast is cast at +16, the boss beside the player at 1335,9353
  const boss = [s.npc.getLocation().getX(), s.npc.getLocation().getY()];
  const cast = s.log.graphics.filter((g) => s.at(g.cycle) === 16);
  const safe = cast.filter((g) => g.id === SPOT.SAFE);
  const fire = cast.filter((g) => g.id === SPOT.EXPLOSION);
  const ring = (g) => Math.max(Math.abs(g.x - boss[0]), Math.abs(g.y - boss[1]));
  assert.ok(safe.length > 0 && safe.every((g) => ring(g) === 2 || ring(g) === 3), "the safe ring is 2-3 tiles out");
  assert.ok(safe.every((g) => g.delay === 0));
  assert.ok(fire.every((g) => (ring(g) < 2 || ring(g) > 3) && g.delay === 122 + 2 * (ring(g) - 1)), "explosions ripple out from 122");
  assert.equal(safe.length + fire.length, 63, "every arena tile but his own");
  assert.ok([...safe, ...fire].every((g) => g.x >= CRYPT_ARENA.minX && g.x <= CRYPT_ARENA.maxX && g.y >= CRYPT_ARENA.minY && g.y <= CRYPT_ARENA.maxY));
  s.tick(2);
  assert.equal(s.player.getHitpoints(), 99, "nothing before it lands");
  s.tick(1); // +20
  const blast = s.log.hits.find(([c, , , kind]) => s.at(c) === 20 && kind === "boss");
  assert.ok(blast && blast[1] >= 20 && blast[1] <= 30, `Blast hit ${blast?.[1]}`);
  assert.ok(s.log.messages.some(([c, text]) => s.at(c) === 20 && text === "<col=ff8e32>You have been set alight!"));
  s.tick(9); // +29, before anything else of his lands (his next special is cast at +33)
  const burns = s.log.hits.filter(([, , splat]) => splat === 74).map(([c, d]) => [s.at(c), d]);
  assert.deepEqual(burns, [[20, 1], [24, 1], [28, 1]], "1 at once, then every 4 ticks");
  const total = s.log.varbits.filter(([, id]) => id === 10964).map(([c, , v]) => [s.at(c), v]);
  assert.deepEqual(total, [[20, 10], [24, 9], [28, 8]]);
});

test("set alight: 1 at once and every 4 ticks, eleven in all, counted down from 10 (3128 2637-2678)", (t) => {
  const s = arena(t, { special: "blast", radius: 2 });
  s.npc.getCombat().reset();
  s.npc.getMovementQueue().setBlockMovement(true);
  s.player.getCombat().reset();
  const from = s.cycle();
  Ennius._test.setAlight(s.npc, s.player);
  s.tick(45);
  const since = (c) => c - from;
  assert.deepEqual(s.log.messages.map(([, text]) => text), ["<col=ff8e32>You have been set alight!"]);
  const burns = s.log.hits.filter(([, , splat]) => splat === 74).map(([c, d]) => [since(c), d]);
  assert.deepEqual(burns, [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40].map((c) => [c, 1]), "eleven burns, 4 ticks apart");
  const total = s.log.varbits.filter(([, id]) => id === 10964).map(([c, , v]) => [since(c), v]);
  assert.deepEqual(total, [[0, 10], [4, 9], [8, 8], [12, 7], [16, 6], [20, 5], [24, 4], [28, 3], [32, 2], [36, 1], [40, 0]]);
  const splat = s.log.varbits.filter(([, id]) => id === 10965).map(([c, , v]) => [since(c), v]);
  assert.deepEqual(splat, [[0, 1], [41, 0]], "the burn hitsplat flag clears a tick after the last");
  assert.equal(s.player.getHitpoints(), 99 - 11);
});

/** Ennius set to burn the player with nothing else of his landing: his combat and walking stopped. */
function still(t) {
  const s = arena(t, { special: "blast", radius: 2 });
  s.npc.getCombat().reset();
  s.npc.getMovementQueue().setBlockMovement(true);
  s.player.getCombat().reset();
  return s;
}

test("set alight while burning stacks (3128 4141-4144): no message or splat then, +10 on the total, one a stack each pulse", (t) => {
  const s = still(t);
  const from = s.cycle();
  const since = (c) => c - from;
  Ennius._test.setAlight(s.npc, s.player);
  s.tick(6);
  Ennius._test.setAlight(s.npc, s.player);
  s.tick(45);
  assert.deepEqual(s.log.messages.map(([, text]) => text), ["<col=ff8e32>You have been set alight!"], "one message");
  const burns = s.log.hits.filter(([, , splat]) => splat === 74).map(([c, d]) => [since(c), d]);
  assert.deepEqual(burns, [[0, 1], [4, 1], ...[8, 12, 16, 20, 24, 28, 32, 36, 40].map((c) => [c, 2]), [44, 1]],
    "no splat on the second alight; then 2 a pulse while both burn");
  const total = s.log.varbits.filter(([, id]) => id === 10964).map(([c, , v]) => [since(c), v]);
  assert.deepEqual(total.slice(0, 4), [[0, 10], [4, 9], [6, 19], [8, 17]], "1 -> 11 at 3128 4141 is this +10; 11 -> 9 at 4143 the pulse of 2");
  assert.deepEqual(total.slice(-2), [[40, 1], [44, 0]]);
  const splat = s.log.varbits.filter(([, id]) => id === 10965).map(([c, , v]) => [since(c), v]);
  assert.deepEqual(splat, [[0, 1], [6, 2], [41, 1], [45, 0]], "the splat size is the number of stacks");
  assert.equal(s.player.getHitpoints(), 99 - 21);
});

test("a death mid-burn ends it at the pulse in the death animation, clearing both burn varbits (rsprox 1002565, 1002569)", (t) => {
  const s = still(t);
  Ennius._test.setAlight(s.npc, s.player);
  s.tick(9);
  s.player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);
  s.tick(2);
  assert.equal(s.player.isDyingFunction?.() === true || s.player.getHitpoints() <= 0, true, "dying");
  s.log.hits.length = 0;
  s.tick(10);
  assert.ok(s.player.getHitpoints() > 0, "respawned");
  const last = (id) => s.log.varbits.filter(([, v]) => v === id).at(-1)?.[2];
  assert.equal(last(10964), 0, "player_own_burn_damage_total");
  assert.equal(last(10965), 0, "player_own_burn_damage_hitsplat_size");
  s.tick(8);
  assert.deepEqual(s.log.hits.filter(([, , splat]) => splat === 74), [], "no burn in the new life");
});

test("a dying player is not set alight: no burn after the respawn", (t) => {
  const s = still(t);
  s.player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);
  s.tick(2);
  assert.ok(s.player.getHitpoints() <= 0, "dying");
  s.log.messages.length = 0;
  Ennius._test.setAlight(s.npc, s.player);
  s.tick(20);
  assert.ok(s.player.getHitpoints() > 0, "respawned");
  assert.deepEqual(s.log.hits.filter(([, , splat]) => splat === 74), [], "no burn splat");
  assert.ok(!s.log.messages.some(([, text]) => text.includes("set alight")), "no message");
});

/** Burning from +0, cleared at +5 by `clearer`: the burn splats after +5 and the last values of both varbits. */
function clearedAt5(t, clearer) {
  const s = still(t);
  const from = s.cycle();
  Ennius._test.setAlight(s.npc, s.player);
  s.tick(5);
  clearer(s);
  s.tick(20);
  const last = (id) => s.log.varbits.filter(([, v]) => v === id).at(-1)?.[2];
  return {
    after: s.log.hits.filter(([c, , splat]) => splat === 74 && c - from > 5).map(([c]) => c - from),
    total: last(10964),
    size: last(10965),
  };
}

const emit = (name, payload) => require("../dist/plugins/PluginManager").PluginManager.emitCustomEvent(name, payload);

test("entering or leaving a house (combat:clear-burn) ends the burn and clears both varbits (Wiki: Burn)", (t) => {
  const r = clearedAt5(t, (s) => emit("combat:clear-burn", { target: s.player }));
  assert.deepEqual(r.after, [], "no burn splat after the clear");
  assert.equal(r.total, 0);
  assert.equal(r.size, 0);
});

test("the ornate rejuvenation pool (tier 4 or more) ends the burn; a lesser pool does not (Wiki: Burn)", (t) => {
  const ornate = clearedAt5(t, (s) => emit("rejuvenation-pool:restored", { player: s.player, tier: 4 }));
  assert.deepEqual(ornate.after, []);
  assert.equal(ornate.total, 0);
  assert.equal(ornate.size, 0);
  const lesser = clearedAt5(t, (s) => emit("rejuvenation-pool:restored", { player: s.player, tier: 3 }));
  assert.deepEqual(lesser.after, [8, 12, 16, 20, 24], "still burning");
});

test("a 6th stack is discarded (Wiki: Burn, \"After 5 burn stacks, any further burn instances will be discarded\")", (t) => {
  const s = still(t);
  for (let i = 0; i < 6; i++) Ennius._test.setAlight(s.npc, s.player);
  const values = (id) => s.log.varbits.filter(([, v]) => v === id).map(([, , value]) => value);
  assert.equal(Math.max(...values(10965)), 5, "the splat size tops out at 5 stacks");
  assert.equal(Math.max(...values(10964)), 50, "five burns of 10");
  s.tick(5);
  assert.deepEqual(s.log.hits.filter(([, , splat]) => splat === 74).map(([, d]) => d), [1, 5], "1 at once, then 5 a pulse");
});

test("standing on the Blast's safe ring takes nothing (3128 2656, 2673, 2742)", (t) => {
  const s = arena(t, { special: "blast", radius: 2 });
  s.tick(17);
  // Two tiles west of the boss (1335,9353): ring 2, safe.
  assert.deepEqual(animsOf(s, [SEQ.BLAST]), [[16, SEQ.BLAST]]);
  s.player.getMovementQueue().walkStep(-1, 0);
  s.tick(6);
  assert.equal(s.log.hits.filter(([c, , , kind]) => kind === "boss" && s.at(c) === 20).length, 0);
  assert.equal(s.player.getHitpoints(), 99);
  assert.ok(!s.log.messages.some(([, text]) => text.includes("set alight")));
});

test("Sunfire Strike: three lines 4 ticks apart from a tick after his turn, each landing 4 later on a player in it (3128 2714-2727)", (t) => {
  const s = arena(t, { special: "strike" });
  s.tick(17);
  // The player at 1334,9353 shares the boss's row (1335,9353): a row.
  const firstLine = s.log.graphics.filter((g) => g.id === SPOT.MARKER && s.at(g.cycle) === 17);
  assert.deepEqual(firstLine.map((g) => [g.x, g.y, g.delay]).sort((a, b) => a[0] - b[0]),
    [[1332, 9353, 27], [1333, 9353, 24], [1334, 9353, 21], [1335, 9353, 18], [1336, 9353, 15], [1337, 9353, 12], [1338, 9353, 9], [1339, 9353, 6]],
    "the row through him, sweeping from his back to the player (3128 2846)");
  s.tick(4); // +21
  const hit = s.log.hits.find(([c, , , kind]) => s.at(c) === 21 && kind === "boss");
  assert.ok(hit && hit[1] >= 30 && hit[1] <= 40, `Strike hit ${hit?.[1]}`);
  // The second line (cast at 21) is the row again; stepping off it before it lands dodges it.
  s.player.getMovementQueue().walkStep(-1, 1);
  s.tick(1); // +22: 1333,9354
  s.player.getMovementQueue().walkStep(0, 1);
  s.tick(3); // +25: 1333,9355; the second line missed and the third is cast at the player's new tile, a diagonal from him
  const sunfire = () => s.log.hits.filter(([c, d, , kind]) => kind === "boss" && d >= 30).map(([c]) => s.at(c));
  assert.deepEqual(sunfire(), [21]);
  const third = s.log.graphics.filter((g) => g.id === SPOT.MARKER && s.at(g.cycle) === 25).map((g) => `${g.x},${g.y}`);
  assert.ok(third.includes("1333,9355") && third.includes("1334,9354") && third.includes("1336,9352"), "a diagonal through him at the player");
  s.tick(4); // +29
  assert.deepEqual(sunfire(), [21, 29], "the third line lands 4 ticks after its cast");
  assert.deepEqual(animsOf(s, [SEQ.STRIKE]).map(([c]) => c), [17, 21, 25], "three lines, 4 ticks apart, a tick after his turn (16)");
  assert.equal(s.npc.getCombat().getAttackDelay(), 1, "his next swing 5 ticks after the third line (3128 2722 -> 2727)");
});

test("Strike geometry matches every captured line", () => {
  const { strikeTiles } = Ennius._test;
  const tiles = (boss, target, enraged) => strikeTiles(CRYPT_ARENA_FULL, boss, target, enraged).map(([x, y]) => `${x},${y}`).sort();
  const grid = (rows) => { // rows from y 9357 down to 9350, x 1332-1339; 'x' marks a tile
    const out = [];
    rows.forEach((row, i) => [...row].forEach((c, j) => { if (c === "x") out.push(`${1332 + j},${9357 - i}`); }));
    return out.sort();
  };
  // 3128 2714: column (boss 1336,9355, player 1336,9356).
  assert.deepEqual(tiles([1336, 9355], [1336, 9356], false), grid(["....x...", "....x...", "....x...", "....x...", "....x...", "....x...", "....x...", "....x..."]));
  // 3128 2722: staircase, player 2 west and 1 north.
  assert.deepEqual(tiles([1336, 9355], [1334, 9356], false), grid([".xx.....", "..xx....", "...xx...", "....xx..", ".....xx.", "......xx", ".......x", "........"]));
  // 3128 2764: staircase, player 1 east and 2 south.
  assert.deepEqual(tiles([1335, 9354], [1336, 9352], false), grid(["x.......", "xx......", ".xx.....", "..xx....", "...xx...", "....xx..", ".....xx.", "......xx"]));
  // 3128 2854: staircase the other way, player 2 west and 1 south.
  assert.deepEqual(tiles([1335, 9353], [1333, 9352], false), grid(["......xx", ".....xx.", "....xx..", "...xx...", "..xx....", ".xx.....", "xx......", "x......."]));
  // 3128 2936 and 2940: thin diagonals.
  assert.deepEqual(tiles([1334, 9354], [1333, 9353], false), grid([".....x..", "....x...", "...x....", "..x.....", ".x......", "x.......", "........", "........"]));
  assert.deepEqual(tiles([1334, 9354], [1336, 9352], false), grid(["........", "x.......", ".x......", "..x.....", "...x....", "....x...", ".....x..", "......x."]));
  // Enraged: 3128 3015 (three columns), 3019 (four staircase diagonals), 3075 (five thin diagonals); 1162 9825 three rows.
  assert.deepEqual(tiles([1335, 9352], [1335, 9351], true), grid(["..xxx...", "..xxx...", "..xxx...", "..xxx...", "..xxx...", "..xxx...", "..xxx...", "..xxx..."]));
  assert.deepEqual(tiles([1335, 9352], [1338, 9350], true), grid(["x.......", "xx......", "xxx.....", "xxxx....", ".xxxx...", "..xxxx..", "...xxxx.", "....xxxx"]));
  assert.deepEqual(tiles([1335, 9354], [1337, 9352], true), grid(["xxx.....", "xxxx....", "xxxxx...", ".xxxxx..", "..xxxxx.", "...xxxxx", "....xxxx", ".....xxx"]));
  assert.deepEqual(tiles([1335, 9353], [1334, 9353], true), grid(["........", "........", "........", "xxxxxxxx", "xxxxxxxx", "xxxxxxxx", "........", "........"]));
  // Marker and explosion delays (3128 2722): 18 on his tile, 3 a step towards the player; explosions 102 + 2 a step.
  const line = strikeTiles(CRYPT_ARENA_FULL, [1336, 9355], [1334, 9356], false);
  const at = (x, y) => line.find(([tx, ty]) => tx === x && ty === y).slice(2);
  assert.deepEqual(at(1336, 9355), [18, null]);
  assert.deepEqual(at(1333, 9357), [27, 108]);
  assert.deepEqual(at(1339, 9351), [9, 96]);
});

const CRYPT_ARENA_FULL = { minX: 1332, maxX: 1339, minY: 9350, maxY: 9357, z: 2 };

test("Blast rings match the captured safe tiles", () => {
  const { blastTiles } = Ennius._test;
  const safe = (boss, radius, enraged) => blastTiles(CRYPT_ARENA_FULL, boss, radius, enraged).safe.map(([x, y]) => `${x},${y}`).sort();
  const grid = (rows) => {
    const out = [];
    rows.forEach((row, i) => [...row].forEach((c, j) => { if (c === "x") out.push(`${1332 + j},${9357 - i}`); }));
    return out.sort();
  };
  assert.deepEqual(safe([1335, 9353], 4, false), grid(["xxxxxxxx", ".......x", ".......x", ".......x", ".......x", ".......x", ".......x", ".......x"]), "3128 2633");
  assert.deepEqual(safe([1335, 9351], 2, false), grid(["........", "........", "........", "xxxxxxx.", "xxxxxxx.", "xx...xx.", "xx...xx.", "xx...xx."]), "3128 2673");
  assert.deepEqual(safe([1334, 9354], 3, false), grid(["xxxxxxx.", ".....xx.", ".....xx.", ".....xx.", ".....xx.", ".....xx.", "xxxxxxx.", "xxxxxxx."]), "3128 2914");
  assert.deepEqual(safe([1335, 9353], 3, true), grid(["........", "xxxxxxx.", "x.....x.", "x.....x.", "x.....x.", "x.....x.", "x.....x.", "xxxxxxx."]), "3128 3034 (enraged)");
  assert.deepEqual(safe([1334, 9352], 2, true), grid(["........", "........", "........", "xxxxx...", "x...x...", "x...x...", "x...x...", "xxxxx..."]), "3128 3090 (enraged)");
});

test("Sunfire Smite turns the overhead prayers off and leaves Piety on, then one swing and a Blast (3128 2650-2656; Wiki)", (t) => {
  const s = arena(t, { special: (list) => (list.includes("smite") ? "smite" : "blast"), radius: 4, prayers: [PROTECT_FROM_MELEE, PIETY] });
  s.tick(23);
  assert.deepEqual(animsOf(s, [SEQ.MELEE, SEQ.BLAST, SEQ.SMITE]).slice(3, 6), [[13, SEQ.MELEE], [16, SEQ.SMITE], [19, SEQ.MELEE]]);
  assert.equal(s.player.getPrayerActive()[PROTECT_FROM_MELEE], false);
  assert.equal(s.player.getPrayerActive()[PIETY], true, "Wiki: it disables overhead prayers, not the others");
  assert.ok(s.log.messages.some(([c, text]) => s.at(c) === 16 && text === "<col=ff3045>Ennius disables your prayer!</col>"));
  assert.deepEqual(animsOf(s, [SEQ.BLAST]), [[22, SEQ.BLAST]], "the Blast follows one swing after the Smite");
});

function offeredFirst(t, prayers) {
  const offered = [];
  const s = arena(t, { special: (list) => { offered.push([...list]); return "blast"; }, radius: 4, prayers });
  s.tick(17);
  return offered[0];
}

test("no Smite at a player with no prayer on (3128 2673)", (t) => {
  assert.deepEqual(offeredFirst(t, []), ["blast", "strike"]);
});

test("no Smite at a player with only Piety on: it has no overhead to disable", (t) => {
  assert.deepEqual(offeredFirst(t, [PIETY]), ["blast", "strike"]);
});

test("his prayers block ranged and magic (Wiki: \"players must use melee to harm him\"); melee lands in full", (t) => {
  const s = arena(t);
  assert.equal(s.npc.getHeadIcon(), -1);
  s.tick(5);
  assert.equal(s.npc.getHeadIcon(), 6, "headicons_prayer index 6, as captured");
  const hitWith = (type, damage) => {
    const hit = new core.PendingHit(s.player, s.npc, { type: () => type, accuracyDefenceType: () => undefined },
      { damage, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
    core.CombatFactory.addPendingHit(hit);
    return hit.getTotalDamage();
  };
  assert.equal(hitWith(core.CombatType.RANGED, 39), 0);
  assert.equal(hitWith(core.CombatType.MAGIC, 30), 0);
  assert.equal(hitWith(core.CombatType.MELEE, 39), 39);
});

test("at 0 he heals 120 and enrages: 2-tick swings, 6 ticks after, prayer pierced, three-wide Strikes; the next 0 kills him (3128 3001-3104)", (t) => {
  const s = arena(t, { special: "strike" });
  s.tick(5); // one swing in
  s.npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(s.npc.getHitpoints(), core.HitMask.RED)]);
  s.tick(1);
  const enraged = s.cycle();
  assert.equal(s.npc.getHitpoints(), 120, "heals for 120 (Wiki)");
  assert.notEqual(s.npc.isDyingFunction(), true);
  assert.ok(Ennius._test.fights.get(s.npc).enraged);
  const swings = () => s.log.anims.filter(([c, id]) => c > enraged && id === SEQ.MELEE).map(([c]) => c - enraged);
  s.tick(11);
  assert.deepEqual(swings().slice(0, 3), [6, 8, 10], "6 ticks after the enrage, then every 2 (3128 3002-3012)");
  // The special follows the third swing: a Strike, three rows wide at the player in his row.
  s.tick(2);
  const line = s.log.graphics.filter((g) => g.id === SPOT.MARKER && g.cycle - enraged === 13);
  assert.equal(new Set(line.map((g) => g.y)).size, 3, "three rows (Wiki; 1162 9825)");
  s.npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(s.npc.getHitpoints(), core.HitMask.RED)]);
  s.tick(1);
  assert.equal(s.npc.isDyingFunction(), true, "the second 0 kills him");
});

/** Ennius enraged, as at 3128 3002, with his rolls at their best: every swing accurate and 22. */
function enraged(t, prayers) {
  const s = arena(t, { special: "blast", radius: 4, prayers });
  s.tick(5);
  s.npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(s.npc.getHitpoints(), core.HitMask.RED)]);
  s.tick(1);
  assert.ok(Ennius._test.fights.get(s.npc).enraged);
  const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
  t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  t.mock.method(Math, "random", () => 0.999);
  s.player.setHitpoints(99);
  return s;
}

/**
 * His first enraged swing (6 ticks after the enrage), with `clicked` the player's Protect from Melee as they set
 * it in their own turn on the swing's tick: client input, read after the NPCs' turn and before their hits land.
 */
function swingWithClick(t, before, clicked) {
  const s = enraged(t, before ? [PROTECT_FROM_MELEE] : []);
  const from = s.cycle();
  const session = s.player.getSession();
  const real = session.processPackets.bind(session);
  let swing = null;
  t.mock.method(session, "processPackets", () => {
    const now = s.cycle();
    if (swing == null && s.log.anims.some(([c, id]) => c === now && c > from && id === SEQ.MELEE)) {
      swing = now;
      if (clicked) core.PrayerHandler.activatePrayerPrayerId(s.player, PROTECT_FROM_MELEE);
      else core.PrayerHandler.deactivatePrayer(s.player, PROTECT_FROM_MELEE);
    }
    return real();
  });
  s.tick(6);
  assert.equal(swing, from + 6, "the first enraged swing, 6 ticks after the enrage");
  return 99 - s.player.getHitpoints();
}

test("enraged, Protect from Melee switched on in the player's turn on the swing's tick lets 30% through (3128 3012-3098: 2-6)", (t) => {
  assert.equal(swingWithClick(t, false, true), 6, "30% of 22, rounded down");
});

test("enraged, Protect from Melee switched off in the player's turn on the swing's tick lets it all through", (t) => {
  assert.equal(swingWithClick(t, true, false), 22);
});

test("enraged, the 30% is of his roll, not of the hitpoints it is capped to: a praying player on 2 takes 2", (t) => {
  const s = enraged(t, [PROTECT_FROM_MELEE]);
  s.player.setHitpoints(2);
  const method = core.CombatFactory.getMethod(s.npc);
  Ennius._test.fights.get(s.npc).turn = null;
  const [hit] = method.hits(s.npc, s.player);
  assert.equal(hit.bypassesProtectionPrayer(), false, "the prayer is read, not ignored");
  core.CombatFactory.applyProtectionPrayer(hit);
  assert.equal(hit.getTotalDamage(), 2, "30% of 22 is 6, capped to the 2 left");
});

test("a target who dies loses his health HUD and stops being his target; the fight keeps its state", (t) => {
  const s = arena(t, { special: "blast", radius: 4 });
  s.tick(5);
  const fight = Ennius._test.fights.get(s.npc);
  assert.equal(fight.target, s.player);
  const hidden = [];
  t.mock.method(require("../dist/plugins/PluginManager").PluginManager, "emitCustomEvent", (name, payload) => {
    if (name === "boss-hud:hide") hidden.push(payload.player);
  });
  s.player.setHitpoints(0);
  s.tick(1);
  assert.equal(fight.target, null);
  assert.deepEqual(hidden, [s.player]);
  assert.equal(fight.stopped, false);
});
