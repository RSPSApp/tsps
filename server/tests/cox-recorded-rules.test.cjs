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
  for (const id of [20886, 20888, 20890, 20893, 20895, 20897, 20899]) {
    assert.equal(Shared.isRaidItem(id), false, `${id} is kept on leaving`);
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

test("a big Muttadile with no route walks straight to the tree", (t) => {
  const room = raidOf(t).room("MUTTADILES");
  const npc = room.large;
  const tree = room.treeTile;
  npc.moveTo(new core.Location(tree.getX() + 14, tree.getY() + 3, tree.getZ()));
  t.mock.method(core.PathFinder, "calculateEntityRoute", () => {}); // as it leaves a 5x5 from much of the room: no step
  const walked = t.mock.method(Shared, "walkStraight", () => {});
  npc.__coxEating = { since: room.raid.ticks, bites: 3 };
  room.eat(npc);
  const to = walked.mock.calls[0].arguments[1];
  assert.deepEqual([to.getX() - tree.getX(), to.getY() - tree.getY()], [room.tree.getSize(), 2], "beside the tree, on its side");
});

/** The small Muttadile fighting the raider `dx` tiles west of it, its chances by [low, high], and a way to play its turns. */
function muttadileTurn(t, dx, rolls) {
  const { raid, player, room: roomOf } = raidOf(t);
  const room = roomOf("MUTTADILES");
  const npc = room.small;
  player.moveTo(npc.getLocation().transform(-dx, 0));
  t.mock.method(room, "raiders", () => [player]);
  t.mock.method(Shared, "random", (low, high) => rolls[`${low},${high}`] ?? high);
  const method = core.CombatFactory.getMethod(npc);
  const combat = npc.getCombat();
  combat.attack(player);
  npc.__coxAttackedAt = raid.ticks;
  const at = (since) => {
    raid.ticks = npc.__coxAttackedAt + since;
    room.turn(npc);
  };
  return { room, npc, player, method, combat, at };
}

test("three ticks after an attack a Muttadile lets go of the raider for a tick, unless a hit lands on it, then picks one", (t) => {
  const { room, npc, player, combat, at } = muttadileTurn(t, 1, { "0,1": 0 });
  room.wake();
  assert.equal(npc.hasFlag("combat:no-retaliate"), true, "no hit turns it at other times");
  at(2);
  room.hitBy(npc, { getHitpoints: () => 99 });
  assert.equal(combat.getTarget(), player);
  at(3);
  assert.equal(combat.getTarget(), null);
  assert.equal(npc.getMovementQueue().size(), 0, "no spot picked: it stands");
  at(4);
  assert.equal(combat.getTarget(), player);
  assert.equal(npc.hasFlag("movement:walk-through-entities"), false);
  combat.setAttackDelay(1);
  at(7);
  room.hitBy(npc, player);
  assert.equal(combat.getTarget(), player, "a hit on that tick takes it back");
  assert.equal(combat.getAttackDelay(), 2, "and it may strike a tick late");
});

test("a Muttadile picks a raider anew each turn, among those in its reach", (t) => {
  const { room, npc, player } = muttadileTurn(t, 1, {});
  const at = (dx) => ({ getHitpoints: () => 99, getLocation: () => npc.getLocation().transform(-dx, 0) });
  const [near, far] = [at(4), at(30)];
  room.raiders = () => [player, near, far];
  // The core counts one under it as out of range.
  t.mock.method(core.CombatRange, "within", (_npc, raider, reach) => raider !== player && npc.getLocation().getX() - raider.getLocation().getX() <= reach);
  t.mock.method(core.CombatRange, "overlapsEntities", (_npc, raider) => raider === player);
  const lists = [];
  t.mock.method(Shared, "randomOf", (list) => (lists.push(list), list.at(-1)));
  assert.equal(room.pickRaider(npc), near);
  room.raiders = () => [far];
  assert.equal(room.pickRaider(npc), far, "nobody in reach: anybody");
  assert.deepEqual(lists, [[player, near], [far]]);
});

test("a Muttadile keeps to the spot it picked from turn to turn, until it is there", (t) => {
  const rolls = { "1,8": 1, "-10,10": 3, "1,6": 1 };
  const { npc, at } = muttadileTurn(t, 1, rolls);
  const spot = npc.getSpawnPosition().transform(3, 3);

  at(3);
  assert.ok(npc.__coxSpot.equals(spot));
  rolls["1,8"] = 8;
  at(4);
  at(7);
  assert.ok(npc.__coxSpot.equals(spot), "a turn on it still heads there");
  assert.ok(npc.getMovementQueue().size() > 0);
  at(8);
  npc.moveTo(spot);
  at(11);
  assert.equal(npc.__coxSpot, null);
  assert.equal(npc.getMovementQueue().size(), 0);
});

test("out of reach a Muttadile's walk in has two ticks, the first a tick after it chose, and it chooses again on the eighth", (t) => {
  const rolls = { "1,8": 8, "1,4": 1 };
  const { npc, method, combat, at } = muttadileTurn(t, 7, rolls);
  at(3);
  at(4);
  assert.equal(npc.__coxMelee, true);
  assert.equal(method.attackDistance(npc), 10, "it stands on the tick it chooses");
  assert.ok(combat.getAttackDelay() >= 1, "and doesn't spit");
  at(5);
  assert.ok(method.attackDistance(npc) <= 1);
  at(6);
  assert.ok(method.attackDistance(npc) <= 1);
  at(7);
  assert.equal(combat.getTarget(), null);
  assert.ok(npc.__coxSpot, "what is left of the walk in");
  rolls["1,4"] = 2;
  at(8);
  assert.equal(npc.__coxMelee, false);
  assert.equal(method.attackDistance(npc), 10);
});

test("beside the raider a Muttadile bites, or one turn in six spits", (t) => {
  const rolls = { "1,8": 8, "1,6": 2 };
  const { npc, player, method, at } = muttadileTurn(t, 1, rolls);
  const styles = [];
  t.mock.method(Shared, "strike", (_npc, _target, style) => styles.push(style));
  t.mock.method(core.Projectile.prototype, "sendProjectile", () => {});
  at(3);
  at(4);
  method.start(npc, player);
  rolls["1,6"] = 1;
  at(3);
  at(4);
  method.start(npc, player);
  assert.deepEqual(styles, ["melee", "ranged"]);
});

test("the small Muttadile wanders until the room wakes", (t) => {
  const room = raidOf(t).room("MUTTADILES");
  const coordinator = room.small.getMovementCoordinator();
  assert.equal(coordinator.getRadius(), 10);
  assert.equal(room.large.getMovementCoordinator().getRadius(), 0);
  room.wake();
  assert.equal(room.woken, true);
  assert.equal(coordinator.getRadius(), 0);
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

/** Runs what `run` puts off, `ticks` later, there and then. */
function putOff(t, run) {
  const later = [];
  const mock = t.mock.method(Shared, "later", (_key, ticks, action) => later.push({ ticks, action }));
  run();
  mock.mock.restore();
  return later;
}

test("the creature keeper's body answers with the journal's item box, the tick after", (t) => {
  const { searchKeeper } = require("../plugins/minigames/cox/Thieving.ChambersOfXeric");
  const { player } = raidOf(t);
  const box = t.mock.method(core.ItemStatementDialogue, "send", () => {});
  const [search] = putOff(t, () => searchKeeper({ player }));
  assert.equal(search.ticks, 1);
  assert.equal(player.getInventory().getAmount(20886), 0);
  search.action();
  assert.equal(player.getInventory().getAmount(20886), 1);
  searchKeeper({ player });
  assert.deepEqual(box.mock.calls.map((call) => call.arguments.slice(1, 3)), [
    [20886, "You find another copy of his journal."],
    [20886, "You already have his journal."],
  ]);
});

test("each boss leaves its book as an object where it went, not as an item", (t) => {
  const { BOOKS, notOnTheFloor } = require("../plugins/minigames/cox/Books.ChambersOfXeric");
  const { player, room: roomOf } = raidOf(t);
  const placed = t.mock.method(core.ObjectManager, "register", () => {});
  const booksAt = () => placed.mock.calls.map(({ arguments: [object] }) => object)
    .filter((object) => Object.values(BOOKS).some((book) => book.object === object.getId()))
    .map((object) => [object.getId(), object.getLocation().getX(), object.getLocation().getY()]);
  const at = (npc, offset) => [npc.getLocation().getX() + offset, npc.getLocation().getY() + offset];
  for (const [key, npcOf, offset] of [
    ["TEKTON", (room) => room.tekton, 1],
    ["VASA_NISTIRIO", (room) => room.vasa, 2],
    ["MUTTADILES", (room) => room.large, 2],
  ]) {
    placed.mock.resetCalls();
    const room = roomOf(key);
    const npc = npcOf(room);
    room.onNpcDeath(npc, player);
    const book = BOOKS[key];
    assert.deepEqual(booksAt(), [[book.object, ...at(npc, offset)]], key);
  }

  placed.mock.resetCalls();
  const vanguards = roomOf("VANGUARD");
  const crystal = vanguards.exitCrystal.getLocation().clone();
  t.mock.method(vanguards, "living", () => []);
  const later = putOff(t, () => vanguards.onNpcDeath(vanguards.vanguards[0], player));
  assert.deepEqual(booksAt(), [], "not before the crystal has gone");
  for (const { ticks, action } of later) if (ticks === 4) action();
  assert.deepEqual(booksAt(), [[BOOKS.VANGUARDS.object, crystal.getX() + 1, crystal.getY() + 1]]);

  const drops = [{ itemId: BOOKS.TEKTON.item }, { itemId: 526 }];
  notOnTheFloor({ npc: roomOf("TEKTON").tekton, drops });
  assert.deepEqual(drops, [{ itemId: 526 }]);
});

test("the ranged and magic Vanguards keep and attack a raider 10 tiles off", (t) => {
  const { FORM } = require("../plugins/minigames/cox/Vanguards.ChambersOfXeric");
  const { player, room: roomOf } = raidOf(t);
  const room = roomOf("VANGUARD");
  t.mock.method(Shared, "shuffle", () => [FORM.MELEE, FORM.RANGED, FORM.MAGIC]);
  t.mock.method(Shared, "later", () => {});
  room.rise();
  room.standUp();
  for (const npc of room.vanguards.slice(1)) {
    const off = (tiles) => npc.getLocation().transform(npc.getSize() - 1 + tiles, 0);
    assert.equal(core.CombatFactory.getMethod(npc).attackDistance(npc), 10);
    t.mock.method(npc.getCombat(), "getTarget", () => player);
    const dropped = t.mock.method(npc.getCombat(), "reset", () => {});
    player.moveTo(off(10));
    room.watch(npc);
    assert.equal(dropped.mock.callCount(), 0, "kept at 10");
    player.moveTo(off(11));
    room.watch(npc);
    assert.equal(dropped.mock.callCount(), 1, "let go at 11");
  }
});

test("a boss's book is taken with its box, and stays for the others", (t) => {
  const { BOOKS, takeBook } = require("../plugins/minigames/cox/Books.ChambersOfXeric");
  const { player } = raidOf(t);
  const box = t.mock.method(core.ItemStatementDialogue, "send", () => {});
  const removed = t.mock.method(core.ObjectManager, "deregister", () => {});
  const sounds = t.mock.method(Shared, "sound", () => {});
  for (const [book, text] of [[BOOKS.VESPULA, "You take the notes."], [BOOKS.MUTTADILES, "You take the diary."]]) {
    const [take] = putOff(t, () => takeBook({ player, objectId: book.object }));
    assert.equal(take.ticks, 1);
    take.action();
    assert.equal(player.getInventory().getAmount(book.item), 1);
    assert.deepEqual(box.mock.calls.at(-1).arguments.slice(1, 3), [book.item, text]);
    assert.deepEqual(sounds.mock.calls.at(-1).arguments.slice(1), [2582, 10]);
  }
  assert.equal(removed.mock.callCount(), 0);
  takeBook({ player, objectId: BOOKS.VESPULA.object });
  assert.equal(player.getInventory().getAmount(BOOKS.VESPULA.item), 1, "one is enough");
  const definition = core.ObjectDefinition.forId(BOOKS.TEKTON.object);
  assert.equal(definition.getInteractions()[4], "Take");
});

/** Runs what Shared.later was given on its tick, the raid's ticks moved by hand. */
function clock(t, raid) {
  const waiting = [];
  t.mock.method(Shared, "later", (_key, ticks, run) => waiting.push({ at: raid.ticks + ticks, run }));
  const due = () => {
    for (const task of waiting.filter(({ at }) => at <= raid.ticks)) {
      waiting.splice(waiting.indexOf(task), 1);
      task.run();
    }
  };
  return { due, step: () => { raid.ticks++; due(); } };
}

test("the melee Vanguard fights nobody over 10 tiles from its first tile, and steps away when hit from there", (t) => {
  const { FORM } = require("../plugins/minigames/cox/Vanguards.ChambersOfXeric");
  const { player, room: roomOf } = raidOf(t);
  const room = roomOf("VANGUARD");
  t.mock.method(Shared, "shuffle", () => [FORM.MELEE, FORM.RANGED, FORM.MAGIC]);
  t.mock.method(Shared, "later", () => {});
  room.rise();
  room.standUp();
  const [melee, ranged] = room.vanguards;
  const first = melee.getLocation().clone();
  const off = (tiles) => first.transform(tiles, 0);
  const method = core.CombatFactory.getMethod(melee);
  room.raid.ticks = melee.__coxAttackFrom;
  assert.equal(method.canAttack(melee, { getLocation: () => off(10) }), true);
  assert.equal(method.canAttack(melee, { getLocation: () => off(11) }), false);
  assert.equal(method.canAttack(ranged, { getLocation: () => off(40) }), true, "the others have no such limit");

  const steps = [];
  t.mock.method(melee.getMovementQueue(), "addSteps", (to) => steps.push([to.getX() - first.getX(), to.getY() - first.getY()]));
  t.mock.method(core.RegionManager, "canMovestart", () => true);
  t.mock.method(room, "raiders", () => []);
  player.moveTo(off(11));
  melee.getCombat().setTarget?.(player);
  t.mock.method(melee.getCombat(), "getTarget", () => player);
  const dropped = t.mock.method(melee.getCombat(), "reset", () => {});
  room.watch(melee);
  assert.equal(dropped.mock.callCount(), 1);
  assert.deepEqual(steps, [[-1, 0]]);
  player.moveTo(off(10));
  room.watch(melee);
  assert.equal(dropped.mock.callCount(), 1, "within it, it keeps its target");
});

test("Vespula's portal shoots a raider seen in reach two ticks running, from the pulse after a swing", (t) => {
  const { player, raid, room: roomOf } = raidOf(t);
  const room = roomOf("VESPULA");
  raid.ticks = 400;
  const time = clock(t, raid);
  room.enter(player);
  const shots = [];
  t.mock.method(core.Projectile.prototype, "sendProjectile", function () { if (this.projectileId === 1366) shots.push(raid.ticks); });
  t.mock.method(room, "raiders", () => [player]);
  let near = false;
  t.mock.method(room, "inPortalShot", () => near);
  const tick = (inReach) => { time.step(); near = inReach; room.tickPortal(); };
  raid.ticks = 401;
  room.portalAttacked();
  for (const inReach of [true, true]) tick(inReach); // 402, 403
  assert.deepEqual(shots, [], "not before the pulse");
  assert.equal(room.tendrils.length, 0);
  tick(true); // 404
  assert.equal(room.tendrils.length, room.record.variant === 2 ? 2 : 1, "the way in closes on it too");
  tick(true);
  tick(true); // 406
  assert.deepEqual(shots, [404, 406]);
  for (let i = 0; i < 12; i++) { // 407 on: in for a tick at a time
    if (i % 4 === 0) room.portalAttacked();
    tick(i % 2 === 1);
  }
  assert.deepEqual(shots, [404, 406]);
});

test("Vespula stays enraged only while the portal's last swing is recent, a landed hit not counting", (t) => {
  const { NPC } = require("../plugins/minigames/cox/Vespula.ChambersOfXeric");
  const { player, raid, room: roomOf } = raidOf(t);
  const room = roomOf("VESPULA");
  t.mock.method(Shared, "later", () => {});
  room.enter(player);
  raid.ticks = 500;
  room.portalAttacked();
  for (const [after, attacked] of [[5, true], [9, false], [13, false]]) {
    raid.ticks = 500 + after;
    room.modifyHit(room.portal, { getTotalDamage: () => 10, getHits: () => [] });
    assert.equal(room.portalUnderAttack(), attacked, `${after} ticks on`);
  }
  raid.ticks = 509;
  t.mock.method(room, "tickStinging", () => {});
  room.vespula.setNpcTransformationId(-1);
  room.tickVespula();
  assert.notEqual(room.vespula.getNpcTransformationId(), NPC.ENRAGED);
});

test("Vespula's poison starts at severity 96: 20, then 19", (t) => {
  const { player, raid, room: roomOf } = raidOf(t);
  const room = roomOf("VESPULA");
  const time = clock(t, raid);
  room.enter(player);
  t.mock.method(Shared, "random", (low) => Math.max(0, low)); // the near tile on the raider, and the poison takes
  t.mock.method(Shared, "strike", () => {});
  t.mock.method(Shared, "projectile", () => 1);
  t.mock.method(room, "raiders", () => [player]);
  const poison = t.mock.method(core.CombatFactory, "poisonEntity", () => true);
  room.attack(room.vespula, player);
  time.step();
  assert.deepEqual(poison.mock.calls.map(({ arguments: [, severity] }) => severity), [96]);
});

test("what follows the portal and the small Muttadile waits for the raid's 4-tick pulse", (t) => {
  for (const [goneAt, wait] of [[600, 0], [601, 3], [602, 2], [603, 1]]) {
    const { player, raid, room: roomOf } = raidOf(t);
    const vespula = roomOf("VESPULA");
    const muttadiles = roomOf("MUTTADILES");
    raid.ticks = 500;
    vespula.enter(player);
    raid.ticks = goneAt;
    const time = clock(t, raid);
    const surfaced = [];
    t.mock.method(muttadiles, "emerge", () => surfaced.push(raid.ticks - goneAt));
    const said = [];
    t.mock.method(Shared, "raidMessage", (_to, text) => { if (text.includes("link to the Abyss")) said.push(raid.ticks - goneAt); });
    vespula.onNpcDeath(vespula.portal, player);
    muttadiles.onNpcDeath(muttadiles.small, null);
    time.due();
    let gone = null;
    for (let i = 1; i <= 4; i++) {
      time.step();
      if (gone === null && !vespula.vespula.isRegistered()) gone = i;
    }
    assert.deepEqual([said, surfaced, gone], [[wait], [wait], 2]);
    Shared.later.mock.restore();
    Shared.raidMessage.mock.restore();
  }
});

test("on his corner Tekton's raider doesn't turn him", (t) => {
  const { room: roomOf } = raidOf(t);
  const room = roomOf("TEKTON");
  const at = room.tekton.getLocation();
  const corner = at.transform(4, 4);
  for (const facing of ["north", "east", "south", "west"]) assert.equal(room.facingTowards(corner, at, facing), facing);
  assert.equal(room.facingTowards(corner, at), "north", "with no way faced before");
  assert.equal(room.facingTowards(at.transform(4, 3), at, "south"), "east");
});

test("Vasa wakes on his pulse, lights his first crystal 15 ticks after 7409 and another 19 after a broken one", (t) => {
  const { ANIM } = require("../plugins/minigames/cox/Vasa.ChambersOfXeric");
  const { player, raid, room: roomOf } = raidOf(t);
  const room = roomOf("VASA_NISTIRIO");
  const time = clock(t, raid);
  const played = {};
  t.mock.method(Shared, "animate", (_npc, id) => { played[id] ??= raid.ticks; });
  for (const quiet of ["teleport", "explode", "boulders"]) t.mock.method(room, quiet, () => {});
  const lit = [];
  const light = room.lightCrystal.bind(room);
  t.mock.method(room, "lightCrystal", (index) => { lit.push(raid.ticks); return light(index); });
  t.mock.method(room, "raiders", () => [player]);
  player.moveTo(room.centre().transform(6, 0));
  const tick = () => { time.step(); room.tick(); };
  for (let i = 0; i < 40 && lit.length === 0; i++) tick();
  assert.equal(lit[0] - played[ANIM.SWIRL], 15);
  assert.equal((played[ANIM.SWIRL] - played[ANIM.RISE]), 5);

  tick(); // off the beat
  room.vasa.moveTo(room.home.clone());
  room.state = "siphoning";
  room.crystals[room.current].__coxFelled = true;
  room.fell(room.crystals[room.current]);
  tick();
  const broken = raid.ticks;
  assert.equal(played[ANIM.SIPHONED], broken);
  assert.equal(room.ticksToPulse(), 3);
  for (let i = 0; i < 25 && lit.length === 1; i++) tick();
  assert.equal(lit[1] - broken, 19);

  tick();
  tick(); // 2 past the pulse
  const crystal = room.crystals[room.current];
  room.onNpcDeath(room.vasa, null);
  time.step();
  assert.equal(crystal.isRegistered(), true);
  time.step();
  assert.equal(crystal.isRegistered(), false, "his crystal goes on the next pulse");
});

/** A raid whose `key` room is this version, entered this way (which turns it). */
function raidWithRoom(t, key, variant, entry) {
  const Layout = require("../plugins/minigames/cox/Layout.ChambersOfXeric");
  const layout = Layout.fullLayout(false);
  Object.assign(layout.floors.flat().find((chunk) => chunk.room === key), { variant, entry });
  const picked = t.mock.method(Layout, "forPool", () => layout);
  const made = raidOf(t);
  picked.mock.restore();
  const room = made.room(key);
  assert.equal(room.record.variant, variant);
  return { ...made, room };
}
const ENTRIES = ["NORTH", "WEST", "SOUTH", "EAST"];

test("the west Muttadiles' room holds the large one and the meat tree where a solo run has them", (t) => {
  const { room } = raidWithRoom(t, "MUTTADILES", 0, "NORTH");
  assert.ok(room.large.getLocation().equals(room.tile(3282, 5330, 5)));
  assert.ok(room.tree.getLocation().equals(room.tile(3268, 5320, 2)));
  assert.ok(room.treeBase.getLocation().equals(room.tree.getLocation()));
});

test("the east Tightrope's barrier stands where two captures have it", (t) => {
  const { room } = raidWithRoom(t, "DEATHLY_ROOM", 2, "NORTH");
  assert.ok(room.barrier.getLocation().equals(room.tile(3355, 5359, 1, 2)));
});

test("Vespula stings from the map's west or east, whichever way her room is turned", (t) => {
  const turns = new Set();
  for (const entry of ENTRIES) {
    const { player, room } = raidWithRoom(t, "VESPULA", 1, entry);
    room.enter(player);
    turns.add(room.record.rotation);
    const home = room.vespula.getLocation();
    const posts = room.grubs.map((grub) => {
      const [dx, dy] = [grub.__coxPost.getX() - home.getX(), grub.__coxPost.getY() - home.getY()];
      assert.equal(dy, 0);
      assert.equal(Math.abs(dx), 3);
      // The middles of a grub (3 tiles) and of her (5).
      assert.equal(Math.sign(dx), Math.sign(grub.getLocation().getX() + 1 - (home.getX() + 2)), "on the grub's side");
      return dx;
    });
    assert.equal(new Set(posts).size, 2, "some on either side");
  }
  assert.ok(turns.size > 1);
});

test("a shaman's summons rumble once, from the first spawn", (t) => {
  const { player, raid, room: roomOf } = raidOf(t);
  const room = roomOf("LIZARDMEN_SHAMAN");
  player.moveTo(room.living()[0].getLocation().transform(-2, 0));
  t.mock.method(room, "raiders", () => [player]);
  const later = [];
  t.mock.method(Shared, "later", (_key, _ticks, run) => later.push(run));
  const sounds = [];
  t.mock.method(Shared, "areaSound", (_to, id, tile) => { if (id === 3033) sounds.push(tile); });
  const spawned = [];
  const spawnNpc = room.spawnNpc.bind(room);
  t.mock.method(room, "spawnNpc", (...args) => { spawned.push(args[1]); return spawnNpc(...args); });
  raid.ticks = 50;
  room.spawns(player);
  later.splice(0).forEach((run) => run());
  assert.equal(spawned.length, 3);
  assert.equal(sounds.length, 1);
  assert.ok(sounds[0].equals(spawned[0]));
});

test("the Olm's acid drips on the tile a runner passes over too", (t) => {
  const { player, raid } = raidOf(t);
  const olm = raid.olmRoom;
  const pools = [];
  t.mock.method(olm, "addPool", (tile) => pools.push(`${tile.getX() - olm.x(0)},${tile.getY() - olm.y(0)}`));
  const go = (x, y) => { player.moveTo(olm.t(x, y)); raid.ticks++; pools.length = 0; olm.tickPools(); return [...pools]; };
  player.moveTo(olm.t(3233, 5740));
  Object.assign(raid.stateOf(player), { acidUntil: raid.ticks + 21, acidAt: player.getLocation().clone() });
  assert.deepEqual(go(3233, 5740), ["3233,5740"]);
  assert.deepEqual(go(3233, 5742), ["3233,5741", "3233,5742"], "a run");
  assert.deepEqual(go(3234, 5743), ["3234,5743"], "a walk");
  assert.deepEqual(go(3232, 5741), ["3233,5742", "3232,5741"], "slantwise");
  const queue = player.getMovementQueue();
  const bend = olm.t(3232, 5742);
  player.moveTo(olm.t(3233, 5743));
  Object.assign(queue, { followX: bend.getX(), followY: bend.getY() });
  t.mock.method(player, "getMovementQueue", () => queue);
  raid.ticks++;
  pools.length = 0;
  olm.tickPools();
  assert.deepEqual(pools, ["3232,5742", "3233,5743"], "round a bend: the tile it went by");
  assert.deepEqual(go(3233, 5731), ["3233,5731"], "nothing along a teleport");
  raid.stateOf(player).acidUntil = raid.ticks;
  assert.deepEqual(go(3233, 5733), [], "the drip over");
});

test("the Olm's head falls, and its final stand begins, on a beat kept from its first rise", (t) => {
  const { raid } = raidOf(t);
  const olm = raid.olmRoom;
  olm.roseAt = 1000;
  // Ticks from the first rise to a claw's fall, and from that to the head's: recorded in four raids.
  for (const [fell, wait] of [[337, 4], [715, 4], [1145, 4], [307, 4], [1002, 3], [270, 3], [615, 4], [1017, 4], [578, 3]]) {
    raid.ticks = 1000 + fell;
    assert.equal(olm.onBeat(3), wait, `${fell}`);
  }
  const later = [];
  t.mock.method(Shared, "later", (_key, ticks) => later.push(ticks));
  raid.ticks = 1270;
  olm.switchSides();
  assert.deepEqual(later, [3, 5, 9, 37]);
  later.length = 0;
  olm.transitioning = false;
  raid.ticks = 1271;
  olm.switchSides();
  assert.deepEqual(later, [4, 6, 10, 38]);
});

/** Points the raider gets from `run`, with what it puts off done at once. */
function pointsFrom(t, raid, player, run) {
  const later = t.mock.method(Shared, "later", (_who, _ticks, job) => job());
  const before = raid.pointsOf(player);
  run();
  later.mock.restore();
  return raid.pointsOf(player) - before;
}

test("damage pays in full up to half a monster's limit, then less and less to nothing, the party sharing it", (t) => {
  const { damagePoints } = require("../plugins/minigames/cox/Raid.ChambersOfXeric");
  const { raid, player, room } = raidOf(t);
  const { tekton } = room("TEKTON");
  raid.scaling = { ...raid.scaling, maxCombat: 125, size: 1, challenge: false };
  // The first live run's hits on Tekton (297 hitpoints: a limit of 1,485), and what each paid.
  const hit = (dmg, target = tekton, who = player) => pointsFrom(t, raid, who, () => damagePoints({ player: who, target, hit: { getTotalDamage: () => dmg } }));
  const hits = [12, 10, 10, 46, 32, 46, 16, 36, 10, 21, 10, 43, 31, 28];
  assert.deepEqual(hits.map((dmg) => hit(dmg)), [60, 50, 50, 230, 160, 230, 76, 152, 32, 63, 26, 103, 53, 38]);
  for (let i = 0; i < 200; i++) hit(40);
  assert.ok(tekton.__coxPoints.given <= 1485);
  const { player: other } = h.actor(t, { at: [1234, 3566, 0], done: [] });
  other.setAttribute(Raid.ATTR_RAID, raid);
  raid.players.add(other);
  raid.original.add(other.getUsername());
  assert.ok(hit(10, tekton, other) <= 1, "another raider finds the same limit used up");
  assert.equal(hit(10, room("VESPULA").spawnNpc(7533, player.getLocation().clone())), 80, "the abyssal portal: 8 a damage");
  assert.equal(hit(10, room("LARGE_SCAVENGER_BEAST")?.beasts[0] ?? room("SMALL_SCAVENGER_RUNT").beasts[0]), 0, "a scavenger pays by the kill");
});

test("each of Vasa's crystals has a limit 3% under the last one's", (t) => {
  const { raid, room } = raidOf(t);
  raid.scaling = { ...raid.scaling, maxCombat: 125, size: 1, challenge: false };
  const vasa = room("VASA_NISTIRIO");
  const limits = [0, 1, 2, 3].map((index) => {
    vasa.lightCrystal(index);
    return raid.pointsLimit(vasa.crystals[index]);
  });
  assert.deepEqual(limits, [595, 575, 555, 535]);
});

test("scavengers, sips, bats, the bats' chest and planks pay as recorded", (t) => {
  const Supplies = require("../plugins/minigames/cox/Supplies.ChambersOfXeric");
  const { raid, player, room } = raidOf(t);
  const scavengers = raid.rooms.find((entry) => entry.beasts);
  const kill = () => pointsFrom(t, raid, player, () => scavengers.payKill(player));
  assert.deepEqual(Array.from({ length: 21 }, kill), [...Array(11).fill(3), 2, 2, 2, 1, 1, 1, 1, 1, 1, 0]);

  let now = 0;
  t.mock.method(Shared, "cycle", () => now);
  const sip = (itemId) => pointsFrom(t, raid, player, () => Supplies.drank({ player, itemId, meta: { [Supplies.META_MAKER]: player.getUsername() } }));
  const [OVERLOAD, AID] = [20996, 20984];
  assert.equal(sip(OVERLOAD), 400);
  now = 345;
  assert.equal(sip(OVERLOAD), 0, "the last is still working");
  raid.respawn = player.getLocation().clone();
  raid.onDeath(player);
  assert.equal(sip(OVERLOAD), 400, "a death ended it");
  assert.deepEqual(Array.from({ length: 9 }, () => sip(AID)), [112, 112, 112, 106, 83, 61, 38, 16, 0]);

  const bat = () => pointsFrom(t, raid, player, () => Supplies.ate({ player, itemId: 20883, heal: 20, meta: { [Supplies.META_MAKER]: player.getUsername() } }));
  assert.equal(bat(), 60);

  const thieving = room("CREATURE_KEEPER");
  thieving.batChest = "here";
  assert.equal(pointsFrom(t, raid, player, () => thieving.openChest(player, thieving.templateObjects(29742)[0], "here")), 250);

  player.getInventory().resetItems();
  player.getInventory().adds(21036, 4).adds(2347, 1);
  player.getSkillManager().setMaxLevels(core.Skill.CONSTRUCTION, 99, false).setCurrentLevel(core.Skill.CONSTRUCTION, 99, false);
  assert.equal(pointsFrom(t, raid, player, () => require("../plugins/minigames/cox/Storage.ChambersOfXeric").build(player, raid, 2)), 240);
});
