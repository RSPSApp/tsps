// Run after `yarn build`: node --test tests/games-room-shutdown.test.cjs
// A server stop saves players without their logout hooks (docs/player-saves.md). What an activity holds for them then
// is in that save, and nothing is given twice when the stop is called off. Real client messages, the real shutdown,
// SQLite saves, logins and game engine, with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("games-room-shutdown");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, beforeEach, afterEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

let core, engine, exit;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
beforeEach((t) => {
  // The process lives on here after a stop, so it may not end and the world keeps its objects and NPCs.
  exit = t.mock.method(process, "exit", () => {});
  t.mock.method(core.ObjectManager, "removePluginObjects", () => 0);
  t.mock.method(PM, "removeUnownedPluginNpcs", () => 0);
  t.mock.method(World, "shufflePlayerProcessOrder", () => {}); // Players are handled in login order, not in a random one.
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
  const client = connect(`activity${next++}`, null);
  const { player } = client;
  const skill = core.Skill.HITPOINTS;
  player.getSkillManager().setExperience(skill, core.SkillManager.getExperienceForLevel(80)).setMaxLevels(skill, 80, false).setCurrentLevel(skill, 80, false);
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(at[0], at[1], true);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  await ticks(2);
  return client;
}

for (const cancelled of [true, false]) test(`Games Room lifecycle: ${cancelled ? "cancelled" : "completed"} shutdown frees both boards and the table`, async (t) => {
  const room = require("../plugins/minigames/gamesroom/Runtime.GamesRoom");
  const access = require("../plugins/minigames/gamesroom/Access.GamesRoom");
  const a = await enter({ at: [2200, 4960, 0] }), b = await enter({ at: [2201, 4960, 0] });
  async function send(client, packet) {
    await client.connection.dispatch([packet]);
    await ticks(2);
  }
  async function click(client, name) {
    const widgetId = core.CacheDefinitions.getComponentId(name);
    await send(client, { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1 });
  }
  async function start() {
    await send(a, { type: "player_option", index: b.player.getIndex(), option: 4 });
    if (a.player.getInterfaceId() === core.CacheDefinitions.getInterfaceId("boardgames_challenge")) {
      await click(a, "boardgames_challenge:runelink");
      await click(a, "boardgames_challenge:select");
    }
    await click(a, "boardgames_runelink_options:challenge");
    await send(b, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 });
    await click(b, "boardgames_runelink_options:challenge");
    const match = room.matchOf(a.player);
    assert.ok(match && room.matchOf(b.player) === match);
    return match;
  }
  const match = await start();
  const reasons = [];
  const options = cancelled ? {
    afterPersist() { throw new Error("cancel games stop"); },
    onCancelled(reason) { reasons.push(reason); },
  } : {};
  const report = console.error;
  const log = t.mock.method(console, "error", (...args) => {
    if (args[1]?.message !== "cancel games stop") report(...args);
  });
  try { await Server.gracefulShutdown("test", "exit", options); }
  finally { log.mock.restore(); }
  if (cancelled) assert.match(reasons.join(), /cancel games stop/);
  assert.equal(exit.mock.callCount(), cancelled ? 0 : 1);
  assert.equal(match.finished, true);
  assert.equal(match.state.result.winner, null);
  for (const { player, name } of [a, b]) {
    assert.equal(room.matchOf(player), undefined);
    assert.equal(player.getInterfaceId(), -1);
    assert.equal(player.getRenderAnimations(), null);
    assert.equal(access.roomGame(saves().load(name).getPosition()), "runelink");
  }
  if (cancelled) {
    await ticks(2);
    const next = await start();
    assert.equal(next.allocation.table, match.allocation.table);
    await click(a, "boardgames_runelink:resign");
  }
});

test("Games Room lifecycle: a notice ends no game, and a notice, a side panel or a look at the settings drops no challenge", async () => {
  const room = require("../plugins/minigames/gamesroom/Runtime.GamesRoom");
  const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
  const { ClientPacketId } = require("../dist/net/protocol/NativeClientPackets");
  const a = await enter({ at: [2200, 4960, 0] }), b = await enter({ at: [2201, 4960, 0] });
  const component = (name) => core.CacheDefinitions.getComponentId(name);
  const showing = (client, name) => client.player.getInterfaceId() === component(name) >>> 16;
  async function click(client, name) {
    const frame = Buffer.alloc(9);
    frame[0] = ClientPacketId.IF_BUTTON1;
    frame.writeInt32BE(component(name), 1);
    frame.writeInt32BE(-1, 5);
    await client.connection.dispatch(decodeClientPackets(frame));
    await ticks(2);
  }
  async function send(client, packet) {
    await client.connection.dispatch([packet]);
    await ticks(2);
  }
  const challenge = (from, to) => send(from, { type: "player_option", index: to.player.getIndex(), option: 4 });
  const chat = (client) => client.player.getPacketSender().getChatboxGroupId();
  const LOCKED_PRAYER = "prayerbook:prayer27", NOTICE = 229; // Its notice opens in the chatbox and leaves the board up.

  // The other player looks at All Settings and their equipment while the challenger is still picking a game.
  await challenge(a, b);
  for (const window of ["settings_side:settings_open", "wornitems:equipment"]) {
    await click(b, window);
    assert.ok(b.player.getInterfaceId() > 0);
    await send(b, { type: "interface_close" });
  }
  assert.ok(showing(a, "boardgames_challenge:select"));
  await click(a, "boardgames_challenge:runelink");
  await click(a, "boardgames_challenge:select");
  // They are reading a notice when the challenge arrives: it stays, and so does the challenge.
  await click(b, LOCKED_PRAYER);
  assert.equal(chat(b), NOTICE);
  await click(a, "boardgames_runelink_options:challenge");
  assert.equal(chat(b), NOTICE);
  assert.ok(room.invitation(a.player, b.player));
  // The challenger waits with a notice up, then with the house options panel open.
  await click(a, LOCKED_PRAYER);
  await click(a, "settings_side:houseoptions");
  assert.ok(room.invitation(a.player, b.player));
  await challenge(b, a);
  await click(b, "boardgames_runelink_options:challenge");
  const match = room.matchOf(a.player);
  assert.ok(match && room.matchOf(b.player) === match);
  for (const client of [a, b]) {
    assert.equal(chat(client), -1);
    await click(client, LOCKED_PRAYER);
    assert.equal(chat(client), NOTICE);
  }
  assert.equal(match.state.result, null);
  const turn = match.players[match.state.turn] === a.player ? a : b;
  await click(turn, "boardgames_runelink:column0");
  assert.equal(match.turns, 1);
  await click(turn, "boardgames_runelink:resign");
  assert.equal(match.state.result.reason, "Resigned.");
});

// A swing of the bullroarer, a dossier read and bones buried each hold the player for some ticks. Official client bytes.
const HOLDS = { "a bullroarer": [716, 2], "a dossier": [9589, 2], "buried bones": [610, 1] };
const ENDINGS = [
  ...Object.keys(HOLDS).flatMap((held) => [[held, "one", "runelink"], [held, "both", "runelink"]]),
  ["a dossier", "one, the other leaving", "runelink"], ["buried bones", "one, the other leaving", "runelink"],
  ...["draughts", "runesquares", "runeversi"].map((game) => ["a bullroarer", "both", game]),
];
for (const [held, who, game] of ENDINGS) test(`Games Room lifecycle: a game of ${game} that ends with ${held} holding ${who} keeps the result and the pairing`, async () => {
  const room = require("../plugins/minigames/gamesroom/Runtime.GamesRoom");
  const access = require("../plugins/minigames/gamesroom/Access.GamesRoom");
  const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
  const component = (name) => core.CacheDefinitions.getComponentId(name);
  const button = (uid, slot = -1, item = -1, option = 1) => {
    const frame = Buffer.alloc(10);
    frame[0] = 0x5b; // rev241 IF_BUTTONX
    frame.writeInt32BE(uid, 1); frame.writeInt16BE(slot, 5); frame.writeInt16BE(item, 7); frame[9] = option;
    return decodeClientPackets(frame);
  };
  const challenge = (from, to) => from.connection.dispatch([{ type: "player_option", index: to.player.getIndex(), option: 4 }]);
  const click = async (client, name) => { await client.connection.dispatch(button(component(name))); await ticks(2); };
  const a = await enter({ at: [2200, 4960, 0] }), b = await enter({ at: [2201, 4960, 0] }), c = await enter({ at: [2202, 4960, 0] });
  await challenge(a, b); await ticks(2);
  await click(a, `boardgames_challenge:${game}`);
  await click(a, "boardgames_challenge:select");
  await click(a, `boardgames_${game}_options:challenge`);
  await b.connection.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 }]); await ticks(2);
  await click(b, `boardgames_${game}_options:challenge`);
  const match = room.matchOf(a.player), board = core.CacheDefinitions.getInterfaceId(`boardgames_${game}`);
  assert.ok(match && match === room.matchOf(b.player));
  const back = access.gameRoom(game, 0);
  c.player.moveTo(new core.Location(back.getX() + 1, back.getY(), 0)); await ticks(2);

  const holding = who === "both" ? [a, b] : [a], blocked = ({ player }) => player.getMovementQueue().isMovementBlocked();
  for (const client of holding) {
    const [item, option] = HOLDS[held];
    client.player.getInventory().addItem(new core.Item(item, 1));
    await client.connection.dispatch(button(149 << 16, 0, item, option));
  }
  if (who.includes("leaving")) {
    await ticks(1); // A lost connection is handled before the clicks of its tick: the hold is on by then.
    b.player.getSession().getChannel().close();
  } else await b.connection.dispatch(button(component(`boardgames_${game}:resign`)));
  await ticks(1);
  assert.ok(match.finished);
  assert.ok(holding.every(blocked), "held as the game ends");
  assert.ok(holding.every(({ player }) => player.getLocation().equals(match.seats[match.players.indexOf(player)])), "still on the stool");
  const said = c.player.sendMessage = ((send) => { const fn = (text) => { fn.lines.push(String(text)); return send(text); }; fn.lines = []; return fn; })(c.player.sendMessage.bind(c.player));
  const outsider = async (to, refused) => {
    said.lines.length = 0;
    await challenge(c, to); await ticks(1);
    assert.equal(said.lines.includes("That player is unavailable for a game."), refused);
    assert.equal(c.player.getInterfaceId() > 0, !refused);
    c.player.getPacketSender().sendInterfaceRemoval();
  };
  if (who === "one") await outsider(b, true); // The one who is free is in the room already.
  const stays = who.includes("leaving") ? [a] : [a, b];
  for (let i = 0; i < 5; i++) {
    for (const client of stays) assert.equal(client.player.getInterfaceId(), board, `the result stays, tick ${i}`);
    await ticks(1);
  }
  for (let i = 0; i < 12 && holding.some(blocked); i++) await ticks(1);
  await ticks(1);
  for (const client of stays) {
    assert.equal(access.roomGame(client.player.getLocation()), game);
    // The dossier closes every window as it burns, on main too.
    if (held !== "a dossier" || !holding.includes(client)) assert.equal(client.player.getInterfaceId(), board, "the result stays");
    await outsider(client, stays.length === 2);
  }
  if (stays.length === 2) {
    await challenge(a, b); await ticks(1);
    assert.equal(a.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId(`boardgames_${game}_options`), "a rematch can be asked");
  }
  const last = stays.at(-1);
  if (last.player.getInterfaceId() !== board) return;
  await click(last, `boardgames_${game}:close`);
  assert.equal(last.player.getInterfaceId(), -1);
});

/** Three or more players in the lobby, real packets. `asks` lists whose question came up for B, in order. */
async function lobby(t, count) {
  const room = require("../plugins/minigames/gamesroom/Runtime.GamesRoom");
  const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
  const component = (name) => core.CacheDefinitions.getComponentId(name);
  const clients = [];
  for (let i = 0; i < count; i++) clients.push(await enter({ at: [2200 + i, 4960, 0] }));
  const [b, ...challengers] = clients;
  const said = new Map();
  for (const { player } of clients) {
    const send = player.sendMessage.bind(player), lines = [];
    said.set(player, lines);
    player.sendMessage = (text) => { lines.push(String(text)); return send(text); };
  }
  let questions = 0;
  const show = core.MultiChatboxPrompt.showPrompt;
  t.mock.method(core.MultiChatboxPrompt, "showPrompt", function (name, player, ...rest) {
    if (name === "GamesRoom" && player === b.player) questions++;
    return show.call(this, name, player, ...rest);
  });
  const send = async (client, packet, wait = 2) => { await client.connection.dispatch([packet]); await ticks(wait); };
  const click = async (client, name) => {
    const frame = Buffer.alloc(10);
    frame[0] = 0x5b; // rev241 IF_BUTTONX
    frame.writeInt32BE(component(name), 1); frame.writeInt16BE(-1, 5); frame.writeInt16BE(-1, 7); frame[9] = 1;
    await client.connection.dispatch(decodeClientPackets(frame));
    await ticks(2);
  };
  const option = (from, to) => send(from, { type: "player_option", index: to.player.getIndex(), option: 4 });
  const pick = async (from) => {
    await click(from, "boardgames_challenge:runelink");
    await click(from, "boardgames_challenge:select");
    await click(from, "boardgames_runelink_options:challenge");
  };
  return {
    b, challengers, room, said, click, option, pick,
    challenge: async (from, to = b) => { await option(from, to); await pick(from); assert.ok(room.invitation(from.player, to.player)); },
    note: async () => { await click(b, "prayerbook:prayer27"); assert.equal(b.player.getPacketSender().getChatboxGroupId(), 229); },
    close: () => send(b, { type: "interface_close" }),
    answer: (childIndex) => send(b, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex }),
    asked: () => !!core.MultiChatboxPrompt.getPending(b.player),
    questions: () => questions,
    declined: (client) => said.get(client.player).some((line) => line.endsWith("declined your challenge.")),
  };
}

test("Games Room lifecycle: a second challenger is asked after the first question was replaced", async (t) => {
  const { challengers: [a, c], ...l } = await lobby(t, 3);
  await l.challenge(a);
  assert.equal(l.asked(), true);
  await l.note();
  await l.challenge(c);
  assert.equal(l.asked(), false, "the note stays");
  await l.close();
  assert.equal(l.asked(), true);
  await l.answer(2);
  assert.deepEqual([l.declined(a), l.declined(c)], [false, true], "it was the second challenger's");
  await ticks(3);
  assert.equal(l.asked(), false, "the replaced question does not come back");
  assert.equal(l.questions(), 2);
});

test("Games Room lifecycle: a second challenger is asked after the first question was closed", async (t) => {
  const { challengers: [a, c], ...l } = await lobby(t, 3);
  await l.challenge(a);
  await l.close();
  assert.equal(l.asked(), false);
  await l.note();
  await l.challenge(c);
  await l.close();
  assert.equal(l.asked(), true);
  await l.answer(1);
  await l.click(l.b, "boardgames_runelink_options:challenge");
  assert.ok(l.room.matchOf(c.player) && l.room.matchOf(c.player) === l.room.matchOf(l.b.player));
  assert.equal(l.room.matchOf(a.player), undefined);
  assert.equal(l.questions(), 2);
});

test("Games Room lifecycle: three challengers of a player reading a note are asked one after another, each once", async (t) => {
  const { challengers, ...l } = await lobby(t, 4);
  await l.note();
  for (const client of challengers) await l.challenge(client);
  assert.equal(l.questions(), 0);
  await l.close();
  for (let i = 1; i <= 3; i++) {
    assert.equal(l.asked(), true, `question ${i}`);
    await ticks(3);
    assert.equal(l.questions(), i, "it stays until it is answered or closed");
    await l.close();
  }
  await ticks(5);
  assert.equal(l.asked(), false);
  assert.equal(l.questions(), 3, "a closed question does not come back");
  for (const client of challengers) assert.ok(l.room.invitation(client.player, l.b.player), "the challenge itself still stands");
  await l.option(l.b, challengers[0]);
  await l.click(l.b, "boardgames_runelink_options:challenge");
  assert.ok(l.room.matchOf(challengers[0].player));
});

const FIRST = {
  "is declined": async (l) => { await l.answer(2); },
  "ends with its challenger logging out": async (l, a) => { await leave(a.player); await ticks(1); },
  "ends with its challenger walking out of reach": async (l, a) => { a.player.moveTo(new core.Location(2230, 4960, 0)); await ticks(2); },
};
for (const [how, end] of Object.entries(FIRST)) test(`Games Room lifecycle: a waiting challenger is asked when the first question ${how}`, async (t) => {
  const { challengers: [a, c], ...l } = await lobby(t, 3);
  await l.note();
  await l.challenge(a);
  await l.challenge(c);
  await l.close();
  assert.equal(l.questions(), 1);
  await end(l, a);
  assert.equal(l.room.invitation(a.player, l.b.player), undefined);
  assert.equal(l.asked(), true);
  assert.equal(l.questions(), 2);
  await l.answer(2);
  assert.equal(l.declined(c), true);
});

test("Games Room lifecycle: a waiting challenger who leaves is not asked about", async (t) => {
  const { challengers: [a, c], ...l } = await lobby(t, 3);
  await l.note();
  await l.challenge(a);
  await l.challenge(c);
  await leave(a.player);
  await l.close();
  assert.equal(l.questions(), 1);
  await l.answer(2);
  assert.equal(l.declined(c), true);
});

test("Games Room lifecycle: a challenger is asked about beside a game menu opened after the first question", async (t) => {
  const { challengers: [a, c], ...l } = await lobby(t, 3);
  await l.note();
  await l.challenge(a);
  await l.challenge(c);
  await l.close();
  await l.answer(1); // The first challenger's options are open now.
  const options = core.CacheDefinitions.getInterfaceId("boardgames_runelink_options");
  assert.equal(l.b.player.getInterfaceId(), options);
  assert.equal(l.asked(), true);
  assert.equal(l.questions(), 2);
  await l.answer(1); // Any answer in the chatbox closes the window beside it, on main too.
  assert.equal(l.b.player.getInterfaceId(), options);
  await l.click(l.b, "boardgames_runelink_options:challenge");
  assert.ok(l.room.matchOf(c.player) && l.room.matchOf(c.player) === l.room.matchOf(l.b.player));
  assert.equal(l.questions(), 2);
});

test("Games Room lifecycle: a waiting challenge that is accepted with Challenge is not asked as well", async (t) => {
  const { challengers: [a], ...l } = await lobby(t, 2);
  await l.note();
  await l.challenge(a);
  await l.option(l.b, a);
  assert.equal(l.b.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId("boardgames_runelink_options"));
  await ticks(3);
  assert.equal(l.questions(), 0);
  await l.click(l.b, "boardgames_runelink_options:challenge");
  assert.ok(l.room.matchOf(a.player));
});

test("Games Room lifecycle: a second challenger is asked beside the options of an older challenge, and a challenge in the other direction still works", async (t) => {
  const { challengers: [a, c], ...l } = await lobby(t, 3);
  await l.challenge(a);
  await l.note();
  await l.challenge(c);
  await l.option(l.b, a); // The older challenge: its options open, and the note goes.
  assert.equal(l.asked(), true);
  await l.close();
  assert.equal(l.declined(a), true);
  await ticks(2);
  assert.equal(l.asked(), false, "once");
  await l.challenge(l.b, a); // The other direction, with the second challenge still open.
  assert.ok(l.room.invitation(c.player, l.b.player));
  assert.equal(l.questions(), 2);
  await l.option(a, l.b);
  await l.click(a, "boardgames_runelink_options:challenge");
  const match = l.room.matchOf(a.player);
  assert.ok(match && match === l.room.matchOf(l.b.player));
  assert.equal(l.room.invitation(c.player, l.b.player), undefined);
  assert.equal(l.asked(), false);
});

test("Games Room lifecycle: a player who logs out while still held after the game is saved in the game room", async () => {
  const room = require("../plugins/minigames/gamesroom/Runtime.GamesRoom");
  const access = require("../plugins/minigames/gamesroom/Access.GamesRoom");
  const a = await enter({ at: [2200, 4960, 0] }), b = await enter({ at: [2201, 4960, 0] });
  const click = (client, name) => client.connection.dispatch([{ type: "widget_action", widgetId: core.CacheDefinitions.getComponentId(name),
    groupId: core.CacheDefinitions.getComponentId(name) >>> 16, childId: core.CacheDefinitions.getComponentId(name) & 0xffff, buttonNum: 1 }]);
  await a.connection.dispatch([{ type: "player_option", index: b.player.getIndex(), option: 4 }]); await ticks(2);
  for (const name of ["boardgames_challenge:runelink", "boardgames_challenge:select", "boardgames_runelink_options:challenge"]) { await click(a, name); await ticks(2); }
  await b.connection.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 }]); await ticks(2);
  await click(b, "boardgames_runelink_options:challenge"); await ticks(2);
  const match = room.matchOf(a.player), seat = match.seats[match.players.indexOf(a.player)];
  a.player.getMovementQueue().setBlockMovement(true);
  await click(b, "boardgames_runelink:resign"); await ticks(1);
  assert.ok(match.finished);
  assert.ok(a.player.getLocation().equals(seat), "still on the stool");
  await leave(a.player);
  await saves().flush();
  assert.equal(access.roomGame(saves().load(a.name).getPosition()), "runelink");
});
