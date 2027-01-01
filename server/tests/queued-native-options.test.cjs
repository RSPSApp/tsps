"use strict";
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { DialogueChainBuilder } = require("../dist/game/model/dialogues/builders/DialogueChainBuilder");
const { OptionDialogue } = require("../dist/game/model/dialogues/entries/impl/OptionDialogue");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
before(() => CachePipeline.initialize(require("node:path").resolve(__dirname, "..")));

function connection() {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const client = new ClientConnection(channel);
  const player = new Player(new PlayerSession(channel));
  client.player = player;
  player.setRegistered(true);
  const mount = () => player.getPacketSender().getSubInterfaceAt((162 << 16) | 568);
  function ask(kind, answer) {
    if (kind === "native") {
      const menu = new OptionDialogue(0, { executeOption: answer }, "First", "Second");
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(menu));
    } else if (kind === "plugin") {
      assert.ok(MultiChatboxPrompt.showPrompt("test", player, "Pick", ["First", answer, "Second", answer]));
    }
  }
  return { client, ask, mount };
}

const widgetId = OptionDialogue.OPTIONS_WIDGET_ID;
for (const type of ["dialogue_continue", "widget_action"]) {
  const reply = () => type === "dialogue_continue" ? { type, widgetId, childIndex: 1 }
    : { type, widgetId, groupId: 219, childId: 1, buttonNum: 1, slot: 1 };

  for (const previous of ["native", "plugin", "none"]) {
    test(`${type}: a native menu gets its own answer after ${previous}`, async () => {
      const { client, ask, mount } = connection();
      const calls = [];
      ask(previous, () => calls.push("previous"));
      const old = mount();
      assert.equal(Boolean(old), previous !== "none");
      await client.dispatch([reply()]);
      ask("native", option => calls.push(option));
      const current = mount();
      assert.ok(current && current !== old);
      client.processTurnPackets();
      assert.deepEqual(calls, []);
      assert.ok(mount() === current);
      await client.dispatch([reply()]);
      client.processTurnPackets();
      assert.deepEqual(calls, [type === "dialogue_continue" ? 1 : 0]);
    });
  }

  test(`${type}: a menu opened by a choice waits for its own reply`, async () => {
    const { client, ask, mount } = connection();
    const calls = [];
    let next;
    ask("native", () => {
      calls.push("first");
      ask("native", () => calls.push("next"));
      next = mount();
    });
    await client.dispatch([reply(), reply()]);
    client.processTurnPackets();
    assert.deepEqual(calls, ["first"]);
    assert.ok(next && mount() === next);
    await client.dispatch([reply()]);
    client.processTurnPackets();
    assert.deepEqual(calls, ["first", "next"]);
  });
}
