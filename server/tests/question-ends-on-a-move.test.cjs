"use strict";

process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("question-ends-on-a-move");

const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");
const { encodeTriggerOnDialogAbort } = require("../dist/net/protocol/ClientProtocol");

const OPTION_MENU = 219;
const MESSAGE_BOX = 229;
const ITEM_BOX = 193;
const MAKE_MENU = 270;
const START = [3222, 3218];
const AWAY = [3212, 3424];
let core;
let logins = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  for (const [x, y] of [START, AWAY]) core.RegionManager.loadMapFiles(x, y, true);
  PluginManager.emitServerStartup({});
});

function channel() {
  return { kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, isOpen: () => true, send: () => true, onData() {}, onError() {}, onClose() {}, close() {}, disconnect() {} };
}

async function answer(client, widgetId, childIndex) {
  client.connection.inject([{ type: "dialogue_continue", widgetId, childIndex }]);
  World.process();
  await new Promise(setImmediate);
  World.process();
}

async function login() {
  const name = `asked${logins++}`;
  const connection = new ClientConnection(channel());
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x", save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  World.process();
  await new Promise(setImmediate);
  PluginManager.emitCustomEvent("account:skip-onboarding", { player });
  player.moveTo(new core.Location(...START, 0));
  World.process();
  player.getPacketSender().sendInterfaceRemoval();
  return { connection, player };
}

const box = (player) => player.getPacketSender().getChatboxGroupId();
const move = (player) => { player.moveTo(new core.Location(...AWAY, 0)); World.process(); };
const chain = (player, ...entries) => player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(...entries));

const QUESTIONS = {
  "a plugin's prompt": {
    ask: (player, picked) => MultiChatboxPrompt.showPrompt("test", player, "Go in?", ["Yes.", picked, "No.", () => {}]),
    pick: [(OPTION_MENU << 16) | 1, 1],
  },
  "an option menu": {
    ask: (player, picked) => chain(player, new core.OptionDialogue(0, { executeOption: picked }, "Yes.", "No.")),
    pick: [(OPTION_MENU << 16) | 1, 1],
  },
  "an item box with buttons of its own": {
    ask: (player, picked) => chain(player, new core.ItemStatementDialogue(0, 1733, "Take one?", ["No", "Yes"], picked)),
    pick: [ITEM_BOX << 16, 1],
  },
  "a make-X menu": {
    ask: (player, picked) => player.getPacketSender().sendCreationMenu(new CreationMenu("How many?", [1511], { execute: picked })),
    pick: [(MAKE_MENU << 16) | 15, 1],
  },
};

for (const [name, { ask, pick }] of Object.entries(QUESTIONS)) {
  test(`${name} closes as the player is moved`, async () => {
    const client = await login();
    const { player } = client;
    let answers = 0;
    ask(player, () => { answers++; });
    await answer(client, ...pick);
    assert.equal(answers, 1, "answered where it was asked");

    ask(player, () => { answers++; });
    move(player);
    assert.equal(box(player), -1);
    await answer(client, ...pick);
    assert.equal(answers, 1, "closed with the move");
  });
}

test("the client is told: the dialogue abort, as live sends it", async () => {
  const { player } = await login();
  QUESTIONS["a plugin's prompt"].ask(player, () => {});
  const session = player.getSession();
  const send = session.sendClientPacket.bind(session);
  const abort = Buffer.from(encodeTriggerOnDialogAbort());
  let aborts = 0;
  session.sendClientPacket = (bytes) => { if (abort.equals(Buffer.from(bytes))) aborts++; return send(bytes); };
  move(player);
  assert.equal(aborts, 1);
});

const CONTINUE = [(MESSAGE_BOX << 16) | 2, -1];

for (const [name, { ask, pick }] of Object.entries(QUESTIONS)) {
  test(`a queued reply to ${name} belongs to the question before the move`, async () => {
    const client = await login();
    const { player, connection } = client;
    const picked = [];
    ask(player, () => picked.push("first"));
    await connection.dispatch([{ type: "dialogue_continue", widgetId: pick[0], childIndex: pick[1] }]);
    player.moveTo(new core.Location(...AWAY, 0));
    ask(player, () => picked.push("second"));
    connection.processTurnPackets();
    assert.deepEqual(picked, []);
    await answer(client, ...pick);
    assert.deepEqual(picked, ["second"]);
  });
}

for (const during of [false, true]) test(`a move ${during ? "during" : "after"} an option action closes an unadvanced menu`, async () => {
  const client = await login();
  let count = 0;
  const { ask, pick } = QUESTIONS["an option menu"];
  ask(client.player, () => {
    count++;
    if (during) client.player.moveTo(new core.Location(...AWAY, 0));
  });
  await answer(client, ...pick);
  if (!during) move(client.player);
  assert.equal(box(client.player), -1);
  await answer(client, ...pick);
  assert.equal(count, 1);
});

test("a message over a make menu stays after the move", async () => {
  const client = await login();
  const { player } = client;
  let count = 0;
  const { ask, pick } = QUESTIONS["a make-X menu"];
  ask(player, () => { count++; });
  chain(player, new core.StatementDialogue(0, "You travel on."));
  move(player);
  await answer(client, ...pick);
  assert.equal(count, 0);
  assert.equal(box(player), MESSAGE_BOX);
});

test("a make menu over a line takes the line with it as the player is moved", async () => {
  const client = await login();
  const { player } = client;
  let count = 0;
  const { ask, pick } = QUESTIONS["a make-X menu"];
  chain(player, new core.StatementDialogue(0, "You travel on."));
  ask(player, () => { count++; });
  move(player);
  assert.equal(box(player), -1);
  assert.equal(player.getPacketSender().getSubInterfaceAt((162 << 16) | 568), undefined, "nothing mounted");
  assert.equal(player.getDialogueManager().isActive(), false, "no talk left open");
  assert.equal(player.hasBlockingInterface(), false);
  await answer(client, ...pick);
  assert.equal(count, 0);
});

for (const name of ["an option menu", "an item box with buttons of its own", "a make-X menu"]) {
  test(`two boxes followed by ${name} remember a move under the first box`, async () => {
    const client = await login();
    const { player } = client;
    let count = 0;
    const choose = () => { count++; };
    const { ask, pick } = QUESTIONS[name];
    const last = name === "an option menu" ? new core.OptionDialogue(2, { executeOption: choose }, "Yes.", "No.")
      : name === "a make-X menu" ? new core.ActionDialogue(2, { execute: () => ask(player, choose) })
      : new core.ItemStatementDialogue(2, 1733, "Take one?", ["No", "Yes"], choose);
    chain(player, new core.StatementDialogue(0, "First."), new core.StatementDialogue(1, "Second."), last);
    move(player);
    await answer(client, ...CONTINUE);
    assert.equal(player.getDialogueManager().getCurrent().getText(), "Second.");
    await answer(client, ...CONTINUE);
    assert.equal(box(player), -1);
    await answer(client, ...pick);
    assert.equal(count, 0);
  });
}

test("an action advancing to a choice keeps the preceding box's move", async () => {
  for (const moved of [false, true]) {
    const client = await login();
    const { player } = client;
    let answers = 0;
    chain(player, new core.StatementDialogue(0, "You arrive."),
      new core.ActionDialogue(1, { execute: () => player.getDialogueManager().advance() }),
      new core.OptionDialogue(2, { executeOption: () => { answers++; } }, "Yes.", "No."));
    if (moved) move(player);
    await answer(client, ...CONTINUE);
    assert.equal(box(player), moved ? -1 : OPTION_MENU);
    await answer(client, ...QUESTIONS["an option menu"].pick);
    assert.equal(answers, moved ? 0 : 1);
  }
});

test("a queued item Continue still advances its own line after a move but cannot choose a button", async () => {
  for (const replace of [false, true]) {
    const client = await login();
    const { player, connection } = client;
    const picked = [];
    chain(player, new core.ItemStatementDialogue(0, 1733, "You find a needle."),
      new core.StatementDialogue(1, "You travel on."));
    await connection.dispatch([{ type: "dialogue_continue", widgetId: ITEM_BOX << 16, childIndex: 0 }]);
    player.moveTo(new core.Location(...AWAY, 0));
    if (replace) QUESTIONS["an item box with buttons of its own"].ask(player, slot => picked.push(slot));
    World.process();
    assert.deepEqual(picked, []);
    assert.equal(box(player), replace ? ITEM_BOX : MESSAGE_BOX);
    if (replace) {
      await answer(client, ITEM_BOX << 16, 0);
      assert.deepEqual(picked, [0]);
    }
  }
});

test("a line of a talk stays, and the talk goes on", async () => {
  const client = await login();
  const { player } = client;
  let reached = 0;
  chain(player, new core.StatementDialogue(0, "You travel on."), new core.StatementDialogue(1, "You arrive."),
    new core.ActionDialogue(2, { execute: () => { reached++; } }));
  move(player);
  assert.equal(box(player), MESSAGE_BOX);
  await answer(client, ...CONTINUE);
  assert.equal(player.getDialogueManager().getCurrent().getText(), "You arrive.");
  await answer(client, ...CONTINUE);
  assert.equal(reached, 1);
});

const AFTER_A_BOX = {
  "a plugin's prompt": (player, picked) => new core.ActionDialogue(1, { execute: () => QUESTIONS["a plugin's prompt"].ask(player, picked) }),
  "an option menu": (_player, picked) => new core.OptionDialogue(1, { executeOption: picked }, "Yes.", "No."),
};
for (const [name, next] of Object.entries(AFTER_A_BOX)) {
  test(`a box that leads to ${name} doesn't ask it once the player has been moved`, async () => {
    for (const moved of [false, true]) {
      const client = await login();
      const { player } = client;
      let answers = 0;
      chain(player, new core.StatementDialogue(0, "It is dangerous in there."), next(player, () => { answers++; }));
      if (moved) move(player);
      await answer(client, ...CONTINUE);
      assert.equal(box(player), moved ? -1 : OPTION_MENU);
      await answer(client, (OPTION_MENU << 16) | 1, 1);
      assert.equal(answers, moved ? 0 : 1);
    }
  });
}

test("an answer that moves the player goes on with its own chain", async () => {
  const client = await login();
  const { player } = client;
  chain(player,
    new core.OptionDialogue(0, { executeOption: () => { move(player); player.getDialogueManager().advance(); } }, "Take me there.", "No."),
    new core.StatementDialogue(1, "You arrive."));
  await answer(client, (OPTION_MENU << 16) | 1, 1);
  assert.equal(player.getLocation().getY(), AWAY[1]);
  assert.equal(box(player), MESSAGE_BOX);
});
