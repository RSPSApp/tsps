"use strict";

const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\tsps-chooser-" + process.pid;
const { encodeWidgetSetText, encodeRunClientScript } = require("../dist/net/protocol/ClientProtocol");

before(async () => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

const confirm = { type: "dialogue_continue", widgetId: 240 << 16, childIndex: 19 };
const op = { type: "widget_action", groupId: 240, childId: 0, widgetId: 240 << 16, buttonNum: 1, slot: 19, itemId: -1 };
const send = async (f, ...packets) => {
  await f.connection.dispatch(packets);
  f.connection.processTurnPackets();
};

async function open(t, book = false) {
  const id = book ? h.core.ItemIdentifiers.BOOK_OF_KNOWLEDGE : h.core.ItemIdentifiers.LAMP;
  const f = h.actor(t, { at: [3222, 3218, 0], items: [id, id] });
  const { player: p } = f;
  const out = p.getPacketSender(), inv = p.getInventory();
  const rub = slot => ({ type: "inventory_action", slot, itemId: id, widgetId: 3214, option: book ? "Read" : "Rub" });
  const frames = [];
  const session = p.getSession(), write = session.sendClientPacket.bind(session);
  t.mock.method(session, "sendClientPacket", (frame, ...args) => {
    frames.push(Buffer.from(frame));
    return write(frame, ...args);
  });
  await send(f, rub(0));
  assert.equal(p.getInterfaceId(), 240);
  return Object.assign(f, { p, out, inv, rub, frames, id });
}

for (const book of [false, true]) {
  test((book ? "Read" : "Rub") + " accepts just one live pause reply and consumes the selected copy", async t => {
    const f = await open(t, book);
    const second = f.inv.get(1);
    assert.ok(f.frames.some(packet => packet.equals(encodeWidgetSetText((240 << 16) | 26, "Choose the stat you wish to be advanced!"))));
    await send(f, { ...confirm }, { ...confirm });
    assert.equal(f.inv.getAmount(f.id), 1);
    assert.equal(f.inv.get(1), second);
    assert.equal(f.out.getChatboxGroupId(), 229);
    assert.ok(f.messages.some(({ text }) => text.includes(book ? "15 Slayer experience!" : "10 Slayer XP!")));
    await send(f, { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 });
    assert.equal(f.out.getChatboxGroupId(), -1);
  });
}

test("a widget op is not a skill slot", async t => {
  const f = await open(t);
  await send(f, op);
  assert.equal(f.inv.getAmount(f.id), 2);
  await send(f, confirm);
  assert.equal(f.inv.getAmount(f.id), 1);
});

for (const [label, interrupt] of [
  ["move", p => p.setLocation(new h.core.Location(3223, 3218, 0))],
  ["teleport back", p => p.moveTo(p.getLocation().clone())],
  ["cancelled cast", p => { p.setTeleporting(true); p.setTeleporting(false); }],
  ["force", p => {
    p.setForceMovement(new h.core.ForceMovement(p.getLocation().clone(), new h.core.Location(0, 2), 0, 60, 0, 819));
    p.setForceMovement(null);
  }],
  ["lock", p => { p.getMovementQueue().setBlockMovement(true); p.getMovementQueue().setBlockMovement(false); }],
  ["leaving world", p => p.setRemovingNow()],
  ["death", p => p.setHitpoints(0)],
  ["disconnect", p => h.PM.emitPlayerDisconnect({ player: p, username: p.getUsername(), source: "removed" })],
  ["logout", p => h.PM.emitPlayerLogout({ player: p, username: p.getUsername() })],
  ["item swap", p => p.getInventory().setItem(0, new h.core.Item(2528, 1))],
  ["busy", p => p.getPacketSender().sendVarbit(12393, 1)],
]) {
  test("queued confirmation after " + label + " cannot spend the lamp", async t => {
    const f = await open(t);
    await f.connection.dispatch([{ ...confirm }]);
    interrupt(f.p);
    const writes = f.out.getBusyWrites();
    f.connection.processTurnPackets();
    assert.equal(f.inv.getAmount(f.id), 2);
    assert.equal(f.p.getSkillManager().getExperience(h.core.Skill.SLAYER), 0);
    assert.notEqual(f.p.getInterfaceId(), 240);
    if (label === "busy") assert.equal(f.out.getBusyWrites(), writes);
  });
}

for (const packet of [confirm, op]) {
  test(packet.type + " from a retired lamp cannot spend the next lamp", async t => {
    const f = await open(t);
    await send(f, f.rub(1), { ...packet });
    assert.equal(f.inv.getAmount(f.id), 2);
    assert.equal(f.p.getInterfaceId(), 240);
    await send(f, confirm);
    assert.equal(f.inv.get(0).getId(), f.id);
    assert.equal(f.inv.getAmount(f.id), 1);
  });

  test(packet.type + " cannot answer another source's XP chooser", async t => {
    const f = await open(t, true);
    await f.connection.dispatch([{ ...packet }]);
    let answers = 0;
    h.PM.emitCustomEvent("xpreward:open", { player: f.p, onConfirm() { answers++; return null; } });
    h.tick(f);
    assert.equal(answers, 0);
    assert.equal(f.p.getInterfaceId(), 240);
    await send(f, confirm);
    assert.equal(answers, 1);
    assert.equal(f.inv.getAmount(f.id), 2);
  });
}

for (const amount of [true, false]) {
  test("a same-turn " + (amount ? "number" : "text") + " prompt keeps its own reply", async t => {
    const f = await open(t);
    let answer;
    const action = { execute(value) { answer = value; } };
    if (amount) {
      f.p.setEnteredAmountAction(action);
      f.out.sendEnterAmountPrompt("Number?");
    } else {
      f.p.setEnteredSyntaxAction(action);
      f.out.sendEnterInputPrompt("Text?");
    }
    await send(f, amount ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "seven" }, confirm);
    assert.equal(answer, amount ? 7 : "seven");
    assert.equal(f.inv.getAmount(f.id), 2);
    await send(f, f.rub(1));
    await send(f, confirm);
    assert.equal(f.inv.getAmount(f.id), 1);
  });
}

test("the occupied Inventory tab and Play leave a valid choice alone", async t => {
  const f = await open(t);
  await send(f, { ...op, groupId: 161, childId: 62, widgetId: (161 << 16) | 62, slot: 0 });
  f.p.getDialogueManager().refreshCurrent();
  h.PM.emitCustomEvent("gameframe:ready", { player: f.p });
  h.tick(f);
  await send(f, confirm);
  assert.equal(f.inv.getAmount(f.id), 1);
});

test("Rub sends the ordinary modal size even with no previous resize", async t => {
  const f = await open(t);
  const reset = encodeRunClientScript(2524, [-1, -1]);
  assert.equal(f.frames.filter(packet => packet.equals(reset)).length, 1);
});

test("Play cannot erase a previous movement checkpoint", async t => {
  const f = await open(t);
  f.p.setTeleporting(true);
  f.p.setTeleporting(false);
  f.p.getDialogueManager().refreshCurrent();
  h.PM.emitCustomEvent("gameframe:ready", { player: f.p });
  await send(f, confirm);
  assert.equal(f.inv.getAmount(f.id), 2);
  assert.equal(f.p.getInterfaceId(), -1);
});

test("a held input and its answer survive the chooser's next process tick", async t => {
  const f = await open(t);
  let answer;
  f.p.setEnteredAmountAction({ execute(value) { answer = value; } });
  f.out.sendEnterAmountPrompt("Number?");
  h.PM.emitPlayerProcess({ player: f.p });
  assert.equal(f.p.getInterfaceId(), -1);
  await send(f, { type: "dialogue_amount", amount: 5 });
  assert.equal(answer, 5);
  assert.equal(f.inv.getAmount(f.id), 2);
});

test("a raw replacement on the same target keeps its mount and newer busy write", async t => {
  const f = await open(t);
  await f.connection.dispatch([{ ...confirm }]);
  f.out.sendInterface(240);
  f.out.sendVarbit(12393, 1);
  const writes = f.out.getBusyWrites();
  const mount = f.out.getOpenSubInterfaces().find(m => m.groupId === 240);
  h.PM.emitPlayerProcess({ player: f.p });
  h.tick(f);
  assert.equal(f.out.getSubInterfaceAt(mount.targetUid), mount);
  assert.equal(f.out.getBusyWrites(), writes);
  assert.equal(f.inv.getAmount(f.id), 2);
});

for (const type of ["widget_action", "dialogue_continue"]) {
  test(type + " for a replacement native menu belongs to core", async t => {
    const f = await open(t);
    const { OptionDialogue, DialogueChainBuilder } = h.core;
    const answers = [];
    const ask = () => f.p.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new OptionDialogue(0, { executeOption: answer => answers.push(answer) }, "First", "Second")));
    const widgetId = (219 << 16) | 1;
    const reply = type === "widget_action" ? { type, widgetId, groupId: 219, childId: 1, buttonNum: 1, slot: 1 }
      : { type, widgetId, childIndex: 1 };
    ask();
    const input = { player: f.p, packet: reply, clickedMount: f.out.getSubInterfaceAt((162 << 16) | 568), handled: false };
    await f.connection.dispatch([{ ...reply }]);
    ask();
    h.PM.emitCustomEvent("player:input", input);
    assert.equal(input.handled, false);
    h.tick(f);
    assert.deepEqual(answers, []);
    await send(f, { ...reply });
    assert.equal(answers.length, 1);
    assert.equal(f.inv.getAmount(f.id), 2);
  });
}

test("a called-off shutdown cannot revive the old chooser", async t => {
  const f = await open(t);
  await f.connection.dispatch([{ ...confirm }]);
  h.PM.emitServerShutdown({});
  f.connection.processTurnPackets();
  assert.equal(f.inv.getAmount(f.id), 2);
  assert.notEqual(f.p.getInterfaceId(), 240);
});
