// Real queued replies, world ticks and persistence with all plugins loaded.
let core, I;
const world = require("./helpers/inferno-world.cjs")("inferno-custody", made => ({ core, I } = made));
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Entry = require("../plugins/minigames/inferno/Entry.Inferno");
const Run = require("../plugins/minigames/inferno/Run.Inferno");
const Zuk = require("../plugins/minigames/inferno/Zuk.Inferno");
const Exchange = require("../plugins/minigames/inferno/CapeExchange.Inferno");
const { page } = require("../plugins/minigames/inferno/Replies.Inferno");
const { Server, PM, World, client, ticks } = world;
const KET_KEH = 11248;
const CHAT = (162 << 16) | 568;
const YES = { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 };

function ask(player, fire) {
  if (fire) {
    PM.emitCustomEvent("npc-dialogue:start", { player, npcId: KET_KEH, steps: [
      { type: "choice", prompt: "Fire cape: Really sacrifice it?", options: [
        { text: "Yes.", steps: [{ type: "message", id: "9TOkei", text: "Hand over." }] },
        { text: "No.", steps: [] },
      ] },
    ] });
  } else Exchange.exchange({ player, npcId: KET_KEH });
  assert.equal(player.getPacketSender().getChatboxGroupId(), 219);
}

for (const fire of [true, false]) {
  test((fire ? "Fire" : "Infernal") + " cape confirmation belongs to the original item and slot", async () => {
    const { connection, player } = await client(), pack = player.getInventory();
    const id = fire ? I.FIRE_CAPE : I.INFERNAL_CAPE;
    pack.adds(id, 1);
    ask(player, fire);
    await connection.dispatch([YES]);
    const slot = pack.getSlotForItemId(id);
    pack.set(slot, new core.Item(id, 1));
    connection.processTurnPackets();
    assert.equal(pack.getAmount(id), 1);
    assert.notEqual(player.getAttribute(Entry.ATTR_SACRIFICED), true);
    ask(player, fire);
    await connection.dispatch([{ ...YES }]);
    connection.processTurnPackets();
    assert.equal(pack.getAmount(id), 0);
    assert.equal(player.getAttribute(Entry.ATTR_SACRIFICED) === true, fire);
  });
}

test("Use the second cape with a full pack, then become a pet owner while another offer is open", async t => {
  const { connection, player } = await client(), pack = player.getInventory();
  pack.adds(I.INFERNAL_CAPE, 2);
  const first = pack.get(0);
  for (let slot = 2; slot < 28; slot++) pack.adds(I.BRONZE_DAGGER, 1);
  assert.equal(pack.isFull(), true);
  const target = new core.NPC(KET_KEH, new core.Location(2494, 5113, 0));
  assert.equal(PM.emitItemOnNpc({ player, target, npcId: KET_KEH, definition: target.getDefinition(),
    itemId: I.INFERNAL_CAPE, item: pack.get(1), slot: 1, handled: false }), true);
  assert.equal(player.getPacketSender().getChatboxGroupId(), 219);
  const random = core.Misc.getRandom.bind(core.Misc);
  t.mock.method(core.Misc, "getRandom", n => n === 99 ? 1 : random(n));
  await connection.dispatch([{ ...YES }]);
  connection.processTurnPackets();
  assert.ok(pack.get(0) === first);
  assert.equal(pack.isSlotFree(1), true);
  player.getPacketSender().sendInterfaceRemoval();
  ask(player, false);
  PM.emitCustomEvent("pets:award", { player, itemId: I.JAL_NIB_REK });
  await connection.dispatch([{ ...YES }]);
  connection.processTurnPackets();
  assert.equal(pack.getAmount(I.INFERNAL_CAPE), 1);
});

test("a queued answer cannot spend a cape through a bank, movement hold or BUSY write", async () => {
  const { connection, player } = await client(), pack = player.getInventory(), sender = player.getPacketSender();
  pack.adds(I.INFERNAL_CAPE, 1);
  for (const interrupt of [
    () => { player.setTeleporting(true); player.setTeleporting(false); },
    () => player.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
    () => sender.sendVarbit(12393, 1).sendVarbit(12393, 0),
    () => sender.sendInterface(12),
  ]) {
    ask(player, false);
    await connection.dispatch([{ ...YES }]);
    interrupt();
    connection.processTurnPackets();
    assert.equal(pack.getAmount(I.INFERNAL_CAPE), 1);
  }
  assert.equal(player.getInterfaceId(), 12);
});

test("a redrawn Ket-Keh page cannot advance a replacement or consume unrelated tab clicks", async () => {
  const { connection, player } = await client(), sender = player.getPacketSender(), manager = player.getDialogueManager();
  const line = () => PM.emitCustomEvent("npc-dialogue:start", { player, npcId: KET_KEH,
    steps: [{ npc: "First." }, { npc: "Second." }] });
  line();
  manager.refreshCurrent();
  const click = { type: "widget_action", widgetId: (231 << 16) | 5, groupId: 231, childId: 5, slot: -1, buttonNum: 1 };
  await connection.dispatch([click]);
  line();
  const replacement = sender.getSubInterfaceAt(CHAT);
  connection.processTurnPackets();
  assert.ok(sender.getSubInterfaceAt(CHAT) === replacement);
  for (const bad of [{ widgetId: (239 << 16) | 15 }, { groupId: 161, childId: 62 }, { slot: 0 }]) {
    await connection.dispatch([{ ...click, ...bad }]);
    connection.processTurnPackets();
    assert.ok(sender.getSubInterfaceAt(CHAT) === replacement);
  }
  for (const [groupId, childId] of [[239, 15], [161, 62]]) {
    const event = { player, packet: { ...click, groupId, childId, widgetId: (groupId << 16) | childId }, handled: false };
    PM.emitCustomEvent("player:input", event);
    assert.equal(event.handled, false);
  }
  await connection.dispatch([{ ...click }]);
  connection.processTurnPackets();
  assert.notEqual(sender.getSubInterfaceAt(CHAT), replacement);
});

test("a cancelled shutdown rolls back the leap, keeps a playable arena and pays nothing", async t => {
  const { player } = await client(), other = (await client()).player;
  player.setAttribute(Entry.ATTR_SACRIFICED, true);
  Entry.jumpIn({ player });
  Run.enter(other);
  const session = Run.sessionOf(other);
  await ticks(6);
  assert.equal(player.getMovementQueue().isMovementBlocked(), true);
  const log = console.error;
  t.mock.method(console, "error", (...args) => {
    if (args[0] !== "[shutdown] afterPersist hook failed; shutdown cancelled.") log(...args);
  });
  const cancelled = new Promise(resolve => Server.shutdown("test", {
    afterPersist() { throw new Error("cancel Inferno stop"); }, onCancelled: resolve,
  }));
  assert.match(await cancelled, /cancel Inferno stop/);
  assert.equal(Server.isShuttingDown(), false);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(player.getLocation().getY(), 5115);
  assert.ok(Run.sessionOf(other) === session);
  await ticks(22);
  assert.equal(Run.sessionOf(player), null);
  assert.ok(session.npcs.size > 0);
  const npcs = [...session.area.getNpcs()];
  Run.runLogout({ player: other });
  await ticks(2);
  assert.equal(session.area.isDestroyed(), true);
  assert.ok(npcs.every(npc => !npc.isRegistered()));
  assert.equal(other.getInventory().getAmount(I.TOKKUL), 0);
  assert.equal(other.getInventory().getAmount(I.INFERNAL_CAPE), 0);
});

test("a valid statement widget action advances only its own redrawn page", async () => {
  const { player, connection } = await client(), manager = player.getDialogueManager();
  const first = new core.StatementDialogue(0, "Before."), second = new core.StatementDialogue(1, "After.");
  const request = { player, definition: core.NpcDefinition.forId(KET_KEH), step: { npc: "Before." }, text: "Before." };
  PM.emitCustomEvent("npc-dialogue:line", request);
  request.onPage?.(first);
  manager.startDialogues(new core.DialogueChainBuilder().add(first, second));
  const click = { type: "widget_action", widgetId: (229 << 16) | 4, groupId: 229, childId: 4, slot: -1, buttonNum: 1 };
  await connection.dispatch([click]);
  manager.refreshCurrent();
  connection.processTurnPackets();
  assert.ok(manager.getCurrent() === first);
  for (const bad of [{ slot: 1 }, { groupId: 239, childId: 15 }, { widgetId: (161 << 16) | 62 }]) {
    await connection.dispatch([{ ...click, ...bad }]);
    connection.processTurnPackets();
    assert.ok(manager.getCurrent() === first);
  }
  await connection.dispatch([{ ...click }]);
  connection.processTurnPackets();
  assert.ok(manager.getCurrent() === second);
});

test("a winning exchange makes room for the new pet when another already follows", async t => {
  const { player, connection } = await client(), pack = player.getInventory();
  const pet = { player, itemId: I.TZREK_JAD };
  PM.emitCustomEvent("pets:award", pet);
  assert.equal(pet.awarded, true);
  pack.adds(I.INFERNAL_CAPE, 1);
  for (let i = 1; i < 28; i++) pack.adds(I.BRONZE_DAGGER, 1);
  ask(player, false);
  const random = core.Misc.getRandom.bind(core.Misc);
  t.mock.method(core.Misc, "getRandom", n => n === 99 ? 0 : random(n));
  await connection.dispatch([{ ...YES }]);
  connection.processTurnPackets();
  assert.equal(pack.getAmount(I.INFERNAL_CAPE), 0);
  assert.equal(pack.getAmount(I.JAL_NIB_REK), 1);
  assert.equal(World.getItems().filter(item => item.getOwner() === player.getUsername()).length, 0);
});

// ------------------------------------------------------------------------------- the client's own frames

const BUTTON = "IF_BUTTON", NONE = 0xffff;
const uid = (group, child) => (group << 16) | child;

/** IF_BUTTON1 to 10: widget, slot and item, a missing slot or item being 65535. */
function button(op, group, child, slot = NONE) {
  const { ClientPacketId } = require("../dist/net/protocol/NativeClientPackets");
  const frame = Buffer.alloc(9, 0xff);
  frame[0] = ClientPacketId[BUTTON + op];
  frame.writeInt32BE(uid(group, child), 1);
  frame.writeUInt16BE(slot, 5);
  return decodeClientPackets(frame)[0];
}

/** RESUME_PAUSEBUTTON: the choice (high byte, then low byte plus 128) and the widget. */
function resume(group, child, choice = NONE) {
  const { ClientPacketId } = require("../dist/net/protocol/NativeClientPackets");
  const frame = Buffer.alloc(7);
  frame[0] = ClientPacketId.RESUME_PAUSEBUTTON;
  frame[1] = choice >>> 8;
  frame[2] = (choice + 128) & 0xff;
  frame.writeInt32BE(uid(group, child), 3);
  return decodeClientPackets(frame)[0];
}

const widget = (fields) => ({ type: "widget_action", buttonNum: 1, ...fields });
async function answer(connection, packet) {
  await connection.dispatch([packet]);
  connection.processTurnPackets();
}

/** What a reply to option 1 of a menu can get wrong. */
const malformed = () => ({
  "option 2 of the row": button(2, 219, 1, 1),
  "another child": button(1, 219, 9, 1),
  "no row": button(1, 219, 1),
  "a row past the last": button(1, 219, 1, 3),
  "a resume with no row": resume(219, 1),
  "a resume of another child": resume(219, 9, 1),
  "packed Music, split menu": widget({ widgetId: uid(239, 15), groupId: 219, childId: 1, slot: 1 }),
  "packed menu, split Music": widget({ widgetId: uid(219, 1), groupId: 239, childId: 15, slot: 1 }),
  "packed menu, another split child": widget({ widgetId: uid(219, 1), groupId: 219, childId: 9, slot: 1 }),
  "two options at once": widget({ widgetId: uid(219, 1), groupId: 219, childId: 1, slot: 1, opId: 2 }),
});

test("the frames decode as the client's real no-slot and option clicks", () => {
  assert.deepEqual(button(1, 231, 5), { type: "widget_action", widgetId: uid(231, 5), groupId: 231, childId: 5, buttonNum: 1, slot: undefined, itemId: undefined });
  assert.deepEqual(resume(219, 1, 1), { type: "dialogue_continue", widgetId: uid(219, 1), childIndex: 1 });
  assert.equal(resume(231, 5).childIndex, NONE);
});

const spent = (player, fire) => player.getInventory().getAmount(fire ? I.FIRE_CAPE : I.INFERNAL_CAPE) === 0;
const missThePet = (t) => {
  const random = core.Misc.getRandom.bind(core.Misc);
  t.mock.method(core.Misc, "getRandom", n => n === 99 ? 1 : random(n));
};

for (const fire of [true, false]) {
  test(`a malformed reply leaves the ${fire ? "fire" : "infernal"} cape and its question alone, and both real ones spend it`, async t => {
    missThePet(t);
    const { connection, player } = await client(), sender = player.getPacketSender();
    for (const [form, valid] of [["resume", resume(219, 1, 1)], ["button", button(1, 219, 1, 1)]]) {
      player.getInventory().adds(fire ? I.FIRE_CAPE : I.INFERNAL_CAPE, 1);
      player.setAttribute(Entry.ATTR_SACRIFICED, null);
      ask(player, fire);
      const mount = sender.getSubInterfaceAt(CHAT);
      for (const [what, packet] of Object.entries(malformed())) {
        await answer(connection, packet);
        assert.equal(spent(player, fire), false, what);
        assert.ok(sender.getSubInterfaceAt(CHAT) === mount, `${what}: the question stays up`);
      }
      await answer(connection, valid);
      assert.equal(spent(player, fire), true, form);
      assert.equal(player.getAttribute(Entry.ATTR_SACRIFICED) === true, fire);
      sender.sendInterfaceRemoval();
    }
  });
}

test("only this activity's open question is checked: other widgets and another feature's menu get their clicks", async () => {
  const { connection, player } = await client();
  player.getInventory().adds(I.INFERNAL_CAPE, 1);
  ask(player, false);
  for (const packet of [button(1, 239, 15), button(1, 161, 62), resume(270, 15, 1)]) {
    const event = { player, packet, clickedMount: null, handled: false };
    PM.emitCustomEvent("player:input", event);
    assert.equal(event.handled, false);
  }
  const picked = [];
  core.MultiChatboxPrompt.showPrompt("Other", player, "Another menu", ["One", () => picked.push(1), "Two", () => picked.push(2)]);
  for (const packet of Object.values(malformed())) {
    const event = { player, packet, clickedMount: player.getPacketSender().getSubInterfaceAt(CHAT), handled: false };
    PM.emitCustomEvent("player:input", event);
    assert.equal(event.handled, false);
  }
  await answer(connection, button(1, 219, 1, 2));
  assert.deepEqual(picked, [2]);
  assert.equal(spent(player, false), false);
});

// ------------------------------------------------------------------------------- a forced move called off

function stoppedMove(player) {
  const { ForceMovement, ForceMovementTask, Location } = core;
  new ForceMovementTask(player, 1, new ForceMovement(player.getLocation().clone(), new Location(0, 1, 0), 0, 30, 0, -1)).stop();
  assert.equal(player.getForceMovement(), null);
}

for (const fire of [true, false]) {
  test(`a forced move stopped before it lands still ends the ${fire ? "fire" : "infernal"} cape's offer`, async t => {
    missThePet(t);
    const { connection, player } = await client();
    player.getInventory().adds(fire ? I.FIRE_CAPE : I.INFERNAL_CAPE, 1);
    ask(player, fire);
    await connection.dispatch([resume(219, 1, 1)]);
    stoppedMove(player);
    connection.processTurnPackets();
    assert.equal(spent(player, fire), false);
    assert.notEqual(player.getAttribute(Entry.ATTR_SACRIFICED), true);
    player.getPacketSender().sendInterfaceRemoval();
    ask(player, fire);
    await answer(connection, resume(219, 1, 1));
    assert.equal(spent(player, fire), true, "a new question is answered");
  });
}

test("a line keeps its interruption when Play draws it again", async () => {
  const { connection, player } = await client(), manager = player.getDialogueManager();
  const line = () => PM.emitCustomEvent("npc-dialogue:start", { player, npcId: KET_KEH, steps: [{ npc: "First." }, { npc: "Second." }] });
  line();
  const first = manager.getCurrent();
  stoppedMove(player);
  manager.refreshCurrent(); // as the welcome screen's Play does
  await answer(connection, resume(231, 5));
  assert.ok(manager.getCurrent() === first);
  line();
  const again = manager.getCurrent();
  manager.refreshCurrent();
  await answer(connection, resume(231, 5));
  assert.notEqual(manager.getCurrent(), again);
});

// ------------------------------------------------------------------------------- the way out

const LEAVE = [["resume", choice => resume(219, 1, choice)], ["button", choice => button(1, 219, 1, choice)]];
for (const [form, reply] of LEAVE) {
  test(`a queued answer to the way out closes no newer bank and ends no run (${form})`, async () => {
    const { connection, player } = await client(), sender = player.getPacketSender();
    Run.enter(player);
    const session = Run.sessionOf(player);
    for (const choice of [1, 2]) {
      Entry.exitCave({ player });
      await connection.dispatch([reply(choice)]);
      sender.sendInterface(12);
      connection.processTurnPackets();
      assert.equal(player.getInterfaceId(), 12);
      assert.ok(Run.sessionOf(player) === session);
      assert.equal(sender.getChatboxGroupId(), -1, "the question is withdrawn");
      sender.sendInterfaceRemoval();
    }
  });

  test(`an answer from the last run leaves the new one alone, and a fresh one ends it (${form})`, async () => {
    const { connection, player } = await client(), sender = player.getPacketSender();
    Run.enter(player);
    Entry.exitCave({ player });
    const mount = sender.getSubInterfaceAt(CHAT);
    for (const [what, packet] of Object.entries(malformed())) {
      await answer(connection, packet);
      assert.ok(Run.sessionOf(player) && sender.getSubInterfaceAt(CHAT) === mount, what);
    }
    await connection.dispatch([reply(1)]);
    Run.runLogout({ player });
    Run.enter(player);
    const session = Run.sessionOf(player);
    connection.processTurnPackets();
    assert.ok(Run.sessionOf(player) === session);
    Entry.exitCave({ player });
    await answer(connection, reply(2));
    assert.ok(Run.sessionOf(player) === session);
    assert.equal(sender.getChatboxGroupId(), -1);
    Entry.exitCave({ player });
    await answer(connection, reply(1));
    assert.equal(Run.sessionOf(player), null);
  });
}

// ------------------------------------------------------------------------------- Continue

const PAGES = [
  [231, 5, index => new core.NpcDialogue(index, 7690, "Line.")],
  [217, 5, index => new core.PlayerDialogue(index, "Line.")],
  [229, 4, index => new core.StatementDialogue(index, "Line.")],
  [193, 0, index => new core.ItemStatementDialogue(index, I.TOKKUL, "Line.")],
  [11, 4, index => new core.DoubleItemStatementDialogue(index, I.TOKKUL, I.INFERNAL_CAPE, "Line.")],
];
for (const [group, child, box] of PAGES) {
  test(`Continue on ${group}:${child} takes every form without a slot, and no other`, async () => {
    const { connection, player } = await client(), manager = player.getDialogueManager();
    const show = () => {
      const first = page(box(0)), second = page(box(1));
      manager.startDialogues(new core.DialogueChainBuilder().add(first, second));
      return { first, second };
    };
    const packed = { widgetId: uid(group, child) }, split = { groupId: group, childId: child }, both = { ...packed, ...split };
    const valid = [
      button(1, group, child), resume(group, child), resume(group, child, child), { ...resume(group, child), childIndex: -1 },
      ...[undefined, null, -1, NONE].map(slot => widget({ ...both, slot })), widget(split), widget(packed),
    ];
    for (const packet of valid) {
      const { second } = show();
      await answer(connection, packet);
      assert.ok(manager.getCurrent() === second, JSON.stringify(packet));
    }
    const { first } = show();
    const refused = [
      button(1, group, child, 7), resume(group, child, 7), button(2, group, child), button(1, group, child + 1), resume(group, child + 1),
      { ...resume(group, child), groupId: 219, childId: 1 }, { ...resume(group, child), childId: child + 1 },
      widget({ ...packed, groupId: 219, childId: 1 }), widget({ ...split, widgetId: uid(219, 1) }), widget({ groupId: group }),
    ];
    for (const packet of refused) {
      await answer(connection, packet);
      assert.ok(manager.getCurrent() === first, JSON.stringify(packet));
    }
    // A click on a page drawn since is the old page's, whatever else it names.
    await connection.dispatch([widget({ ...split, widgetId: uid(219, 1) }), button(1, group, child)]);
    const { first: newer } = show();
    connection.processTurnPackets();
    assert.ok(manager.getCurrent() === newer);
  });
}

// ------------------------------------------------------------------------------- the Zuk introduction

const UNCLAMP = 10670, MINIMAP = 6719, OVERLAY = (161 << 16) | 1;

/** Wave 69, `after` ticks into the introduction. */
async function introduction(after) {
  const made = await client(), { player } = made;
  player.setAttribute("inferno:start-wave", 69);
  Run.enter(player);
  const session = Run.sessionOf(player);
  for (let i = 0; i < 60 && !(session.zuk?.introStep > 0); i++) await ticks(1);
  assert.equal(session.zuk?.introStep, 1);
  await ticks(after);
  return { ...made, session, sender: player.getPacketSender() };
}
function crystal(player) {
  const request = { player };
  PM.emitCustomEvent("escape-crystal:escape", request);
  assert.equal(request.escaped, true);
}

test("escaping between the introduction's two boxes clamps the chat again", async () => {
  const { player, sender } = await introduction(2);
  assert.equal(sender.getSubInterfaceAt(CHAT), undefined);
  assert.equal(sender.getVarbit(UNCLAMP), 1);
  assert.equal(sender.getVarbit(MINIMAP), 2);
  crystal(player);
  assert.equal(sender.getVarbit(UNCLAMP), 0);
  assert.equal(sender.getVarbit(MINIMAP), 0);
});

test("the introduction's clean-up closes its own box alone and leaves a newer menu its setting", async () => {
  const { player, sender, session } = await introduction(2);
  core.MultiChatboxPrompt.showPrompt("Other", player, "Another menu", ["One", () => {}, "Two", () => {}]);
  const menu = sender.getSubInterfaceAt(CHAT);
  Zuk.closeHud(player, session.zuk);
  assert.ok(sender.getSubInterfaceAt(CHAT) === menu);
  assert.equal(sender.getVarbit(UNCLAMP), 1);
  sender.sendInterfaceRemoval();
  assert.equal(sender.getVarbit(UNCLAMP), 0);

  const other = await introduction(2);
  core.StatementDialogue.send(other.player, "Something else.");
  const box = other.sender.getSubInterfaceAt(CHAT);
  Zuk.closeHud(other.player, other.session.zuk);
  assert.ok(other.sender.getSubInterfaceAt(CHAT) === box);
  assert.equal(other.sender.getVarbit(UNCLAMP), 0);

  const first = await introduction(0);
  assert.equal(first.sender.getChatboxGroupId(), 229);
  Zuk.closeHud(first.player, first.session.zuk);
  assert.equal(first.sender.getChatboxGroupId(), -1);
});

for (const after of [0, 2, 5]) {
  test(`a minimap written ${after} ticks into the introduction outlasts an escape, as do its overlay, bank, BUSY and hold`, async () => {
    const { player, sender } = await introduction(after);
    sender.sendVarbit(MINIMAP, 3).sendSubInterface(OVERLAY, 77, 1).sendInterface(12);
    sender.sendVarbit(12393, 1);
    player.getMovementQueue().setBlockMovement(true);
    crystal(player);
    assert.equal(sender.getVarbit(MINIMAP), 3);
    assert.equal(sender.getSubInterfaceAt(OVERLAY).groupId, 77);
    assert.equal(player.getInterfaceId(), 12);
    assert.equal(sender.getVarbit(12393), 1);
    assert.equal(player.getMovementQueue().isMovementBlocked(), true);
    player.getMovementQueue().setBlockMovement(false);
  });
}

test("a minimap another feature takes stays theirs through the introduction's end and the run's", async () => {
  const { player, sender, session } = await introduction(5);
  sender.sendVarbit(MINIMAP, 3);
  for (let i = 0; i < 20 && !session.zuk.started; i++) await ticks(1);
  assert.equal(session.zuk.started, true);
  assert.equal(sender.getVarbit(MINIMAP), 3);
  Run.leave(player);
  assert.equal(sender.getVarbit(MINIMAP), 3);

  const own = await introduction(5);
  for (let i = 0; i < 20 && !own.session.zuk.started; i++) await ticks(1);
  assert.equal(own.sender.getVarbit(MINIMAP), 0);
  own.sender.sendVarbit(MINIMAP, 3);
  Run.leave(own.player);
  assert.equal(own.sender.getVarbit(MINIMAP), 3, "written after the introduction");
});
