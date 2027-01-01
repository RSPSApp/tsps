// Run after `yarn build`: node --test tests/agility-shortcuts-shutdown.test.cjs
// The short Agility crossings (Varrock fence, underwall tunnels, Edgeville and Taverley pipes) through real clicks,
// logouts, server stops, SQLite saves and logins, with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("agility-shortcuts-shutdown");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, beforeEach, afterEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");

let core, engine, exit, ObstacleRunner;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
beforeEach((t) => {
  // The process lives on here after a stop, so it may not end and the world keeps its objects and NPCs.
  exit = t.mock.method(process, "exit", () => {});
  t.mock.method(core.ObjectManager, "removePluginObjects", () => 0);
  t.mock.method(PM, "removeUnownedPluginNpcs", () => 0);
});
afterEach(async () => {
  goOn();
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };

/** After a stop: the world goes on. */
function goOn() {
  Server.shuttingDown = false;
  saves().resumeSaves();
}

async function leave(player) {
  player.getSession().getChannel().close();
  for (let i = 0; i < 200 && player.isRegistered(); i++) { player.getCombat().reset(); await engine.run(); }
  assert.equal(player.isRegistered(), false);
}

function connect(name, save) {
  const listeners = [];
  const connection = new ClientConnection({
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; }, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  });
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  return { name, connection, player: connection.player };
}

async function enter({ at }) {
  const client = connect(`shortcut${next++}`, null);
  const { player } = client;
  player.getSkillManager().setExperience(core.Skill.HITPOINTS, core.SkillManager.getExperienceForLevel(80))
    .setMaxLevels(core.Skill.HITPOINTS, 80, false).setCurrentLevel(core.Skill.HITPOINTS, 80, false);
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(at[0], at[1], true);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  await ticks(2);
  return client;
}

const clickLoc = (client, { id, x, y }, option) => client.connection.dispatch([{ type: "object_option", id, x, y, clickType: core.ObjectDefinition.forPlayer(id, client.player).interactions.indexOf(option) + 1 }]);

async function until(done, what, limit = 20) {
  for (let i = 0; i < limit && !done(); i++) await ticks(1);
  assert.ok(done(), what);
}

/** Stops the server, starts it again and logs the player in from the save the stop made. */
async function stopAndLogIn({ name, player }) {
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  assert.equal(saves().listSnapshots(name, 1)[0].reason, "shutdown");
  const save = saves().load(name);
  goOn();
  await leave(player);
  const client = connect(name, save);
  client.player.needsPlacement = false;
  await ticks(3);
  return client;
}

/** Everything is saved, then the stop is called off and the world goes on. */
async function stopCalledOff(t) {
  const reasons = [];
  const log = t.mock.method(console, "error", () => {});
  try {
    await Server.gracefulShutdown("test", "exit", {
      afterPersist() { throw new Error("called off"); },
      onCancelled: (reason) => reasons.push(reason),
    });
  } finally {
    log.mock.restore();
  }
  assert.deepEqual(reasons, ["called off"]);
  assert.doesNotMatch(log.mock.calls.map((call) => call.arguments.join(" ")).join("\n"), /landing at the shutdown|\[plugins\]/);
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(Server.isShuttingDown(), false);
}

for (const cancelled of [false, true]) {
  test(`short crossing: Varrock fence survives ${cancelled ? "afterPersist cancellation" : "shutdown and login"}`, async (t) => {
    const client = await enter({ at: [3308, 3491, 0] });
    const { player } = client;
    clickLoc(client, { id: 2618, x: 3308, y: 3492 }, "Climb-over");
    await until(() => player.getAttribute("agility.obstacle") != null, "climbing");
    await ticks(1);
    assert.equal(player.getLocation().getY(), 3492);
    let back = player;
    if (cancelled) {
      await stopCalledOff(t);
      assert.equal(saves().load(client.name).getPosition().getY(), 3494);
      await ticks(8);
    } else {
      back = (await stopAndLogIn(client)).player;
    }
    assert.deepEqual([back.getLocation().getX(), back.getLocation().getY()], [3308, 3494]);
    assert.equal(back.getAttribute("agility.obstacle") ?? null, null);
    assert.equal(back.getMovementQueue().isMovementBlocked(), false);
    assert.equal(back.getCombat().isAnimationStalled(), false);
    assert.equal(back.getPacketSender().getVarbit(12393), 0);
    assert.equal(back.getForceMovement() ?? null, null);
  });
}

async function shortcutClient(at, level) {
  const client = await enter({ at: [...at, 0] });
  const { player } = client;
  player.setRunning(true);
  player.getSkillManager().setMaxLevel(core.Skill.AGILITY, level).setCurrentLevel(core.Skill.AGILITY, level);
  return client;
}

for (const [id, x, y, start, end, anim, set, clear] of [
  [2618, 3308, 3492, [3303, 3486], [3308, 3494], 882, -2, 3],
  [16529, 3138, 3516, [3137, 3516], [3142, 3513], 2589, 1, 3],
  [16530, 3141, 3513, [3148, 3507], [3137, 3516], 2589, 0, 3],
  [16527, 2948, 3310, [2950, 3305], [2948, 3313], 2589, 0, 3],
  [16528, 2948, 3312, [2944, 3313], [2948, 3309], 2589, 0, 3],
  [16509, 2887, 9799, [2886, 9799], [2892, 9799], 749, 1, 7],
  [16511, 3150, 9906, [3149, 9906], [3155, 9906], 749, 1, 7],
]) {
  test(`short crossing: packet approach to ${id} sets and clears BUSY relative to the first move`, async (t) => {
    const client = await shortcutClient(start, 99);
    const { player } = client;
    const sender = player.getPacketSender();
    const animations = [], moves = [], busy = [];
    let tick = 0;
    const animate = player.performAnimation.bind(player);
    t.mock.method(player, "performAnimation", (sequence) => {
      if (sequence.getId() === anim) animations.push([tick, sequence.getDelay()]);
      return animate(sequence);
    });
    const force = player.setForceMovement.bind(player);
    t.mock.method(player, "setForceMovement", (move) => {
      if (move) moves.push([tick, move.getSpeed(), move.getReverseSpeed()]);
      return force(move);
    });
    const option = core.ObjectDefinition.forPlayer(id, player).interactions[0];
    clickLoc(client, { id, x, y }, option);
    let previous = 0;
    for (; tick < 18; tick++) {
      await ticks(1);
      const value = sender.getVarbit(12393);
      if (value !== previous) busy.push([tick, value]);
      previous = value;
      if (busy.length === 2) break;
    }
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], end);
    assert.ok(animations.length);
    const first = animations[0][0];
    assert.deepEqual(busy, [[first + set, 1], [first + clear, 0]]);
    if (anim === 749) {
      assert.deepEqual(animations, [[first, 30], [first + 4, 30]]);
      assert.deepEqual(moves, [[first, 30, 96], [first + 4, 30, 96]]);
    }
  });
}

/** What the client sends: the clicks that open three windows which set busy, and the close. */
const WINDOWS = {
  "the XP drops setup": "1900a00006ffffffff",
  "a diary journal": "5b010300020001ffff01",
  "the Combat Achievements overview": "5b02c800030005ffff01",
};
const CLOSE = "37";

async function sendBytes(client, hex) {
  const packets = decodeClientPackets(Buffer.from(hex, "hex"));
  assert.equal(packets.length, 1);
  await client.connection.dispatch(packets);
}

const PIPE = { id: 16509, x: 2887, y: 9799, start: [2886, 9799], end: [2892, 9799], xp: 10 };
for (const [window, closed, { id, x, y, start, end, xp }] of [
  ...Object.keys(WINDOWS).flatMap((window) => [[window, true, PIPE], [window, false, PIPE]]),
  ["the XP drops setup", true, { id: 16511, x: 3150, y: 9906, start: [3149, 9906], end: [3155, 9906], xp: 10 }],
  ["the XP drops setup", true, { id: 2618, x: 3308, y: 3492, start: [3308, 3491], end: [3308, 3494], xp: 0 }],
  ["the XP drops setup", true, { id: 16529, x: 3138, y: 3516, start: [3137, 3516], end: [3142, 3513], xp: 0 }],
  ["the XP drops setup", true, { id: 16527, x: 2948, y: 3310, start: [2948, 3309], end: [2948, 3313], xp: 0 }],
]) {
  test(`short crossing: ${window} opened ${closed ? "and closed" : "and left open"} while crossing ${id} does not end it`, async (t) => {
    const client = await shortcutClient(start, 99);
    const { player } = client;
    const sender = player.getPacketSender();
    const before = player.getSkillManager().getExperience(core.Skill.AGILITY);
    t.mock.method(Math, "random", () => 0.1);
    clickLoc(client, { id, x, y }, core.ObjectDefinition.forPlayer(id, player).interactions[0]);
    await until(() => player.getAttribute("agility.obstacle") != null, "crossing");
    await sendBytes(client, WINDOWS[window]);
    await ticks(1);
    assert.equal(sender.isBusyModal(), true, "the window is open");
    assert.ok(player.getAttribute("agility.obstacle"), "still crossing");
    if (closed) {
      await sendBytes(client, CLOSE);
      await ticks(1);
      assert.equal(sender.isBusyModal(), false, "the window is closed");
    }
    await until(() => player.getAttribute("agility.obstacle") == null, "the crossing ends");
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], end);
    assert.equal(player.getSkillManager().getExperience(core.Skill.AGILITY) - before, xp);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(player.getCombat().isAnimationStalled(), false);
    assert.equal(sender.isBusyModal(), !closed);
  });
}

// The dossier holds its reader for some ticks. Pressed in the walk up and inside the crossing.
const DOSSIER = 9589, READ = "190095000000002575";
for (const { id, x, y, start, end, xp } of [PIPE,
  { id: 16511, x: 3150, y: 9906, start: [3149, 9906], end: [3155, 9906], xp: 10 },
  { id: 2618, x: 3308, y: 3492, start: [3308, 3491], end: [3308, 3494], xp: 0 },
  { id: 16529, x: 3138, y: 3516, start: [3137, 3516], end: [3142, 3513], xp: 0 },
  { id: 16527, x: 2948, y: 3310, start: [2948, 3309], end: [2948, 3313], xp: 0 },
]) for (const inside of [false, true]) {
  test(`short crossing: a dossier read ${inside ? "inside" : "just before"} crossing ${id} does not put the player back`, async (t) => {
    const client = await shortcutClient(start, 99);
    const { player } = client;
    const before = player.getSkillManager().getExperience(core.Skill.AGILITY);
    player.getInventory().setItem(0, new core.Item(DOSSIER, 1));
    t.mock.method(Math, "random", () => 0.1);
    if (!inside) await sendBytes(client, READ);
    clickLoc(client, { id, x, y }, core.ObjectDefinition.forPlayer(id, player).interactions[0]);
    await until(() => player.getAttribute("agility.obstacle") != null, "crossing");
    if (inside) {
      await ticks(1);
      await sendBytes(client, READ);
    }
    await ticks(1);
    assert.equal(player.getMovementQueue().isMovementBlocked(), true);
    await until(() => player.getAttribute("agility.obstacle") == null, "the crossing ends");
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], end);
    assert.equal(player.getSkillManager().getExperience(core.Skill.AGILITY) - before, xp);
    await until(() => !player.getMovementQueue().isMovementBlocked(), "free again");
  });
}

test("short crossing: a settings prompt that holds busy on arrival does not stop the crossing from starting", async (t) => {
  const client = await shortcutClient([2882, 9799], 99);
  const { player } = client;
  const before = player.getSkillManager().getExperience(core.Skill.AGILITY);
  player.setRunning(false);
  t.mock.method(Math, "random", () => 0.1);
  clickLoc(client, { id: 16509, x: 2887, y: 9799 }, "Squeeze-through");
  await ticks(1);
  await sendBytes(client, "5b00740020ffffffff01"); // All Settings
  await ticks(1);
  // "Energy threshold to re-enable running", raised by its event instead of a decoded click.
  PM.emitCustomEvent("settings:setting-clicked", { player, settingId: 389, handled: false });
  assert.equal(player.getPacketSender().getVarbit(12393), 1, "the prompt holds busy");
  assert.equal(player.getAttribute("agility.obstacle") ?? null, null, "still walking up");
  await until(() => player.getLocation().getX() === 2892, "across the pipe");
  await until(() => player.getAttribute("agility.obstacle") == null, "the crossing ends");
  assert.equal(player.getSkillManager().getExperience(core.Skill.AGILITY) - before, 10);
});

for (const [hp, roll] of [
  [6, "clean"], [6, "stuck"], [7, "clean"], [7, "stuck"], [80, "clean"], [80, "stuck"],
  [80, "locked"], [80, "capped"], [80, "interrupted"],
]) {
  test(`short crossing: Edgeville packet at ${hp} HP, ${roll} roll`, async (t) => {
    const stuck = roll !== "clean";
    const client = await shortcutClient([3149, 9906], 51);
    const { player } = client;
    player.setHitpoints(hp);
    if (roll === "locked") player.setAttribute(core.SkillManager.XP_LOCKED_ATTRIBUTE, true);
    if (roll === "capped") player.getSkillManager().setExperience(core.Skill.AGILITY, 200_000_000);
    const xp = () => player.getSkillManager().getExperience(core.Skill.AGILITY);
    const before = xp();
    const events = t.mock.method(PM, "emitCustomEvent");
    const messages = t.mock.method(player.getPacketSender(), "sendTypedMessage");
    const outcome = () => [
      player.getHitpoints(), xp() - before,
      events.mock.calls.filter(({ arguments: [name, event] }) =>
        name === "agility:obstacle" && event.player === player && event.objectId === 16511).length,
      events.mock.calls.filter(({ arguments: [name, event] }) =>
        name === "diary:task" && event.player === player && event.diary === "varrock" &&
        event.task === "squeeze-through-an-obstacle-pipe-in-edgeville-du").length,
      messages.mock.calls.filter(({ arguments: [type, text] }) =>
        type === core.ChatType.SPAM && text === "You get stuck...and have to force yourself through the pipe.").length,
    ];
    t.mock.method(Math, "random", () => stuck ? 0.999 : 0.1);
    clickLoc(client, { id: 16511, x: 3150, y: 9906 }, "Squeeze-through");
    await until(() => player.getLocation().getX() === 3152, "first squeeze");
    if (roll === "interrupted") {
      player.getAttribute("agility.obstacle").stop();
      await ticks(9);
      assert.deepEqual(outcome(), [hp, 0, 0, 0, 0]);
      return;
    }
    await ticks(6);
    assert.deepEqual(outcome(), [hp, 0, 0, 0, 0]);
    await ticks(1);
    assert.equal(player.getLocation().getX(), 3155);
    const expected = [stuck && hp > 6 ? hp - 6 : hp, ["locked", "capped"].includes(roll) ? 0 : 10, 1, 1, Number(stuck)];
    assert.deepEqual(outcome(), expected);
    await ticks(2);
    assert.deepEqual(outcome(), expected);
  });
}

for (const shutdown of [false, true]) {
  test(`short crossing: pipe ${shutdown ? "shutdown settles once" : "logout saves the approach without moving"}`, async (t) => {
    const client = await shortcutClient([2886, 9799], 70);
    const { player } = client;
    const xp = (actor) => actor.getSkillManager().getExperience(core.Skill.AGILITY);
    const before = xp(player);
    t.mock.method(Math, "random", () => 0.1);
    clickLoc(client, { id: 16509, x: 2887, y: 9799 }, "Squeeze-through");
    await until(() => player.getLocation().getX() === 2889, "inside pipe");
    if (shutdown) {
      const back = (await stopAndLogIn(client)).player;
      assert.deepEqual([back.getLocation().getX(), xp(back) - before], [2892, 10]);
    } else {
      const serial = player.getTeleportSerial();
      const move = t.mock.method(player, "moveTo");
      await leave(player);
      await saves().flush();
      assert.equal(saves().load(client.name).getPosition().getX(), 2886);
      assert.deepEqual([move.mock.callCount(), player.getTeleportSerial(), xp(player) - before], [0, serial, 0]);
    }
  });
}

const agilityXp = (player) => player.getSkillManager().getExperience(core.Skill.AGILITY);
const STUCK = "You get stuck...and have to force yourself through the pipe.";

/** Rolls the worst failure on a pipe and leaves the player on its middle tile, the outcome still to come. */
async function stuckInPipe(t, { hp = 80, id = 16511, at = [3149, 9906] } = {}) {
  const client = await shortcutClient(at, 99);
  const { name, player } = client;
  player.setHitpoints(hp);
  const before = agilityXp(player);
  const events = t.mock.method(PM, "emitCustomEvent");
  const messages = t.mock.method(player.getPacketSender(), "sendTypedMessage");
  const landed = [];
  const splat = player.addTickHit.bind(player);
  t.mock.method(player, "addTickHit", (hit) => { landed.push(hit.getDamage()); return splat(hit); });
  t.mock.method(Math, "random", () => 0.999);
  clickLoc(client, { id, x: at[0] + 1, y: at[1] }, "Squeeze-through");
  await until(() => player.getLocation().getX() === at[0] + 3, "inside the pipe");
  const seen = (event, match) => events.mock.calls.filter(({ arguments: [type, value] }) =>
    type === event && value.player?.getUsername() === name && match(value)).length;
  return {
    client,
    state: (actor) => [actor.getLocation().getX(), actor.getHitpoints(), agilityXp(actor) - before],
    saved: () => {
      const save = saves().load(name);
      return [save.getPosition().getX(), save.skills.level[core.Skill.HITPOINTS.getIndex()],
        save.skills.experience[core.Skill.AGILITY.getIndex()] - before];
    },
    outcome: () => ({
      crossed: seen("agility:obstacle", (event) => event.objectId === id),
      diary: seen("diary:task", (event) => event.task === "squeeze-through-an-obstacle-pipe-in-edgeville-du"),
      messages: messages.mock.calls.filter(({ arguments: [type, text] }) => type === core.ChatType.SPAM && text === STUCK).length,
      landed: [...landed],
    }),
  };
}

for (const cancelled of [false, true]) {
  for (const [hp, left, landed] of [[6, 6, []], [7, 1, [6]], [80, 74, [6]]]) {
    test(`short crossing: stuck Edgeville at ${hp} HP settles once, damage included, at a ${cancelled ? "cancelled" : "completed"} stop`, async (t) => {
      const { client, state, saved, outcome } = await stuckInPipe(t, { hp });
      const { player } = client;
      const expected = { crossed: 1, diary: 1, messages: 1, landed };
      assert.deepEqual([state(player), outcome()], [[3152, hp, 0], { crossed: 0, diary: 0, messages: 0, landed: [] }]);
      if (cancelled) {
        await stopCalledOff(t);
        assert.deepEqual(saved(), [3155, left, 10]);
        await ticks(11);
        assert.deepEqual([state(player), outcome()], [[3155, left, 10], expected]);
        assert.equal(player.getCombat().getHitQueue().hasPendingWork(), false);
        assert.equal(player.getMovementQueue().isMovementBlocked(), false);
        // What the next save has is what the player plays on with.
        saves().save(player, "autosave");
        assert.deepEqual(saved(), [3155, left, 10]);
      } else {
        const back = (await stopAndLogIn(client)).player;
        assert.deepEqual([state(back), outcome()], [[3155, left, 10], expected]);
      }
    });
  }

  test(`short crossing: stuck Edgeville returns to the approach unpaid when its damage cannot land before a ${cancelled ? "cancelled" : "completed"} stop`, async (t) => {
    const { client, state, saved, outcome } = await stuckInPipe(t);
    const { player } = client;
    t.mock.method(player.getCombat().getHitQueue(), "hasProcessed", () => false);
    let back = player;
    if (cancelled) {
      await stopCalledOff(t);
      assert.deepEqual(saved(), [3149, 80, 0]);
      await ticks(11);
    } else {
      back = (await stopAndLogIn(client)).player;
    }
    assert.deepEqual([state(back), outcome()], [[3149, 80, 0], { crossed: 0, diary: 0, messages: 0, landed: [] }]);
    assert.equal(back.getMovementQueue().isMovementBlocked(), false);
  });
}

test("short crossing: a logout while stuck in Edgeville saves the approach with no damage or credit", async (t) => {
  const { client, saved, outcome } = await stuckInPipe(t);
  await leave(client.player);
  await saves().flush();
  assert.deepEqual([saved(), outcome()], [[3149, 80, 0], { crossed: 0, diary: 0, messages: 0, landed: [] }]);
});

// Stuck in Taverley's pipe: the line, 1-6 damage and 10 XP on the last tick (rsprox.com 5249afcf t28454 and t32815,
// cf971890 t517 and t2756, and eight more). None is at 6 HP or fewer: that is Edgeville's rule.
for (const [hp, left, landed] of [[6, 6, []], [7, 1, [6]], [80, 74, [6]]]) {
  test(`short crossing: stuck Taverley at ${hp} HP is paid like a clean squeeze on the last tick`, async (t) => {
    const { client, state, outcome } = await stuckInPipe(t, { hp, id: 16509, at: [2886, 9799] });
    await ticks(6);
    assert.deepEqual([state(client.player), outcome()], [[2892, hp, 0], { crossed: 0, diary: 0, messages: 0, landed: [] }]);
    await ticks(1);
    const expected = [[2892, left, 10], { crossed: 1, diary: 0, messages: 1, landed }];
    assert.deepEqual([state(client.player), outcome()], expected);
    await ticks(2);
    assert.deepEqual([state(client.player), outcome()], expected);
  });
}

test("short crossing: a stop settles stuck Taverley as a whole, like Edgeville", async (t) => {
  const { client, state, outcome } = await stuckInPipe(t, { id: 16509, at: [2886, 9799] });
  await stopCalledOff(t);
  await ticks(11);
  assert.deepEqual([state(client.player), outcome()], [[2892, 74, 10], { crossed: 1, diary: 0, messages: 1, landed: [6] }]);
});

test("short crossing: a stop pays another obstacle's XP and landing but still skips its hit step", async (t) => {
  const client = await shortcutClient([3149, 9906], 99);
  const { player } = client;
  const before = agilityXp(player);
  ObstacleRunner.run({ player }, [{ wait: 5 }, { xp: 7 }, { hit: 5 }, { tele: [3148, 9906] }]);
  await ticks(1);
  await stopCalledOff(t);
  await ticks(3);
  assert.deepEqual([player.getLocation().getX(), player.getHitpoints(), agilityXp(player) - before], [3148, 80, 7]);
});
