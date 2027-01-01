"use strict";
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");
const Common = require("../plugins/minigames/championschallenge/Common.ChampionsChallenge");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { lamp } = Common.DATA.items;
const giant = Common.byKey.get("giant");
const chat = (162 << 16) | 568;
const line = { type: "dialogue_continue", widgetId: 193 << 16, childIndex: -1 };
const choice = (childIndex = 1) => ({ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex });
const widget = (groupId, childId, slot = 1, itemId = -1) =>
  ({ type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, buttonNum: 1, slot, itemId });
const sender = f => f.player.getPacketSender();
const mount = f => sender(f).getSubInterfaceAt(chat);
const pending = f => h.MultiChatboxPrompt.getPending(f.player);
before(() => h.setup([[3222, 3218], [3168, 9776]]));
after(h.teardown);

function actor(t, items = [lamp]) {
  const f = h.actor(t, { at: [3222, 3218, 0], items, attributes: { [Common.DEFEATED_ATTRIBUTE]: 4 } });
  h.tick(f);
  return f;
}

async function send(f, ...packets) {
  await f.connection.dispatch(packets);
  f.connection.processTurnPackets();
}

async function rub(f, slot = 0) {
  await send(f, { type: "inventory_action", widgetId: 149 << 16, itemId: lamp, slot, option: "Rub" });
  assert.equal(mount(f)?.groupId, 193);
  assert.match(h.shown(f).text, /Giant Champion.*2,800 XP/);
}

async function ask(f, slot) {
  await rub(f, slot);
  await send(f, { ...line });
  assert.deepEqual(pending(f), { title: "Gain 2,800 XP in Slayer and Hitpoints?", options: ["Proceed", "Cancel"] });
}

function xp(f) {
  return [h.core.Skill.SLAYER, h.core.Skill.HITPOINTS].map(skill => f.player.getSkillManager().getExperience(skill));
}

test("Proceed consumes just the clicked duplicate and sets the Giant bit exactly once", async t => {
  const f = actor(t, [lamp, lamp]), inventory = f.player.getInventory(), first = inventory.get(0);
  const before = xp(f);
  await ask(f, 1);
  await send(f, choice(), choice());
  assert.ok(inventory.get(0) === first && first.getId() === lamp);
  assert.equal(inventory.get(1).getId(), -1);
  assert.ok(Common.hasRubbed(f.player, giant));
  assert.equal(f.calls.filter(c => c.name === "sendConfig" && c.args[0] === 617 && c.args[1] === 262148).length, 1);
  assert.match(h.shown(f).text, /You gain 2,800 XP/);
  assert.ok(xp(f).every((value, i) => value > before[i]));
});

for (const gate of ["locked", "locked during prompt", "both capped", "locked, Slayer capped"]) {
  test("lamp is kept while its XP cannot land: " + gate, async t => {
    const f = actor(t), skills = f.player.getSkillManager();
    const original = f.player.getInventory().get(0);
    if (gate === "locked" || gate === "locked, Slayer capped") f.player.setAttribute("skills:xp-locked", true);
    if (gate.endsWith("capped")) skills.setExperience(h.core.Skill.SLAYER, 200000000);
    if (gate === "both capped") skills.setExperience(h.core.Skill.HITPOINTS, 200000000);
    const before = xp(f);
    await ask(f);
    if (gate === "locked during prompt") f.player.setAttribute("skills:xp-locked", true);
    await send(f, choice());
    assert.equal(Common.hasRubbed(f.player, giant), false);
    assert.ok(f.player.getInventory().get(0) === original && Common.holdsLamp(f.player));
    assert.deepEqual(xp(f), before);
    assert.equal(pending(f), null);
    if (gate.startsWith("locked")) {
      f.player.setAttribute("skills:xp-locked", false);
      await ask(f);
      await send(f, choice());
      assert.ok(Common.hasRubbed(f.player, giant));
      assert.equal(Common.holdsLamp(f.player), false);
      assert.deepEqual(xp(f), before.map(value => value === 200000000 ? value : value + 2800));
    }
  });
}

for (const [full, other] of [["SLAYER", "HITPOINTS"], ["HITPOINTS", "SLAYER"]]) {
  test(full + " at 200,000,000 XP still leaves the other skill its share", async t => {
    const f = actor(t), skills = f.player.getSkillManager(), { Skill } = h.core;
    skills.setExperience(Skill[full], 200000000);
    const before = skills.getExperience(Skill[other]);
    await ask(f);
    await send(f, choice());
    assert.equal(skills.getExperience(Skill[full]), 200000000);
    assert.equal(skills.getExperience(Skill[other]), before + 2800);
    assert.ok(Common.hasRubbed(f.player, giant));
    assert.equal(Common.holdsLamp(f.player), false);
    assert.equal(h.shown(f).text, `You gain 2,800 XP in ${other === "SLAYER" ? "Slayer" : "Hitpoints"}.`);
  });
}

// Clicks as the official client sends them (IF_BUTTON1 and IF_BUTTON2).
const wire = {
  "All Settings": "1700740020ffffffff",
  "equipment stats": "1701830001ffffffff",
  "items kept on death": "1701830005ffffffff",
};
const windows = {
  "All Settings": 134, "equipment stats": 84, "items kept on death": 4, "XP drops setup": 137,
};
const frame = (opcode, uid, slot, item) => {
  const bytes = Buffer.alloc(9);
  bytes[0] = opcode;
  bytes.writeUInt32BE(uid, 1);
  bytes.writeUInt16BE(slot, 5);
  bytes.writeUInt16BE(item, 7);
  return bytes;
};
const rubFrame = () => decodeClientPackets(frame(25, 149 << 16, 0, lamp));
const openWindow = async (f, name) => {
  const bytes = wire[name] ? Buffer.from(wire[name], "hex")
    : frame(25, h.core.CacheDefinitions.getComponentId("orbs:xp_drops"), 0xffff, 0xffff);
  await f.connection.dispatch(decodeClientPackets(bytes));
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), windows[name]);
};
const step = (f, packets) => f.connection.dispatch(packets).then(() => h.tick(f));

for (const name of Object.keys(windows)) for (const when of ["before the rub", "on the item box", "on the question"]) {
  test(`${name} opened ${when} leaves the lamp usable`, async t => {
    const f = actor(t), before = xp(f);
    if (when === "before the rub") await openWindow(f, name);
    await step(f, rubFrame());
    assert.equal(mount(f)?.groupId, 193);
    if (when === "on the item box") await openWindow(f, name);
    h.ticks(f, 3);
    await step(f, [{ ...line }]);
    if (when === "on the question") await openWindow(f, name);
    h.ticks(f, 3);
    assert.ok(pending(f));
    await step(f, [choice(), choice()]);
    assert.ok(Common.hasRubbed(f.player, giant));
    assert.equal(Common.holdsLamp(f.player), false);
    assert.deepEqual(xp(f), before.map(value => value + 2800));
  });
}

test("a bank refuses the rub, and one opened over the question ends it", async t => {
  const f = actor(t), before = xp(f);
  f.player.getBank(0).open();
  await step(f, rubFrame());
  assert.equal(mount(f), undefined);
  sender(f).sendInterfaceRemoval();
  await step(f, rubFrame());
  await step(f, [{ ...line }]);
  f.player.getBank(0).open();
  await step(f, [choice()]);
  assert.equal(f.player.getInterfaceId(), 12);
  assert.equal(pending(f), null);
  assert.ok(Common.holdsLamp(f.player));
  assert.deepEqual(xp(f), before);
});

test("the lamp can be rubbed on the way somewhere, and a new walk closes it", async t => {
  const f = actor(t), walk = y => [{ type: "move", worldX: 3222, worldY: y, modifierFlags: 0 }];
  await f.connection.dispatch(walk(3225));
  await step(f, rubFrame());
  assert.ok(f.player.getMovementQueue().size() > 0);
  assert.equal(mount(f)?.groupId, 193);
  h.ticks(f, 8);
  assert.equal(f.player.getLocation().getY(), 3225);
  await step(f, [{ ...line }]);
  assert.ok(pending(f));
  await step(f, walk(3223));
  assert.equal(pending(f), null);
  await step(f, [choice()]);
  assert.ok(Common.holdsLamp(f.player));
  h.ticks(f, 4);
  await step(f, rubFrame());
  await step(f, [{ ...line }]);
  await step(f, [choice()]);
  assert.ok(Common.hasRubbed(f.player, giant));
});

test("All Settings opened on the way to the chest keeps its lamp coming", async t => {
  const f = actor(t, []);
  f.player.moveTo(new h.core.Location(3168, 9768, 0));
  h.tick(f);
  f.player.needsPlacement = false;
  Common.sendVarp(f.player);
  const [x, y] = Common.DATA.tiles.chest;
  await step(f, [{ type: "object_option", id: Common.DATA.locs.chest, x, y, clickType: 1 }]);
  await openWindow(f, "All Settings");
  h.ticks(f, 12);
  assert.equal(f.player.getInventory().getAmount(lamp), 1);
  assert.match(h.shown(f)?.text ?? "", /Here's a reward for you/);
});

test("busy left on or changing does not stop the lamp", async t => {
  const f = actor(t);
  sender(f).sendVarbit(12393, 1);
  await ask(f);
  sender(f).sendVarbit(12393, 0);
  h.tick(f);
  await send(f, choice());
  assert.ok(Common.hasRubbed(f.player, giant));
});

for (const group of [193, 219]) {
  test("contradictory widgets leave lamp page " + group + " usable", async t => {
    const f = actor(t);
    if (group === 193) await rub(f);
    else await ask(f);
    const page = mount(f);
    for (const split of [193, 219]) {
      await send(f, { ...widget(split, 1), widgetId: ((split === 193 ? 219 : 193) << 16) | 1 });
      assert.ok(mount(f) === page);
      assert.ok(Common.holdsLamp(f.player));
      assert.equal(Common.hasRubbed(f.player, giant), false);
    }
    if (group === 193) await send(f, { ...line });
    assert.ok(pending(f));
    await send(f, widget(219, 1));
    assert.ok(Common.hasRubbed(f.player, giant));
  });
}

for (const redraw of ["none", "Play", "retire before Play"]) {
  test("queued packed lamp click preserves replacement statement: " + redraw, async t => {
    const f = actor(t), manager = f.player.getDialogueManager();
    await rub(f);
    await f.connection.dispatch([{ ...widget(229, 0), widgetId: 193 << 16 }]);
    const { DialogueChainBuilder, StatementDialogue } = h.core;
    manager.startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, "Replacement")));
    if (redraw === "retire before Play") h.core.TaskManager.process();
    if (redraw !== "none") {
      sender(f).forgetClosedSubInterfaces();
      manager.refreshCurrent();
      h.PM.emitCustomEvent("gameframe:ready", { player: f.player });
    }
    const replacement = mount(f);
    assert.equal(replacement?.groupId, 229);
    f.connection.processTurnPackets();
    assert.ok(mount(f) === replacement);
    assert.ok(Common.holdsLamp(f.player));
    assert.equal(Common.hasRubbed(f.player, giant), false);
    await send(f, widget(229, 0));
    assert.equal(mount(f), undefined);
  });
}


const interrupts = {
  replacement: p => p.getInventory().setItem(0, new h.core.Item(lamp, 1)),
  "lost eligibility": p => p.setAttribute(Common.DEFEATED_ATTRIBUTE, 0),
  "different champion": p => p.setAttribute(Common.DEFEATED_ATTRIBUTE, 36),
  "same tile teleport": p => p.moveTo(p.getLocation().clone()),
  "forced move": p => {
    p.setForceMovement(new h.core.ForceMovement(p.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, -1));
    p.setForceMovement(null);
  },
  death: p => p.setHitpoints(0),
  disconnect: player => h.PM.emitPlayerDisconnect({ player, username: player.getUsername(), source: "removed" }),
  logout: player => h.PM.emitPlayerLogout({ player, username: player.getUsername() }),
  "cancelled shutdown": () => h.PM.emitServerShutdown({ stopCalledOff: true }),
  shutdown: () => h.PM.emitServerShutdown({}),
};

for (const [reason, interrupt] of Object.entries(interrupts)) {
  test("no award after " + reason, async t => {
    const f = actor(t), before = xp(f);
    await ask(f);
    interrupt(f.player);
    await send(f, choice());
    assert.equal(Common.hasRubbed(f.player, giant), false);
    assert.equal(f.player.getInventory().getAmount(lamp), 1);
    assert.deepEqual(xp(f), before);
    assert.equal(pending(f), null);
  });
}

test("a replacement modal keeps its mount and busy write", async t => {
  const f = actor(t);
  await ask(f);
  sender(f).sendInterface(392);
  sender(f).sendVarbit(12393, 1);
  await send(f, choice());
  assert.equal(f.player.getInterfaceId(), 392);
  assert.equal(sender(f).getVarbit(12393), 1);
  assert.ok(Common.holdsLamp(f.player));
});

test("Play redraws the box and question, preserving the previous checkpoints", async t => {
  const f = actor(t);
  const play = () => {
    f.player.getDialogueManager().refreshCurrent();
    h.PM.emitCustomEvent("gameframe:ready", { player: f.player });
  };
  await rub(f);
  const first = mount(f);
  await f.connection.dispatch([{ ...line }]);
  play();
  f.connection.processTurnPackets();
  assert.ok(mount(f) !== first && mount(f)?.groupId === 193);
  await send(f, { ...line });
  assert.ok(pending(f));
  await f.connection.dispatch([choice()]);
  play();
  f.connection.processTurnPackets();
  assert.ok(pending(f));
  await send(f, choice(2));
  assert.ok(Common.holdsLamp(f.player));
  await rub(f);
  interrupts["same tile teleport"](f.player);
  play();
  await send(f, { ...line });
  assert.equal(pending(f), null);
});

for (const packet of [line, widget(193, 0)]) {
  test(packet.type + " from a retired lamp cannot close another item box", async t => {
    const f = actor(t);
    await rub(f);
    await f.connection.dispatch([{ ...packet }]);
    const { DialogueChainBuilder, ItemStatementDialogue } = h.core;
    f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, 995, "Coins")));
    const replacement = mount(f);
    h.core.TaskManager.process();
    f.connection.processTurnPackets();
    assert.ok(mount(f) === replacement);
    await send(f, { ...line });
    assert.equal(mount(f), undefined);
  });
}

test("a real bank deposit refuses the Champion's lamp", async t => {
  const f = actor(t);
  f.player.getBank(0).open();
  assert.equal(f.player.getInterfaceId(), 12);
  await send(f, { ...widget(15, 3, 0, lamp), buttonNum: 2, opId: 2 });
  h.tick(f);
  assert.ok(Common.holdsLamp(f.player));
  assert.ok(f.messages.some(m => m.text.includes("magical force")));
});

for (const amount of [true, false]) for (const immediate of [true, false]) {
  test(`${amount ? "amount" : "text"} prompt replaces the lamp, immediate=${immediate}`, async t => {
    const f = actor(t);
    await ask(f);
    let replies = 0;
    const action = { execute() { replies++; } };
    if (amount) {
      f.player.setEnteredAmountAction(action);
      sender(f).sendEnterAmountPrompt("Amount?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      sender(f).sendEnterInputPrompt("Name?");
    }
    if (!immediate) h.tick(f);
    await send(f, amount ? { type: "dialogue_amount", amount: 2 } : { type: "dialogue_input", value: "oak" });
    assert.equal(replies, 1);
    await send(f, choice());
    assert.ok(Common.holdsLamp(f.player));
    assert.equal(pending(f), null);
    await ask(f);
    await send(f, choice());
    assert.ok(Common.hasRubbed(f.player, giant));
  });
}

for (const reply of [choice(), widget(219, 1)]) {
  test(reply.type + " stays with core when a native menu replaces the lamp", async t => {
    const f = actor(t);
    await ask(f);
    await f.connection.dispatch([{ ...reply }]);
    const { DialogueChainBuilder, OptionDialogue } = h.core;
    let answers = 0;
    const menu = new OptionDialogue(0, { executeOption() { answers++; } }, "First", "Second");
    f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(menu));
    const replacement = mount(f);
    const input = { player: f.player, packet: reply, clickedMount: null, handled: false };
    h.PM.emitCustomEvent("player:input", input);
    assert.equal(input.handled, false);
    f.connection.processTurnPackets();
    assert.equal(answers, 0);
    assert.ok(mount(f) === replacement);
    await send(f, { ...reply });
    assert.equal(answers, 1);
    assert.ok(Common.holdsLamp(f.player));
  });
}

test("the inventory tab keeps the lamp usable, Cancel and retry work", async t => {
  const f = actor(t);
  await rub(f);
  await send(f, widget(161, 62, -1));
  h.tick(f);
  assert.equal(mount(f)?.groupId, 193);
  await send(f, { ...line });
  assert.ok(pending(f));
  await send(f, choice(2));
  assert.ok(Common.holdsLamp(f.player));
  await ask(f);
  await send(f, widget(219, 1));
  assert.ok(Common.hasRubbed(f.player, giant));
});

test("Chest of Champions refuses a full pack and replaces a lost lamp once", async t => {
  const f = actor(t, Array(28).fill(379));
  const inventory = f.player.getInventory();
  f.player.moveTo(new h.core.Location(3168, 9775, 0));
  h.tick(f);
  f.player.needsPlacement = false;
  Common.sendVarp(f.player);
  const search = () => h.clickObject(f, Common.DATA.locs.chest, Common.DATA.tiles.chest);
  await search();
  assert.match(h.shown(f)?.text ?? "", /space/);
  assert.equal(inventory.getAmount(lamp), 0);
  await h.continueLine(f);
  inventory.deleteAtSlot(0);
  await search();
  assert.equal(inventory.getAmount(lamp), 1);
  await h.continueLine(f);
  await search();
  assert.match(h.shown(f)?.text ?? "", /rub that lamp/);
  await h.continueLine(f);
  inventory.deleteAtSlot(0);
  await search();
  assert.equal(inventory.getAmount(lamp), 1);
  assert.ok(!Common.hasRubbed(f.player, giant));
});

test("cancelling the player task releases a pending question", async t => {
  const f = actor(t);
  await ask(f);
  h.core.TaskManager.cancelTasks(f.player);
  await send(f, choice());
  assert.ok(Common.holdsLamp(f.player));
  assert.equal(pending(f), null);
});

test("a replaced lamp cannot advance the item box, even across a redraw", async t => {
  const f = actor(t);
  await rub(f);
  interrupts.replacement(f.player);
  f.player.getDialogueManager().refreshCurrent();
  h.PM.emitCustomEvent("gameframe:ready", { player: f.player });
  await send(f, { ...line });
  assert.equal(pending(f), null);
  assert.ok(Common.holdsLamp(f.player));
});

// INVENTORY_MOVE, as the client sends an item dragged to another backpack slot.
const drag = async (f, from, to) => {
  const items = f.player.getInventory().getItems(), item = items[from];
  await step(f, decodeClientPackets(Buffer.from([242, 0, from, 0, to])));
  assert.ok(items[to] === item, "the item moved");
};
const COINS = 995;
const DRAGS = {
  "the lamp dragged to a free slot": [0, 9],
  "the lamp dragged onto another item": [0, 1],
  "another item dragged onto the lamp": [1, 0],
  "the lamp dragged onto an equal one": [0, 2],
  "an equal lamp dragged onto it": [2, 0],
};
for (const [name, slots] of Object.entries(DRAGS)) for (const when of ["item box", "question"]) {
  test(`${name} on the ${when}: the rubbed lamp still pays, once`, async t => {
    const f = actor(t, [lamp, COINS, lamp]), inventory = f.player.getInventory(), before = xp(f);
    const other = inventory.get(2);
    await step(f, rubFrame());
    if (when === "item box") await drag(f, ...slots);
    h.ticks(f, 2);
    await step(f, [{ ...line }]);
    if (when === "question") await drag(f, ...slots);
    h.ticks(f, 2);
    assert.ok(pending(f));
    await step(f, [choice(), choice()]);
    assert.ok(Common.hasRubbed(f.player, giant));
    assert.deepEqual(xp(f), before.map(value => value + 2800));
    assert.ok(inventory.getItems().includes(other) && other.getId() === lamp, "the other lamp is kept");
    assert.equal(inventory.getAmount(lamp), 1);
    assert.equal(inventory.getAmount(COINS), 1);
  });
}

test("a lamp dragged and then gone pays nothing, and an equal one does not stand in for it", async t => {
  const f = actor(t, [lamp, COINS, lamp]), before = xp(f);
  await ask(f);
  await drag(f, 0, 9);
  f.player.getInventory().setItem(9, new h.core.Item(-1, 0));
  await step(f, [choice()]);
  assert.deepEqual(xp(f), before);
  assert.equal(Common.hasRubbed(f.player, giant), false);
  assert.equal(f.player.getInventory().getAmount(lamp), 1);
});

// Read on the dossier holds the player for some ticks (IF_BUTTON2). Main opens the lamp's box all the same.
test("the lamp rubbed while a dossier holds the player still asks and pays", async t => {
  const dossier = 9589;
  const f = actor(t, [lamp, dossier]), queue = f.player.getMovementQueue(), before = xp(f);
  await send(f, ...decodeClientPackets(frame(25, 149 << 16, 1, dossier)), ...rubFrame());
  assert.ok(queue.isMovementBlocked(), "the dossier holds the player");
  assert.equal(mount(f)?.groupId, 193);
  assert.match(h.shown(f).text, /Giant Champion.*2,800 XP/);
  await send(f, { ...line });
  assert.ok(pending(f));
  await send(f, choice());
  assert.deepEqual(xp(f), before.map(value => value + 2800));
  assert.ok(Common.hasRubbed(f.player, giant));
});

test("a hold that begins and ends over the question leaves the lamp usable", async t => {
  const f = actor(t), before = xp(f);
  await ask(f);
  f.player.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 2);
  f.player.getMovementQueue().setBlockMovement(false);
  h.ticks(f, 2);
  await send(f, choice());
  assert.deepEqual(xp(f), before.map(value => value + 2800));
});
