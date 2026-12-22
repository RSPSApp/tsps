// Run after `yarn build`: node --test tests/abyssal-sire-follow.test.cjs
//
// The Abyssal Sire in phase 2 walks after its player, as recorded on live OSRS (docs/abyssal-sire.md,
// "Following the player"; rsprox 2126, 2129 and 2188, and private recordings 1000302 and 1000627). The
// player tiles below are those recordings', tick by tick, and so are the Sire's.
//
// The real plugin, chamber, map, NPC and movement, ticked in World's order: the fight's task, the
// NPC's turn, then the player's step.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Combat } = require("../dist/game/content/combat/Combat");
const Common = require("../plugins/bosses/abyssalsire/Common.AbyssalSire");
const { Fight, PHASE } = require("../plugins/bosses/abyssalsire/Fight.AbyssalSire");
const Lairs = require("../plugins/bosses/abyssalsire/Lair.AbyssalSire");

let core;
let next = 9200;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const lair of Lairs.lairs) core.RegionManager.loadMapFiles(lair.sireTile.getX(), lair.sireTile.getY() - 15);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const channel = () => ({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });

/** Phase 2 in a real chamber: the Sire at `sireAt`, the player at `playerAt`, its next attack in `attackIn` ticks. */
function phase2(t, { lair: name = "south-west", sireAt, playerAt, attackIn = 100 }) {
  let cycle = 7000 + next * 100;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const lair = Lairs.lairs.find((entry) => entry.name === name);
  lair.reset();
  const player = new Player(new PlayerSession(channel()));
  player.setIndex(next++);
  player.setUsername("sire" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(new core.Location(...playerAt, 0));
  player.needsPlacement = false;
  player.setHitpoints(99);
  const fight = new Fight(lair, player);
  lair.fight = fight;
  t.after(() => lair.reset());
  const { sire } = lair;
  sire.teleportInView(new core.Location(...sireAt, 0));
  fight.phase = PHASE.TO_PHASE_2;
  fight.startPhase2();
  fight.attackAt = attackIn;
  const attacks = [];
  fight.phase2Attack = () => attacks.push(fight.tick);
  /** One tick, the player on `to` by its end; returns the Sire's tile. */
  const tick = (to = null) => {
    cycle++;
    sire.setNeedsPlacement(false);
    fight.process();
    sire.process();
    if (to) player.setLocation(new core.Location(...to, 0));
    return [sire.getLocation().getX(), sire.getLocation().getY()];
  };
  return { lair, fight, sire, player, attacks, tick };
}

test("a player more than 3 tiles from its body is followed a tile a tick, from the tick after (2126 t485-517)", (t) => {
  const f = phase2(t, { sireAt: [2967, 4781], playerAt: [2969, 4778] });
  assert.deepEqual(f.tick(), [2967, 4781], "3 tiles away it stands");
  assert.deepEqual(f.tick([2969, 4777]), [2967, 4781], "t485: the player's step is seen the tick after");
  assert.deepEqual(f.tick(), [2968, 4780], "t486");
  assert.deepEqual(f.tick(), [2968, 4780]);
  assert.deepEqual(f.tick([2969, 4775]), [2968, 4780], "t489");
  assert.deepEqual([f.tick(), f.tick(), f.tick()], [[2969, 4779], [2969, 4778], [2969, 4778]], "t490-492");
  f.tick([2969, 4773]);
  assert.deepEqual([f.tick(), f.tick(), f.tick()], [[2969, 4777], [2969, 4776], [2969, 4776]], "t496-498");
  assert.equal(f.sire.getInteractingMobile(), f.player);
});

test("the same in the north-west chamber, over a tentacle's tiles (1000627 t1970-1973)", (t) => {
  const f = phase2(t, { lair: "north-west", sireAt: [2977, 4845], playerAt: [2979, 4842] });
  f.tick([2979, 4840]);
  assert.deepEqual([f.tick([2979, 4838]), f.tick([2979, 4840]), f.tick([2979, 4842])], [[2978, 4844], [2979, 4843], [2979, 4843]]);
});

test("it attacks on the tick its step brings it within 3 tiles, not from further (2126 t479-486, 2188 t2611)", (t) => {
  const near = phase2(t, { sireAt: [2967, 4781], playerAt: [2969, 4777], attackIn: 1 });
  near.tick();
  assert.deepEqual(near.attacks, [1], "4 tiles away: a step, and the attack with it");
  const far = phase2(t, { sireAt: [2967, 4781], playerAt: [2969, 4775], attackIn: 1 });
  far.tick();
  assert.deepEqual(far.attacks, [], "6 tiles away it only walks");
  far.tick();
  far.tick();
  assert.deepEqual(far.attacks, [3], "and attacks once it is 3 away");
});

test("over the player it steps off, without attacking (2188 t5928-5930)", (t) => {
  const picks = [[-1, 0], [0, 1]];
  t.mock.method(Combat, "pickStepOffDirection", () => picks.shift());
  const f = phase2(t, { sireAt: [2967, 4781], playerAt: [2969, 4781], attackIn: 1 });
  assert.deepEqual([f.tick(), f.tick(), f.tick()], [[2966, 4781], [2966, 4782], [2966, 4782]]);
  assert.deepEqual(f.attacks, [3], "the attack waits until it is off them");
});

test("a player attacking it from under it holds it there (red X; 25 of 25 such ticks)", (t) => {
  t.mock.method(Combat, "pickStepOffDirection", () => [-1, 0]);
  const f = phase2(t, { sireAt: [2967, 4781], playerAt: [2969, 4781] });
  f.player.setLastInteractedNpc(f.sire);
  t.mock.method(f.player.getCombat(), "getTarget", () => f.sire);
  assert.deepEqual(f.tick(), [2967, 4781]);
});

test("a player 24 tiles from its alcove is let go until they are back (2126 t537-542)", (t) => {
  const f = phase2(t, { sireAt: [2969, 4772], playerAt: [2971, 4771], attackIn: 1 });
  f.tick([2971, 4767]);
  f.attacks.length = 0;
  f.fight.attackAt = 0;
  assert.deepEqual([f.tick(), f.tick(), f.tick([2969, 4782])], [[2969, 4772], [2969, 4772], [2969, 4772]]);
  assert.equal(f.sire.getInteractingMobile(), null, "t539: it faces nobody");
  assert.deepEqual(f.attacks, []);
  assert.deepEqual([f.tick(), f.tick()], [[2969, 4773], [2969, 4774]], "t542-543: after them again");
  assert.equal(f.sire.getInteractingMobile(), f.player);
});

test("23 tiles from its alcove it still comes (2129 t1131-1133)", (t) => {
  const f = phase2(t, { sireAt: [2970, 4777], playerAt: [2968, 4768] });
  assert.deepEqual([f.tick(), f.tick(), f.tick()], [[2969, 4776], [2968, 4775], [2968, 4774]]);
});

test("a wall across its way stops it, the alcove's blocked floor doesn't (2129 t1126-1130)", (t) => {
  const f = phase2(t, { sireAt: [2969, 4779], playerAt: [2970, 4772] });
  assert.deepEqual(f.tick([2970, 4770]), [2970, 4778]);
  assert.deepEqual([f.tick(), f.tick(), f.tick()], [[2970, 4777], [2970, 4777], [2970, 4777]]);
});

test("a pull holds it where it stands, and phase 3 ends the walking", (t) => {
  const f = phase2(t, { sireAt: [2968, 4780], playerAt: [2969, 4777] });
  f.fight.pull();
  assert.deepEqual([f.tick([2969, 4774]), f.tick(), f.tick()], [[2968, 4780], [2968, 4780], [2968, 4780]]);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2970, 4779], "2188 t5940: beside where it stands now");
  f.fight.toPhase3();
  assert.equal(f.sire.getMovementQueue().isMovementBlocked(), true);
  assert.equal(Common.data.phase2.attackRange, 3);
});
