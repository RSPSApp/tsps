// Run after `yarn build`: node --test tests/final-dawn-metzli-engine.test.cjs
//
// Augur Metzli's fight (plugins/quests/finaldawn/Metzli.TheFinalDawn.js) in the real engine: every plugin loaded, the
// real map and NPC definitions, The Final Dawn spawning her and the fighting Itzla as it does at stage 62 (a login in
// the chamber), and World.process() ticks. Only the network is stubbed; Math.random and the accuracy roll are pinned.
// Expected ticks are the live fight's (rsprox 3128 / 1162), counted from the action they belong to.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");

process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const Metzli = require("../plugins/quests/finaldawn/Metzli.TheFinalDawn")._test;

const STAGE_METZLI = 62;
const STAGE_METZLI_DEAD = 63;
const ITZLA = 14277;
const PLAYER_TILE = [1310, 9493];
const Z = 1;
let core, quest, serial = 0;

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  const config = require("../dist/game/definition/WorldDefinition");
  const readConfig = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  noAdmin.mock.restore();
  core = PM.getCoreApi();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  core.ObjectDefinition.init?.();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1311, 9497);
  PM.emitServerStartup({});
  quest = QuestRuntime.getRegisteredQuests().find(({ key }) => key === "the_final_dawn");
  assert.ok(quest, "The Final Dawn is registered");
});
after(() => PM.emitServerShutdown({}));

const tick = (n = 1) => { for (let i = 0; i < n; i++) core.World.process(); };
const npcsWith = (id) => [...core.World.getNpcs()].filter((npc) => npc?.isRegistered?.() && npc.getId() === id);

/** A player at stage 62 standing in the chamber, logged in so the quest starts the fight; what they are sent is logged. */
function start(t, { roll = 0, at = PLAYER_TILE, login = true } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  const name = `fdmetzli${++serial}`;
  player.setUsername(name);
  player.setLongUsername?.(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  player.setAutoRetaliate(false);
  player.getSession().setPlayer?.(player);
  player.setLocation(new core.Location(at[0], at[1], Z));
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  player.setHitpoints(99);
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  quest.setStage(player, STAGE_METZLI);

  let draw = roll;
  t.mock.method(Math, "random", () => draw);
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  const now = () => core.World.getProcessCycle();
  const log = { messages: [], hits: [], graphics: [], mapGraphics: [], projectiles: [], sounds: [], typed: [] };
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendMessage", (text) => { log.messages.push([now(), String(text)]); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, text) => { log.typed.push([now(), String(text)]); return sender; });
  t.mock.method(sender, "sendGraphic", (graphic, loc) => {
    log.mapGraphics.push({ at: now(), id: graphic.getId?.() ?? graphic.id, delay: graphic.getDelay?.() ?? graphic.delay, x: loc.getX(), y: loc.getY() });
    return sender;
  });
  t.mock.method(sender, "sendProjectile", (from, to, _o, end, id, startHeight, endHeight, _l, startCycle) => {
    log.projectiles.push({ at: now(), id, to: [to.getX(), to.getY()], start: startCycle, end, startHeight, endHeight });
    return sender;
  });
  const tickHit = player.addTickHit.bind(player);
  t.mock.method(player, "addTickHit", (hit) => { log.hits.push([now(), hit.getDamage()]); tickHit(hit); });
  const graphic = player.performGraphic.bind(player);
  t.mock.method(player, "performGraphic", (value) => { log.graphics.push([now(), value.getId()]); graphic(value); });

  if (login) PM.emitPlayerLogin({ player, username: name });
  const boss = npcsWith(Metzli.BOSS).find((npc) => npc.getOwner?.() === player);
  const ally = npcsWith(ITZLA).find((npc) => npc.getOwner?.() === player);
  const anims = watch(boss);
  const allyAnims = ally ? watch(ally) : [];
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex?.());
    if (player.isRegistered()) {
      PM.emitPlayerLogout?.({ player });
      core.World.getPlayers().remove(player);
    }
    for (const npc of [...core.World.getNpcs()].filter((n) => n?.getOwner?.() === player)) PM.removeNpc(npc);
    tick();
  });
  const fight = () => Metzli.fights.get(player);
  return { player, boss, ally, anims, allyAnims, log, now, fight, setRoll: (value) => { draw = value; }, begun: now() };
}

function watch(npc) {
  const list = [];
  if (!npc) return list;
  const animate = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => { list.push([core.World.getProcessCycle(), animation.getId()]); return animate(animation); };
  return list;
}

/** Skips to her next action with `special` queued (no autos first). */
function queue(f, special) {
  const fight = f.fight();
  fight.plan = [special];
  fight.autosLeft = 0;
  fight.nextAction = fight.tick + 1;
  tick();
  return f.now();
}

const ids = (list, from, to = Infinity) => list.filter(([at]) => at >= from && at <= to).map(([, id]) => id);

test("the quest starts the fight as 3128 does: her tile, Itzla's, 600 hitpoints, a shared area", (t) => {
  const f = start(t);
  assert.ok(f.boss, "Metzli is spawned for the player");
  assert.deepEqual([f.boss.getLocation().getX(), f.boss.getLocation().getY()], [1311, 9497]);
  assert.ok(f.ally, "the fighting Itzla (14277) is spawned");
  assert.deepEqual([f.ally.getLocation().getX(), f.ally.getLocation().getY()], [1312, 9493]);
  assert.equal(f.boss.getHitpoints(), 600);
  assert.ok(f.fight(), "the fight is running");
  assert.equal(f.player.getPrivateArea(), f.boss.getPrivateArea());
  assert.equal(f.player.getPrivateArea(), f.ally.getPrivateArea());
  assert.equal(f.player.getPrivateArea().isMulti(), true, "multiway (3128: the multi indicator is on)");
});

test("first auto 4 ticks in, then every 3 ticks, at the player and at Itzla (3128 4087, 4090)", (t) => {
  const f = start(t);
  tick(8);
  const autos = f.anims.filter(([, id]) => id === Metzli.SEQ.rangedAttack).map(([at]) => at - f.begun);
  assert.deepEqual(autos.slice(0, 2), [4, 7]);
  const shots = f.log.projectiles.filter((p) => p.id === Metzli.PROJECTILE.ranged);
  assert.equal(shots.filter((p) => p.at - f.begun === 4).length, 2, "one at the player, one at Itzla");
  const atPlayer = shots.find((p) => p.to[0] === PLAYER_TILE[0] && p.to[1] === PLAYER_TILE[1]);
  // 41 + max(19, 8 * 4) cycles from 4 tiles; 163 -> 146.
  assert.deepEqual([atPlayer.start, atPlayer.end, atPlayer.startHeight, atPlayer.endHeight], [41, 73, 163, 146]);
});

test("Itzla's autos are always 0, his slashes come every 4 ticks and land a tick later for 0-8", (t) => {
  const f = start(t, { roll: 0.99 });
  tick(16);
  const slashes = f.allyAnims.filter(([, id]) => id === Metzli.SEQ.itzlaSlash).map(([at]) => at);
  assert.ok(slashes.length >= 2, `Itzla slashes (${slashes})`);
  assert.equal(slashes[1] - slashes[0], 4);
  assert.equal(f.ally.getHitpoints(), f.ally.getMaxHitpoints(), "her autos never hurt him");
  assert.ok(f.boss.getHitpoints() <= 600 - 8 && f.boss.getHitpoints() >= 600 - 8 * slashes.length);
});

test("Sunfire Waves: a line with a 3-tile gap crosses a tile a tick; on it, a hit the tick after and a burn", (t) => {
  const f = start(t);
  const now = () => core.World.getProcessCycle();
  const varbits = [];
  const sender = f.player.getPacketSender();
  const realVarbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => { varbits.push([now(), id, value]); return realVarbit(id, value); });
  const burns = [];
  const queued = f.player.getCombat().getHitQueue();
  const realDamage = queued.addPendingDamage.bind(queued);
  t.mock.method(queued, "addPendingDamage", (damages) => {
    for (const d of damages) if (d.getSplatType?.(true) === 74) burns.push([now(), d.getDamage()]);
    return realDamage(damages);
  });
  tick(3);
  const cast = queue(f, "waves1");
  assert.deepEqual(ids(f.anims, cast, cast), [Metzli.SEQ.waves]);
  // Random 0: from the south, the gap x1304-1306.
  const waves = [...npcsWith(Metzli.FIRE_WAVE), ...npcsWith(Metzli.FIRE_WAVE_SOUND)].filter((n) => n.getOwner() === f.player);
  assert.equal(waves.length, 12);
  assert.equal(npcsWith(Metzli.FIRE_WAVE_SOUND).filter((n) => n.getOwner() === f.player).length, 1);
  assert.ok(waves.every((n) => n.getLocation().getY() === 9490 && n.getLocation().getX() >= 1307));
  for (let i = 0; i < 3; i++) {
    tick();
  }
  assert.ok(waves.every((n) => n.getLocation().getY() === 9493), "three tiles in three ticks");
  tick(2);
  const hit = f.log.hits.find(([at, damage]) => at > cast && damage > 0);
  assert.deepEqual(hit, [cast + 4, 17], "on the player's row at +3, the hit at +4 (3128 4102: a tick after)");
  tick(2);
  const burn = f.log.messages.find(([, text]) => text.includes("set alight"));
  assert.equal(burn?.[0], cast + 5, "3128 4103: set alight the tick after the hit");
  // 3128 4103: on that tick, 10964 0 -> 10, 10965 0 -> 1 and a burn splat of 1 (the weak burn, as Ennius's).
  assert.deepEqual(varbits.filter(([at]) => at === cast + 5).map(([, id, value]) => [id, value]), [[10964, 10], [10965, 1]]);
  assert.deepEqual(burns, [[cast + 5, 1]], "the first burn splat on the set-alight tick");
  tick(10);
  assert.equal(waves.filter((n) => n.isRegistered()).length, 0, "gone 16 ticks after the cast");
});

test("standing in the gap, the waves pass by", (t) => {
  const f = start(t, { at: [1305, 9493] });
  tick(3);
  const cast = queue(f, "waves1");
  tick(17);
  assert.equal(f.log.hits.filter(([at, damage]) => at > cast && damage > 0 && at <= cast + 16).length, 0);
});

test("Moonfire Waves turn prayers off: 'Your prayers have been disabled!'", (t) => {
  const f = start(t);
  f.fight().form = "moon";
  f.player.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MAGIC] = true;
  tick(3);
  const cast = queue(f, "waves1");
  assert.equal(npcsWith(Metzli.MOON_WAVE_SOUND).filter((n) => n.getOwner() === f.player).length, 1);
  tick(6);
  assert.ok(f.log.messages.some(([, text]) => text.includes("Your prayers have been disabled!")));
  assert.equal(f.player.getPrayerActive().some(Boolean), false);
  assert.ok(f.log.hits.some(([at, damage]) => at > cast && damage >= 17));
});

test("Sunfire Blast: every tile but a ring explodes; off it, damage four ticks on and a burn; repeats 5 apart", (t) => {
  const f = start(t);
  f.fight().phase = 2; // twice in a row
  tick(3);
  const cast = queue(f, "blast");
  const first = f.log.mapGraphics.filter((g) => g.at === cast);
  // Random 0: ring 2 first, then 3.
  const safe = first.filter((g) => g.id === Metzli.SPOT.blastSafe);
  assert.equal(safe.length, 16, "the ring of radius 2");
  assert.ok(safe.every((g) => Math.max(Math.abs(g.x - 1311), Math.abs(g.y - 9497)) === 2 && g.delay === 0));
  const boom = first.filter((g) => g.id === Metzli.SPOT.blast);
  assert.equal(boom.length, 15 * 15 - 1 - 16);
  const corner = boom.find((g) => g.x === 1304 && g.y === 9490);
  assert.equal(corner.delay, 120 + 2 * 7);
  tick(6);
  const hit = f.log.hits.find(([at, damage]) => at > cast && damage > 0);
  assert.deepEqual(hit, [cast + 4, 16], "3128 4216 -> 4220");
  assert.equal(f.log.messages.find(([, text]) => text.includes("set alight"))?.[0], cast + 5);
  assert.ok(ids(f.anims, cast + 5, cast + 5).includes(Metzli.SEQ.cast), "the second 5 ticks later");
  const second = f.log.mapGraphics.filter((g) => g.at === cast + 5 && g.id === Metzli.SPOT.blastSafe);
  assert.equal(second.length, 24, "then the ring of radius 3");
});

test("standing on the blast's ring, no damage", (t) => {
  const f = start(t, { at: [1309, 9495] });
  tick(3);
  const cast = queue(f, "blast");
  tick(6);
  assert.equal(f.log.hits.filter(([at, damage]) => at > cast && damage > 0).length, 0);
});

test("Sunfire Sweeper: full lines close in, portals at her sides send the player behind them, then moon form", (t) => {
  const f = start(t, { at: [1309, 9496] });
  tick(3);
  // Random 0.6: from the west and east (pick index 2).
  f.setRoll(0.6);
  const cast = queue(f, "sweeper");
  f.setRoll(0);
  const lines = [...npcsWith(Metzli.FIRE_WAVE), ...npcsWith(Metzli.FIRE_WAVE_SOUND)].filter((n) => n.getOwner() === f.player);
  assert.equal(lines.length, 30, "two full lines of 15");
  const portal = f.fight().portals.map((p) => [p.at, p.loc.getId(), p.destination]);
  assert.deepEqual(portal, [[[1309, 9497], Metzli.MOON_TELEPORT, [1306, 9497]], [[1313, 9497], Metzli.MOON_TELEPORT, [1316, 9497]]]);
  // Step onto the west portal; the next tick the player is five tiles out.
  f.player.getMovementQueue().addCheckpoint(new core.Location(1309, 9497, Z));
  let teleportedAt = null;
  for (let i = 0; i < 6 && teleportedAt == null; i++) {
    tick();
    if (f.player.getLocation().getX() === 1306) teleportedAt = f.now();
  }
  assert.ok(teleportedAt, "teleported to (1306,9497)");
  assert.ok(f.log.graphics.some(([at, id]) => at === teleportedAt && id === Metzli.SPOT.moonTeleport));
  tick(cast + 12 - f.now());
  assert.equal(f.log.hits.filter(([at, damage]) => at > cast && damage > 0 && at <= cast + 10).length, 0, "behind the line, untouched");
  assert.equal(f.fight().form, "moon", "styles switch after the sweeper");
  assert.ok(ids(f.anims, cast + 11, cast + 12).includes(Metzli.SEQ.magicAttack), "next auto is magic, 11 ticks on");
});

test("Triple Projectile: inside the 2x2 safespot it is absorbed, outside it hits; prayers go off", (t) => {
  const f = start(t);
  f.fight().form = "moon";
  f.player.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MAGIC] = true;
  tick(3);
  const cast = queue(f, "triple");
  const safe = npcsWith(Metzli.MOON_SAFESPOT).filter((n) => n.getOwner() === f.player);
  assert.equal(safe.length, 1);
  const shot = f.log.projectiles.find((p) => p.id === Metzli.PROJECTILE.triple);
  assert.deepEqual([shot.start, shot.end, shot.startHeight, shot.endHeight], [30, 180, 168, 138]);
  const s = safe[0].getLocation();
  f.player.getMovementQueue().addCheckpoint(new core.Location(s.getX(), s.getY(), Z));
  tick(7);
  assert.ok(f.log.graphics.some(([at, id]) => at === cast + 6 && id === Metzli.SPOT.absorb), "absorbed at +6");
  assert.equal(f.log.hits.filter(([at, damage]) => at > cast && damage > 0).length, 0);
  assert.equal(f.player.getPrayerActive().some(Boolean), false, "3128 4175: prayers off even inside");
  assert.equal(safe[0].isRegistered(), false, "gone at +7");
});

test("Triple Projectile outside the safespot hits for its estimate", (t) => {
  const f = start(t);
  f.fight().form = "moon";
  tick(3);
  const cast = queue(f, "triple");
  // Random 0 puts the safespot's corner west/south of the player; stay put if it is not under them.
  const s = npcsWith(Metzli.MOON_SAFESPOT).find((n) => n.getOwner() === f.player).getLocation();
  const inside = (x, y) => x >= s.getX() && x <= s.getX() + 1 && y >= s.getY() && y <= s.getY() + 1;
  assert.equal(inside(...PLAYER_TILE), false);
  tick(7);
  assert.ok(f.log.hits.some(([at, damage]) => at >= cast + 6 && damage === Metzli.TRIPLE_DAMAGE[0]));
});

test("a killing blow before the enrage leaves her at 48, and the enrage begins (1162 10439)", (t) => {
  const f = start(t);
  tick(2);
  core.CombatFactory.addPendingHit(new core.PendingHit(f.player, f.boss, new core.MeleeCombatMethod(), {
    damage: 600, delay: 0, rollAccuracy: false, handleAfterHitEffects: false, experience: false,
  }));
  tick(2);
  assert.equal(f.boss.isRegistered(), true);
  assert.equal(f.boss.getHitpoints(), Metzli.ENRAGE_FLOOR);
  tick(6);
  assert.equal(f.fight().enraged, true);
});

test("the enrage: shout, 28 flame walls that block, a quadrant strike every 5 ticks with a portal out, 18-24 damage", (t) => {
  const f = start(t, { at: [1308, 9493] });
  const wallTileBefore = core.RegionManager.getClipping(1311, 9493, Z, null);
  tick(3);
  f.boss.setHitpoints(60);
  const fight = f.fight();
  fight.nextAction = fight.tick + 1;
  tick();
  const enraged = f.now();
  assert.equal(fight.enraged, true);
  tick();
  assert.ok(f.log.typed.some(([at, text]) => at === enraged + 1 && text === "Augur Metzli|Enough! This ends now!"));
  assert.ok(ids(f.anims, enraged + 1, enraged + 1).includes(Metzli.SEQ.cast));
  tick();
  assert.equal(fight.walls.length, 28);
  assert.ok(fight.walls.every((w) => w.getId() === Metzli.FLAME_WALL));
  assert.notEqual(core.RegionManager.getClipping(1311, 9493, Z, f.player.getPrivateArea()), wallTileBefore,
    "the wall tiles are blocked in the fight's area");
  assert.equal(core.RegionManager.getClipping(1311, 9493, Z, null), wallTileBefore, "and only there, not on the shared map");
  // The player cannot walk across into the next quadrant.
  f.player.getMovementQueue().addCheckpoint(new core.Location(1314, 9493, Z));
  tick(3);
  assert.ok(ids(f.allyAnims, enraged + 3, enraged + 3).includes(Metzli.SEQ.itzlaFlyback), "Itzla thrown in at +3 (3128 4292)");
  const strike = enraged + 5;
  assert.ok(ids(f.anims, strike, strike).includes(Metzli.SEQ.quadrant), "first strike 5 ticks after (3128 4289 -> 4294)");
  const shell = f.log.projectiles.find((p) => p.id === Metzli.PROJECTILE.quadrant);
  assert.deepEqual([shell.to, shell.start, shell.end, shell.startHeight, shell.endHeight], [[1307, 9493], 30, 120, 124, 10]);
  assert.deepEqual(fight.portals.map((p) => [p.at, p.destination]), [[[1307, 9496], [1307, 9498]]]);
  const middle = f.log.mapGraphics.find((g) => g.at === strike && g.id === Metzli.SPOT.blast && g.x === 1307 && g.y === 9493);
  assert.equal(middle.delay, 114);
  tick(5);
  const hit = f.log.hits.find(([at, damage]) => at > strike && damage > 0);
  assert.deepEqual(hit, [strike + 4, 18], "lands four ticks on, 18-24 (videos)");
  assert.ok(f.player.getLocation().getX() <= 1310, "the flame wall held the player in their quadrant");
  assert.ok(ids(f.anims, strike + 5, strike + 5).includes(Metzli.SEQ.quadrant), "and again 5 ticks on");
  assert.equal(f.anims.filter(([at, id]) => at > enraged && (id === Metzli.SEQ.rangedAttack || id === Metzli.SEQ.magicAttack)).length, 0, "no autos");
});

test("in the enrage the portal takes player and Itzla to the next quadrant, out of the strike", (t) => {
  const f = start(t, { at: [1307, 9495] });
  tick(3);
  f.boss.setHitpoints(60);
  f.fight().nextAction = f.fight().tick + 1;
  tick(5);
  const strike = f.now();
  f.player.getMovementQueue().addCheckpoint(new core.Location(1307, 9496, Z));
  tick(3);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [1307, 9498]);
  assert.deepEqual([f.ally.getLocation().getX(), f.ally.getLocation().getY()], [1307, 9498], "Itzla goes along (3128 4300)");
  tick(2);
  assert.equal(f.log.hits.filter(([at, damage]) => at > strike && at <= strike + 4 && damage > 0).length, 0);
});

test("killed in the enrage she kneels (14314, 12251) and the quest moves to stage 63", (t) => {
  const f = start(t);
  tick(3);
  f.boss.setHitpoints(60);
  f.fight().nextAction = f.fight().tick + 1;
  tick(2);
  core.CombatFactory.addPendingHit(new core.PendingHit(f.player, f.boss, new core.MeleeCombatMethod(), {
    damage: 60, delay: 0, rollAccuracy: false, handleAfterHitEffects: false, experience: false,
  }));
  tick(2);
  assert.equal(f.boss.getNpcTransformationId?.(), Metzli.BOSS_DONE);
  assert.ok(f.anims.some(([, id]) => id === Metzli.SEQ.kneel));
  tick(2);
  assert.equal(quest.getStage(f.player), STAGE_METZLI_DEAD);
  assert.equal(f.fight(), undefined);
  assert.equal(f.player.getPrivateArea(), null, "back on the shared map with the quest's Itzla");
  const itzla = npcsWith(14279).find((n) => n.getOwner() === f.player);
  assert.ok(itzla && itzla.getPrivateArea() === null);
});

test("Itzla cannot die", (t) => {
  const f = start(t);
  tick(1);
  core.CombatFactory.addPendingHit(new core.PendingHit(f.boss, f.ally, new core.MeleeCombatMethod(), {
    damage: 500, delay: 0, rollAccuracy: false, handleAfterHitEffects: false, experience: false,
  }));
  tick(3);
  assert.equal(f.ally.isRegistered(), true);
  assert.ok(f.ally.getHitpoints() >= 1);
});

test("leaving the chamber ends the fight; she stays, back to full health (3128 3891, 4083)", (t) => {
  const f = start(t);
  tick(3);
  f.boss.setHitpoints(400);
  f.player.moveTo(new core.Location(1311, 9480, Z));
  tick(3);
  assert.equal(f.fight(), undefined);
  assert.equal(f.boss.isRegistered(), true, "the quest's Metzli is not removed with the area");
  assert.equal(f.boss.getHitpoints(), 600);
  const attacks = f.anims.filter(([at]) => at > f.now() - 1).length;
  tick(6);
  assert.equal(f.anims.filter(([at]) => at > f.now() - 6).length, attacks, "and she no longer attacks");
});

test("two waves at once: the second from the opposite side 3 ticks later, gaps of 2 (3128 4202 / 4205)", (t) => {
  const f = start(t);
  tick(3);
  const cast = queue(f, "waves2");
  tick(3);
  const lines = f.fight().lines;
  assert.equal(lines.length, 2);
  assert.deepEqual(lines.map((l) => [l.side, l.gap.size, l.born - lines[0].born]), [["south", 2, 0], ["north", 2, 3]]);
  assert.ok(ids(f.anims, cast + 3, cast + 3).includes(Metzli.SEQ.waves), "her second cast");
  tick(20);
  const autos = f.anims.filter(([at, id]) => at > cast && id === Metzli.SEQ.rangedAttack).map(([at]) => at - cast);
  assert.equal(autos[0], 3 + 7, "next auto 7 ticks after the second line (3128 4155 -> 4162)");
});

test("walking through a wave going the other way still burns", (t) => {
  const f = start(t, { at: [1310, 9492] });
  tick(3);
  const cast = queue(f, "waves1");
  // The line is on 9491 at +1; the player steps south onto it as it steps north.
  tick();
  f.player.getMovementQueue().walkStep(0, -1);
  tick(3);
  assert.equal(f.player.getLocation().getY(), 9491, "the player swapped tiles with the line");
  assert.ok(f.log.hits.some(([at, damage]) => at > cast && at <= cast + 4 && damage > 0), "burned crossing it");
});

test("the sweeper's lines reach her line in 7 ticks and are gone at +9; without the portal, it burns", (t) => {
  const f = start(t, { at: [1309, 9496] });
  tick(3);
  f.setRoll(0.6);
  const cast = queue(f, "sweeper");
  f.setRoll(0);
  const lines = [...npcsWith(Metzli.FIRE_WAVE), ...npcsWith(Metzli.FIRE_WAVE_SOUND)].filter((n) => n.getOwner() === f.player);
  tick(7);
  assert.ok(lines.every((n) => n.getLocation().getX() === 1311), "both lines on her column at +7");
  const marks = f.log.mapGraphics.filter((g) => g.id === Metzli.SPOT.portalMark && g.x === 1306 && g.y === 9497).map((g) => g.at - cast);
  assert.deepEqual(marks, [1, 2, 3, 4, 5, 6], "the destination marked each tick (3128 4135-4140)");
  const gone = f.log.mapGraphics.filter((g) => g.id === Metzli.SPOT.portalGone).map((g) => g.at - cast);
  assert.deepEqual(gone, [6, 6], "portals gone at +6");
  tick(2);
  assert.equal(lines.filter((n) => n.isRegistered()).length, 0, "lines gone at +9");
  assert.ok(f.log.hits.some(([at, damage]) => at > cast && damage > 0), "caught between the lines");
  assert.equal(f.fight().form, "moon");
});

test("Moonfire Sweeper uses the sun teleport (56671, 3342) and switches back to sun", (t) => {
  const f = start(t, { at: [1309, 9496] });
  f.fight().form = "moon";
  tick(3);
  f.setRoll(0.6);
  const cast = queue(f, "sweeper");
  f.setRoll(0);
  assert.deepEqual(f.fight().portals.map((p) => p.loc.getId()), [Metzli.SUN_TELEPORT, Metzli.SUN_TELEPORT]);
  assert.equal(npcsWith(Metzli.MOON_WAVE_SOUND).filter((n) => n.getOwner() === f.player).length, 2);
  f.player.getMovementQueue().addCheckpoint(new core.Location(1309, 9497, Z));
  tick(4);
  assert.ok(f.log.graphics.some(([, id]) => id === Metzli.SPOT.sunTeleport));
  tick(cast + 10 - f.now());
  assert.equal(f.fight().form, "sun");
});

test("the cutscene's last line starts the fight, and walking back in restarts it at stage 62 (3128 4065-4083)", (t) => {
  const f = start(t, { login: false, at: [1311, 9488] });
  assert.equal(Metzli.fights.get(f.player), undefined);
  const line = { player: f.player, npcId: 14279, text: "Time to finish this.", step: { type: "line" } };
  PM.emitCustomEvent("npc-dialogue:line", line);
  assert.equal(typeof line.after, "function", "the quest waits for the line to be continued");
  tick(2);
  assert.equal(Metzli.fights.get(f.player), undefined, "not before the chamber");
  f.player.getMovementQueue().addCheckpoint(new core.Location(1311, 9491, Z));
  tick(4);
  const fight = Metzli.fights.get(f.player);
  assert.ok(fight, "fighting again once in the chamber");
  assert.equal(fight.boss.getHitpoints(), 600);
  assert.equal(fight.ally.getId(), ITZLA);
});

test("standing on her column when the walls rise, the player is put into the quadrant beside it", (t) => {
  const f = start(t, { at: [1311, 9494] });
  tick(3);
  f.boss.setHitpoints(60);
  f.fight().nextAction = f.fight().tick + 1;
  tick(4);
  assert.equal(f.fight().walls.length, 28);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [1310, 9494]);
});

test("each quadrant portal stands for 6 ticks", (t) => {
  const f = start(t, { at: [1308, 9493] });
  tick(3);
  f.boss.setHitpoints(60);
  f.fight().nextAction = f.fight().tick + 1;
  tick(6);
  const strike = f.anims.find(([, id]) => id === Metzli.SEQ.quadrant)[0];
  const portal = f.fight().portals[0];
  assert.equal(f.now(), strike);
  assert.ok(portal, "a portal with the strike");
  const standing = [];
  for (let i = 0; i < 7; i++) {
    standing.push(f.fight().portals.includes(portal));
    tick();
  }
  assert.deepEqual(standing, [true, true, true, true, true, true, false], "up from the strike to +5, gone at +6 (3128 4134-4140)");
  assert.ok(f.log.mapGraphics.some((g) => g.id === Metzli.SPOT.portalGone && g.at === strike + 6));
});
