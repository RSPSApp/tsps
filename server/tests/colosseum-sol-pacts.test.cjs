// Run after `yarn build`: node --test tests/colosseum-sol-pacts.test.cjs
// Sol Heredit's attacks are his hits on the player, through the real hit queue and CombatFactory, so
// Demonic Pacts' Thorns and shield reflect answer them as live does (rsprox.net 1150, 1156, 1239, 1247,
// 4119, 4143: Thorns' hitsplat 43 on him the tick after, reflects with hitsplat 18 and
// leagues_6_fire_shield after his melee, shield, triple and grapple). Real plugins, a real league
// character and a real Sol NPC.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");

const SOL = 12821;
let core;
let Sol;
let Pacts;
let next = 2900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  Sol = require("../plugins/minigames/colosseum/SolHeredit.Colosseum");
  Pacts = require("../plugins/modes/leaguepacts/Common.LeaguePacts");
});
after(() => PM.emitServerShutdown({}));

/** A Demonic Pacts character holding these pacts (talent varbit -> count), a rune kiteshield on. */
function pactsCharacter(t, pacts) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`solpacts${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(1825, 3103, 0));
  player.needsPlacement = false;
  new ClientConnection(channel).player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.moveTo(new core.Location(1825, 3103, 0));
  player.needsPlacement = false;
  const skills = player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS]) {
    skills.setMaxLevels(skill, 99, false);
    skills.setCurrentLevels(skill, 99, false);
  }
  player.setHitpoints(99);
  const owned = [];
  for (const [effect, count] of Object.entries(pacts)) {
    const indices = Pacts.nodes.filter((node) => node.varbit === effect).map((node) => node.index);
    assert.ok(indices.length >= count, effect);
    owned.push(...indices.slice(0, count));
  }
  Pacts.save(player, owned);
  player.getEquipment().setItem(core.Equipment.SHIELD_SLOT, new core.Item(core.ItemIdentifiers.RUNE_KITESHIELD, 1));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return player;
}

/** Sol beside the player, in a fight of the run's shape his hits read. */
function solFight(player) {
  const npc = new NPC(SOL, new core.Location(1823, 3105, 0));
  npc.setRegistered(true);
  npc.setScriptedMovement(true);
  npc.setMaxHitpoints(1500);
  npc.setHitpoints(1500);
  const run = {
    player, stage: "wave", dying: false, waveDamage: 0, doomStacks: 0,
    modifiers: { tierOf: () => 0, has: () => false },
    hurt() { throw new Error("not run.hurt"); },
  };
  run.solFight = { npc, achievements: { perfectFootwork: true } };
  npc.__colosseumRun = run;
  return { run, npc };
}

/** One tick of hits: the player's queue, then Sol's. */
function land(...mobiles) {
  const cycle = core.World.getProcessCycle();
  for (const mobile of mobiles) mobile.getCombat().getHitQueue().process(cycle);
}

test("Thorns answers Sol's attack: his hit lands on the player, and Thorns hits him back", (t) => {
  const player = pactsCharacter(t, { talent_thorns_damage: 1 });
  const { run, npc } = solFight(player);
  const hit = Sol._test.hurtBySolAttack(run, 20);
  assert.equal(hit.getAttacker(), npc, "his own hit");
  land(player);
  assert.equal(player.getHitpoints(), 79, "the spear's 20 lands, no protection prayer involved");
  land(npc);
  assert.ok(npc.getHitpoints() < 1500, `Thorns hit him back: ${npc.getHitpoints()}`);
  assert.equal(run.solFight.achievements.perfectFootwork, false);
  assert.equal(run.waveDamage, 20, "the run counts it as an enemy's blow (Glory, Doom, Blasphemy)");
});

test("shield reflect answers Sol's attack: the player takes 0 and he takes the hit", (t) => {
  const player = pactsCharacter(t, { talent_shield_reflect: 1 });
  const { run, npc } = solFight(player);
  const random = Math.random;
  Math.random = () => 0;
  try {
    Sol._test.hurtBySolAttack(run, 30);
    land(player);
  } finally {
    Math.random = random;
  }
  assert.equal(player.getHitpoints(), 99, "reflected whole");
  land(npc);
  assert.equal(npc.getHitpoints(), 1470, "the 30 is his");
});

test("a triple blow read after the player's turn lands that tick, and Thorns still answers it", (t) => {
  const player = pactsCharacter(t, { talent_thorns_damage: 1 });
  const { run, npc } = solFight(player);
  // The triple reads the prayer after this tick's input, once the player's queue has run: the blow is
  // resolved there and then, its splat on this tick, not left in the queue for the next one.
  land(player);
  assert.equal(player.getCombat().getHitQueue().hasProcessed(core.World.getProcessCycle()), true);
  assert.equal(Sol._test.hurtBySolAttack(run, 25), null, "resolved at once, nothing left queued");
  assert.equal(player.getHitpoints(), 74, "the 25 lands on this tick");
  land(npc);
  assert.ok(npc.getHitpoints() < 1500, `Thorns hit him back: ${npc.getHitpoints()}`);
  assert.equal(run.waveDamage, 25, "the run counts it as an enemy's blow");
});

// ---------------------------------------------------------------- how he swings and moves (replayed from captures)

/** A plain player (no pacts) at a tile, for the combat-cycle tests below. */
function playerAt(t, x, y) {
  const player = pactsCharacter(t, {});
  player.setLocation(new core.Location(x, y, 0));
  player.needsPlacement = false;
  return player;
}

/** One engine cycle for Sol, in World.process's order (tasks, NPCs, players), and what he did in it. */
function cycleOf(npc, player) {
  const anims = [];
  const performAnimation = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => { anims.push(animation.getId?.() ?? animation.id); return performAnimation(animation); };
  const before = npc.getLocation().clone();
  core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
  core.TaskManager.process();
  npc.process();
  npc.needsPlacement = false;
  player.needsPlacement = false;
  npc.performAnimation = performAnimation;
  return { anims, moved: !npc.getLocation().equals(before) };
}

/** Takes a test's Sol out of the arena: unregistering him alone leaves his footprint in the way of the next one's steps. */
function retire(npc) {
  npc.getCombat().reset();
  npc.setRegistered(false);
  npc.setLocation(new core.Location(1780, 3105, 0));
}

function fightingSol(player, at, t) {
  const { run, npc } = solFight(player);
  // leave no Sol standing on the tile for the next test: a registered NPC blocks the steps of the one after it
  t.after(() => retire(npc));
  npc.setLocation(new core.Location(at.x, at.y, 0));
  npc.setScriptedMovement(false);
  npc.setFlag("combat:smart-pathing");      // as SolHeredit.land sets it: the route finder, not the naive chase
  npc.needsPlacement = false;
  run.solFight.phase = 0;
  run.solFight.forced = "spear";
  run.stage = "wave";
  npc.getCombat().attack(player);
  return { run, npc };
}

test("Sol swings from under the player once his attack is ready, and steps off while it is not", (t) => {
  // rsprox: 65 of his 1,169 swings go out with the player's tile inside his footprint, and between swings he steps off.
  const player = playerAt(t, 1825, 3106);
  const { npc } = fightingSol(player, { x: 1823, y: 3105 }, t);
  npc.getCombat().setAttackDelay(0);
  const swung = cycleOf(npc, player);
  assert.ok(swung.anims.includes(10883), `the spear goes out from under the player, played ${swung.anims}`);
  assert.equal(swung.moved, false, "and he does not step on the tick he swings");
  npc.getTimers().cancel(core.TimerKey.FREEZE);
  npc.getCombat().setAttackDelay(5);
  const waiting = cycleOf(npc, player);
  assert.deepEqual(waiting.anims, [], "no swing before the attack is ready");
  assert.equal(waiting.moved, true, "he steps off the player like any NPC while it is not");
});

test("Sol swings from a corner of his footprint, and does not swing the tick he steps", (t) => {
  // rsprox: 31 of his 1,169 swings go out with the player diagonally off a corner, where the engine asks an open edge;
  // 5 of them share a tick with a step of his, where the chase's step-and-swing would have made 30.
  const corner = playerAt(t, 1822, 3104);          // diagonally off the south-west corner of (1823,3105)
  const { npc } = fightingSol(corner, { x: 1823, y: 3105 }, t);
  npc.getCombat().setAttackDelay(0);
  const swung = cycleOf(npc, corner);
  assert.ok(swung.anims.includes(10883), `the spear goes out from the corner, played ${swung.anims}`);
  assert.equal(swung.moved, false, "without a step");
  retire(npc);                                     // his tile is the next part's

  // On tiles no other test here has stood on: the tiles an earlier Sol left carry his occupancy for a while and refuse the step.
  const away = playerAt(t, 1823, 3108);            // four tiles below his footprint: he must step in first
  const second = fightingSol(away, { x: 1823, y: 3112 }, t);
  second.npc.getCombat().setAttackDelay(0);
  const stepping = cycleOf(second.npc, away);
  assert.equal(stepping.moved, true, "he steps in");
  assert.deepEqual(stepping.anims, [], "and swings on a later tick, not the one he stepped on");
});

test("a due phase change comes whatever the distance, and a spear holds him longer than a shield", (t) => {
  // rsprox: 15 of 212 phase lines were said with the player two or three tiles off, where none of his 1,169 swings was.
  const far = playerAt(t, 1823, 3101);
  const { run, npc } = fightingSol(far, { x: 1823, y: 3105 }, t);
  const method = new (Sol._test.method())();
  assert.equal(method.canAttackInPlace(npc, far), false, "out of reach with no phase due, he walks in");
  npc.setHitpoints(1350);
  assert.equal(method.canAttackInPlace(npc, far), true, "with the 1350 mark crossed, the change is due where he stands");
  assert.equal(method.canAttackAfterStepping(npc), false);
  // a Spear freezes him 6 ticks, a Shield 4: after a Shield he moves from the 4th tick, after a Spear from the 6th
  assert.deepEqual(Sol._test.AOE.frozen, { spear: 6, shield: 4 });
});

test("a triple does not hold him still: from under the player he steps off and swings on the same tick", (t) => {
  // rsprox: 5 of 1,169 swings share a tick with a step of his, all triples: 3 of the 4 triples swung from under the player
  // and both of the 2 swung off a corner moved, where the 90 spears, shields and grapples from those places (the tests
  // above) stand still. From two tiles off a triple waits for his arrival like any attack (30145/30146 in one capture).
  // The corner is not asserted here: the tiles other tests leave occupied can refuse his step. Replayed against the captures
  // it is 2 of 2 triples off a corner that step and swing.
  const { Combat } = require("../dist/game/content/combat/Combat");
  const pick = Combat.pickStepOffDirection;
  t.after(() => { Combat.pickStepOffDirection = pick; });
  const under = playerAt(t, 1825, 3106);
  const { run, npc } = fightingSol(under, { x: 1823, y: 3105 }, t);
  const method = new (Sol._test.method())();
  // his step off is a random direction: take one that is open (other tests' Sols may still stand around him)
  Combat.pickStepOffDirection = () => {
    const queue = npc.getMovementQueue();
    const at = npc.getLocation();
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      queue.ignoreOccupantThisCycle(under);
      const open = queue.canWalkTo(new core.Location(at.getX() + dx, at.getY() + dy, 0));
      queue.ignoreOccupantThisCycle(null);
      if (open) return [dx, dy];
    }
    return [-1, 0];
  };
  run.solFight.forced = "triple";
  assert.equal(method.canMoveWhileAttackingInPlace(npc), true, "a triple keeps him moving");
  assert.equal(method.canAttackInPlace(npc, under), true);
  run.solFight.forced = "shield";
  assert.equal(method.canMoveWhileAttackingInPlace(npc), false, "a shield does not");
  run.solFight.forced = "triple";
  npc.getCombat().setAttackDelay(0);
  const swung = cycleOf(npc, under);
  assert.ok(swung.anims.some((a) => a === 10886 || a === 10887), `the triple goes out from under the player, played ${swung.anims}`);
  assert.equal(swung.moved, true, "and he steps off on that tick");
});

test("a spear's shape: the 5x5 alone with the player under him, three-tile diagonal lines off a corner, no arena corner", () => {
  const Patterns = require("../plugins/minigames/colosseum/SolPatterns.Colosseum");
  const keys = (tiles) => new Set(tiles.map((tile) => `${tile.x},${tile.y}`));
  // rsprox.net 237/1150: 31 of 31 spears swung with the player under him are exactly his own 25 tiles
  const sol = { x: 1823, y: 3106 };
  const under = keys(Patterns.spear(sol, { x: 1825, y: 3108 }, false));
  assert.equal(under.size, 25);
  for (let x = 1823; x < 1828; x++) for (let y = 3106; y < 3111; y++) assert.ok(under.has(`${x},${y}`));
  // 237/1150, the spear landing at t14780 (Sol (1823,3106), player (1828,3105) off its south-east corner): 34 tiles, three-tile
  // diagonal lines; the 8-tile ones the plugin drew before matched 6 of the 65 recorded spears off a corner
  const recorded = new Set(("1823,3106 1823,3107 1823,3108 1823,3109 1823,3110 1824,3106 1824,3107 1824,3108 1824,3109 1824,3110 1825,3105 " +
    "1825,3106 1825,3107 1825,3108 1825,3109 1825,3110 1826,3104 1826,3106 1826,3107 1826,3108 1826,3109 1826,3110 1827,3103 1827,3106 " +
    "1827,3107 1827,3108 1827,3109 1827,3110 1828,3105 1828,3108 1829,3104 1829,3107 1830,3103 1830,3106").split(" "));
  const corner = keys(Patterns.spear(sol, { x: 1828, y: 3105 }, true));
  assert.deepEqual([...corner].sort(), [...recorded].sort());
  // no tile of the arena's four corners
  const edge = Patterns.spear({ x: 1827, y: 3109 }, { x: 1832, y: 3112 }, false);
  assert.equal(edge.some((tile) => tile.x === Patterns.ARENA.maxX && tile.y === Patterns.ARENA.maxY), false);
});

test("a shield's slam: everything within 10 of his centre but the safe ring and the arena's corners", () => {
  const Patterns = require("../plugins/minigames/colosseum/SolPatterns.Colosseum");
  // rsprox: 394 of 394 recorded shields (rsprox.net 3285 and 15 Leagues VI captures) match this set exactly
  const centre = { x: 1822 + 2, y: 3105 + 2 };
  for (const [second, ring] of [[false, 4], [true, 5]]) {
    const tiles = Patterns.shield({ x: 1822, y: 3105 }, second);
    for (const tile of tiles) {
      const distance = Math.max(Math.abs(tile.x - centre.x), Math.abs(tile.y - centre.y));
      assert.ok(distance <= 10 && distance !== ring, `${tile.x},${tile.y} at ${distance}`);
      assert.equal((tile.x === Patterns.ARENA.minX || tile.x === Patterns.ARENA.maxX) && (tile.y === Patterns.ARENA.minY || tile.y === Patterns.ARENA.maxY), false);
    }
  }
  // near the south-west corner the arena runs 11 and more from his centre: those tiles are not covered
  const edge = Patterns.shield({ x: 1818, y: 3100 }, false);
  assert.equal(edge.some((tile) => tile.x === 1831 || tile.y === 3113), false, "12 tiles away on the far side");
});

test("a special resets the Spear and Shield alternation: the next one is a first again", (t) => {
  // rsprox: with the reset the variant drawn is the recorded one on 639 of 639 Spears and 394 of 394 Shields (552 and 371 without)
  const player = playerAt(t, 1818, 3101);
  const { run, npc } = fightingSol(player, { x: 1820, y: 3110 }, t);
  const method = new (Sol._test.method())();
  const fight = run.solFight;
  const swing = (kind) => { fight.forced = kind; method.start(npc); return fight.second; };
  assert.equal(swing("spear"), false, "a first Spear");
  assert.equal(swing("spear"), true, "the same style again is the second");
  assert.equal(swing("triple"), false);
  assert.equal(swing("spear"), false, "after a special it is a first again");
  assert.equal(swing("shield"), false, "a different style is a first");
  assert.equal(swing("shield"), true);
  assert.equal(swing("grapple"), false);
  assert.equal(swing("shield"), false, "a grapple resets it too");
});
