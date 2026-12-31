// Run after `yarn build`: node --test tests/cox-recorded-rules.test.cjs
// A real solo raid: the Jewelled Crab's turn of a coloured orb, Tekton's dodge and the raid's books, as recorded.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

let core;
let Raid;
let Parties;
let Shared;

before(async () => {
  await h.setup([[1234, 3566]]);
  core = h.core;
  Raid = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  Parties = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
  Shared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
});
after(() => h.teardown());

function raidOf(t) {
  const { player } = h.actor(t, { at: [1234, 3566, 0], done: [] });
  const party = new Parties.Party(player, { key: player.getUsername() });
  party.challenge = true; // its layout has every room
  const raid = new Raid.Raid(party);
  party.raid = raid;
  raid.build();
  raid.players.add(player);
  player.setAttribute(Raid.ATTR_RAID, raid);
  raid.map.enter(player);
  raid.start();
  t.after(() => raid.destroy());
  return { raid, player, room: (key) => raid.rooms.find((room) => room.key === key) };
}

test("a white Jewelled Crab turns a coloured orb, which keeps its colour", (t) => {
  const { CRAB, FOCUS } = require("../plugins/minigames/cox/Crabs.ChambersOfXeric");
  const room = raidOf(t).room("CRAB_PUZZLE");
  room.sendFocus();
  const crab = room.crabs[0];
  const at = crab.getLocation();
  room.focus.moveTo(new core.Location(at.getX() - 1, at.getY(), at.getZ()));
  room.focus.__coxColour = FOCUS.RED;
  room.direction = 0; // east, into the crab
  assert.equal(crab.getId(), CRAB.WHITE);
  t.mock.method(Shared, "walkStraight", () => {});
  t.mock.method(core.RegionManager, "blocked", () => false); // only the crab is in question
  room.moveFocus();
  assert.ok(room.focus, "the orb is still there");
  assert.equal(room.focus.__coxColour, FOCUS.RED);
  assert.equal(room.direction, 1, "turned clockwise");
});

test("Tekton's swing hits the side he was facing, not the one he turns to", (t) => {
  const { player, room: roomOf } = raidOf(t);
  const room = roomOf("TEKTON");
  const tekton = room.tekton;
  const at = tekton.getLocation();
  const west = new core.Location(at.getX() - 1, at.getY(), at.getZ());
  player.moveTo(west);
  const landing = [];
  t.mock.method(Shared, "later", (_raid, _ticks, run) => landing.push(run));
  const strikes = t.mock.method(Shared, "strike", () => ({ getTotalDamage: () => 0 }));
  const swing = () => {
    room.state = "fighting";
    room.wait = 0;
    room.swings = 0;
    room.swingLimit = 100;
    room.fight();
    landing.pop()();
    return strikes.mock.callCount();
  };
  room.facing = "east"; // its right side is the south: a raider to the west is safe
  assert.equal(swing(), 0);
  // He has turned to them, so staying there gets the next one.
  assert.equal(swing(), 1);
  // A corner is never hit, and only a slash reaches the side on his right (north, facing west).
  player.moveTo(new core.Location(at.getX() - 1, at.getY() - 1, at.getZ()));
  room.facing = "south";
  assert.equal(swing(), 1);
  player.moveTo(new core.Location(at.getX(), at.getY() + tekton.getSize(), at.getZ()));
  for (const [style, hits] of [[0, 1], [1, 2], [2, 2]]) {
    const random = t.mock.method(Shared, "random", () => style);
    room.facing = "west";
    assert.equal(swing(), hits);
    random.mock.restore();
  }
});

test("the recorded Chambers of Xeric books are under their items' names", () => {
  const books = require("../plugins/items/data/reading-books.json");
  for (const id of [20886, 20888, 20890, 20895, 20899]) {
    const name = core.ItemDefinition.forId(id).getName();
    assert.ok(books[name]?.spreads.length >= 3, `${id} ${name}`);
  }
});

test("Vasa's boulders keep one clock whether he walks or stands, and a felled crystal is gone the tick after", (t) => {
  const { player, room: roomOf } = raidOf(t);
  const room = roomOf("VASA_NISTIRIO");
  const throwing = t.mock.method(Shared, "areaSound", () => {});
  const thrown = () => throwing.mock.calls.filter(({ arguments: [, id] }) => id === 781).length;
  t.mock.method(room, "raiders", () => [player]);
  player.moveTo(new core.Location(room.home.getX() + 7, room.home.getY() + 2, room.home.getZ()));
  const at = [];
  for (let tick = 0; tick < 7; tick++) {
    room.raid.ticks = 100 + tick;
    const before = thrown();
    room.boulders();
    if (thrown() > before) at.push(tick);
  }
  assert.deepEqual(at, [0, 3, 6]);

  room.lightCrystal(0);
  const crystal = room.crystals[0];
  const later = [];
  t.mock.method(Shared, "later", (_raid, ticks, run) => later.push({ ticks, run }));
  assert.equal(room.beforeNpcDeath(crystal), true, "it has no death of its own");
  assert.equal(room.standing(crystal), false);
  assert.deepEqual(later.map(({ ticks }) => ticks), [1]);
  later[0].run();
  assert.equal(crystal.isRegistered(), false);
  assert.equal(room.crystals[0], null);
});

test("the Olm's shots land rounded down, and a special it turned away from lets the next phase attack come", (t) => {
  const olm = raidOf(t).raid.olmRoom;
  const from = olm.t(3233, 5740);
  assert.deepEqual([51, 56, 61, 116, 180].map((end) => olm.headShot(from, 1339, end)), [1, 1, 2, 3, 6]);

  olm.counter = 3; // Crystal Burst's step
  olm.usedCycleScript = true;
  t.mock.method(olm, "everyone", () => []);
  t.mock.method(olm, "zoneWithMostPlayers", () => 2);
  const turned = t.mock.method(olm, "turnHead", () => {});
  olm.attack();
  assert.equal(turned.mock.callCount(), 1);
  assert.equal(olm.usedCycleScript, false);
});

test("the Olm's volleys, its bolts and a fallen claw keep the recorded ticks", (t) => {
  const { player, raid } = raidOf(t);
  const olm = raid.olmRoom;
  const later = [];
  t.mock.method(Shared, "later", (_key, ticks, run) => later.push({ ticks, run }));
  t.mock.method(Shared, "repeat", () => {});
  t.mock.method(olm, "raiders", () => [player]);
  t.mock.method(olm, "viewers", () => [player]);
  player.moveTo(olm.t(3233, 5740));

  const shots = t.mock.method(core.Projectile.prototype, "sendProjectile", () => {});
  olm.transitionCrystals(28, false);
  assert.equal(shots.mock.callCount(), 1, "between phases the raider's crystal comes first");
  olm.transitionCrystals(Infinity, true);
  assert.equal(shots.mock.callCount(), 4, "in the final stand, the thirds");

  olm.placeObject("leftClaw", 29884, [3238, 5733, 1]);
  const bolts = t.mock.method(Shared, "graphicAt", () => {});
  olm.lightning();
  assert.equal(bolts.mock.calls.filter(({ arguments: [, id] }) => id === 1356).length, 8, "four bolts, two tiles at once");

  const claw = olm.spawnPart(7553, olm.t(3239, 5743));
  olm.rightClaw = claw;
  olm.leftClaw = olm.spawnPart(7555, olm.t(3238, 5733));
  delete olm.objects.leftClaw;
  later.length = 0;
  olm.partFell(claw);
  assert.equal(olm.rightClaw, null);
  later.find(({ ticks }) => ticks === 3).run();
  assert.equal(claw.isRegistered(), false, "gone 3 ticks on, not when the engine's death ends");
});

test("the Muttadiles wake as a raider passes the tendrils, and their hits keep the recorded ticks", (t) => {
  const { NPC } = require("../plugins/minigames/cox/Muttadiles.ChambersOfXeric");
  const { player, room: roomOf } = raidOf(t);
  const room = roomOf("MUTTADILES");
  const later = [];
  t.mock.method(Shared, "later", (_raid, ticks, run) => later.push({ ticks, run }));
  t.mock.method(Shared, "balanceWalk", () => {});
  const tendril = room.tendrils[0];
  player.moveTo(tendril.getLocation().transform(-1, 0));
  t.mock.method(room, "raiders", () => [player]);
  room.tick();
  assert.equal(room.woken, false, "standing by the tendrils doesn't wake it");
  room.passTendrils(player, tendril);
  assert.deepEqual(later.map(({ ticks }) => ticks), [2]);
  later[0].run();
  assert.equal(room.woken, true);

  const method = core.CombatFactory.getMethod(room.small);
  assert.equal(room.small.getId(), NPC.SMALL);
  const hits = [];
  t.mock.method(Shared, "strike", (npc, target, style, max, delay) => hits.push([style, delay]));
  // At range it spits (endtime 61 + 5 a tile) and lands floor(end / 30) ticks on.
  t.mock.method(Shared, "random", (low, high) => (low === 1 && high === 2 ? 2 : low));
  t.mock.method(core.Projectile.prototype, "sendProjectile", () => {});
  player.moveTo(room.small.getLocation().transform(-3, 0));
  method.start(room.small, player);
  assert.equal(method.attackDistance(room.small), 10);
  player.moveTo(room.small.getLocation().transform(-1, 0));
  method.start(room.small, player);
  assert.deepEqual(hits, [["ranged", 2], ["melee", 0]]);
});

test("the Guardians look round every 4 or 5 ticks and attack whoever is beside them then, not one two tiles off", (t) => {
  const { raid, player, room: roomOf } = raidOf(t);
  const room = roomOf("GUARDIANS");
  const [guardian] = room.guardians;
  const at = guardian.getLocation();
  t.mock.method(room, "living", () => [guardian]);
  t.mock.method(room, "raiders", () => [player]);
  const attacked = t.mock.method(room, "attack", () => {});
  player.moveTo(at.transform(-2, 0));
  room.hunt();
  assert.equal(attacked.mock.callCount(), 0);
  const next = guardian.__coxLooksAt;
  assert.ok(next - raid.ticks === 4 || next - raid.ticks === 5);
  player.moveTo(at.transform(-1, 0));
  room.hunt(); // between two looks: not seen
  assert.equal(attacked.mock.callCount(), 0);
  raid.ticks = next;
  room.hunt();
  assert.equal(attacked.mock.callCount(), 1);
});

test("a raider on the Guardians' far row is struck at the next look, by all of them, a rock throwing nobody", (t) => {
  const { raid, player, room: roomOf } = raidOf(t);
  const room = roomOf("GUARDIANS");
  const rolls = [];
  const { random } = Shared;
  t.mock.method(Shared, "random", (low, high) => (low === 0 && high === 1 ? rolls.shift() : random(low, high)));
  const thrown = t.mock.method(room, "knockBack", () => {});
  const heard = [];
  t.mock.method(Shared, "areaSound", (_viewers, id, tile, { range }) => heard.push([id, room.behind.indexOf(tile), range]));
  player.moveTo(room.behind[0]);
  const [first, second] = room.guardians;
  [first.__coxLooksAt, second.__coxLooksAt] = [raid.ticks + 3, raid.ticks + 4];
  for (const [sweep, rock] of [[first, second], [second, first]]) {
    const from = raid.ticks;
    rolls.push(...room.guardians.map((npc) => (npc === sweep ? 0 : 1)));
    const due = Math.min(first.__coxLooksAt, second.__coxLooksAt);
    const before = thrown.mock.callCount();
    for (; raid.ticks < due; raid.ticks++) room.tick();
    assert.ok(raid.ticks > from && thrown.mock.callCount() === before, "not on arriving");
    room.tick();
    assert.equal(thrown.mock.callCount(), before + 1);
    // Each on the far row beside it.
    const spot = (npc) => room.behind.indexOf(room.farTileBy(npc));
    assert.deepEqual(heard.splice(0).filter(([id]) => id !== 360).sort(), [[2524, spot(sweep), 4], [3188, spot(rock), 4]].sort());
    assert.deepEqual(thrown.mock.calls.at(-1).arguments, [player, 0, [sweep]], "only the one that swept throws");
    for (const npc of [sweep, rock]) assert.ok([4, 5].includes(npc.__coxLooksAt - raid.ticks), "both look again 4 or 5 ticks on");
  }
  assert.deepEqual(rolls, []);
});

test("a Guardian stomps half the time", (t) => {
  const room = raidOf(t).room("GUARDIANS");
  const stomps = Array.from({ length: 2000 }, () => room.stomps()).filter(Boolean).length;
  assert.ok(stomps > 850 && stomps < 1150, `${stomps} of 2000`);
});

test("a stung grub's bar is the recorded one, of the Wiki's 125 hitpoints", (t) => {
  const { VespulaRoom } = require("../plugins/minigames/cox/Vespula.ChambersOfXeric");
  const { player, room: roomOf } = raidOf(t);
  const room = roomOf("VESPULA");
  assert.ok(room instanceof VespulaRoom);
  room.enter(player);
  const [grub] = room.grubs;
  const bars = [];
  t.mock.method(grub, "showHeadbar", (_id, { fill }) => bars.push(fill));
  assert.equal(grub.getMaxHitpoints(), 125);
  room.sting(grub);
  assert.equal(grub.getHitpoints(), 69);
  for (const hitpoints of [65, 64, 1, 0]) {
    grub.setHitpoints(hitpoints);
    room.showMeter(grub);
  }
  assert.deepEqual(bars, [17, 16, 15, 1, 0]);
});

test("opening a chest holds the raider until it gives, a failed try sounding the lock every other tick", (t) => {
  const { player, room: roomOf } = raidOf(t);
  const room = roomOf("CREATURE_KEEPER");
  const runs = [];
  t.mock.method(Shared, "repeat", (_key, _ticks, run) => runs.push(run));
  const sounds = t.mock.method(Shared, "sound", () => {});
  const opened = t.mock.method(room, "openChest", () => {});
  const tries = [false, true];
  t.mock.method(room, "tryLock", () => tries.shift());
  room.pickChest(player, { getLocation: () => player.getLocation() });
  assert.equal(player.getCombat().isHeldStall(), true, "clicks are dropped");
  assert.equal(runs[0](), true); // tick 1: the lock holds
  assert.deepEqual(sounds.mock.calls.map((call) => call.arguments[1]), [2402]);
  assert.equal(runs[0](), true); // tick 2: no try
  assert.equal(opened.mock.callCount(), 0);
  assert.equal(runs[0](), false); // tick 3: it gives
  assert.equal(opened.mock.callCount(), 1);
  assert.equal(player.getCombat().isHeldStall(), false);
});

test("a chest given up on lets its raider go", (t) => {
  const { player, room: roomOf } = raidOf(t);
  const room = roomOf("CREATURE_KEEPER");
  const runs = [];
  t.mock.method(Shared, "repeat", (_key, _ticks, run) => runs.push(run));
  const opened = t.mock.method(room, "openChest", () => {});
  room.pickChest(player, { getLocation: () => player.getLocation() });
  player.moveTo(player.getLocation().transform(3, 0));
  assert.equal(runs[0](), false);
  assert.equal(player.getCombat().isHeldStall(), false);
  assert.equal(opened.mock.callCount(), 0);
});

test("the Vanguards heal a 180th of their health every 33 ticks", (t) => {
  const { room: roomOf } = raidOf(t);
  const room = roomOf("VANGUARD");
  const [npc] = room.living();
  assert.equal(npc.hasFlag("combat:no-regen"), true);
  npc.setHitpoints(npc.getMaxHitpoints() - 50);
  room.regenerate();
  assert.equal(npc.getHitpoints(), npc.getMaxHitpoints() - 50 + Math.max(1, Math.round(npc.getMaxHitpoints() / 180)));
  const healed = t.mock.method(room, "regenerate", () => {});
  room.stage = "shuffling"; // awake
  room.setOff = room.standFrom = room.standBy = Infinity;
  for (let i = 0; i < 99; i++) {
    room.raid.ticks++;
    room.tick();
  }
  assert.equal(healed.mock.callCount(), 3);
});

test("the Shamans' acid, their landing pause and their blockers keep the recorded ticks", (t) => {
  const { player, room: roomOf } = raidOf(t);
  const room = roomOf("LIZARDMEN_SHAMAN");
  const [npc, other] = room.living();
  const later = [];
  t.mock.method(Shared, "later", (_raid, ticks, run) => later.push({ ticks, run }));
  t.mock.method(room, "raiders", () => [player]);
  t.mock.method(room, "inArena", () => false);
  const ends = [];
  t.mock.method(core.Projectile.prototype, "sendProjectile", function () {
    ends.push(this.speed);
  });
  t.mock.method(Shared, "random", () => 4); // the acid
  const from = core.Projectile.centreOf(npc);
  for (const tiles of [4, 5, 8, 9]) {
    player.moveTo(from.transform(tiles, 0));
    room.attack(npc, player);
  }
  assert.deepEqual(ends, [90, 120, 150, 180]);
  assert.deepEqual(later.map(({ ticks }) => ticks), [3, 4, 5, 6]);
  const hurt = t.mock.method(room, "hurtBy", () => {});
  later[3].run(); // the last blob lands where the player still stands
  assert.equal(hurt.mock.calls[0].arguments[2], Shared.core().HitMask.GREEN, "a poison splat");

  later.length = 0;
  room.onNpcDeath(npc, null);
  t.mock.method(room, "living", () => [other]);
  later.length = 0;
  room.onNpcDeath(other, null);
  assert.deepEqual(later.map(({ ticks }) => ticks), [2, 3, 5], "from the death hook, 3 ticks after it started dying");
});

test("the Olm turns to the view with the most players, a tie going to the hand that was hit", (t) => {
  const { player, raid } = raidOf(t);
  const olm = raid.olmRoom;
  const raiders = [player];
  t.mock.method(olm, "raiders", () => raiders);
  olm.side = 0; // the west wall: the mage hand is south
  olm.direction = 1;
  player.moveTo(olm.t(3233, 5740)); // the middle row, in all three views
  const chosen = (left, right) => {
    olm.clawDamage = { left, right, melee: 0 };
    return olm.zoneWithMostPlayers();
  };
  assert.equal(chosen(0, 0), 1, "no hand hit: the middle");
  assert.equal(chosen(0, 1), 0, "the mage hand hit");
  assert.equal(chosen(1, 0), 2, "the melee hand hit");
  assert.equal(chosen(9, 9), 0, "both hit, alone, from the middle: the mage hand's side");
  olm.direction = 0;
  assert.equal(chosen(9, 1), 2, "both hit, alone: it crosses over, whichever was hit harder");
});

test("the Olm's left claw clenches on the melee damage summed up to a step between autos", (t) => {
  const { raid } = raidOf(t);
  const olm = raid.olmRoom;
  const clenches = t.mock.method(olm, "checkClench", () => {});
  t.mock.method(olm, "headStep", () => {});
  const left = { isRegistered: () => true };
  olm.leftClaw = left;
  olm.clawDamage = { left: 41, right: 0, melee: 41 };
  olm.counter = 0; // an auto keeps the tally
  olm.attack();
  assert.equal(clenches.mock.callCount(), 0);
  olm.attack(); // the step after it reads the tally and clears it
  assert.equal(clenches.mock.calls[0].arguments[1], 41);
  assert.deepEqual(olm.clawDamage, { left: 0, right: 0, melee: 0 });
});

test("the Olm's left claw casts on every other step between autos, and a grip holds that count", (t) => {
  const { raid } = raidOf(t);
  const olm = raid.olmRoom;
  const cast = [];
  t.mock.method(olm, "headStep", (step, claw) => cast.push(claw));
  olm.counter = 1; // the first of those steps after a rise
  const step = (gripped) => {
    olm.counter = 1;
    olm.attack(gripped);
    return cast.at(-1);
  };
  assert.deepEqual([step(), step(), step(), step()], [null, "burst", null, "lightning"]);
  assert.equal(step(true), null, "the grip lands on a step");
  assert.deepEqual([step(), step()], [null, "swap"], "one step later than before, the same one next");
});

test("the Olm's Crystal Bombs hurt 15 more for each tile closer than 4", (t) => {
  const { player, raid } = raidOf(t);
  const olm = raid.olmRoom;
  const bomb = olm.t(3233, 5740);
  const later = [];
  t.mock.method(Shared, "later", (_key, ticks, run) => later.push({ ticks, run }));
  t.mock.method(Shared, "bossHit", () => 0);
  t.mock.method(Shared, "random", () => 0);
  t.mock.method(olm, "raiders", () => [player]);
  t.mock.method(olm, "viewers", () => []);
  t.mock.method(olm, "randomTile", () => bomb);
  t.mock.method(olm, "headAttackAnim", () => {});
  t.mock.method(olm, "headSound", () => {});
  t.mock.method(olm, "headShot", () => 1);
  t.mock.method(olm, "face", () => bomb);
  const sound = t.mock.method(Shared, "areaSound", () => {});
  olm.crystalBombs();
  const warnings = sound.mock.calls.filter((call) => call.arguments[1] === 3120);
  assert.ok(warnings.length && warnings.every((call) => call.arguments[3].loops === 5), "five beeps each");
  const explode = later.at(-1).run;
  const taken = [0, 1, 2, 3, 4].map((distance) => {
    Shared.bossHit.mock.resetCalls();
    player.moveTo(olm.t(3233 + distance, 5740));
    explode();
    return Shared.bossHit.mock.calls[0]?.arguments[1] ?? 0;
  });
  assert.deepEqual(taken, [60, 45, 30, 15, 0]);
});

test("a big Muttadile with no route walks straight to the tree, and gives up a bite it can't walk to", (t) => {
  const { player, room: roomOf } = raidOf(t);
  const room = roomOf("MUTTADILES");
  const npc = room.large;
  const tree = room.treeTile;
  npc.moveTo(new core.Location(tree.getX() + 14, tree.getY() + 3, tree.getZ()));
  t.mock.method(core.PathFinder, "calculateEntityRoute", () => {}); // as it leaves a 5x5 from much of the room: no step
  const walked = t.mock.method(Shared, "walkStraight", () => {});
  npc.__coxEating = { since: room.raid.ticks, bites: 3 };
  room.eat(npc);
  const to = walked.mock.calls[0].arguments[1];
  assert.deepEqual([to.getX() - tree.getX(), to.getY() - tree.getY()], [room.tree.getSize(), 2], "beside the tree, on its side");

  npc.__coxMelee = true;
  npc.__coxMeleeFrom = room.raid.ticks - 1;
  npc.__coxStoodAt = null;
  t.mock.method(npc.getCombat(), "getTarget", () => player);
  t.mock.method(room, "reachableBy", () => false);
  room.giveUpBite(npc);
  assert.equal(npc.__coxMelee, true, "one tick to set off");
  room.giveUpBite(npc);
  assert.equal(npc.__coxMelee, false, "it stood still: a spit instead");
});

test("the laser crabs hide with their death sound, then go", (t) => {
  const room = raidOf(t).room("CRAB_PUZZLE");
  const crabs = [...room.crabs];
  const later = [];
  t.mock.method(Shared, "later", (_key, ticks, run) => later.push({ ticks, run }));
  t.mock.method(Shared, "random", (min) => min);
  const animate = t.mock.method(Shared, "animate", () => {});
  const sound = t.mock.method(Shared, "areaSound", () => {});
  const removed = t.mock.method(room, "removeNpc", () => {});
  room.hideCrabs();
  assert.deepEqual(later.map((task) => task.ticks), crabs.flatMap(() => [2, 4]));
  later.forEach((task) => task.run());
  assert.deepEqual(animate.mock.calls.map((call) => call.arguments[1]), crabs.map(() => 1314));
  assert.deepEqual(sound.mock.calls.map((call) => call.arguments[1]), crabs.map(() => 719));
  assert.equal(removed.mock.callCount(), crabs.length);
});

test("Tekton walks without a sound", (t) => {
  const room = raidOf(t).room("TEKTON");
  const sound = t.mock.method(Shared, "areaSound", () => {});
  t.mock.method(room.tekton.getMovementQueue(), "isMovings", () => true);
  t.mock.method(room, "stomp", () => {});
  for (let tick = 0; tick < 8; tick++) room.tick();
  assert.equal(sound.mock.callCount(), 0);
});

test("a vanguard in its shell refuses the attack without a message", (t) => {
  const { player, raid } = raidOf(t);
  const { inItsShell, VanguardRoom } = require("../plugins/minigames/cox/Vanguards.ChambersOfXeric");
  const messages = t.mock.method(player, "sendMessage", () => {});
  const event = { target: { __coxShell: true, __coxRoom: raid.rooms.find((each) => each instanceof VanguardRoom) }, attacker: player };
  inItsShell(event);
  assert.equal(event.allow, false);
  assert.equal(messages.mock.callCount(), 0);
});

test("the fed scavenger's snore reaches a raider who has left the room", (t) => {
  const { ThievingRoom } = require("../plugins/minigames/cox/Thieving.ChambersOfXeric");
  const { player, raid } = raidOf(t);
  const room = raid.rooms.find((each) => each instanceof ThievingRoom);
  const later = [];
  t.mock.method(Shared, "later", (_key, ticks, run) => later.push({ ticks, run }));
  t.mock.method(Shared, "repeat", () => {});
  const sound = t.mock.method(Shared, "areaSound", () => {});
  t.mock.method(room, "raiders", () => []);
  room.fallAsleep();
  later.find((task) => task.ticks === 21).run();
  const snore = sound.mock.calls.find((call) => call.arguments[1] === 869);
  assert.ok(snore.arguments[0].includes(player));
});

test("the creature keeper's body answers with the journal's item box", (t) => {
  const { searchKeeper } = require("../plugins/minigames/cox/Thieving.ChambersOfXeric");
  const { player } = raidOf(t);
  const box = t.mock.method(core.ItemStatementDialogue, "send", () => {});
  searchKeeper({ player });
  searchKeeper({ player });
  assert.deepEqual(box.mock.calls.map((call) => call.arguments.slice(1, 3)), [
    [20886, "You find another copy of his journal."],
    [20886, "You already have his journal."],
  ]);
});
