// Lucius and Chimalli (The Final Dawn) through the real engine: every plugin, the keystone chamber's
// map, the quest's own spawn (the glowing symbol at stage 43) and World.process() ticks. Timings are
// the ones recorded in rsprox 3128 (ticks 1905-2050) and 1162 (9400-9433); see the header of
// plugins/quests/finaldawn/Twins.TheFinalDawn.js.
//
// Run after `yarn build`: node --test tests/final-dawn-twins.test.cjs
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const Twins = require("../plugins/quests/finaldawn/Twins.TheFinalDawn");

const { NPC, ANIM, SPOT, PRAYERS_DISABLED } = Twins._test;
const STAGE_TWINS_FIGHT = 43;
const SYMBOL = [56620, 1375, 9537, 0];
const LANDING = [1363, 9518];
const LUCIUS_TILE = [1361, 9513];
const CHIMALLI_TILE = [1365, 9513];
let core, quest, serial = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init?.();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1362, 9513);
  core.RegionManager.loadMapFiles(1375, 9537);
  PM.emitServerStartup({});
  quest = require("../plugins/quests/QuestRuntime").questNamed("The Final Dawn");
  assert.ok(quest);
});
after(() => PM.emitServerShutdown({}));

const tileOf = (m) => [m.getLocation().getX(), m.getLocation().getY()];
const twinsOf = () => [...core.World.getNpcs()].filter((n) => n?.isRegistered?.() && (n.getId() === NPC.LUCIUS || n.getId() === NPC.CHIMALLI));
const safeSpots = () => [...core.World.getNpcs()].filter((n) => n?.isRegistered?.() && n.getId() === NPC.SAFESPOT);

/** A registered player standing in the chamber at stage 43 who records what the client is sent. */
function player(t, at = LANDING) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  const name = `twins${++serial}`;
  p.setUsername(name);
  p.setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setAttribute("bot-skip-persistence", true);
  p.setAutoRetaliate(false);
  p.getSession().setPlayer(p);
  assert.equal(core.World.getPlayers().add(p), true);
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  p.setHitpoints(99);
  quest.setStage(p, STAGE_TWINS_FIGHT);
  const log = [];
  p.log = log;
  const sender = p.getPacketSender();
  sender.sendMessage = (text) => { log.push({ message: String(text) }); return sender; };
  const typed = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, text, from) => { log.push({ say: String(text), from }); return typed(type, text, from); };
  sender.sendGraphic = (graphic, loc) => { log.push({ mapGraphic: graphic.id, at: [loc.getX(), loc.getY()] }); return sender; };
  sender.sendProjectile = (from, to, _offset, end, id, startHeight, endHeight, _lockon, start, angle) => {
    log.push({ projectile: id, from: [from.getX(), from.getY()], to: [to.getX(), to.getY()], start, end, startHeight, endHeight, angle });
    return sender;
  };
  const graphic = p.performGraphicInSlot.bind(p);
  p.performGraphicInSlot = (slot, g) => { log.push({ graphic: g?.id, slot, delay: g?.delay }); return graphic(slot, g); };
  p.moveTo(new core.Location(at[0], at[1], 0));
  p.setNeedsPlacement(false);
  t.after(() => {
    for (const npc of [...twinsOf(), ...safeSpots()]) PM.removeNpc(npc);
    core.TaskManager.cancelTasks(p);
    core.World.getPlayers().remove(p);
  });
  return p;
}

function watch(npc) {
  npc.animations = [];
  const animate = npc.performAnimation.bind(npc);
  npc.performAnimation = (a) => { npc.animations.push(a.getId?.() ?? a.id); return animate(a); };
  return npc;
}

function run(count, each = () => {}) {
  for (let i = 0; i < count; i++) {
    core.World.process();
    each(i);
  }
}

/** Through the quest: the glowing symbol at stage 43 fades the player into the arena and spawns the pair. */
function enterArena(t, at = [1375, 9536]) {
  const p = player(t, at);
  const [id, x, y, z] = SYMBOL;
  const object = MapObjects.get(id, new core.Location(x, y, z), null);
  assert.ok(object, "the glowing symbol is on the map");
  const event = { player: p, object, definition: ObjectDefinition.forPlayer(id, p), objectId: id, clickType: 1,
    location: { x, y, z }, sourceLocation: { x: at[0], y: at[1], z }, handled: false };
  PM.emitObjectInteraction(event);
  assert.equal(event.handled, true);
  run(4);
  const lucius = twinsOf().find((n) => n.getId() === NPC.LUCIUS);
  const chimalli = twinsOf().find((n) => n.getId() === NPC.CHIMALLI);
  assert.ok(lucius && chimalli, "the quest spawned both twins");
  return { p, lucius: watch(lucius), chimalli: watch(chimalli) };
}

/** The pair with the player engaged on Lucius as in 3128 tick 1910; returns the fight's first tick. */
function engage(t, options = {}) {
  const fight = enterArena(t);
  const { p, lucius } = fight;
  if (options.at) {
    p.moveTo(new core.Location(options.at[0], options.at[1], 0));
    p.setNeedsPlacement(false);
  }
  p.log.length = 0;
  lucius.getCombat().attack(p);
  return fight;
}

/** The ticks (loop index) on which `npc` played each of `ids`. */
function animationTicks(npc, count, ids, each = () => {}) {
  const ticks = [];
  run(count, (i) => {
    for (const id of npc.animations.splice(0)) if (ids.includes(id)) ticks.push([i, id]);
    each(i);
  });
  return ticks;
}

test("the quest's spawn: both twins on the captured tiles, fought with this script, in multi", (t) => {
  const { p, lucius, chimalli } = enterArena(t);
  assert.deepEqual(tileOf(p), LANDING, "3128 lands the player at 1363,9518");
  assert.deepEqual(tileOf(lucius), LUCIUS_TILE, "3128 tick 1905");
  assert.deepEqual(tileOf(chimalli), CHIMALLI_TILE, "3128 tick 1905");
  assert.equal(core.CombatFactory.getMethod(lucius).constructor.name, "TwinCombat");
  assert.equal(core.CombatFactory.getMethod(chimalli).constructor.name, "TwinCombat");
  run(1);
  assert.equal(core.CombatFactory.multiCombatBetween(chimalli, p), true, "3128 1907 multiway_indicator 1");
});

test("off-sync: Lucius, then Chimalli four ticks later, each every 8 ticks (3128 1910-1962)", (t) => {
  t.mock.method(Math, "random", () => 0.99); // no Chimalli special
  const { lucius, chimalli } = engage(t);
  const both = [];
  run(26, (i) => {
    for (const id of lucius.animations.splice(0)) if (id === ANIM.luciusCast) both.push(["L", i]);
    for (const id of chimalli.animations.splice(0)) if (id === ANIM.chimalliShoot) both.push(["C", i]);
  });
  const l = both.filter(([who]) => who === "L").map(([, i]) => i);
  const c = both.filter(([who]) => who === "C").map(([, i]) => i);
  assert.ok(l.length >= 3 && c.length >= 3, `both attacked (L ${l}, C ${c})`);
  assert.deepEqual([l[1] - l[0], l[2] - l[1]], [8, 8], `Lucius every 8 (${l})`);
  assert.deepEqual([c[1] - c[0], c[2] - c[1]], [8, 8], `Chimalli every 8 (${c})`);
  assert.equal(c[0] - l[0], 4, `Chimalli 4 ticks after Lucius (L ${l}, C ${c})`);
});

test("both taking the player on the same tick (their aggression, as in game) still open four ticks apart", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const { p, lucius, chimalli } = enterArena(t);
  chimalli.getCombat().attack(p);
  lucius.getCombat().attack(p);
  const first = {};
  run(20, (i) => {
    p.setHitpoints(99);
    if (first.L == null && lucius.animations.includes(ANIM.luciusCast)) first.L = i;
    if (first.C == null && chimalli.animations.includes(ANIM.chimalliShoot)) first.C = i;
  });
  assert.ok(first.L != null && first.C != null, JSON.stringify(first));
  assert.equal(Math.abs(first.C - first.L), 4, JSON.stringify(first));
});

test("their shots: Lucius' 3298 and Chimalli's 15 as captured, each hit landing ceil((end - 10) / 30) ticks later", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const { p } = engage(t);
  const shots = [];
  const hits = [];
  // Hit or miss, every cast lands a splat (a miss is a 0): the first is Lucius' (Chimalli's
  // first arrow is shot four ticks after his cast).
  const queue = p.getCombat().getHitQueue();
  let lastSplat = queue.getLastAppliedHit();
  run(14, (i) => {
    for (const e of p.log.splice(0)) if (e.projectile) shots.push({ ...e, tick: i });
    p.setHitpoints(99);
    if (queue.getLastAppliedHit() !== lastSplat) hits.push(i);
    lastSplat = queue.getLastAppliedHit();
  });
  const lucius = shots.find((s) => s.projectile === 3298);
  const chimalli = shots.find((s) => s.projectile === 15);
  assert.ok(lucius && chimalli, JSON.stringify(shots));
  // 3128 1910: from 1361,9513 to 1363,9518, five tiles: start 60, end 110, heights 168/138.
  assert.deepEqual([lucius.from, lucius.to, lucius.start, lucius.end, lucius.startHeight, lucius.endHeight], [LUCIUS_TILE, LANDING, 60, 110, 168, 138]);
  // 3128 1914: from 1365,9513, five tiles: start 41, end 66, heights 163/146.
  assert.deepEqual([chimalli.from, chimalli.start, chimalli.end, chimalli.startHeight, chimalli.endHeight], [CHIMALLI_TILE, 41, 66, 163, 146]);
  // The engine lands Lucius' first cast (end 110) four ticks after it: 3128 1918 -> 1922.
  assert.equal(hits[0] - lucius.tick, 4, `hits on ${hits}, cast on ${lucius.tick}`);
  assert.equal(Twins._test.landingTicks(110), 4, "3128: 1918 -> 1922");
  assert.equal(Twins._test.landingTicks(90), 3, "3128: 1926 -> 1929");
  assert.equal(Twins._test.landingTicks(100), 3, "3128: 1966 -> 1969");
  assert.equal(Twins._test.landingTicks(66), 2, "3128: 1914 -> 1916");
  assert.equal(Twins._test.landingTicks(71), 3, "3128: 1938 -> 1941");
});

test("Lucius' special on his third attacks: the safe spot spawns, and inside it he does nothing", (t) => {
  t.mock.method(Math, "random", () => 0.99); // no Chimalli special; the last captured safe spot
  const { p, lucius } = engage(t);
  let special = null;
  let spot = null;
  const casts = [];
  run(40, (i) => {
    p.setHitpoints(99);
    for (const id of lucius.animations.splice(0)) {
      if (id === ANIM.luciusCast) casts.push(i);
      if (id === ANIM.luciusSpecial && special == null) special = i;
    }
    if (special === i) {
      spot = safeSpots()[0];
      assert.ok(spot, "the safe spot comes with the cast");
      // Stand in it (it is 2x2), as the player did at 3128 1964-1965.
      p.moveTo(spot.getLocation().clone());
      p.setNeedsPlacement(false);
      p.log.length = 0;
    }
  });
  assert.ok(special != null, `Lucius used his special (casts ${casts})`);
  assert.equal(casts.filter((i) => i < special).length, 3, "on his 4th attack: the first third attack");
  const offset = [spot.getLocation().getX() - LUCIUS_TILE[0], spot.getLocation().getY() - LUCIUS_TILE[1]];
  assert.ok(Twins._test.SAFE_SPOTS.some(([dx, dy]) => dx === offset[0] && dy === offset[1]), `a captured spot (${offset})`);
  assert.equal(spot.getSize(), 2, "the Wiki's 2x2 mini-sun");
});

test("Lucius' special, landing 7 ticks after the cast: absorbed in the circle, 3302 + damage + prayers off outside", (t) => {
  for (const stay of [true, false]) {
    t.mock.method(Math, "random", () => 0.99);
    const { p, lucius } = engage(t);
    let cast = null;
    let spot = null;
    const events = [];
    let hp = 0;
    run(45, (i) => {
      if (cast == null) p.setHitpoints(99);
      if (cast == null && lucius.animations.includes(ANIM.luciusSpecial)) {
        cast = i;
        spot = safeSpots()[0];
        const corner = spot.getLocation();
        // In the circle, or three tiles away from it.
        p.moveTo(stay ? corner.clone() : corner.transform(-3, 0));
        p.setNeedsPlacement(false);
        p.setHitpoints(99);
        core.PrayerHandler.activatePrayerPrayerId(p, core.PrayerHandler.PROTECT_FROM_MISSILES);
        assert.equal(core.PrayerHandler.isActivated(p, core.PrayerHandler.PROTECT_FROM_MISSILES), true);
        hp = p.getHitpoints();
        p.log.length = 0;
      }
      lucius.animations.length = 0;
      if (cast != null && i > cast && i <= cast + 9) {
        for (const e of p.log.splice(0)) events.push({ ...e, tick: i - cast });
        if (p.getHitpoints() !== hp) events.push({ hp: p.getHitpoints(), tick: i - cast });
        hp = p.getHitpoints();
        if (i === cast + 8) events.push({ spotGone: !spot.isRegistered(), tick: 8 });
      }
      if (cast != null && i === cast + 7) {
        // Freeze the fight here: the next ordinary attacks would muddle the hitpoints.
        for (const twin of twinsOf()) twin.getCombat().setAttackDelay(20);
      }
    });
    assert.ok(cast != null, "he cast it");
    const at7 = events.filter((e) => e.tick === 7);
    if (stay) {
      assert.ok(at7.some((e) => e.graphic === SPOT.absorbed), `3305 on the player (3128 1965) ${JSON.stringify(events)}`);
      assert.ok(!events.some((e) => e.message === PRAYERS_DISABLED), "no prayer loss");
      assert.ok(!events.some((e) => e.hp != null && e.hp < 99), `no damage ${JSON.stringify(events)}`);
    } else {
      assert.ok(at7.some((e) => e.graphic === SPOT.luciusSpecialImpact), `3302 (3128 2037) ${JSON.stringify(events)}`);
      assert.ok(at7.some((e) => e.message === PRAYERS_DISABLED), "\"Your prayers have been disabled!\" on the landing tick");
      assert.equal(core.PrayerHandler.isActivated(p, core.PrayerHandler.PROTECT_FROM_MISSILES), false, "the prayers are off");
      const damage = events.filter((e) => e.hp != null).map((e) => 99 - e.hp);
      assert.ok(damage.length && damage[0] > 0 && damage[0] <= 34, `heavy damage through the missiles prayer, at most 34 (${JSON.stringify(events)})`);
    }
    assert.ok(events.some((e) => e.spotGone === true), "the safe spot goes the tick after");
    for (const npc of [...twinsOf(), ...safeSpots()]) PM.removeNpc(npc);
    t.mock.restoreAll();
  }
});

test("Chimalli's special: six fire arrows on the player's tile and five around it; 4 ticks later only the player's hits", (t) => {
  for (const stay of [true, false]) {
    // Every roll under her 1/8: she opens with a plain shot, then her second attack is the special.
    t.mock.method(Math, "random", () => 0.05);
    const { p, lucius, chimalli } = engage(t);
    run(1); // Lucius' first cast brings her in
    lucius.getCombat().setAttackDelay(60); // then only Chimalli
    let cast = null;
    let tiles = null;
    let hp = 0;
    const events = [];
    run(20, (i) => {
      if (cast == null && chimalli.animations.includes(ANIM.chimalliSpecial)) {
        cast = i;
        const shots = p.log.filter((e) => e.projectile === 3303);
        tiles = shots.map((e) => e.to);
        assert.equal(shots.length, 6, "six arrows (3128 1930)");
        assert.deepEqual(shots.map((e) => [e.start, e.end, e.angle]), [20, 22, 24, 26, 28, 30].map((s) => [s, 122, 50]));
        assert.deepEqual(tiles[0], tileOf(p), "the first on the player's tile");
        assert.equal(new Set(tiles.map(String)).size, 6, "all different");
        for (const [x, y] of tiles) assert.ok(Math.abs(x - tileOf(p)[0]) <= 2 && Math.abs(y - tileOf(p)[1]) <= 2, "within two tiles");
        const shadows = p.log.filter((e) => e.mapGraphic === SPOT.fireShadow).map((e) => String(e.at));
        assert.deepEqual(new Set(shadows), new Set(tiles.map(String)), "a 1448 shadow on each");
        if (!stay) {
          // Off the shadows, as at 3128 1932-1933.
          const free = [[-3, 0], [3, 0], [0, -3], [0, 3]].map(([dx, dy]) => [tileOf(p)[0] + dx, tileOf(p)[1] + dy])
            .find((tile) => !tiles.some((f) => String(f) === String(tile)) && !core.RegionManager.blocked(new core.Location(tile[0], tile[1], 0), null));
          p.moveTo(new core.Location(free[0], free[1], 0));
          p.setNeedsPlacement(false);
        }
        p.setHitpoints(99);
        hp = 99;
        p.log.length = 0;
        chimalli.getCombat().setAttackDelay(20);
      }
      chimalli.animations.length = 0;
      if (cast != null && i > cast) {
        for (const e of p.log.splice(0)) events.push({ ...e, tick: i - cast });
        if (p.getHitpoints() !== hp) events.push({ hp: p.getHitpoints(), tick: i - cast });
        hp = p.getHitpoints();
      }
    });
    assert.ok(cast != null, "she used it");
    const impacts = events.filter((e) => e.mapGraphic === SPOT.fireImpact);
    assert.equal(impacts.length, 6, `3304 on all six (${JSON.stringify(events)})`);
    assert.ok(impacts.every((e) => e.tick === 4), "four ticks after (3128 1930 -> 1934)");
    if (stay) {
      assert.ok(events.some((e) => e.message === PRAYERS_DISABLED && e.tick === 4), "prayers disabled (3128 2014)");
      assert.ok(events.some((e) => e.hp != null && e.hp < 99), `a hit (${JSON.stringify(events)})`);
    } else {
      assert.ok(!events.some((e) => e.message === PRAYERS_DISABLED), "dodged");
      assert.ok(!events.some((e) => e.hp != null && e.hp < 99), "no damage");
    }
    for (const npc of [...twinsOf(), ...safeSpots()]) PM.removeNpc(npc);
    t.mock.restoreAll();
  }
});

test("no special straight after the partner's: Chimalli's every attack after her first a special, Lucius never uses his (3128 1930 -> 1934)", (t) => {
  t.mock.method(Math, "random", () => 0.05); // under Chimalli's 1/8 on every roll
  const { p, lucius, chimalli } = engage(t);
  const turns = [];
  run(60, (i) => {
    p.setHitpoints(99);
    for (const id of lucius.animations.splice(0)) if (id === ANIM.luciusCast || id === ANIM.luciusSpecial) turns.push(["L", id]);
    for (const id of chimalli.animations.splice(0)) if (id === ANIM.chimalliShoot || id === ANIM.chimalliSpecial) turns.push(["C", id]);
  });
  const lucius_ = turns.filter(([who]) => who === "L").map(([, id]) => id);
  assert.ok(lucius_.length >= 6, `${lucius_.length} Lucius attacks`);
  assert.ok(lucius_.every((id) => id === ANIM.luciusCast), "his third attacks (4th, 7th) each follow one of hers");
  const hers = turns.filter(([who]) => who === "C").map(([, id]) => id);
  assert.equal(hers[0], ANIM.chimalliShoot, "she opens with a plain shot, as in 3128 1914 and 1162 9409");
  assert.ok(hers.slice(1).every((id) => id === ANIM.chimalliSpecial), "after that, all specials");
});

test("Lucius dies first: \"No, Lucius!\" as his death starts, then Chimalli's special four ticks after her last attack, every 4 ticks after", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const { p, lucius, chimalli } = engage(t);
  let last = null;
  run(30, (i) => {
    if (chimalli.animations.includes(ANIM.chimalliShoot)) last = i;
    chimalli.animations.length = 0;
    p.setHitpoints(99);
  });
  assert.ok(last != null);
  // Run to her next attack, then kill Lucius the tick after (3128: her 2042, his death 2043).
  let killed = null;
  const after = [];
  const says = [];
  run(30, (i) => {
    p.setHitpoints(99);
    for (const e of p.log.splice(0)) if (e.say) says.push({ ...e, tick: i });
    const shot = chimalli.animations.splice(0);
    if (killed == null && shot.includes(ANIM.chimalliShoot)) {
      last = i;
      lucius.setHitpoints(0); // appendDeath: the killing blow
      killed = i;
      return;
    }
    for (const id of shot) if (id === ANIM.chimalliShoot || id === ANIM.chimalliSpecial) after.push([i - last, id]);
  });
  assert.ok(killed != null);
  assert.deepEqual(says.map((s) => [s.say, s.from, s.tick - killed]), [["No, Lucius!", "Chimalli", 1]], "the next tick (3128 2043 -> 2044)");
  assert.deepEqual(after[0], [4, ANIM.chimalliSpecial], `a special 4 ticks after her last attack (3128 2042 -> 2046): ${JSON.stringify(after)}`);
  assert.deepEqual(after.slice(1, 3).map(([d]) => d), [8, 12], "then every 4 ticks");
});

test("Chimalli dies first: Lucius enraged, his first enraged attack a special, every third after (1162 9420, 9429), and his hits pierce prayer", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const { p, lucius, chimalli } = engage(t);
  run(3, () => p.setHitpoints(99));
  chimalli.setHitpoints(0);
  lucius.animations.length = 0;
  const attacks = [];
  let pierced = 0;
  let hp = 99;
  run(40, (i) => {
    if (!core.PrayerHandler.isActivated(p, core.PrayerHandler.PROTECT_FROM_MAGIC)) core.PrayerHandler.activatePrayerPrayerId(p, core.PrayerHandler.PROTECT_FROM_MAGIC);
    assert.equal(core.PrayerHandler.isActivated(p, core.PrayerHandler.PROTECT_FROM_MAGIC), true);
    for (const id of lucius.animations.splice(0)) if (id === ANIM.luciusCast || id === ANIM.luciusSpecial) attacks.push([i, id]);
    for (const s of safeSpots()) {
      p.moveTo(s.getLocation().clone()); // dodge every special: only the ordinary casts hit
      p.setNeedsPlacement(false);
    }
    // From tick 4 on, only enraged casts land (the cast before the kill lands earlier).
    if (i >= 4 && p.getHitpoints() < hp) pierced = Math.max(pierced, hp - p.getHitpoints());
    p.setHitpoints(99);
    hp = 99;
  });
  const kinds = attacks.map(([, id]) => (id === ANIM.luciusSpecial ? "S" : "n"));
  assert.deepEqual(kinds.slice(0, 7), ["S", "n", "n", "S", "n", "n", "S"], `${JSON.stringify(attacks)}`);
  const gaps = attacks.slice(1, 5).map(([i], k) => i - attacks[k][0]);
  assert.ok(gaps.every((g) => g === 4), `every 4 ticks (${gaps})`);
  assert.ok(pierced > 0 && pierced <= 6, `chip damage through Protect from Magic (${pierced})`);
});

test("killed straight after the survivor's own special, the enraged special waits a turn: never two in a row", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const { p, lucius, chimalli } = engage(t);
  let killed = null;
  const attacks = [];
  run(80, (i) => {
    p.setHitpoints(99);
    for (const s of safeSpots()) {
      p.moveTo(s.getLocation().clone());
      p.setNeedsPlacement(false);
    }
    for (const id of lucius.animations.splice(0)) {
      if (id !== ANIM.luciusCast && id !== ANIM.luciusSpecial) continue;
      if (killed != null) attacks.push(id);
      if (killed == null && id === ANIM.luciusSpecial) {
        chimalli.setHitpoints(0);
        killed = i;
      }
    }
  });
  assert.ok(killed != null, "he used a special");
  const kinds = attacks.map((id) => (id === ANIM.luciusSpecial ? "S" : "n"));
  assert.deepEqual(kinds.slice(0, 5), ["n", "S", "n", "n", "S"], JSON.stringify(kinds));
});

/**
 * A click the player makes this tick: it runs in their own turn, as client input does (Player.process reads
 * packets first), after the twins' turn and before the player's hits land. `when(cycle)` says whether to click.
 */
function clickInTurn(t, p, when, click) {
  const session = p.getSession();
  const real = session.processPackets.bind(session);
  t.mock.method(session, "processPackets", () => {
    if (when(core.World.getProcessCycle())) click();
    return real();
  });
}

const magicPrayer = (p, on) => (on
  ? core.PrayerHandler.activatePrayerPrayerId(p, core.PrayerHandler.PROTECT_FROM_MAGIC)
  : core.PrayerHandler.deactivatePrayer(p, core.PrayerHandler.PROTECT_FROM_MAGIC));

test("enraged chip damage reads Protect from Magic as clicked in the player's turn on the attack tick, both ways", (t) => {
  const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
  // [prayer before the attack, prayer clicked on its tick, the damage]: a max roll of 24, a quarter through prayer.
  for (const [before, clicked, expected] of [[false, true, 6], [true, false, 24]]) {
    t.mock.method(Math, "random", () => 0.99);
    t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
    const { p, lucius, chimalli } = engage(t);
    run(3, () => p.setHitpoints(99));
    chimalli.setHitpoints(0);
    run(1, () => p.setHitpoints(99));
    lucius.animations.length = 0;
    magicPrayer(p, before);
    let attack = null;
    clickInTurn(t, p, (cycle) => attack == null && lucius.animations.includes(ANIM.luciusCast) && (attack = cycle) != null,
      () => magicPrayer(p, clicked));
    let taken = 0;
    run(30, () => {
      for (const s of safeSpots()) {
        p.moveTo(s.getLocation().clone()); // dodge the specials: only the ordinary cast hits
        p.setNeedsPlacement(false);
      }
      lucius.animations.length = 0;
      const now = core.World.getProcessCycle();
      if (attack != null && now > attack && now < attack + 4) taken += 99 - p.getHitpoints();
      p.setHitpoints(99);
    });
    assert.ok(attack != null, "Lucius cast at the player, enraged");
    assert.equal(taken, expected, `prayer ${before ? "on" : "off"}, ${clicked ? "on" : "off"} on the attack tick`);
    for (const npc of [...twinsOf(), ...safeSpots()]) PM.removeNpc(npc);
    t.mock.restoreAll();
  }
});

test("enraged chip damage takes its quarter of the roll, not of the hitpoints it is capped to: a player on 3 takes 3", (t) => {
  const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
  t.mock.method(Math, "random", () => 0.99);
  t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  const { p, lucius, chimalli } = engage(t);
  run(3, () => p.setHitpoints(99));
  chimalli.setHitpoints(0);
  run(1, () => p.setHitpoints(99));
  magicPrayer(p, true);
  const method = core.CombatFactory.getMethod(lucius);
  const state = Twins._test.stateOf(lucius);
  assert.equal(state.enraged, true);
  state.special = false;
  state.end = 70;
  p.setHitpoints(3);
  const [hit] = method.hits(lucius, p);
  core.CombatFactory.applyProtectionPrayer(hit);
  assert.equal(hit.getTotalDamage(), 3, "a quarter of 24 is 6, capped to the 3 left");
});

test("Lucius' special lands on nobody who left the fight in its windup: teleported out, or died and came back", (t) => {
  for (const mode of ["teleport", "respawn"]) {
    t.mock.method(Math, "random", () => 0.99);
    const { p, lucius } = engage(t);
    let cast = null;
    let spot = null;
    const events = [];
    run(12 + 30, (i) => {
      if (cast == null) p.setHitpoints(99);
      if (cast == null && lucius.animations.includes(ANIM.luciusSpecial)) {
        cast = i;
        spot = safeSpots()[0];
        for (const twin of twinsOf()) twin.getCombat().setAttackDelay(30); // only the special is left to land
        if (mode === "teleport") {
          p.moveTo(new core.Location(3222, 3218, 0));
          p.setNeedsPlacement(false);
          magicPrayer(p, true);
        } else {
          p.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);
        }
      }
      lucius.animations.length = 0;
      if (cast != null && mode === "respawn" && i === cast + 6) {
        assert.ok(p.getHitpoints() > 0 && p.isDyingFunction?.() !== true, "respawned before the landing");
        // Back in the arena in the new life, off the safe spot, the tick before it lands.
        p.moveTo(spot.getLocation().transform(-3, 0));
        p.setNeedsPlacement(false);
        magicPrayer(p, true);
        p.log.length = 0;
      }
      if (cast != null && i > cast + (mode === "respawn" ? 6 : 0) && i <= cast + 9) {
        for (const e of p.log.splice(0)) events.push({ ...e, tick: i - cast });
        if (i === cast + 8) events.push({ spotGone: !spot.isRegistered(), tick: 8 });
      }
    });
    assert.ok(cast != null, "he cast it");
    assert.ok(!events.some((e) => e.graphic === Twins._test.SPOT.luciusSpecialImpact), `${mode}: no impact ${JSON.stringify(events)}`);
    assert.ok(!events.some((e) => e.message === PRAYERS_DISABLED), `${mode}: no prayer loss`);
    assert.equal(core.PrayerHandler.isActivated(p, core.PrayerHandler.PROTECT_FROM_MAGIC), true, `${mode}: the prayer stays on`);
    assert.equal(p.getHitpoints(), 99, `${mode}: no damage`);
    assert.ok(events.some((e) => e.spotGone === true), `${mode}: the safe spot still goes`);
    for (const npc of [...twinsOf(), ...safeSpots()]) PM.removeNpc(npc);
    t.mock.restoreAll();
  }
});
