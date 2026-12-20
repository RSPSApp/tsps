// Run after `yarn build`: node --test tests/welcome-screen-esc.test.cjs
// Esc on the welcome screen (welcome_screen:esckey op1) enters the game as Play does: live answers
// it with the same close and gameframe restore (rsprox_transcripts/233/00747.txt, 235/03353.txt).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");

// Entering the world reads the accounts file; keep it off the real data/saves.
process.env.TSPS_ACCOUNTS_FILE = path.join(require("node:fs").mkdtempSync(path.join(require("node:os").tmpdir(), "accounts-")), "accounts.json");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { encodeWidgetSetRoot, encodeWidgetOpenSub } = require("../dist/net/protocol/ClientProtocol");

const WELCOME_SCREEN = 378;
let core;
let index = 2100;

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const flush = () => new Promise(resolve => setImmediate(resolve));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session), c = new ClientConnection(channel);
  c.player = p;
  const frames = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (frame) => { frames.push(Buffer.from(frame)); return send(frame); };
  p.setUsername("welcomeesc" + index++);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3222, 3218, 0));
  assert.equal(core.World.getPlayers().add(p), true);
  p.setNeedsPlacement(false);
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.World.getPlayers().remove(p);
    core.TaskManager.cancelTasks(p);
  });
  return { p, c, frames };
}

function captureEvents(t, name) {
  const seen = [];
  const emit = PM.emitCustomEvent;
  PM.emitCustomEvent = function (eventName, payload) {
    if (eventName === name) seen.push(payload.player);
    return emit.apply(this, arguments);
  };
  t.after(() => { PM.emitCustomEvent = emit; });
  return seen;
}

async function click(f, uid, buttonNum = 1) {
  await f.c.dispatch([{ type: "widget_action", widgetId: uid, groupId: uid >>> 16, childId: uid & 0xffff, buttonNum, slot: -1, itemId: -1 }]);
  f.c.processTurnPackets();
  await flush();
}

const roots = (f) => f.frames.filter(frame => [WELCOME_SCREEN, 161, 164, 165, 601].some(id => frame.equals(encodeWidgetSetRoot(id))));

test("Esc on the welcome screen enters the game as Play does, once", async t => {
  const esc = core.CacheDefinitions.getComponentId("welcome_screen:esckey");
  assert.equal(esc, (WELCOME_SCREEN << 16) | 3, "PRE: the cache's esckey component");
  const ready = captureEvents(t, "gameframe:ready");
  const f = actor(t);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  await flush();
  assert.ok(roots(f).at(-1)?.equals(encodeWidgetSetRoot(WELCOME_SCREEN)), "PRE: the welcome screen is the root");
  const before = ready.filter(p => p === f.p).length;

  await click(f, esc, 2);
  assert.equal(ready.filter(p => p === f.p).length, before, "only op1 is Close");
  await click(f, esc);
  assert.equal(ready.filter(p => p === f.p).length, before + 1, "Esc restores the gameframe");
  assert.ok(!roots(f).at(-1).equals(encodeWidgetSetRoot(WELCOME_SCREEN)), "the gameframe root replaces the welcome screen");

  const frames = f.frames.length;
  await click(f, esc);
  assert.equal(ready.filter(p => p === f.p).length, before + 1, "a second Esc after entering does nothing");
  assert.equal(roots(f).length, roots({ frames: f.frames.slice(0, frames) }).length);
});

for (const child of [72, 3]) {
  test(`welcome ${child === 72 ? "Play" : "Esc"} preserves a login dialogue and its owner (issue 7565)`, async t => {
    const f = actor(t);
    PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
    await flush();
    const owner = {};
    const current = new core.StatementDialogue(0, "A scene already started before Play.");
    f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(current), owner);
    assert.equal(f.p.getDialogueManager().getCurrent(), current);
    const messages = [];
    const typed = f.p.getPacketSender().sendTypedMessage.bind(f.p.getPacketSender());
    f.p.getPacketSender().sendTypedMessage = (...args) => { messages.push(args); return typed(...args); };
    await click(f, (WELCOME_SCREEN << 16) | child);
    assert.equal(f.p.getDialogueManager().getCurrent(), current, "entering the game must not answer or close the scene");
    assert.equal(f.p.getDialogueManager().getOwner(), owner);
    assert.equal(f.p.getPacketSender().getChatboxOwner(), owner);
    const rootAt = f.frames.findLastIndex(frame => frame.equals(roots(f).at(-1)));
    assert.ok(f.frames.slice(rootAt + 1).some(frame => frame.equals(encodeWidgetOpenSub((162 << 16) | 568, 229, 0))),
      "remount the dialogue after the full gameframe bootstrap replaces its chat pane");
    assert.equal(messages.length, 0, "redrawing must not duplicate the dialogue in chat history");
    await click(f, (WELCOME_SCREEN << 16) | child);
    await click(f, (WELCOME_SCREEN << 16) | 76);
    assert.equal(f.p.getDialogueManager().getCurrent(), current, "stale welcome and banner clicks answer no dialogue either");
  });
}

test("a resumed connection enters the game as Play does, without the welcome screen (issue 782)", async t => {
  const ready = [], shown = [], greeted = [];
  const seen = new Map([["gameframe:ready", ready], ["welcome-screen:shown", shown], ["welcome-screen:greeted", greeted]]);
  const held = new Set();
  const emit = PM.emitCustomEvent;
  t.mock.method(PM, "emitCustomEvent", (name, event) => {
    if (name === "account:creation-pending" && held.has(event.player.getUsername())) event.pending = true;
    seen.get(name)?.push(event.player);
    return emit.call(PM, name, event);
  });
  for (const [reconnect, heldAtLogin] of [[false, false], [true, false], [true, true]]) {
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, frames: [], send(frame) { this.frames.push(Buffer.from(frame)); return true; },
      close() {}, onData() {}, onError() {}, onClose() {} };
    const c = new ClientConnection(channel);
    c.loginExtension = undefined;
    const username = "welcomeesc" + index++;
    if (heldAtLogin) held.add(username);
    const save = { applyToPlayer(p) { p.setAttribute("bot-skip-persistence", true); p.setLocation(new core.Location(3222, 3218, 0)); } };
    c.pending = { username, credentialName: username, profile: "main", passwordHash: "x", save, loginTokens: null, reconnect };
    c.enterWorld();
    const p = c.getPlayer();
    assert.ok(p, "PRE: the login entered the world");
    t.after(() => {
      PM.emitPlayerLogout({ player: p, username });
      core.World.getPlayers().remove(p);
      core.TaskManager.cancelTasks(p);
      c.cleanup("test");
      core.World.getRemovePlayerQueue().splice(0);
    });
    const settle = async () => {
      await flush();
      await c.idle();
      c.processTurnPackets();
      await flush();
      p.getSession().flush?.();
    };
    await settle();
    if (heldAtLogin) {
      assert.equal(ready.includes(p), false, "reconnect waits for account setup");
      PM.emitCustomEvent("account:creation-complete", { player: p });
      await settle();
      assert.equal(ready.includes(p), false, "an active hold still defers Play");
      held.delete(username);
      PM.emitCustomEvent("account:creation-complete", { player: p });
      PM.emitCustomEvent("account:creation-complete", { player: p });
      await settle();
    }
    const welcome = encodeWidgetSetRoot(WELCOME_SCREEN);
    assert.equal(channel.frames.some(frame => frame.includes(welcome)), !reconnect, "the welcome screen is for a login only");
    assert.equal(shown.includes(p), !reconnect);
    assert.equal(greeted.includes(p), !reconnect, "no login tip on a reconnect");
    assert.equal(channel.frames.some(frame => frame.includes("Welcome to ")), !reconnect, "nor the chatbox greeting");
    assert.equal(ready.filter(other => other === p).length, reconnect ? 1 : 0, "plugins waiting for Play restore their interfaces");
  }
});

test("Play cannot choose the first option of a dialogue opened before welcome", async t => {
  const f = actor(t);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  await flush();
  const chosen = [];
  const option = new core.OptionDialogue(0, { executeOption(value) { chosen.push(value); } }, "First", "Second");
  f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(option));
  await click(f, (WELCOME_SCREEN << 16) | 72);
  assert.deepEqual(chosen, []);
  assert.equal(f.p.getDialogueManager().getCurrent(), option);
  await f.c.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 2 }]);
  f.c.processTurnPackets();
  assert.deepEqual(chosen, [2], "a genuine option resume still reaches the original callback");
});

test("Play does not replay a self-advancing action or replace a different owner's chatbox", async t => {
  const f = actor(t);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  await flush();
  let effects = 0;
  const next = new core.StatementDialogue(1, "The original timer finished.");
  const current = new core.ActionDialogue(0, { execute() {
    effects++;
    core.TaskManager.submit(new core.CountdownTask(f.p, 3, () => f.p.getDialogueManager().advance()));
  } }, true);
  f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(current).add(next), {});
  await click(f, (WELCOME_SCREEN << 16) | 72);
  assert.equal(effects, 1);
  assert.equal(f.p.getDialogueManager().getCurrent(), current);
  for (let i = 0; i < 4; i++) core.World.process();
  assert.equal(f.p.getDialogueManager().getCurrent(), next, "the same timer still advances once");
  assert.equal(effects, 1);

  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  await flush();
  const sceneOwner = {}, otherOwner = {};
  const line = new core.StatementDialogue(0, "Waiting scene");
  f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(line), sceneOwner);
  f.p.getPacketSender().withChatboxOwner(otherOwner, () => core.StatementDialogue.send(f.p, "Newer independent pane"));
  await click(f, (WELCOME_SCREEN << 16) | 72);
  assert.equal(f.p.getDialogueManager().getCurrent(), line);
  assert.equal(f.p.getPacketSender().getChatboxOwner(), otherOwner, "do not overwrite unrelated UI with an old chain");
});

test("a later gameframe-ready listener keeps the pane it opens", async t => {
  const f = actor(t);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  await flush();
  f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "Existing scene")), {});
  const otherOwner = {};
  const emit = PM.emitCustomEvent;
  let ready = 0;
  PM.emitCustomEvent = function(name, event) {
    if (name === "gameframe:ready" && event.player === f.p) {
      ready++;
      f.p.getPacketSender().withChatboxOwner(otherOwner, () => core.StatementDialogue.send(f.p, "New ready listener pane"));
    }
    return emit.apply(this, arguments);
  };
  t.after(() => { PM.emitCustomEvent = emit; });
  await click(f, (WELCOME_SCREEN << 16) | 72);
  assert.equal(ready, 1, "Play still reaches other listeners exactly once");
  assert.equal(f.p.getPacketSender().getChatboxOwner(), otherOwner);
});

test("a returning Sid-scene login can Play, finish the real scene and release its controls", async t => {
  const f = actor(t);
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find(q => q.key === "misthalin_mystery");
  assert.ok(quest);
  // Supply only the saved starting point from the report; all scene actions run normally.
  quest.setStage(f.p, 15);
  f.p.setLocation(new core.Location(1615, 4828, 0));
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  await flush();
  assert.equal(quest.getStage(f.p), 10, "login restores the interrupted scene's entry stage");
  for (let i = 0; i < 10 && !(f.p.getDialogueManager().getCurrent() instanceof core.NpcDialogue); i++) core.World.process();
  const area = f.p.getPrivateArea();
  assert.equal(area.scene, "sid");
  assert.equal(area.canTeleport(), false);
  const first = f.p.getDialogueManager().getCurrent();
  assert.ok(first instanceof core.NpcDialogue, "the natural area tick reached Sid's first line");
  await click(f, (WELCOME_SCREEN << 16) | 72);
  assert.equal(f.p.getDialogueManager().getCurrent(), first, "Play preserves the scene's current line");
  // The scene ends on its last line, but the exit fade runs on (area.leaving) and frees the player some ticks later.
  for (let i = 0; i < 160 && (area.scene || area.leaving); i++) {
    if (!(f.p.getDialogueManager().getCurrent() instanceof core.ActionDialogue)) {
      const group = f.p.getPacketSender().getChatboxGroupId();
      await f.c.dispatch([{ type: "dialogue_continue", widgetId: group << 16, childIndex: -1 }]);
      f.c.processTurnPackets();
    }
    core.World.process();
  }
  assert.equal(quest.getStage(f.p), 20);
  assert.equal(area.scene, null);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  assert.equal(area.canTeleport(), true);
});
