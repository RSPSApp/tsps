"use strict";

require("./helpers/clean-hook-log.cjs");

const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { encodeChatMessage } = require("../dist/net/protocol/ClientProtocol");
const Lobby = require("../plugins/minigames/fishingtrawler/Lobby.FishingTrawler");
const Sea = require("../plugins/minigames/fishingtrawler/Sea.FishingTrawler");
const Shared = require("../plugins/minigames/fishingtrawler/Shared.FishingTrawler");
const core = PM.getCoreApi();
const { World, TaskManager, Location } = core;
let deck;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core.ObjectDefinition.init();
  core.RegionManager.init();
  require("../plugins/minigames/FishingTrawler.plugin").register(PM.createApi("FishingTrawler"));
  deck = Lobby.lobby.area;
});

function board(t, name = "crew") {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const client = new ClientConnection(channel);
  const session = new PlayerSession(channel);
  const player = client.player = new Player(session);
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new Location(2672, 3170, 1));
  player.setHitpoints(10);
  assert.ok(World.getPlayers().add(player));
  t.after(() => {
    if (deck.hasMember(player)) deck.leave(player, true);
    PM.emitPlayerLogout({ player, username: name });
    TaskManager.cancelTasks(player);
    TaskManager.cancelTasks(player.getIndex());
    World.getPlayers().remove(player);
    assert.equal(player.isRegistered(), false);
  });
  player.setNeedsPlacement(false);
  const frames = [], send = session.sendClientPacket.bind(session);
  t.mock.method(session, "sendClientPacket", frame => {
    frames.push(frame);
    return send(frame);
  });
  deck.enter(player);
  return { player, client, frames, sender: player.getPacketSender() };
}

function tick() {
  World.processCycle = (World.getProcessCycle() + 1) & 0x7fffffff;
  TaskManager.process();
}

for (const paired of [false, true]) {
  test("a main modal preserves the passenger's catch " + (paired ? "while another sails" : "on a solo departure"), t => {
    t.after(() => {
      Sea.sea.voyage = null;
      for (let i = 0; i < 22; i++) tick();
    });
    const { player, sender } = board(t);
    const other = paired && board(t, "other");
    tick();
    for (let i = 1; i < 96; i++) tick();
    sender.forgetClosedSubInterfaces();
    player.getDialogueManager().refreshCurrent();
    sender.sendInterface(392);
    const main = (161 << 16) | 16;
    const mount = sender.getSubInterfaceAt(main);
    assert.equal(mount.groupId, 392);
    const catchInNet = { items: [[317, 1]], xp: 1 };
    player.setAttribute(Shared.REWARD_ATTRIBUTE, catchInNet);
    tick();
    assert.equal(sender.getSubInterfaceAt(main), mount);
    assert.equal(player.getAttribute(Shared.REWARD_ATTRIBUTE), catchInNet);
    assert.ok(deck.hasMember(player) && Lobby.waiting().includes(player));
    if (paired) {
      assert.deepEqual(Sea.sea.voyage.crewList(), [other.player]);
      assert.equal(other.sender.getSubInterfaceAt(main).groupId, 299);
    } else assert.equal(Sea.atSea(), false);
  });
}

test("Murphy calls six times, the crew gets four messages and sails 96 ticks after the first", t => {
  const errors = t.mock.method(console, "error");
  const murphy = new core.NPC(core.NpcIdentifiers.MURPHY_5, new Location(2671, 3172, 1));
  assert.ok(World.getNpcs().add(murphy));
  t.after(() => {
    deck.leave(murphy, false);
    World.getNpcs().remove(murphy);
    assert.equal(murphy.isRegistered(), false);
    Sea.sea.voyage = null;
    for (let i = 0; i < 22; i++) tick();
    assert.equal(errors.mock.callCount(), 0);
  });
  deck.enter(murphy);
  const { player, frames } = board(t);
  const calls = [], messages = [];
  let late;
  for (let i = 0; i <= 96; i++) {
    if (i === 23) late = board(t, "late");
    murphy.setForcedChat(null);
    tick();
    if (murphy.getForcedChat()) calls.push([i, murphy.getForcedChat()]);
    for (const frame of frames.splice(0)) {
      for (const time of ["1 minute", "50 seconds", "40 seconds", "30 seconds", "20 seconds", "10 seconds"]) {
        if (frame.equals(encodeChatMessage("game", "Trawler will leave in " + time + "."))) messages.push([i, time]);
      }
    }
    if (i < 96) assert.equal(Sea.atSea(), false);
  }
  assert.deepEqual(calls, ["1 minute", "50 seconds", "40 seconds", "30 seconds", "20 seconds", "10 seconds"]
    .map((time, i) => [16 * i, "The ship will leave in " + time + "!"]));
  assert.deepEqual(messages, [[0, "1 minute"], [48, "30 seconds"], [64, "20 seconds"], [80, "10 seconds"]]);
  assert.ok(late.frames.some(frame => frame.equals(encodeChatMessage("game", "Trawler will leave in 30 seconds."))));
  assert.deepEqual(Sea.sea.voyage.crewList(), [player, late.player]);
});

test("an empty deck resets even between ticks and a called-off stop leaves a working countdown", t => {
  const { player } = board(t);
  tick();
  const old = Lobby.lobby.task;
  deck.leave(player, false);
  assert.equal(old.isRunning(), false);
  deck.enter(player);
  tick();
  PM.emitServerShutdown({ timestamp: Date.now(), stopCalledOff: true });
  assert.equal(Lobby.lobby.departAt, World.getProcessCycle() + 96);
  PM.emitServerShutdown({ timestamp: Date.now() });
  assert.equal(Lobby.lobby.task, null);
  deck.process(player);
  tick();
  assert.equal(Lobby.lobby.departAt, World.getProcessCycle() + 96);
});

test("players leaving the world or teleporting cannot lose their catch at the deadline", t => {
  const { player } = board(t);
  const catchInNet = { items: [[317, 1]], xp: 1 };
  player.setAttribute(Shared.REWARD_ATTRIBUTE, catchInNet);
  player.setTeleporting(true);
  assert.equal(Lobby.waiting().includes(player), false);
  Lobby.depart([player]);
  assert.equal(player.getAttribute(Shared.REWARD_ATTRIBUTE), catchInNet);
  player.setTeleporting(false);
  player.setRemovingNow();
  assert.equal(Lobby.waiting().includes(player), false);
  Lobby.depart([player]);
  assert.equal(player.getAttribute(Shared.REWARD_ATTRIBUTE), catchInNet);
  assert.equal(Sea.atSea(), false);
});

// A second plugin owns the replacement. Observe both packet routes after the trawler handler.
const otherBoxes = new WeakMap();
function answerOther(input) {
  const box = otherBoxes.get(input.player);
  if (input.handled || !box || input.clickedMount !== box.mount) return;
  box.answers++;
  input.player.getPacketSender().closeChatboxFor(box, box.mount);
  input.handled = true;
}

before(() => {
  PM.createApi("OtherNotice").onCustomEvent("player:input", answerOther);
});

const CHAT = (162 << 16) | 568;
const team = "Trawler will leave in 1 minute.<br>If you have a team get them on board now!";
const reply = type => type === "dialogue_continue" ? { type, widgetId: (229 << 16) | 4, childIndex: -1 }
  : { type, widgetId: (229 << 16) | 4, groupId: 229, childId: 4, buttonNum: 1, slot: -1 };

test("the team reminder sends the recorded mesbox and Continue without holding departure", async t => {
  const { player, frames, sender, client } = board(t);
  tick();
  const { encodeWidgetSetText } = require("../dist/net/protocol/ClientProtocol");
  for (const expected of [
    encodeChatMessage("game", team.replace("<br>", " "), "", "", -1, core.ChatType.MESBOX),
    encodeWidgetSetText((229 << 16) | 3, team),
    encodeWidgetSetText((229 << 16) | 4, "Click here to continue"),
  ]) assert.ok(frames.some(frame => frame.equals(expected)));
  const mount = sender.getSubInterfaceAt(CHAT), deadline = Lobby.lobby.departAt;
  assert.equal(mount.groupId, 229);
  player.getInventory().adds(995, 50);
  for (const [groupId, childId] of [[239, 15], [161, 62]]) {
    const packet = { type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, slot: -1 };
    await client.dispatch([packet]);
    client.processTurnPackets();
    tick();
    assert.ok(sender.getSubInterfaceAt(CHAT) === mount);
  }
  await client.dispatch([reply("dialogue_continue")]);
  client.processTurnPackets();
  assert.equal(sender.getChatboxGroupId(), -1);
  assert.equal(Lobby.lobby.departAt, deadline);
});

for (const type of ["dialogue_continue", "widget_action"]) {
  for (const delay of [0, 1]) {
    test(type + ": a queued team reply leaves a replacement alone after " + delay + " ticks", async t => {
      const { player, sender, client } = board(t);
      tick();
      assert.equal(sender.getChatboxGroupId(), 229);
      await client.dispatch([reply(type)]);
      const owner = { answers: 0 };
      sender.withChatboxOwner(owner, () => core.StatementDialogue.send(player, "Another message."));
      const replacement = sender.getSubInterfaceAt(CHAT);
      owner.mount = replacement;
      otherBoxes.set(player, owner);
      if (delay) tick();
      client.processTurnPackets();
      assert.ok(sender.getSubInterfaceAt(CHAT) === replacement);
      assert.ok(sender.getChatboxOwner() === owner);
      assert.equal(owner.answers, 0);
      await client.dispatch([reply(type)]);
      client.processTurnPackets();
      assert.equal(owner.answers, 1);
      assert.equal(sender.getChatboxGroupId(), -1);
    });
  }
}

test("a prior box, a covering prompt and a deck exit keep their own owners", async t => {
  const { player, sender, client } = board(t);
  const other = {};
  sender.withChatboxOwner(other, () => core.StatementDialogue.send(player, "Busy."));
  tick();
  assert.ok(sender.getChatboxOwner() === other);
  sender.closeChatboxFor(other);
  for (const delay of [0, 1]) {
    deck.leave(player, false);
    deck.enter(player);
    tick();
    assert.equal(sender.getChatboxGroupId(), 229);
    let amount;
    player.setEnteredAmountAction({ execute: n => { amount = n; } });
    sender.sendEnterAmountPrompt("Amount?");
    if (delay) tick();
    await client.dispatch([{ type: "dialogue_amount", amount: 3 }]);
    client.processTurnPackets();
    assert.equal(amount, 3);
    assert.equal(sender.getChatboxGroupId(), -1);
  }
  deck.leave(player, false);
  deck.enter(player);
  tick();
  assert.equal(sender.getChatboxGroupId(), 229);
  player.setLocation(new Location(2674, 3170, 0));
  tick();
  assert.equal(sender.getChatboxGroupId(), -1);
  assert.equal(Lobby.lobby.task, null);
});
