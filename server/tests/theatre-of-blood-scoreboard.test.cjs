// Run after `yarn build`: node --test tests/theatre-of-blood-scoreboard.test.cjs
//
// The Theatre of Blood's scoreboard (loc 32987, interface 363) as rsprox.net 409 shows it (revision 231, a normal
// world, one read of the Normal tab): oploc1 t10753 from 3668,3217, the last step t10756, script 2524 [-1, -1], the
// board and its 26 texts t10758, and it closes on the tick the player walks off (t10790). No busy and no tab varbit is sent.
// Real plugins, real map, the client's own click packets, and the frames the client is sent.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/clean-hook-log.cjs");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Shared = require("../plugins/minigames/tob/Shared.TheatreOfBlood");
const Stats = require("../plugins/minigames/tob/Stats.TheatreOfBlood");

const BOARD = 32987, BOARD_AT = [3676, 3223], BESIDE = [3676, 3222];
const SCOREBOARD = 363;
let core, next = 5200;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...BOARD_AT);
  core.RegionManager.loadMapFiles(...LUMBRIDGE);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

// ServerPacketId (ServerPackets.ts) is a const enum, inlined at build time.
const OP = { VARBIT: 42, WIDGET_OPEN_SUB: 103, WIDGET_CLOSE_SUB: 104, WIDGET_SET_TEXT: 105, WIDGET_RUN_SCRIPT: 110, RUN_CLIENT_SCRIPT: 170 };
const MAINMODAL_OPEN = 2524, BUSY_VARBIT = 12393, TAB_VARBIT = 12270;

/** What a frame tells the client about the board, or null. Texts and scripts have a two-byte length after the opcode. */
function read(frame) {
  switch (frame[0]) {
    case OP.VARBIT: {
      const id = frame.readUInt16BE(1);
      return id === BUSY_VARBIT || id === TAB_VARBIT ? ["varbit", id, frame.readInt32BE(3)] : null;
    }
    case OP.WIDGET_RUN_SCRIPT:
    case OP.RUN_CLIENT_SCRIPT: {
      const wide = frame[0] === OP.WIDGET_RUN_SCRIPT;
      const id = wide ? frame.readInt32BE(3) : frame.readUInt16BE(3), at = wide ? 7 : 5;
      // Two ints, each after its type.
      return id === MAINMODAL_OPEN ? ["script", id, frame.readInt32BE(at + 2), frame.readInt32BE(at + 7)] : null;
    }
    case OP.WIDGET_OPEN_SUB: return ["open", frame.readUInt16BE(7), frame.readUInt16BE(3), frame.readUInt16BE(5)];
    case OP.WIDGET_CLOSE_SUB: return ["close", frame.readUInt16BE(1), frame.readUInt16BE(3)];
    case OP.WIDGET_SET_TEXT: {
      if (frame.readUInt16BE(3) !== SCOREBOARD) return null;
      return ["text", SCOREBOARD, frame.readUInt16BE(5), frame.subarray(7, frame.indexOf(0, 7)).toString("latin1")];
    }
    default: return null;
  }
}

/** A real Player in the World beside the board, and every frame its client is sent. */
function actor(t, at = BESIDE) {
  const listeners = [];
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", connected: true,
    isOpen() { return this.connected; },
    send() { return this.connected; },
    disconnect() { this.close(); },
    onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (!this.connected) return;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
  };
  const session = new PlayerSession(channel);
  const p = new Player(session);
  p.setUsername("tobboard" + next++);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(at[0], at[1], 0));
  assert.equal(core.World.getPlayers().add(p), true);
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  session.setTurnPacketProcessor(() => c.processTurnPackets()); // clicks run in the player's own turn, as in the game
  const f = { p, c, channel, sent: [] };
  const sendClientPacket = session.sendClientPacket.bind(session);
  t.mock.method(session, "sendClientPacket", (frame) => {
    const seen = read(frame);
    if (seen) f.sent.push(seen);
    return sendClientPacket(frame);
  });
  t.after(() => {
    core.TaskManager.cancelTasks(p.getIndex());
    if (p.isRegistered()) core.World.getPlayers().removes(p);
  });
  ticks(1);
  p.needsPlacement = false;
  f.sent.length = 0;
  return f;
}

function ticks(n) {
  for (let i = 0; i < n; i++) core.World.process();
}

const send = (f, packet) => f.c.dispatch([packet]);

const xy = (f) => [f.p.getLocation().getX(), f.p.getLocation().getY()];
const click = (f) => send(f, { type: "object_option", id: BOARD, x: BOARD_AT[0], y: BOARD_AT[1], clickType: 1 });
const walk = (f, x, y) => send(f, { type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false });
const opened = (f) => f.sent.filter(([kind, id]) => kind === "open" && id === SCOREBOARD).length;
const cells = (f) => Object.fromEntries(f.sent.filter(([kind, group]) => kind === "text" && group === SCOREBOARD).map(([, , id, value]) => [id, value]));

/** The recording's best times for the world, sizes 1-5 (components 49-50, 53-54, ...): ticks, and as the board writes them. */
const WORLD_TIMES = [
  { overall: 4133, challenge: 3652, text: ["41:19.80", "36:31.20"] },
  { overall: 2121, challenge: 1881, text: ["21:12.60", "18:48.60"] },
  { overall: 1586, challenge: 1360, text: ["15:51.60", "13:36.00"] },
  { overall: 1463, challenge: 1217, text: ["14:37.80", "12:10.20"] },
  { overall: 1365, challenge: 1166, text: ["13:39.00", "11:39.60"] },
];
const WORLD = { normal: { attempts: 1234, deaths: 1101 }, entry: { attempts: 41, deaths: 22 }, hard: { attempts: 31, deaths: 12 } };
const MODES = ["normal", "entry", "hard"];

/** The world's totals: another raider's raids, through the raid's own events. */
function seedWorld(raider) {
  MODES.forEach((mode, n) => {
    const raid = { mode, members: new Map(), raiders: () => [], failedTasks: new Set(), hadDeath: true, taskLive: () => false };
    for (let i = 0; i < WORLD[mode].attempts; i++) PM.emitCustomEvent("tob:raid-entered", { raid, player: raider });
    for (let i = 0; i < WORLD[mode].deaths; i++) PM.emitCustomEvent("tob:player-died", { raid, player: raider });
    WORLD_TIMES.forEach(({ overall, challenge }, size) => {
      PM.emitCustomEvent("tob:raid-won", { raid: { ...raid, size: size + 1, overallTicks: overall + n * 100, totalTicks: challenge + n * 100 }, player: raider, wave: "" });
    });
  });
}

/** The reader's own records, different in every cell and mode; none solo, as in the recording. */
function ownRecords() {
  return Object.fromEntries(MODES.map((mode, n) => [mode, {
    attempts: 2345 + n, completions: 1678 + n, deaths: 3456 + n,
    overall: { 2: 5000 + n, 3: 5100 + n, 4: 5200 + n, 5: 5300 + n },
    challenge: { 2: 4000 + n, 3: 4100 + n, 4: 4200 + n, 5: 4300 + n },
  }]));
}

test("every cell of the board: Personal and Global where their headings are, on each mode's records (409 t10758)", async (t) => {
  seedWorld(actor(t).p);
  // By component, the headings' columns: 41 Personal, 42 Global; from 47 on, Personal then Global, each Overall then Challenge.
  const expected = {
    normal: {
      41: "2,345", 42: "1,234", 43: "1,678", 44: "5", 45: "3,456", 46: "1,101",
      47: "-", 48: "-", 49: "41:19.80", 50: "36:31.20",
      51: "50:00.00", 52: "40:00.00", 53: "21:12.60", 54: "18:48.60",
      55: "51:00.00", 56: "41:00.00", 57: "15:51.60", 58: "13:36.00",
      59: "52:00.00", 60: "42:00.00", 61: "14:37.80", 62: "12:10.20",
      63: "53:00.00", 64: "43:00.00", 65: "13:39.00", 66: "11:39.60",
    },
    entry: {
      41: "2,346", 42: "41", 43: "1,679", 44: "5", 45: "3,457", 46: "22",
      47: "-", 48: "-", 49: "42:19.80", 50: "37:31.20",
      51: "50:00.60", 52: "40:00.60", 53: "22:12.60", 54: "19:48.60",
      55: "51:00.60", 56: "41:00.60", 57: "16:51.60", 58: "14:36.00",
      59: "52:00.60", 60: "42:00.60", 61: "15:37.80", 62: "13:10.20",
      63: "53:00.60", 64: "43:00.60", 65: "14:39.00", 66: "12:39.60",
    },
    hard: {
      41: "2,347", 42: "31", 43: "1,680", 44: "5", 45: "3,458", 46: "12",
      47: "-", 48: "-", 49: "43:19.80", 50: "38:31.20",
      51: "50:01.20", 52: "40:01.20", 53: "23:12.60", 54: "20:48.60",
      55: "51:01.20", 56: "41:01.20", 57: "17:51.60", 58: "15:36.00",
      59: "52:01.20", 60: "42:01.20", 61: "16:37.80", 62: "14:10.20",
      63: "53:01.20", 64: "43:01.20", 65: "15:39.00", 66: "13:39.60",
    },
  };
  for (const [tab, mode] of MODES.entries()) {
    const f = actor(t);
    f.p.setAttribute(Stats.ATTR_STATS, ownRecords());
    // Which tab's button sets which value is not recorded, so the mode is set by the varbit the board reads.
    f.p.getPacketSender().sendVarbit(TAB_VARBIT, tab);
    f.sent.length = 0;
    await click(f);
    ticks(2);
    assert.deepEqual(cells(f), expected[mode], mode);
  }
});

test("counts of a thousand and more have separators (409 t10758: \"16,974,465\")", async (t) => {
  const f = actor(t);
  f.p.setAttribute(Stats.ATTR_STATS, { normal: { attempts: 16974465, completions: 1000, deaths: 999, overall: {}, challenge: {} } });
  await click(f);
  ticks(2);
  const row = cells(f);
  assert.deepEqual([row[41], row[43], row[45]], ["16,974,465", "1,000", "999"]);
});

test("the board is sent in the recorded order: script 2524, the board, its texts; no busy and no tab varbit", async (t) => {
  const f = actor(t);
  await click(f);
  ticks(2);
  assert.deepEqual(f.sent.slice(0, 2), [["script", MAINMODAL_OPEN, -1, -1], ["open", SCOREBOARD, 161, 16]]);
  assert.deepEqual(f.sent.slice(2).map(([kind, , id]) => [kind, id]),
    [42, 41, 44, 43, 46, 45, ...Array.from({ length: 20 }, (_, n) => 47 + n)].map((id) => ["text", id]));
});

/** Runs to the board from where 409's player clicked it; stops on the tick of the last step. */
async function walkUp(f) {
  f.p.setRunning(true);
  await click(f);
  let last = null;
  for (let tick = 0; tick < 12; tick++) {
    ticks(1);
    if (String(xy(f)) === String(last)) assert.fail(`stopped at ${last} before the board`);
    last = xy(f);
    if (String(last) === String(BESIDE)) return tick;
  }
  return assert.fail(`never at the board, last at ${last}`);
}
const FROM = [3668, 3217];

test("walked up to, the board opens two ticks after the last step; from beside it, on the next tick (409 t10753-10758)", async (t) => {
  const f = actor(t, FROM);
  assert.equal(await walkUp(f), 3, "four ticks of running, t10753-10756");
  assert.equal(opened(f), 0);
  ticks(1);
  assert.equal(opened(f), 0, "t10757: turned to the board");
  ticks(1);
  assert.equal(opened(f), 1, "t10758");
  const beside = actor(t);
  await click(beside);
  ticks(1);
  assert.equal(opened(beside), 1, "nothing to wait for");
});

test("walking off closes the board on the tick of the step (409 t10790)", async (t) => {
  const f = actor(t);
  await click(f);
  ticks(2);
  f.sent.length = 0;
  await walk(f, 3672, 3222);
  ticks(1);
  assert.notDeepEqual(xy(f), BESIDE);
  assert.deepEqual(f.sent.filter(([kind]) => kind === "close"), [["close", 161, 16]]);
  assert.equal(f.p.getInterfaceId(), -1);
});

const equipmentStats = (f) => send(f, { type: "widget_action", widgetId: (387 << 16) | 1, groupId: 387, childId: 1, buttonNum: 1, simple: true });
const WINDOWS = [
  ["the bank", (f) => f.p.getBank(0).open(), 12],
  ["Equipment stats", equipmentStats, 84],
];
for (const [how, open, group] of WINDOWS) {
  test(`${how} over the open board stays open, with nothing more of the board`, async (t) => {
    const f = actor(t);
    await click(f);
    ticks(2);
    f.sent.length = 0;
    await open(f);
    ticks(4);
    assert.equal(f.p.getInterfaceId(), group);
    assert.deepEqual(f.sent.filter(([, id]) => id === SCOREBOARD), []);
  });
}

const LUMBRIDGE = [3222, 3218];
for (const [how, leave] of [
  ["a teleport", (f) => f.p.moveTo(new core.Location(...LUMBRIDGE, 0))],
  ["a same-tile moveTo", (f) => f.p.moveTo(f.p.getLocation().clone())],
  ["a real death", (f) => { f.p.setHitpoints(0); f.p.appendDeath(); }],
  ["a tile's move", (f) => f.p.moveTo(new core.Location(3675, 3222, 0))],
  ["a forced move", (f) => f.p.setForceMovement(new core.ForceMovement(f.p.getLocation().clone(), new core.Location(0, -1), 0, 60, 0, 819))],
  ["a logout", (f) => send(f, { type: "logout" })],
]) {
  test(`${how} in the wait: the board never opens`, async (t) => {
    const f = actor(t, FROM);
    await walkUp(f);
    ticks(1);
    assert.equal(opened(f), 0, "still waiting");
    await leave(f);
    ticks(6);
    if (how === "a logout") assert.equal(f.p.isRegistered(), false);
    assert.equal(opened(f), 0);
  });
}

for (const [how, leave] of [
  ["a socket disconnect", (f) => f.channel.close()],
  ["requestLogout", (f) => f.p.requestLogout()],
]) {
  test(`${how} in the wait: the board never opens`, async (t) => {
    const f = actor(t, FROM);
    await walkUp(f);
    ticks(1);
    assert.equal(opened(f), 0);
    f.p.getForcedLogoutTimer().start(0);
    leave(f);
    assert.ok(core.World.getRemovePlayerQueue().includes(f.p));
    ticks(4);
    assert.equal(f.p.isRegistered(), false);
    assert.equal(opened(f), 0);
    assert.deepEqual(cells(f), {});
  });
}

for (const type of ["NORMAL", "TELE_TAB"]) {
  test(`a ${type} teleport in the wait cancels the board before landing`, async (t) => {
    const f = actor(t, FROM);
    await walkUp(f);
    ticks(1);
    core.TeleportHandler.teleport(f.p, new core.Location(...LUMBRIDGE, 0), core.TeleportType[type], false);
    assert.ok(f.p.isTeleportingReturn());
    assert.deepEqual(xy(f), BESIDE);
    ticks(6);
    assert.deepEqual(xy(f), LUMBRIDGE);
    assert.equal(opened(f), 0);
  });
}

for (const [how, interrupt, start] of [
  ["teleport", (p) => p.moveTo(new core.Location(...LUMBRIDGE, 0)), LUMBRIDGE],
  ["bank", (p) => p.getBank(0).open(), BESIDE],
]) {
  test(`a walk on the resolving tick works after a ${how} interrupts the wait`, async (t) => {
    const f = actor(t, FROM);
    await walkUp(f);
    // Interrupt after the Read queues its task but before world sync places a teleported player.
    // A moveTo between ticks would block walking independently of the board (MovementQueue).
    const turn = f.p.process.bind(f.p);
    t.mock.method(f.p, "process", () => { turn(); interrupt(f.p); }, { times: 1 });
    ticks(1);
    assert.deepEqual(xy(f), start);
    if (how === "bank") assert.equal(f.p.getInterfaceId(), 12);
    await walk(f, start[0] - 2, start[1]);
    ticks(1);
    assert.equal(opened(f), 0);
    assert.notDeepEqual(xy(f), start);
  });
}

const MAIN_MODAL = (161 << 16) | 16;
for (const [what, open, intact] of [
  ...[0, 3].map((type) => [`type ${type} modal`, (p, s) => s.sendSubInterface(MAIN_MODAL, 94, type), (p, s) => s.isSubInterfaceOpen(94)]),
  ["creation menu", (p, s) => s.sendCreationMenu(new core.CreationMenu("Make?", [core.ItemIdentifiers.LOGS], { execute() {} })),
    (p, s) => p.getCreationMenu() && s.isSubInterfaceOpen(270)],
  ["amount prompt", (p, s) => { p.setEnteredAmountAction({ execute() {} }); s.sendEnterAmountPrompt("Amount?"); }, (p) => p.getEnteredAmountAction()],
  ["text prompt", (p, s) => { p.setEnteredSyntaxAction({ execute() {} }); s.sendEnterInputPrompt("Name?"); }, (p) => p.getEnteredSyntaxAction()],
  ["statement", (p) => Shared.statement(p, "Hello."), (p, s) => s.getChatboxGroupId() === 229],
  ["options", (p) => Shared.options(p, "Continue?", "Yes", () => {}, "No", () => {}), (p, s) => s.getChatboxGroupId() === 219],
]) {
  test(`${what} opened in the wait stays open without the board`, async (t) => {
    const f = actor(t, FROM);
    await walkUp(f);
    ticks(1);
    const sender = f.p.getPacketSender();
    open(f.p, sender);
    assert.ok(intact(f.p, sender));
    ticks(3);
    assert.equal(opened(f), 0);
    assert.ok(intact(f.p, sender));
  });
}

test("a second Read as the player arrives opens the board once", async (t) => {
  const f = actor(t, FROM);
  await walkUp(f);
  await click(f);
  ticks(5);
  assert.equal(opened(f), 1);
  assert.equal(f.p.getInterfaceId(), SCOREBOARD);
});

test("clicks in the wait: a walk is ignored, a second Read opens it once, and the next click works", async (t) => {
  const f = actor(t, FROM);
  await walkUp(f);
  ticks(1);
  await click(f);
  await walk(f, 3672, 3222);
  ticks(3);
  assert.equal(opened(f), 1);
  assert.equal(f.p.getInterfaceId(), SCOREBOARD, "still open");
  assert.deepEqual(xy(f), BESIDE);
  await walk(f, 3672, 3222);
  ticks(2);
  assert.equal(f.p.getInterfaceId(), -1);
  assert.notDeepEqual(xy(f), BESIDE);
});

for (const [how, open, group] of WINDOWS) {
  test(`${how} opened in the wait stays open, and Escape leaves nothing behind`, async (t) => {
    const f = actor(t, FROM);
    await walkUp(f);
    ticks(1);
    await open(f);
    // Process the widget after Read has scheduled its wait, before the next world tick runs it.
    if (open === equipmentStats) f.c.processTurnPackets();
    assert.equal(f.p.getInterfaceId(), group);
    ticks(3);
    assert.equal(opened(f), 0);
    assert.equal(f.p.getInterfaceId(), group);
    await send(f, { type: "interface_close" });
    ticks(1);
    assert.equal(f.p.getInterfaceId(), -1);
    assert.equal(f.p.getPacketSender().getVarbit(BUSY_VARBIT), 0);
    assert.equal(f.p.getStatus(), core.PlayerStatus.NONE);
  });
}

test("Escape closes the board, and a second Read sends every cell again", async (t) => {
  const f = actor(t);
  await click(f);
  ticks(2);
  const first = cells(f);
  await send(f, { type: "interface_close" });
  ticks(1);
  assert.equal(f.p.getInterfaceId(), -1);
  f.sent.length = 0;
  await click(f);
  ticks(2);
  assert.equal(Object.keys(first).length, 26);
  assert.deepEqual(cells(f), first);
});
