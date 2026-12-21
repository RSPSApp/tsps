// Behavioral parity tests for Tears of Guthix cave verified against normal-world rev 243 captures:
//   - rsprox.com 133b499ae8044347901765b0006857f2 (World 573, 2026-12-14, 137 QP, 67 tears)
//   - rsprox.com 303ae32728ca472ebd5fcc4aed6c9c02 (World 424, 2026-12-16, 162 QP, 62 tears)
//   - rsprox.com 1b129b1ce3e843878fbbef7a854ec8f8 (World 473, 2026-12-15, Death to the Dorgeshuun run)
//   - rsprox.com 3501e226db054b27b1dcbb7a6652c65d (World 620, 2026-12-12, Death to the Dorgeshuun run)
// Every weeping-wall click goes through ObjectActionPacketListener.executeAction (real client entry).
// Run from server/ after `yarn build`: node --test tests/tears-of-guthix-live-parity.test.cjs
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { Location } = require("../dist/game/model/Location");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const { PluginManager } = require("../dist/plugins/PluginManager");

const Streams = require("../plugins/minigames/tearsofguthix/Streams.TearsOfGuthix");
const Cave = require("../plugins/minigames/tearsofguthix/Cave.TearsOfGuthix");

const objectAction = new ObjectActionPacketListener();
let core;
const cleanups = [];
let playerIndex = 8900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  await RegionManager.init();
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  PluginManager.emitServerStartup({});
  RegionManager.loadMapFiles(3252, 9516);
});

after(() => {
  PluginManager.emitServerShutdown({});
});

afterEach(() => {
  while (cleanups.length) cleanups.pop()();
});

function seeded(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function makeCavePlayer({ qp = 10, running = false, best = 0 } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(playerIndex++);
  player.setUsername(`tog_${playerIndex}`);
  player.setRegistered(true);
  player.setLocation(new Location(3251, 9516, 2));
  player.needsPlacement = false;
  player.setAttribute("quest.points", qp);
  if (best > 0) player.setAttribute("tears-of-guthix:personal-best", best);
  player.setRunning(running);

  const log = {
    closedSubs: [],
    openedTabs: [],
    scripts: [],
    varbits: [],
    sounds: [],
    locAnims: [],
    anims: [],
    messages: [],
  };

  const origPerform = player.performAnimation.bind(player);
  player.performAnimation = (anim) => {
    log.anims.push(anim?.getId?.() ?? anim);
    return origPerform(anim);
  };

  const origSendMessage = player.sendMessage.bind(player);
  player.sendMessage = (msg) => {
    log.messages.push({ type: core.ChatType.GAMEMESSAGE, text: msg });
    return origSendMessage(msg);
  };

  const sender = player.getPacketSender();
  const spy = (name, fn) => {
    const orig = sender[name].bind(sender);
    sender[name] = (...args) => {
      fn(...args);
      return orig(...args);
    };
  };
  spy("closeSubInterface", (packed) => log.closedSubs.push(packed));
  spy("sendTabInterface", (slot, group) => log.openedTabs.push([slot, group]));
  spy("sendInterfaceScript", (id, args) => log.scripts.push([id, args]));
  spy("sendVarbit", (id, value) => log.varbits.push([id, value]));
  spy("sendSound", (id) => log.sounds.push(id));
  spy("sendObjectAnimation", (obj, anim) => log.locAnims.push([obj.getId(), anim.getId(), obj.getLocation().getX(), obj.getLocation().getY()]));
  spy("sendTypedMessage", (type, text) => log.messages.push({ type, text }));

  cleanups.push(() => {
    if (Cave.isPlaying(player)) PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
  });
  return { player, log };
}

/**
 * Advances one server tick in World.ts / Player.ts order:
 *   1. TaskManager.process() at tick start (World.ts:1356)
 *   2. Optional client input before movement (ObjectActionPacketListener / requestWalk)
 *   3. MovementQueue.process()
 *   4. TaskManager.processWalkTo(player.getIndex()) (Player.ts:614)
 *   5. AreaManager.process(player) (Player.ts:633)
 */
function tick(player, onClientInput = null) {
  TaskManager.process();
  if (onClientInput) onClientInput();
  player.getMovementQueue().process();
  TaskManager.processWalkTo(player.getIndex());
  AreaManager.process(player);
}

/** Real client weeping-wall click through ObjectActionPacketListener.executeAction. */
function clickWall(player, wallIndex) {
  const w = Streams.WALLS[wallIndex];
  objectAction.executeAction(player, 6660, w.x, w.y, 1);
}

function adjacentTile(wallIndex) {
  const w = Streams.WALLS[wallIndex];
  if (w.y === 9520) return new Location(w.x, 9519, 2);
  if (w.x === 3261) return new Location(3260, w.y, 2);
  return new Location(w.x, 9515, 2);
}

function findWallByDecoration(area, ids) {
  for (let i = 0; i < Streams.WALLS.length; i++) {
    const w = Streams.WALLS[i];
    const dec = area.getObjects().find((o) =>
      o.getLocation().getX() === w.x && o.getLocation().getY() === w.y && ids.includes(o.getId()));
    if (dec) return i;
  }
  return -1;
}

const BLUE_DECS = [6661, 6665];
const GREEN_DECS = [6662, 6666];
const NONE_DECS = [6663, 6667];

function wallSignature(area) {
  return Streams.WALLS.map((w) => {
    const dec = area.getObjects().find((o) =>
      o.getLocation().getX() === w.x && o.getLocation().getY() === w.y &&
      [...BLUE_DECS, ...GREEN_DECS, ...NONE_DECS].includes(o.getId()));
    return dec ? dec.getId() : -1;
  }).join(",");
}

/**
 * Advances TaskManager until the world's real 16-tick stream cycle just finished its 6-tick move burst,
 * entering the 10-tick quiet window so wall colours stay stable during a multi-tick collection assertion.
 */
function waitForQuietWindow(area) {
  let prev = wallSignature(area);
  let sawMove = false;
  for (let i = 0; i < 32; i++) {
    TaskManager.process();
    const cur = wallSignature(area);
    if (cur !== prev) {
      sawMove = true;
      prev = cur;
    } else if (sawMove) {
      return;
    }
  }
  throw new Error("World streams never entered quiet window within 32 ticks");
}

function walkIn(player, game) {
  for (let i = 0; i < 20 && !game.started; i++) tick(player);
  assert.equal(game.started, true, "player should arrive at cave centre and unlock within 20 ticks");
}

test("all six tear streams move on six consecutive ticks every 16 ticks (133b499a, 303ae327, 1b129b1c, 3501e226)", () => {
  const moves = [];
  const streams = Streams.createStreams({
    random: seeded(42),
    onChange: (wall, colour) => moves.push({ wall, colour }),
  });
  const order = streams.sequence();
  const moveTicks = [];

  for (let t = 1; t <= 80; t++) {
    moves.length = 0;
    streams.tick();
    const pos = ((t - 1) % 16) + 1;
    if (pos <= 6) {
      assert.equal(moves.length, 2, `tick ${t} (cycle pos ${pos}) should move exactly one stream`);
      assert.equal(moves[0].colour, Streams.NONE);
      assert.equal(moves[1].colour, order[pos - 1], `tick ${t} should move stream ${pos - 1} in fixed order`);
      moveTicks.push(t);
    } else {
      assert.equal(moves.length, 0, `tick ${t} (cycle pos ${pos}) should be quiet`);
    }
  }
  assert.deepEqual(moveTicks.slice(0, 12), [1, 2, 3, 4, 5, 6, 17, 18, 19, 20, 21, 22]);
});

test("entry preserves Logout/Music/Clan/Account tabs, locks walk-in against real wall/walk clicks, and unlocks at CENTRE with full QP", () => {
  const { player, log } = makeCavePlayer({ qp: 10 });
  Cave.enter(player);

  const closedSlots = [...new Set(log.closedSubs.filter((packed) => (packed >>> 16) === 161).map((packed) => packed & 0xffff))]
    .sort((a, b) => a - b);
  assert.deepEqual(closedSlots, [76, 77, 78, 79, 81, 82, 87, 88]);
  for (const keptSlot of [83, 84, 86, 89]) {
    assert.ok(!closedSlots.includes(keptSlot), `slot ${keptSlot} must stay open`);
  }
  assert.ok(log.openedTabs.some(([slot, group]) => slot === 80 && group === 276));
  assert.ok(log.scripts.some(([id, args]) => id === 915 && args[0] === 4));
  assert.ok(log.varbits.some(([id, val]) => id === 453 && val === 0), "entry sets varbit 453 = 0");
  assert.ok(!log.varbits.some(([id, val]) => id === 453 && val === 1), "entry must not set varbit 453 = 1");
  assert.ok(log.varbits.some(([id, val]) => id === 5099 && val === 10), "entry sends initial QP countdown");
  assert.ok(log.locAnims.some(([id, anim]) => id === 3193 && anim === 2055), "entry plays Juna open anim");
  assert.ok(log.sounds.includes(1797), "entry plays Juna sound 1797");

  const game = Cave._test.games.get(player);
  let walkTicks = 0;
  const pathTaken = [];
  while (walkTicks < 20 && !game.started) {
    tick(player, () => {
      // Real ObjectActionPacketListener wall clicks on tick 1 outside Juna (133b499a t53, 303ae327 t54),
      // mid-cave walk-in (303ae327 t61), and ground walk clicks must all be ignored without aborting walk-in.
      if (walkTicks === 0) clickWall(player, 7); // (3258, 9514)
      if (walkTicks === 3) clickWall(player, 2); // (3259, 9520)
      if (walkTicks === 4) player.getMovementQueue().requestWalk(new Location(3254, 9515, 2));
    });
    pathTaken.push([player.getLocation().getX(), player.getLocation().getY()]);
    walkTicks++;
  }

  assert.equal(walkTicks, 7, "walk-in takes 7 one-tile steps past Juna's tail to CENTRE");
  assert.deepEqual(pathTaken, [
    [3252, 9516], [3253, 9516], [3253, 9517], [3254, 9517], [3255, 9517], [3256, 9517], [3257, 9517],
  ]);
  assert.equal(game.started, true);
  assert.equal(game.ticksLeft, 10, "arrival tick unlocks with full QP remaining (133b499a/303ae327 t62->t63)");
  assert.equal(game.wall, -1);
  assert.ok(!log.anims.includes(2043), "no lean-forward during walk-in");
  assert.ok(!log.messages.some((m) => m.text.includes("reach")), "walk-in wall clicks must not print unreachable");
  assert.equal(player.hasFlag("movement:ignore-clipping"), false, "ignore-clipping cleared on arrival");
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, "movement unlocked on arrival");

  // Boundary check: 1 QP gives 1 full actionable tick after arrival before timing out.
  const oneQp = makeCavePlayer({ qp: 1 });
  Cave.enter(oneQp.player);
  const oneGame = Cave._test.games.get(oneQp.player);
  walkIn(oneQp.player, oneGame);
  assert.equal(oneGame.ticksLeft, 1);
  assert.equal(oneGame.leaving, false, "1 QP must not time out on the arrival tick itself");
  tick(oneQp.player);
  assert.equal(oneGame.leaving, true, "1 QP times out after 1 actionable tick");
});

test("wall approach via ObjectActionPacketListener enforces p_arrivedelay (cs2 915), 1-tick lean-forward (seq 2043, 453=1), no 2043 spam, silent 0-tear green, and lean-back", () => {
  const { player, log } = makeCavePlayer({ qp: 50 });
  Cave.enter(player);
  const game = Cave._test.games.get(player);
  walkIn(player, game);

  const area = player.getPrivateArea();
  waitForQuietWindow(area);

  // First test green wall at 0 tears: 303ae327 t72-t74 emits neither SOUND_GREEN (1793) nor varbit 455.
  const greenAtZero = findWallByDecoration(area, GREEN_DECS);
  assert.ok(greenAtZero >= 0);
  player.setLocation(adjacentTile(greenAtZero));
  log.scripts.length = 0;
  log.anims.length = 0;
  log.varbits.length = 0;
  log.sounds.length = 0;

  // Adjacent click: tick T sends cs2 915 [4] (p_arrivedelay), varbit 453 still 0, no 2043.
  tick(player, () => clickWall(player, greenAtZero));
  assert.ok(log.scripts.some(([id, args]) => id === 915 && args[0] === 4), "p_arrivedelay sends cs2 915 [4]");
  assert.deepEqual(log.anims, [], "no seq 2043 on p_arrivedelay tick");
  assert.ok(!log.varbits.some(([id, val]) => id === 453 && val === 1));

  // Tick T+1: lean-forward (seq 2043, varbit 453 = 1, 0 tears).
  log.anims.length = 0;
  log.varbits.length = 0;
  tick(player);
  assert.deepEqual(log.anims, [2043]);
  assert.ok(log.varbits.some(([id, val]) => id === 453 && val === 1));

  // Tick T+2: collecting from GREEN wall at 0 tears -> silent (no synth 1793, no varbit 455).
  log.anims.length = 0;
  log.varbits.length = 0;
  log.sounds.length = 0;
  tick(player);
  assert.equal(game.tears, 0);
  assert.deepEqual(log.anims, [], "seq 2043 must not resend each tick");
  assert.equal(log.sounds.length, 0, "green wall at 0 tears must not emit SOUND_GREEN 1793 (303ae327 t72-t74)");
  assert.ok(!log.varbits.some(([id]) => id === 455), "green wall at 0 tears must not emit varbit 455");

  // Multi-tile approach via real ObjectActionPacketListener.executeAction to a BLUE wall:
  // arrival+0 step -> arrival+1 cs2 915 [4] -> arrival+2 seq 2043 + 453=1 -> arrival+3 tear #1.
  waitForQuietWindow(area);
  const blueWall = findWallByDecoration(area, BLUE_DECS);
  assert.ok(blueWall >= 0);
  const targetAdj = adjacentTile(blueWall);
  // Start at CENTRE (at least 2 tiles from every wall).
  player.getMovementQueue().reset();
  player.setLocation(new Location(3257, 9517, 2));
  tick(player); // triggers lean-back from greenAtZero (seq 2044, varbit 453=0)
  assert.equal(game.wall, -1);

  log.scripts.length = 0;
  log.anims.length = 0;
  log.varbits.length = 0;
  log.sounds.length = 0;

  // Click blue wall from CENTRE and walk until arrival+0.
  tick(player, () => clickWall(player, blueWall));
  let guard = 0;
  while (!player.getLocation().equals(targetAdj) && guard++ < 10) tick(player);
  assert.ok(player.getLocation().equals(targetAdj), "should reach adjacent tile of blue wall");
  assert.equal(game.wall, -1, "arrival+0 has not yet started wall collection");

  // arrival+1: cs2 915 [4] only (133b499a t67, 303ae327 t69).
  log.scripts.length = 0;
  log.anims.length = 0;
  log.varbits.length = 0;
  log.sounds.length = 0;
  tick(player);
  assert.ok(log.scripts.some(([id, args]) => id === 915 && args[0] === 4), "arrival+1 sends cs2 915 [4]");
  assert.deepEqual(log.anims, [], "arrival+1 does not play seq 2043 yet");
  assert.ok(!log.varbits.some(([id, val]) => id === 453 && val === 1));
  assert.equal(game.tears, 0);

  // arrival+2: seq 2043 + varbit 453=1, 0 tears (133b499a t68, 303ae327 t70).
  log.anims.length = 0;
  log.varbits.length = 0;
  log.sounds.length = 0;
  tick(player);
  assert.deepEqual(log.anims, [2043], "arrival+2 plays seq 2043");
  assert.ok(log.varbits.some(([id, val]) => id === 453 && val === 1), "arrival+2 sets varbit 453 = 1");
  assert.equal(game.tears, 0, "0 tears on lean-forward tick");
  assert.equal(log.sounds.length, 0);

  // arrival+3: first tear collected + synth 1794, no duplicate seq 2043 (133b499a t69, 303ae327 t80/t223).
  log.anims.length = 0;
  log.varbits.length = 0;
  log.sounds.length = 0;
  tick(player);
  assert.equal(game.tears, 1, "arrival+3 collects tear #1");
  assert.deepEqual(log.anims, [], "seq 2043 must not resend each tick");
  assert.ok(log.sounds.includes(1794));
  assert.ok(log.varbits.some(([id, val]) => id === 455 && val === 1));

  // Re-clicking same wall from same tile is a no-op (does not stall tear #2).
  log.anims.length = 0;
  log.scripts.length = 0;
  tick(player, () => clickWall(player, blueWall));
  assert.equal(game.tears, 2, "duplicate click on same wall must not stall tear collection");
  assert.deepEqual(log.anims, []);
  assert.deepEqual(log.scripts, []);

  // Stepping away triggers lean-back (seq 2044) and clears varbit 453 -> 0.
  log.anims.length = 0;
  log.varbits.length = 0;
  tick(player, () => player.getMovementQueue().requestWalk(new Location(3257, 9517, 2)));
  assert.deepEqual(log.anims, [2044]);
  assert.ok(log.varbits.some(([id, val]) => id === 453 && val === 0));
  assert.equal(game.wall, -1);

  // Dry wall (NONE) and Green wall (with tears > 0):
  waitForQuietWindow(area);
  const dryWall = findWallByDecoration(area, NONE_DECS);
  assert.ok(dryWall >= 0);
  player.getMovementQueue().reset();
  player.setLocation(adjacentTile(dryWall));
  tick(player, () => clickWall(player, dryWall)); // p_arrivedelay
  tick(player); // lean-forward
  log.varbits.length = 0;
  log.sounds.length = 0;
  tick(player); // collecting dry
  assert.equal(game.tears, 2);
  assert.ok(!log.varbits.some(([id]) => id === 455), "dry wall must not emit varbit 455");
  assert.equal(log.sounds.length, 0, "dry wall must not emit tear sound");

  const activeGreen = findWallByDecoration(area, GREEN_DECS);
  assert.ok(activeGreen >= 0);
  player.setLocation(adjacentTile(activeGreen));
  tick(player, () => clickWall(player, activeGreen)); // p_arrivedelay (stops dryWall first)
  tick(player); // lean-forward
  log.sounds.length = 0;
  log.varbits.length = 0;
  tick(player); // collecting green at tears=2 -> 1 + synth 1793
  assert.equal(game.tears, 1);
  assert.ok(log.sounds.includes(1793));
  assert.ok(log.varbits.some(([id, val]) => id === 455 && val === 1));
});

test("timeout, locked walk-out, BY_TAIL Juna exit, drink spam + noclip-free delay, +2t new-PB gamemessage and SPAM skill line", () => {
  const { player, log } = makeCavePlayer({ qp: 4 });
  Cave.enter(player);
  const game = Cave._test.games.get(player);
  walkIn(player, game);
  assert.equal(game.ticksLeft, 4, "full 4 QP ticks available after arrival");

  const area = player.getPrivateArea();
  waitForQuietWindow(area);
  const blueWall = findWallByDecoration(area, BLUE_DECS);
  assert.ok(blueWall >= 0);
  player.setLocation(adjacentTile(blueWall));

  // Tick 1 of 4: p_arrivedelay (ticksLeft -> 3).
  tick(player, () => clickWall(player, blueWall));
  assert.equal(game.tears, 0);
  assert.equal(game.ticksLeft, 3);

  // Tick 2 of 4: lean-forward (ticksLeft -> 2).
  tick(player);
  assert.equal(game.tears, 0);
  assert.equal(game.ticksLeft, 2);

  // Tick 3 of 4: tear #1 (ticksLeft -> 1).
  tick(player);
  assert.equal(game.tears, 1);
  assert.equal(game.ticksLeft, 1);

  // Tick 4 of 4 (timeout tick): tear #2 collected + timeout message + varbit 453=0 + seq 2044; NO premature openJuna!
  log.anims.length = 0;
  log.varbits.length = 0;
  log.locAnims.length = 0;
  log.sounds.length = 0;
  log.messages.length = 0;
  tick(player);
  assert.equal(game.tears, 2, "final tick collects last tear before timeout");
  assert.equal(game.leaving, true);
  assert.ok(log.messages.some((m) => m.type === core.ChatType.GAMEMESSAGE && m.text === "Your time in the cave is up."));
  assert.ok(log.varbits.some(([id, val]) => id === 5099 && val === 0));
  assert.ok(log.varbits.some(([id, val]) => id === 453 && val === 0));
  assert.ok(log.anims.includes(2044));
  assert.equal(log.locAnims.length, 0, "Juna must not open on timeout across the cave");
  assert.ok(!log.sounds.includes(1797), "Juna sound 1797 must not play until BY_TAIL");

  // Walk out until reaching OUTSIDE (3251, 9516): clicking a wall mid-walk-out (133b499a t208) must NOT abort exit!
  let junaOpenedAt = null;
  let exitTicks = 0;
  while (exitTicks < 15 && !player.getLocation().equals(new Location(3251, 9516, 2))) {
    const beforeAnims = log.locAnims.length;
    tick(player, () => {
      if (exitTicks === 2) clickWall(player, 7); // mid-exit click (133b499a t208)
      if (exitTicks === 3) player.getMovementQueue().requestWalk(new Location(3258, 9517, 2));
    });
    if (log.locAnims.length > beforeAnims) {
      junaOpenedAt = [player.getLocation().getX(), player.getLocation().getY()];
    }
    exitTicks++;
  }
  assert.ok(exitTicks <= 11, `walk-out should finish without fallback warp (took ${exitTicks} ticks)`);
  assert.deepEqual(junaOpenedAt, [3253, 9516], "Juna opens on exit when reaching BY_TAIL (3253, 9516)");
  assert.equal(log.locAnims.length, 1, "Juna opens once on exit");
  assert.ok(log.sounds.includes(1797));

  // Arriving at OUTSIDE clears IGNORE_CLIPPING_FLAG immediately and starts drink() (seq 2045 + synth 1796 + SPAM).
  assert.equal(player.hasFlag("movement:ignore-clipping"), false, "ignore-clipping cleared before 2-tick drink delay");
  assert.ok(log.anims.includes(2045), "drink animation 2045 fires outside");
  assert.ok(log.sounds.includes(1796), "drink sound 1796 fires outside");
  assert.ok(log.messages.some((m) => m.type === core.ChatType.SPAM && m.text === "You drink the liquid..."));
  assert.equal(player.getSkillManager().getExperience(core.Skill.ATTACK), 0, "XP not awarded at +0t");

  // +1t after drink start: still waiting for 2-tick delay.
  tick(player);
  assert.equal(player.getSkillManager().getExperience(core.Skill.ATTACK), 0, "XP not awarded at +1t");

  // +2t after drink start: PB varbit 10730, red PB gamemessage BEFORE SPAM skill line, XP awarded, movement unlocked.
  log.messages.length = 0;
  log.varbits.length = 0;
  tick(player);
  assert.equal(Cave.isPlaying(player), false);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, "movement unlocked after drink cleanup");
  assert.equal(player.getSkillManager().getExperience(core.Skill.ATTACK), 20);
  assert.ok(log.varbits.some(([id, val]) => id === 10730 && val === 2));
  const pbIdx = log.messages.findIndex((m) =>
    m.type === core.ChatType.GAMEMESSAGE && m.text === "<col=ef1020>Tears collected: 2 (new personal best)</col>");
  const skillIdx = log.messages.findIndex((m) =>
    m.type === core.ChatType.SPAM && m.text === "You feel a brief surge of aggression!");
  assert.ok(pbIdx >= 0, `expected red PB gamemessage, got ${JSON.stringify(log.messages)}`);
  assert.ok(skillIdx > pbIdx, "SPAM skill line must follow PB gamemessage");
});

test("non-PB drink omits new-personal-best line and running exit still steps via BY_TAIL opening Juna once", () => {
  const { player, log } = makeCavePlayer({ qp: 3, running: true, best: 50 });
  Cave.enter(player);
  const game = Cave._test.games.get(player);
  walkIn(player, game);

  const area = player.getPrivateArea();
  waitForQuietWindow(area);
  const blueWall = findWallByDecoration(area, BLUE_DECS);
  assert.ok(blueWall >= 0);
  player.setLocation(adjacentTile(blueWall));

  log.locAnims.length = 0;
  log.messages.length = 0;
  // Tick 1 of 3: p_arrivedelay; tick 2 of 3: lean-forward; tick 3 of 3: collects 1 tear (< PB 50) and times out.
  tick(player, () => clickWall(player, blueWall));
  tick(player);
  tick(player);
  assert.equal(game.tears, 1);
  assert.equal(game.leaving, true);
  assert.equal(log.locAnims.length, 0);

  for (let i = 0; i < 15 && Cave.isPlaying(player); i++) tick(player);
  assert.equal(Cave.isPlaying(player), false);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(log.locAnims.length, 1, "running exit still triggers Juna open anim once");
  assert.equal(player.getAttribute("tears-of-guthix:personal-best"), 50);
  assert.equal(player.getSkillManager().getExperience(core.Skill.ATTACK), 10);
  assert.ok(!log.messages.some((m) => m.text.includes("new personal best")));
  assert.ok(log.messages.some((m) => m.type === core.ChatType.SPAM && m.text === "You drink the liquid..."));
  assert.ok(log.messages.some((m) => m.type === core.ChatType.SPAM && m.text === "You feel a brief surge of aggression!"));
});

test("Death to the Dorgeshuun goal run skips timeout message/drink, fires onGoal, unlocks movement, and PlayerSave defaults PB=0", () => {
  const { player, log } = makeCavePlayer({ qp: 5 });
  let goalCalled = 0;
  Cave.enter(player, { goal: 2, onGoal: () => { goalCalled++; } });
  const game = Cave._test.games.get(player);
  walkIn(player, game);

  const area = player.getPrivateArea();
  waitForQuietWindow(area);
  const blueWall = findWallByDecoration(area, BLUE_DECS);
  assert.ok(blueWall >= 0);
  player.setLocation(adjacentTile(blueWall));
  tick(player, () => clickWall(player, blueWall)); // p_arrivedelay
  tick(player); // lean-forward
  tick(player); // tear 1
  tick(player); // tear 2 -> goal reached
  assert.equal(game.leaving, true);
  assert.equal(game.reached, true);
  assert.ok(!log.messages.some((m) => m.text === "Your time in the cave is up."));

  for (let i = 0; i < 15 && Cave.isPlaying(player); i++) tick(player);
  assert.equal(goalCalled, 1);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(player.hasFlag("movement:ignore-clipping"), false);
  assert.equal(player.getAttribute(Cave.LAST_VISIT_ATTRIBUTE), undefined);
  assert.ok(!log.messages.some((m) => m.text === "You drink the liquid..."));

  // Persisted attribute default round-trip (Rule 14).
  const fresh = new Player(null, new Location(3251, 9516, 2));
  PlayerSave.applyAttributeDefaults(fresh);
  assert.equal(fresh.getAttribute("tears-of-guthix:personal-best"), 0);
  assert.equal(PlayerSave.fromPlayer(fresh).attributes?.["tears-of-guthix:personal-best"], undefined);
  fresh.setAttribute("tears-of-guthix:personal-best", 67);
  assert.equal(PlayerSave.fromPlayer(fresh).attributes?.["tears-of-guthix:personal-best"], 67);
});

test("edge guards: timeout on leaning tick skips 2043/2044 churn, finish at OUTSIDE clears heldStep, and WALK_OUT_TICKS warp drinks cleanly", () => {
  // 1. Timeout on the "leaning" tick (before seq 2043 ever played) must NOT emit 2043+453=1 followed by 2044+453=0.
  const leanTimeout = makeCavePlayer({ qp: 2 });
  Cave.enter(leanTimeout.player);
  const ltGame = Cave._test.games.get(leanTimeout.player);
  walkIn(leanTimeout.player, ltGame);
  const ltArea = leanTimeout.player.getPrivateArea();
  waitForQuietWindow(ltArea);
  const ltBlue = findWallByDecoration(ltArea, BLUE_DECS);
  assert.ok(ltBlue >= 0);
  leanTimeout.player.setLocation(adjacentTile(ltBlue));
  // Tick 1 of 2: p_arrivedelay -> collectStage becomes "leaning", ticksLeft -> 1.
  tick(leanTimeout.player, () => clickWall(leanTimeout.player, ltBlue));
  assert.equal(ltGame.collectStage, "leaning");
  assert.equal(ltGame.ticksLeft, 1);
  leanTimeout.log.anims.length = 0;
  leanTimeout.log.varbits.length = 0;
  // Tick 2 of 2 (timeout tick): must NOT start 2043/453=1 or emit 2044/453=0.
  tick(leanTimeout.player);
  assert.equal(ltGame.leaving, true);
  assert.deepEqual(leanTimeout.log.anims, [], "timeout on leaning tick must not emit 2043 or 2044");
  assert.ok(!leanTimeout.log.varbits.some(([id]) => id === 453), "timeout on leaning tick must not toggle varbit 453");

  // 2. Cave.finish() while already at OUTSIDE clears enter()'s queued heldStep so player doesn't step onto Juna.
  const atOutside = makeCavePlayer({ qp: 5 });
  Cave.enter(atOutside.player);
  Cave.finish(atOutside.player);
  tick(atOutside.player);
  assert.equal(atOutside.player.getLocation().getX(), 3251, "must stay at OUTSIDE (3251,9516), not step onto Juna");
  assert.equal(atOutside.player.getLocation().getY(), 9516);
  for (let i = 0; i < 4 && Cave.isPlaying(atOutside.player); i++) tick(atOutside.player);
  assert.equal(Cave.isPlaying(atOutside.player), false);
  assert.equal(atOutside.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(atOutside.player.hasFlag("movement:ignore-clipping"), false);

  // 3. WALK_OUT_TICKS fallback warp clears heldStep so player doesn't step to (3250,9516) and lose tears/XP.
  const warp = makeCavePlayer({ qp: 4 });
  Cave.enter(warp.player);
  const wGame = Cave._test.games.get(warp.player);
  walkIn(warp.player, wGame);
  const wArea = warp.player.getPrivateArea();
  waitForQuietWindow(wArea);
  const wBlue = findWallByDecoration(wArea, BLUE_DECS);
  assert.ok(wBlue >= 0);
  warp.player.setLocation(adjacentTile(wBlue));
  tick(warp.player, () => clickWall(warp.player, wBlue)); // p_arrivedelay
  tick(warp.player); // leaning
  tick(warp.player); // tear #1
  tick(warp.player); // tear #2 + timeout -> finish() schedules WALK_OUT_TICKS (12t) fallback
  assert.equal(wGame.tears, 2);
  assert.equal(wGame.leaving, true);
  // Keep resetting the player inside the cave for 11 ticks so the 12-tick fallback warp fires with a live heldStep.
  for (let i = 0; i < 11; i++) {
    warp.player.setLocation(new Location(3259, 9518, 2));
    tick(warp.player);
  }
  assert.equal(Cave.isPlaying(warp.player), true);
  // Tick 12: TaskManager.process() fires the fallback warp -> must clear heldStep, land at (3251,9516), and drink!
  tick(warp.player);
  assert.equal(warp.player.getLocation().getX(), 3251, "fallback warp must stay on OUTSIDE (3251,9516)");
  assert.equal(warp.player.getLocation().getY(), 9516);
  assert.ok(warp.log.anims.includes(2045), "fallback warp must trigger drink()");
  for (let i = 0; i < 4 && Cave.isPlaying(warp.player); i++) tick(warp.player);
  assert.equal(Cave.isPlaying(warp.player), false);
  assert.equal(warp.player.getSkillManager().getExperience(core.Skill.ATTACK), 20, "fallback warp must still award full XP");
});
