// From server/: node --test tests/grotesque-guardians-combat-achievements.test.cjs (after yarn build).
//
// The Grotesque Guardians' Combat Achievements (docs/combat-achievements.md) in a whole world: every plugin loaded, a
// real player and World.process ticks. The player rings the bell, really hits both Guardians, uses the rock hammer on
// them as a client does, and either dodges each special or stands in it; the kill is the engine's own death task.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const Common = require("../plugins/bosses/grotesqueguardians/Common.GrotesqueGuardians");
const Roof = require("../plugins/bosses/grotesqueguardians/Roof.GrotesqueGuardians");
const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");
const Progress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");
const SlayerData = require("../plugins/skills/slayer/Data.Slayer");
const SlayerState = require("../plugins/skills/slayer/State.Slayer");

const ROCK_HAMMER = 4162, DRAGON_HALBERD = 3204;
const FAILURE_SETTING = 12454;
const ECLIPSE = "Don't Look at the Eclipse", PRISON = "Prison Break", ROCKS = "Granite Footwork", ORBS = "Heal No More";
const LIGHTNING = "Static Awareness", SECOND = "Done before Dusk", PERFECT = "Perfect Grotesque Guardians";
const PERFECT_II = "Perfect Grotesque Guardians II";
const TRIALIST = "Grotesque Guardians Speed-Trialist", CHASER = "Grotesque Guardians Speed-Chaser", RUNNER = "Grotesque Guardians Speed-Runner";
const TEN = "From Dusk...", TWENTY = "... 'til Dawn";
const SPECIALS = [ECLIPSE, PRISON, ROCKS, ORBS, LIGHTNING, SECOND];
const SPEED = [TRIALIST, CHASER, RUNNER];
const ALL = [...SPECIALS, PERFECT, PERFECT_II, ...SPEED, TEN, TWENTY];
const LOST = "You have failed <col=0cc919>";

let core, duskFell, duskLoot = 0;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  const api = PM.createApi("GuardiansTest");
  // On task for the roof's door; the Slayer assignment is not what is tested.
  api.onCustomEvent("slayer:on-task", (request) => { request.onTask = true; });
  api.onCustomEvent("npc-drops:roll-table", ({ npc }) => { if (Common.isDusk(npc)) duskLoot++; });
  api.onNpcDeathAnimation(({ npc }) => { if (Common.isDusk(npc)) duskFell = core.World.getProcessCycle(); });
});
after(() => PM.emitServerShutdown({}));

/** The same rolls every run (mulberry32). */
function seeded(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let n = Math.imul(s ^ (s >>> 15), s | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

function logIn(player) {
  assert.ok(core.World.getPlayers().add(player), "in the world");
  player.needsPlacement = false;
  player.setRegistered(true);
  player.setArea(AreaManager.get(player.getLocation()));
  PM.emitPlayerLogin({ player, username: player.getUsername() });
}

function wieldHalberd(player) {
  player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(DRAGON_HALBERD, 1));
  WeaponInterfaceManager.assign(player);
}

/** A player at the Roof Entrance, unlocked, with a halberd (it reaches both Guardians) and a rock hammer. */
function fixture(t, seed = 1) {
  t.mock.method(Math, "random", seeded(seed));
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setUsername(`guardian${fixture.count = (fixture.count ?? 0) + 1}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setAttribute(Common.UNLOCKED_ATTRIBUTE, true);
  const [x, y, z] = Common.data.roof.outside;
  for (const [mx, my] of [[x, y], Common.data.roof.arrive]) core.RegionManager.loadMapFiles(mx, my, true);
  player.setLocation(new core.Location(x, y, z));
  logIn(player);
  for (const skill of ["HITPOINTS", "SLAYER", "ATTACK", "STRENGTH", "DEFENCE"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
  }
  wieldHalberd(player);
  player.getInventory().add(new core.Item(ROCK_HAMMER, 1), false);
  player.setAutoRetaliate(false);
  player.getPacketSender().sendVarbit(FAILURE_SETTING, 1);
  const f = { player, lines: [] };
  const say = player.sendMessage.bind(player);
  t.mock.method(player, "sendMessage", (line) => { f.lines.push({ cycle: core.World.getProcessCycle(), line }); return say(line); });
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
  });
  return f;
}

/** World ticks, the player kept alive through what they stand in. */
function tick(f, n = 1) {
  for (let i = 0; i < n; i++) {
    f.player.setHitpoints(99);
    core.World.process();
  }
}

/** Clicks a loc of the roof or the tower by its option, as a client does, and waits for `done`. */
function clickLoc(f, ids, option, done) {
  const at = f.player.getLocation();
  for (const id of [ids].flat()) for (let dx = -18; dx <= 18; dx++) for (let dy = -18; dy <= 18; dy++) {
    const tile = new core.Location(at.getX() + dx, at.getY() + dy, at.getZ());
    if (!core.MapObjects.get(id, tile, null)) continue;
    const op = ObjectDefinition.forPlayer(id, f.player).getInteractions().indexOf(option) + 1;
    if (op < 1) continue;
    new ObjectActionPacketListener().executeAction(f.player, id, tile.getX(), tile.getY(), op);
    for (let i = 0; i < 50 && !done(); i++) tick(f);
    assert.ok(done(), `${option} did it`);
    return;
  }
  assert.fail(`nothing with ${option} near ${at}`);
}

const goUp = (f) => clickLoc(f, Common.ids.locs.entrance, "Go-through", () => (f.roof = Roof.roofOf(f.player)));
const done = (f) => ALL.filter((name) => Progress.isComplete(f.player, Data.taskNamed(name).id));
const without = (...names) => ALL.filter((name) => !names.includes(name));
const line = (f, text) => f.lines.find((entry) => entry.line.includes(text));
const failures = (f) => f.lines.filter((entry) => entry.line.startsWith(LOST)).map((entry) => entry.line.slice(LOST.length).split("</col>: "));

const onRoof = (f) => {
  const [minX, maxX, minY, maxY] = Common.data.roof.floor;
  const tiles = [];
  for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) tiles.push(new core.Location(x, y, 0));
  return tiles.sort((a, b) => Common.chebyshev(a, f.player.getLocation()) - Common.chebyshev(b, f.player.getLocation()));
};
/** How far a tile is from an NPC's side, along each axis (0 within its width). */
const gaps = (npc, tile) => {
  const at = npc.getLocation(), last = npc.getSize() - 1;
  return [[at.getX(), tile.getX()], [at.getY(), tile.getY()]].map(([base, to]) => Math.max(base - to, to - base - last, 0));
};
const reach = (npc, tile) => Math.max(...gaps(npc, tile));
/** The nearest tile against a Guardian's side, not its corner. */
const beside = (f, npc) => f.player.moveTo(onRoof(f).find((tile) => gaps(npc, tile).sort().join() === "0,1"));

/** Where the player stands for the next tick: in each special in `take`, clear of every other. */
function step(f, take) {
  const { fight, dusk } = f.roof;
  if (fight.phase === 2 && take.includes("trample") && !line(f, "You get trampled")) return void f.player.moveTo(dusk.getLocation());
  const due = (list) => list.find((entry) => entry.lands <= fight.tickCount + 1)?.tile;
  const rock = due(fight.rocks), bolt = due(fight.vortices);
  const stand = (take.includes("rockfall") && rock) || (take.includes("lightning") && bolt);
  if (stand) return void f.player.moveTo(stand);
  if (fight.prison) {
    if (!take.includes("prison")) f.player.moveTo(fight.prison.gap);
    return;
  }
  // Dusk's side is where his blinding attack lands; anywhere else in phase 2 he has to come to the player first.
  const near = fight.phase === 2 && take.includes("blinding");
  const clear = (tile) => [...fight.rocks, ...fight.vortices].every((hazard) => Common.chebyshev(tile, hazard.tile) > 1)
    && (near ? reach(dusk, tile) === 1 : fight.phase !== 2 || reach(dusk, tile) > 1);
  const orb = !take.includes("spheres") && fight.spheres.map((sphere) => sphere.tile).find(clear);
  const tile = orb || (clear(f.player.getLocation()) ? null : onRoof(f).find(clear));
  if (tile) f.player.moveTo(tile);
}

/** A hit of the player's halberd that lands for `damage`, through the engine's own hit. */
const strike = (f, npc, damage) => CombatFactory.addPendingHit(new core.PendingHit(f.player, npc, CombatFactory.getMethod(f.player),
  { delay: 0, damage, rollAccuracy: false }));

/** The rock hammer used on a Guardian from beside it, as the client's packet does; Dawn's stone ball can hold the player first. */
function hammer(f, npc) {
  const slot = f.player.getInventory().getSlotForItemId(ROCK_HAMMER);
  for (let i = 0; i < 15; i++) {
    beside(f, npc);
    tick(f);
    UseItemPacketListener.itemOnNpc(f.player, 0, npc.getIndex(), ROCK_HAMMER, slot);
    if (npc.isDyingFunction()) return;
  }
  assert.fail("the hammer never landed");
}

/** World ticks until `reached`, the player standing in the specials named by `take` and dodging the rest. */
function until(f, take, reached) {
  for (let i = 0; i < 400; i++) {
    if (reached()) return;
    step(f, take);
    tick(f);
  }
  assert.fail(`stuck in phase ${f.roof.fight?.phase}`);
}

const hasLanded = (f) => (special) => f.roof.fight.specialsLanded.has(special);

/** The bell rung and the fight brought to Dusk's last phase, not before each special in `take` of the phases before has `hit`. */
function toLastPhase(f, take = [], hit = hasLanded(f)) {
  clickLoc(f, Common.ids.locs.bell, "Ring", () => f.roof.fighting());
  const { fight, dusk, dawn } = f.roof;
  const landed = (special) => !take.includes(special) || hit(special);
  until(f, take, () => fight.vulnerable(dawn));
  strike(f, dawn, 225);
  until(f, take, () => fight.phase === 2 && landed("rockfall") && landed("blinding") && (!take.includes("trample") || line(f, "You get trampled")));
  strike(f, dusk, 225);
  until(f, take, () => fight.phase === 3 && fight.vulnerable(dawn) && fight.spheres.length === 0 && landed("lightning") && landed("spheres"));
  strike(f, dawn, dawn.getHitpoints() - 1);
  tick(f);
  hammer(f, dawn);
  until(f, take, () => fight.phase === 4);
}

/**
 * One kill, from the bell to the statues back, standing in the specials named by `take` until each has `hit`.
 * `duration`: the ticks the clock is to read when Dusk is finished. `last()` runs just before he is, `finished()` just after.
 */
function kill(f, { take = [], hit = hasLanded(f), duration = null, last = null, finished = null } = {}) {
  toLastPhase(f, take, hit);
  const { roof } = f;
  const { fight, dusk } = roof;
  const landed = (special) => !take.includes(special) || hit(special);
  until(f, take, () => fight.vulnerable(dusk) && !fight.prison && landed("prison"));
  until(f, take, () => landed("secondPrison"));
  if (duration !== null) until(f, take, () => core.World.getProcessCycle() === roof.startedAt + duration - 3);
  strike(f, dusk, dusk.getHitpoints() - 1);
  tick(f);
  last?.();
  hammer(f, dusk);
  finished?.();
  for (let i = 0; i < 30 && roof.fight; i++) tick(f);
  assert.ok(!roof.fight, "the statues are back");
}

const SHOWN = { blinding: ECLIPSE, prison: PRISON, rockfall: ROCKS, spheres: ORBS, lightning: LIGHTNING, secondPrison: SECOND };

test("the cache has every task", () => {
  for (const name of ALL) assert.ok(Data.taskNamed(name), name);
});

test("every special avoided in a quick kill: its six tasks, Perfect and the speed tasks, after the kill count", (t) => {
  const f = fixture(t);
  goUp(f);
  kill(f);
  assert.deepEqual(done(f), [...SPECIALS, PERFECT, ...SPEED]);
  assert.deepEqual(failures(f), []);
  // rsprox 1754 and 1143: the duration the tick after the hammer, the kill count 7 after his death animation with the tasks behind it.
  assert.equal(line(f, "Fight duration:").cycle, line(f, "Dusk cracks apart.").cycle + 1);
  const counted = f.lines.findIndex((entry) => entry.line.startsWith("Your Grotesque Guardians kill count is:"));
  assert.equal(f.lines[counted].cycle, duskFell + 7);
  const told = f.lines.filter((entry) => entry.line.includes("Congratulations, you've completed")).map((entry) => [entry.cycle, /<col=0cc919>(.*?)<\/col>/.exec(entry.line)[1]]);
  assert.deepEqual(told, [...SPECIALS, PERFECT, ...SPEED].map((name) => [duskFell + 7, name]));
  assert.ok(f.lines.findIndex((entry) => entry.line.includes("Congratulations")) > counted);
});

for (const [special, task] of Object.entries(SHOWN)) {
  test(`${task} is lost to its own special, and Perfect Grotesque Guardians with it`, (t) => {
    const f = fixture(t);
    goUp(f);
    kill(f, { take: [special] });
    const earned = done(f);
    assert.deepEqual(earned.filter((name) => !SPEED.includes(name)), SPECIALS.filter((name) => name !== task));
    const reason = {
      prison: "You took damage from Dusk's prison attack",
      rockfall: "You were hit by Dawn's rockfall attack.",
      lightning: "You took damage from the Grotesque Guardian's lightning attack",
    }[special];
    // Once each, however often it landed; no recording has the other three's line.
    assert.deepEqual(failures(f), !reason ? [] : [
      [task, reason], [PERFECT, reason], [PERFECT_II, `${reason},  this kill will not count and your streak has been reset to 0.`],
    ]);
    kill(f);
    assert.ok(done(f).includes(task) && done(f).includes(PERFECT), "the next kill starts clean");
  });
}

test("the trample loses nothing, nor does a rock, blast or prison that hits for 0", (t) => {
  const f = fixture(t);
  goUp(f);
  kill(f, { take: ["trample"] });
  assert.ok(line(f, "You get trampled under Dusk's massive body."));
  assert.deepEqual(done(f), [...SPECIALS, PERFECT, ...SPEED]);

  const { rockfall, prison, dusk: { explosion } } = Common.data;
  const { hurtPlayer } = Common;
  let zeroes = 0;
  t.mock.method(Common, "hurtPlayer", (player, amount) => { if (amount === 0) zeroes += 1; return hurtPlayer(player, amount); });
  const g = fixture(t);
  goUp(g);
  for (const [special, attack] of [["rockfall", rockfall], ["blinding", explosion], ["prison", prison]]) {
    const { max } = attack;
    attack.max = 0;
    zeroes = 0;
    try { kill(g, { take: [special], hit: () => zeroes > 0 }); } finally { attack.max = max; }
    assert.ok(zeroes > 0, `${special} landed`);
  }
  assert.equal(g.roof.perfectInARow, 3);
  assert.deepEqual(failures(g), []);
});

test("Dusk finished, his closing prison is no longer the kill's", (t) => {
  const f = fixture(t);
  goUp(f);
  const hits = [];
  const { hurtPlayer } = Common;
  // A prison can roll 0; here it always hurts.
  t.mock.method(Common, "hurtPlayer", (player, amount) => { const damage = hurtPlayer(player, Math.max(1, amount)); hits.push(f.roof.dusk.isDyingFunction() && damage > 0); return damage; });
  kill(f, { last: () => { beside(f, f.roof.dusk); tick(f); f.roof.fight.imprison(f.player); },
    finished: () => f.player.moveTo(f.roof.fight.prison.centre) });
  assert.ok(hits.at(-1), "it hurt the player while he was dying");
  assert.ok(done(f).includes(PRISON));
  assert.ok(!done(f).includes(SECOND), "though it was his second");
});

for (const [duration, shown, tasks] of [
  [133, "1:19.8", SPEED], [134, "1:20.4", [TRIALIST, CHASER]],
  [166, "1:39.6", [TRIALIST, CHASER]], [167, "1:40.2", [TRIALIST]],
  // "less than 2 minutes", but a time of exactly 2:00 counts (Wiki).
  [200, "2:00.0", [TRIALIST]], [201, "2:00.6", []],
]) {
  test(`a kill of ${shown} earns ${tasks.length ? tasks.map((task) => task.split("-")[1]).join(", ") : "no speed task"}`, (t) => {
    const f = fixture(t);
    goUp(f);
    kill(f, { duration });
    assert.equal(line(f, "Fight duration:").line, `Fight duration: <col=ff0000>${shown}</col> (new personal best)`);
    assert.deepEqual(done(f).filter((name) => SPEED.includes(name)), tasks);
  });
}

test("the clock stops the tick after the hammer even when a step holds Dusk's death back (rsprox 1863)", (t) => {
  const f = fixture(t);
  goUp(f);
  kill(f, { duration: 200, last: () => {
    // The step he takes on the tick he is finished.
    const { dusk } = f.roof;
    t.mock.method(dusk.getMovementQueue(), "getLastMoveCycle", () => line(f, "Dusk cracks apart.")?.cycle ?? core.World.getProcessCycle());
  } });
  const cracked = line(f, "Dusk cracks apart.").cycle;
  assert.equal(line(f, "Fight duration:").cycle, cracked + 1);
  assert.equal(duskFell, cracked + 3);
  assert.ok(done(f).includes(TRIALIST));
});

test("leaving the roof while Dusk dies: the kill is still theirs, and so are its tasks", (t) => {
  const f = fixture(t);
  goUp(f);
  kill(f, { finished: () => clickLoc(f, Common.ids.locs.exit, "Quick-escape", () => !Roof.roofOf(f.player)) });
  tick(f, 12);
  assert.ok(line(f, "kill count is:"));
  assert.deepEqual(done(f), [...SPECIALS, PERFECT, ...SPEED]);
});

test("Dusk left at 0 hitpoints for over a minute: the hammer is the kill, told and counted once, and the statues return", (t) => {
  const f = fixture(t);
  goUp(f);
  duskLoot = 0;
  kill(f, { last: () => {
    const { dusk } = f.roof;
    strike(f, dusk, dusk.getHitpoints());
    for (let i = 0; i < 110; i++) { step(f, []); tick(f); }
    assert.equal(dusk.getHitpoints(), 0);
    assert.ok(!dusk.isDyingFunction(), "he waits");
  } });
  tick(f, 12);
  for (const text of ["Dusk cracks apart.", "Fight duration:", "kill count is:"]) {
    assert.equal(f.lines.filter((entry) => entry.line.includes(text)).length, 1, text);
  }
  // The wait is part of the fight's time.
  assert.equal(line(f, "Fight duration:").cycle, line(f, "Dusk cracks apart.").cycle + 1);
  assert.equal(f.player.getAttribute(Common.KILLS_ATTRIBUTE), 1);
  assert.equal(duskLoot, 1);
  assert.deepEqual(done(f).filter((name) => SPECIALS.includes(name)), SPECIALS);
});

test("Dusk rises as recorded: grown 6 ticks after Dawn's death, the player thrown at 10, his last form at 21, attacking from 26", (t) => {
  const f = fixture(t);
  goUp(f);
  toLastPhase(f);
  const { fight, dusk } = f.roof;
  const { npcs } = Common.ids;
  const from = core.World.getProcessCycle() - (fight.tickCount - fight.enraging.since);
  const at = {};
  const attacks = fight.attacks.dusk;
  for (let i = 0; i < 40 && !at.attack; i++) {
    const before = dusk.getLocation();
    tick(f);
    const since = core.World.getProcessCycle() - from;
    if (dusk.getId() === npcs.duskPhase4Spawn) at.grows ??= since;
    if (fight.prisons) at.thrown ??= since;
    if (dusk.getId() === npcs.duskPhase4) at.stands ??= since;
    if (fight.attacks.dusk > attacks) at.attack ??= since;
    assert.equal(fight.vulnerable(dusk), at.stands !== undefined);
    if (!at.stands && at.grows !== since) assert.equal(Common.chebyshev(before, dusk.getLocation()), 0, "he stays where he is");
  }
  assert.deepEqual(at, { grows: 6, thrown: 10, stands: 21, attack: 26 });
});

/** The fight brought to its first cell, with the flames up and the player in the middle. */
function inCell(f) {
  goUp(f);
  toLastPhase(f);
  const { fight } = f.roof;
  for (let i = 0; i < 20 && !fight.prison?.flames; i++) tick(f);
  assert.equal(Common.chebyshev(f.player.getLocation(), fight.prison.centre), 0);
  return fight.prison;
}
/** Whether the player gets from one tile of a cell to the one next to it. */
const stepsTo = (f, from, to) => {
  f.player.moveTo(from);
  return f.player.getMovementQueue().canWalkTo(to);
};
const inside = ({ centre }, tile) => {
  const towards = (a, b) => b + Math.sign(a - b) * Math.min(Math.abs(a - b), 1);
  return centre.transform(towards(tile.getX(), centre.getX()) - centre.getX(), towards(tile.getY(), centre.getY()) - centre.getY());
};
const flamesLeft = (tiles) => tiles.filter((tile) => core.ObjectManager.objectsAt(tile).some((o) => o.getId() === Common.ids.locs.flame)).length;

test("the flames of a cell block walking for 4 ticks and the opening doesn't (rsprox)", (t) => {
  const other = fixture(t);
  goUp(other);
  const f = fixture(t);
  const cell = inCell(f);
  const { fight } = f.roof;
  const start = fight.tickCount;
  const sides = cell.wall.filter((tile) => Common.chebyshev(inside(cell, tile), tile) === 1);
  assert.equal(sides.length, 15);
  assert.ok(sides.every((tile) => !stepsTo(f, inside(cell, tile), tile)));
  assert.ok(stepsTo(f, inside(cell, cell.gap), cell.gap));
  // None of them are on another player's roof.
  assert.ok(sides.every((tile) => stepsTo(other, inside(cell, tile), tile)));
  // One standing where a flame comes up can go once it is out.
  f.player.moveTo(cell.wall[0]);
  while (fight.prison) tick(f);
  assert.equal(fight.tickCount - start, 4);
  assert.equal(flamesLeft(cell.wall), 0);
  assert.ok(stepsTo(f, cell.wall[0], inside(cell, cell.wall[0])));
  assert.ok(sides.every((tile) => stepsTo(f, inside(cell, tile), tile)));
});

for (const [how, leave] of [
  ["a teleport", (f) => { f.player.moveTo(new core.Location(3222, 3218, 0)); tick(f, 2); }],
  ["death", (f) => {
    f.player.setHitpoints(0);
    f.player.appendDeath();
    for (let i = 0; i < 12; i++) core.World.process();
  }],
  ["logging out", (f) => f.player.getArea().leave(f.player, true)],
  ["the fight's end", (f) => f.roof.reset()],
]) {
  test(`${how} while a cell stands takes its flames with it`, (t) => {
    const f = fixture(t);
    const cell = inCell(f);
    const { roof } = f;
    assert.equal(flamesLeft(cell.wall), 15);
    leave(f);
    assert.equal(flamesLeft(cell.wall), 0);
    assert.equal(roof.fighting(), false);
    assert.equal(f.player.getForceMovement(), null);
    if (how === "logging out") return;
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    const at = f.player.getLocation();
    assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([x, y]) => stepsTo(f, at, at.transform(x, y))), "they can walk on");
  });
}

test("leaving the roof in the air ends the throw", (t) => {
  const f = fixture(t);
  goUp(f);
  toLastPhase(f);
  for (let i = 0; i < 20 && !f.roof.fight.prison; i++) tick(f);
  const { prison } = f.roof.fight;
  const lumbridge = new core.Location(3222, 3218, 0);
  f.player.moveTo(lumbridge);
  tick(f, 8);
  assert.equal(flamesLeft(prison.wall), 0);
  assert.equal(f.player.getForceMovement(), null);
  assert.equal(Common.chebyshev(f.player.getLocation(), lumbridge), 0);
});

test("Dusk's prisons come as far apart as recorded: his first attack from 67-81 ticks after the first, 173-299 after the others", (t) => {
  const f = fixture(t);
  goUp(f);
  toLastPhase(f);
  const { fight } = f.roof;
  const at = [], attacks = [];
  let swings = fight.attacks.dusk;
  // Four gaps, at the longest he can take over them.
  for (let i = 0; i < 1200 && at.length < 5; i++) {
    step(f, []);
    tick(f);
    if (fight.prisons > at.length) at.push(fight.tickCount);
    if (fight.attacks.dusk > swings) attacks.push(fight.tickCount);
    swings = fight.attacks.dusk;
  }
  const gaps = at.slice(1).map((tickCount, i) => tickCount - at[i]);
  assert.equal(gaps.length, 4, `${gaps}`);
  // Up to an attack's 6 ticks later than rolled, and a tick more for each he spends walking to the player.
  assert.ok(gaps[0] >= 67 && gaps[0] <= 81 + 12, `${gaps}`);
  assert.ok(gaps.slice(1).every((gap) => gap >= 173 && gap <= 299 + 12), `${gaps}`);
  // The first prison comes with no swing of its own; each later one starts as a swing, thrown 3 ticks on, and the next swing is 15 ticks after the throw (rsprox 228/02215 to 02217).
  for (const [i, thrown] of at.entries()) {
    if (i === 0) continue;
    assert.equal(attacks.filter((tickCount) => tickCount === thrown - Common.data.prison.windUp).length, 1, `a swing 3 ticks before the throw at ${thrown}`);
    const next = attacks.find((tickCount) => tickCount > thrown);
    if (next !== undefined) assert.ok(next - thrown >= 15 && next - thrown <= 22, `the next swing ${next - thrown} ticks after the throw`);
  }
  // An attack every 6 ticks, and his walk to the player.
  const waits = attacks.slice(1).map((tickCount, i) => tickCount - attacks[i]);
  assert.ok(Math.max(...waits) <= 20, `${waits}`);
});

test("kills in one visit: Perfect II at five perfect ones in a row, From Dusk... at ten of any kind, ... 'til Dawn at twenty", (t) => {
  const f = fixture(t);
  goUp(f);
  const earned = new Map();
  for (let i = 1; i <= 20; i++) {
    kill(f, { take: i === 3 ? ["rockfall"] : [] });
    for (const name of done(f)) if (!earned.has(name)) earned.set(name, i);
  }
  assert.deepEqual([PERFECT_II, TEN, TWENTY].map((name) => earned.get(name)), [8, 10, 20]);
  assert.deepEqual(done(f), ALL);
});

for (const [how, leave] of [
  ["going down the Roof Exit", (f) => clickLoc(f, Common.ids.locs.exit, "Escape", () => !Roof.roofOf(f.player))],
  ["logging out", (f) => {
    f.player.requestLogout();
    for (let i = 0; i < 30 && f.player.isRegistered(); i++) core.World.process();
    assert.equal(f.player.isRegistered(), false, "out of the world");
    // A login builds a new Player, and the world no longer runs one that has left it (hasLeftWorld); the test keeps this
    // one, with its state, so it is made a player of the world again.
    f.player.leftWorld = false;
    f.player.loggingOut = false;
    f.player.getCombat().leftWorld = false;
    logIn(f.player);
  }],
  ["dying", (f) => {
    f.player.setHitpoints(0);
    f.player.appendDeath();
    for (let i = 0; i < 30 && (Roof.roofOf(f.player) || f.player.getHitpoints() <= 0 || f.player.isDyingFunction?.()); i++) core.World.process();
    assert.ok(!Roof.roofOf(f.player), "off the roof");
    f.player.moveTo(new core.Location(...Common.data.roof.outside));
    wieldHalberd(f.player);
    tick(f, 2);
  }],
]) {
  test(`${how} starts the visit's counts again`, (t) => {
    const f = fixture(t);
    goUp(f);
    for (let i = 1; i <= 9; i++) kill(f, { take: i === 5 ? ["rockfall"] : [] });
    leave(f);
    goUp(f);
    kill(f);
    assert.deepEqual(done(f), without(PERFECT_II, TEN, TWENTY));
    for (let i = 2; i <= 5; i++) kill(f);
    assert.deepEqual(done(f), without(TEN, TWENTY));
  });
}

test("an Echo kill earns the speed tasks of its time and nothing else (rsprox 1754, 1144)", (t) => {
  const f = fixture(t);
  f.player.setProfile("league");
  f.player.setAttribute("league:type", 6);
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.MORYTANIA_ECHO_ORB, 1), false);
  PM.emitCustomEvent("echo-boss:start", { player: f.player, boss: "grotesque-guardians", handled: false });
  for (let i = 0; i < 10 && !Roof.roofOf(f.player); i++) tick(f);
  f.roof = Roof.roofOf(f.player);
  assert.ok(f.roof?.echo, "on an Echo roof");
  const { fight, dusk } = f.roof;
  for (let i = 0; i < 100 && !fight.over; i++) {
    strike(f, dusk, 60);
    tick(f);
  }
  assert.deepEqual(done(f), [], "not before the encounter is complete");
  tick(f, 10);
  assert.ok(line(f, "Fight duration:"));
  assert.deepEqual(done(f), SPEED);
});

test("the boss page reads the time the speed tasks are judged on, and can reset it", (t) => {
  const f = fixture(t);
  goUp(f);
  kill(f, { duration: 150 });
  const request = () => ({ player: f.player, monster: "Grotesque Guardians" });
  const best = request();
  PM.emitCustomEvent("combat-achievements:personal-best", best);
  assert.equal(best.best, 150);
  kill(f, { duration: 160 });
  assert.equal(f.lines.findLast((entry) => entry.line.startsWith("Fight duration:")).line,
    "Fight duration: <col=ff0000>1:36.0</col>. Personal best: 1:30.0", "a slower kill keeps it");
  const reset = request();
  PM.emitCustomEvent("combat-achievements:reset-best", reset);
  assert.equal(reset.handled, true);
  const none = request();
  PM.emitCustomEvent("combat-achievements:personal-best", none);
  assert.equal(none.best, undefined);
});

test("a kill counts for the gargoyles Konar sends the player to the Slayer Tower for (Wiki: Konar quo Maten)", (t) => {
  const f = fixture(t);
  const SLAYER_TOWER = 9, STRONGHOLD_CAVE = 2, COUNT = 20;
  const { task } = SlayerData.get().masters.get(8).tasks.find((entry) => entry.task.displayName === "Gargoyles");
  const onTask = (area) => SlayerState.update(f.player, { slayer_master: 8 },
    { slayer_count_original: COUNT, slayer_count: COUNT, slayer_target: task.id, slayer_area: area });
  goUp(f);
  onTask(SLAYER_TOWER);
  kill(f);
  assert.equal(SlayerState.varp(f.player, "slayer_count"), COUNT - 1);
  onTask(STRONGHOLD_CAVE);
  kill(f);
  assert.equal(SlayerState.varp(f.player, "slayer_count"), COUNT, "sent elsewhere, it doesn't");
});
