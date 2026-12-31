// Recruiting board, rsprox.net 2528 t338-344. Real connection, plugins and World ticks.
const cox = require("./helpers/cox-party.cjs");
const Lobby = require("../plugins/minigames/cox/Lobby.ChambersOfXeric");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const Protocol = require("../dist/net/protocol/ClientProtocol");
const BOARD = 499;
const MESSAGE = 229;
const MAIN = (161 << 16) | 16;
const CHAT = (162 << 16) | 568;
const make = { type: "dialogue_continue", widgetId: (BOARD << 16) | 3, childIndex: 1 };
const next = { type: "dialogue_continue", widgetId: (MESSAGE << 16) | 4, childIndex: -1 };
let board, serial = 0;

before(async () => {
  await cox.start();
  board = MapObjects.getObjectsAt(new cox.core.Location(1246, 3562, 0), null)
    .find(object => object.getId() === cox.Shared.OBJECT.RECRUITING_BOARD);
  assert.ok(board);
});

async function send(client, ...packets) {
  await client.connection.dispatch(packets);
  client.connection.processTurnPackets();
}

async function read(client) {
  await cox.clickObject(client, board, "Read");
  cox.until(() => client.player.getInterfaceId() === BOARD);
  await send(client, make);
  assert.equal(client.sender.getChatboxGroupId(), MESSAGE);
}

async function warning(t, distance = 1) {
  const client = cox.login("board" + serial++);
  const { player } = client;
  t.after(async () => { if (player.isRegistered()) await cox.logout(client); });
  await new Promise(setImmediate);
  cox.Shared.api().emitCustomEvent("account:skip-onboarding", { player });
  cox.give(client, 4151);
  const tile = new cox.core.Location(1246, 3562 - distance, 0);
  cox.place(client, tile);
  client.sender = player.getPacketSender();
  const session = player.getSession();
  const original = session.sendClientPacket.bind(session);
  client.frames = [];
  session.sendClientPacket = (frame) => {
    client.frames.push(Buffer.from(frame));
    return original(frame);
  };
  await read(client);
  return client;
}

const opened = Protocol.encodeWidgetOpenSub(MAIN, BOARD, 0);
function closed(client) {
  assert.equal(client.frames.filter(frame => frame.equals(opened)).length, 1);
  assert.notEqual(client.player.getInterfaceId(), BOARD);
}

test("2528: Make party closes the board and Continue rebuilds it after an occupied Inventory click", async t => {
  const client = await warning(t, 3);
  const { player, sender, frames } = client;
  closed(client);
  assert.equal(cox.amount(client, 4151), 1);
  await cox.press(client, 161, 62);
  assert.equal(sender.getChatboxGroupId(), MESSAGE);
  assert.ok(frames.some(frame => frame.equals(Protocol.encodeWidgetSetText((229 << 16) | 3,
    "You must be in a chat-channel to create a party."))));
  await send(client, next, next);
  assert.equal(player.getInterfaceId(), BOARD);
  assert.equal(sender.getChatboxGroupId(), -1);
  const order = [opened, Protocol.encodeWidgetOpenSub(CHAT, MESSAGE, 0), Protocol.encodeWidgetCloseSub(MAIN),
    opened, Protocol.encodeRunClientScript(1566, [39, ""]), Protocol.encodeWidgetCloseSub(CHAT)];
  let index = -1;
  for (const expected of order) {
    index = frames.findIndex((frame, i) => i > index && frame.equals(expected));
    assert.ok(index >= 0, expected.toString("hex"));
  }
  assert.equal(frames.filter(frame => frame.equals(opened)).length, 2);
});

test("a queued warning Continue cannot run a replacement statement's action", async t => {
  const client = await warning(t);
  const { player, connection, sender } = client;
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = cox.core;
  let replies = 0;
  await connection.dispatch([{ ...next }]);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, "New"),
    new ActionDialogue(1, { execute() { replies++; } }),
  ));
  const replacement = sender.getSubInterfaceAt(CHAT);
  connection.processTurnPackets();
  assert.equal(replies, 0);
  assert.equal(sender.getSubInterfaceAt(CHAT), replacement);
  await send(client, { ...next });
  assert.equal(replies, 1);
});

test("a queued warning Continue leaves a replacement statement open across a tick", async t => {
  const client = await warning(t);
  const { player, connection, sender } = client;
  await connection.dispatch([{ ...next }]);
  cox.Shared.statement(player, "New");
  const replacement = sender.getSubInterfaceAt(CHAT);
  cox.ticks(1);
  assert.equal(sender.getSubInterfaceAt(CHAT), replacement);
  assert.equal(sender.getChatboxGroupId(), MESSAGE);
  await send(client, { ...next });
  assert.equal(sender.getChatboxGroupId(), -1);
});

test("only stale statement widget actions involving the warning are consumed", async t => {
  const { player, sender } = await warning(t);
  const warningMount = sender.getSubInterfaceAt(CHAT);
  function handled(clickedMount) {
    const packet = { type: "widget_action", widgetId: next.widgetId, groupId: MESSAGE, childId: 4, buttonNum: 1 };
    const input = { player, packet, clickedMount, handled: false };
    cox.Shared.api().emitCustomEvent("player:input", input);
    return input.handled;
  }
  assert.equal(handled(undefined), false);
  assert.equal(handled(warningMount), false);
  assert.equal(handled(null), true);
  cox.Shared.statement(player, "New");
  cox.ticks(1);
  assert.equal(handled(warningMount), true);
  assert.equal(handled(sender.getSubInterfaceAt(CHAT)), false);
  assert.equal(handled(null), false);
});

for (const source of ["no statement", "another statement", "an earlier warning"]) {
  test(`Make and Continue queued together from ${source} leave the new warning open`, async t => {
    const client = await warning(t);
    const { player, sender, connection } = client;
    if (source === "an earlier warning") Lobby.openBoard(player);
    else await send(client, { ...next });
    if (source === "another statement") cox.Shared.statement(player, "New");
    const before = sender.getSubInterfaceAt(CHAT);
    await connection.dispatch([{ ...make }, { ...next }]);
    cox.ticks(1);
    assert.equal(sender.getChatboxGroupId(), MESSAGE);
    assert.notEqual(sender.getSubInterfaceAt(CHAT), before);
    assert.notEqual(player.getInterfaceId(), BOARD);
    await send(client, { ...next });
    assert.equal(player.getInterfaceId(), BOARD);
  });
}

test("draining queued Continue after requestLogout cannot reopen the board", async t => {
  const client = await warning(t);
  await client.connection.dispatch([{ ...next }]);
  client.player.requestLogout();
  assert.equal(client.player.isLeavingWorld(), true);
  client.connection.processTurnPackets();
  closed(client);
});

for (const source of ["no board", "an earlier board"]) {
  test(`Make queued on ${source} leaves a replacement board open`, async t => {
    const client = await warning(t);
    const { player, sender, connection } = client;
    if (source === "an earlier board") await send(client, { ...next });
    await connection.dispatch([{ ...make }]);
    Lobby.openBoard(player);
    const replacement = sender.getSubInterfaceAt(MAIN);
    cox.ticks(1);
    assert.equal(sender.getSubInterfaceAt(MAIN), replacement);
    assert.equal(player.getInterfaceId(), BOARD);
    await send(client, { ...make });
    assert.equal(sender.getChatboxGroupId(), MESSAGE);
    assert.notEqual(player.getInterfaceId(), BOARD);
  });
}

for (const distance of [2, 5]) {
  test(`reading from ${distance} tiles away still allows Continue`, async t => {
    const client = await warning(t, distance);
    cox.ticks(2);
    await send(client, next);
    assert.equal(client.player.getInterfaceId(), BOARD);
  });
}

for (const route of ["bot modal", "modal", "busy write"]) {
  test(`a same-turn ${route} that has already ended still retires the warning`, async t => {
    const client = await warning(t);
    const { player, sender } = client;
    if (route === "bot modal") {
      player.setPlayerBot(true);
      sender.sendInterface(94);
      player.setInterfaceId(-1);
      player.setPlayerBot(false);
    } else if (route === "modal") {
      sender.sendSubInterface(MAIN, 94, 3);
      sender.closeSubInterface(MAIN);
    } else {
      sender.sendVarbit(12393, 1).sendVarbit(12393, 0);
    }
    await send(client, next);
    closed(client);
    assert.equal(sender.getChatboxGroupId(), -1);
  });
}

for (const type of ["dialogue_amount", "dialogue_input"]) {
  for (const wait of [0, 1]) test(`board yields to ${type} after ${wait} ticks and can be read again`, async t => {
    const client = await warning(t);
    const { player, sender } = client;
    const answers = [];
    const action = { execute(value) { answers.push(value); } };
    if (type === "dialogue_amount") {
      player.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("Amount?");
    } else {
      player.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("Name?");
    }
    cox.ticks(wait);
    await send(client, { type, amount: 7, value: "test" }, next);
    assert.deepEqual(answers, [type === "dialogue_amount" ? 7 : "test"]);
    closed(client);
    await read(client);
    await send(client, next);
    assert.equal(player.getInterfaceId(), BOARD);
  });
}

for (const type of ["NORMAL", "TELE_TAB", "ANCIENT", "LUNAR", "ARCEUUS", "LADDER_DOWN", "LADDER_UP", "LEVER", "PURO_PURO"]) {
  test(`board cannot follow a ${type} teleport`, async t => {
    const client = await warning(t);
    const { TeleportHandler, Location, TeleportType } = cox.core;
    TeleportHandler.teleport(client.player, new Location(3222, 3218), TeleportType[type], false);
    await send(client, next);
    cox.ticks(12);
    assert.equal(cox.at(client)[0], 3222);
    closed(client);
  });
}

for (const route of ["walk", "move", "Escape", "forced", "runner", "death", "bank", "window", "bot", "creation", "busy", "dialogue", "join"]) {
  test(`board yields to ${route}`, async t => {
    const client = await warning(t);
    const { player, sender } = client;
    const { ForceMovement, Location, CreationMenu } = cox.core;
    const [x, y] = cox.at(client);
    if (route === "walk") await send(client, { type: "move", worldX: x + 1, worldY: y, modifierFlags: 0 });
    if (route === "move") player.moveTo(new Location(x + 1, y));
    if (route === "Escape") await send(client, { type: "interface_close" });
    if (route === "forced") player.setForceMovement(new ForceMovement(player.getLocation().clone(), new Location(0, -1), 0, 170, 2, 0));
    if (route === "runner") require("../plugins/skills/agility/ObstacleRunner.Agility").run({ player }, [{ wait: 6 }], { busyVarbit: false });
    if (route === "death") { player.setHitpoints(0); player.appendDeath(); }
    if (route === "bank") player.getBank(0).open();
    if (route === "window") sender.sendSubInterface(MAIN, 94, 0);
    if (route === "bot") {
      player.setPlayerBot(true);
      assert.ok(player.isUnwatchedBot());
      sender.sendInterface(94);
    }
    if (route === "creation") sender.sendCreationMenu(new CreationMenu("Make?", [1985], { execute() {} }));
    if (route === "busy") sender.sendVarbit(12393, 1);
    if (route === "dialogue") cox.Shared.options(player, "Replace?", "Yes", () => {});
    if (route === "join") {
      const key = "#cox-board";
      cox.Shared.api().emitCustomEvent("friends-chat:system-channel", { key, channel: { ownerName: key, channelName: "Raid" } });
      cox.Shared.api().emitCustomEvent("friends-chat:join", { player, owner: key });
      assert.ok(cox.Shared.channelOf(player));
    }
    await send(client, next);
    closed(client);
    if (route === "bank") assert.equal(player.getInterfaceId(), cox.core.Bank.MAIN_INTERFACE_ID);
    if (route === "bot") { assert.equal(player.getInterfaceId(), 94); player.setPlayerBot(false); }
    if (route === "window") assert.equal(sender.getSubInterfaceAt(MAIN)?.groupId, 94);
    if (route === "creation") assert.equal(sender.getSubInterfaceAt(CHAT)?.groupId, 270);
    if (route === "busy") assert.equal(sender.getVarbit(12393), 1);
    if (route === "dialogue") assert.equal(sender.getChatboxGroupId(), 219);
    if (route === "forced") player.setForceMovement(null);
    if (route === "runner") assert.ok(player.getMovementQueue().isMovementBlocked());
    cox.ticks(8);
    closed(client);
  });
}

test("logout retires the board warning before the next login", async t => {
  const client = await warning(t);
  await cox.logout(client);
  const back = cox.comeBack(client);
  await send(back, next);
  assert.notEqual(back.player.getInterfaceId(), BOARD);
  await cox.logout(back);
});

test("a cancelled shutdown retires the warning and the board still works", async t => {
  const client = await warning(t);
  const { Server } = require("../dist/Server");
  await new Promise(resolve => Server.shutdown("test", { afterPersist() { throw new Error("called off"); }, onCancelled: resolve }));
  assert.equal(Server.shuttingDown, false);
  await send(client, next);
  closed(client);
  await read(client);
  await send(client, next);
  assert.equal(client.player.getInterfaceId(), BOARD);
});
