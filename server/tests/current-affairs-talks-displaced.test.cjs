// Run after `yarn build`: node --test tests/current-affairs-talks-displaced.test.cjs
// Current Affairs' talks with something else opened over them, at every box: another feature's chatbox, an amount prompt, a creation menu or
// the bank. The talk is over, also when it is continued on that very tick, and the other stays. Ours: no public recording shows it.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, each, box, setup, answer, boxes, atBox, items, progress, TALKS, HANS, CHARCOAL } = require("./helpers/current-affairs.cjs");

const ELSE = "Something else.", BANK = 12, CREATION_MENU = 270, SETTLE = 6;
before(setup);
after(() => h.teardown());

const builder = () => new h.core.DialogueChainBuilder();
/** Each opened as the features that use it open it. */
const CHATBOXES = {
  "a dialogue": (f) => f.player.getDialogueManager().startDialogues(builder().add(new h.core.StatementDialogue(0, ELSE))),
  "a lone message box": (f) => h.core.StatementDialogue.send(f.player, ELSE),
  "a lone item box": (f) => h.core.ItemStatementDialogue.send(f.player, CHARCOAL, ELSE),
  "a lone line of the player's": (f) => h.core.PlayerDialogue.send(f.player, ELSE, 554),
  "a lone line of an NPC's": (f) => new h.core.NpcDialogue(0, HANS, ELSE).send(f.player),
};
const sameState = (f, was, had, label) => {
  assert.deepEqual(progress(f), was, label);
  assert.deepEqual(items(f), had, label);
};

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: another chatbox over it is continued for itself, on the tick it comes or later`, async () => {
    const count = await boxes(talk);
    for (const [other, open] of Object.entries(CHATBOXES)) for (const wait of [0, 2]) for (let i = 0; i < count; i++) await each(async (t) => {
      const label = `${other} ${wait} ticks on, box ${i + 1} of ${count}`;
      const f = await atBox(t, talk, i), was = progress(f), had = items(f);
      open(f);
      h.ticks(f, wait);
      assert.notEqual(box(f)[0], -1, `${label}: it stays up`);
      const said = f.said.length;
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: box(f)[0] << 16, childIndex: -1 }]);
      f.connection.processTurnPackets();
      assert.equal(box(f)[0], -1, `${label}: its one Continue closes it`);
      h.ticks(f, SETTLE);
      assert.deepEqual([h.shown(f), box(f)[0]], [null, -1], `${label}: nothing of the talk comes back`);
      assert.deepEqual(f.said.slice(said), [], label);
      sameState(f, was, had, label);
    });
  });

  test(`${name}: another feature's menu over it still answers`, async () => {
    const count = await boxes(talk);
    for (const wait of [0, 2]) for (let i = 0; i < count; i++) await each(async (t) => {
      const label = `${wait} ticks on, box ${i + 1} of ${count}`;
      const f = await atBox(t, talk, i), was = progress(f), had = items(f), picked = [];
      h.PM.createApi("CurrentAffairsOtherMenu").sendMultiChatboxPrompt(f.player, ELSE, "One", () => picked.push("One"), "Two", () => picked.push("Two"));
      h.ticks(f, wait);
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 2 }]);
      f.connection.processTurnPackets();
      h.ticks(f, SETTLE);
      assert.deepEqual(picked, ["Two"], label);
      assert.deepEqual([h.shown(f), box(f)[0]], [null, -1], label);
      sameState(f, was, had, label);
    });
  });

  test(`${name}: the bank or a creation menu opened over it ends it and stays`, async () => {
    const count = await boxes(talk);
    const windows = {
      "the bank": [(f) => f.player.getBank(0).open(), (f) => assert.equal(f.player.getInterfaceId(), BANK)],
      "a creation menu": [
        (f) => f.player.getPacketSender().sendCreationMenu(new h.core.CreationMenu("How many?", [CHARCOAL], { execute: () => {} })),
        (f) => assert.deepEqual([f.player.getCreationMenu() != null, f.player.getPacketSender().isSubInterfaceOpen(CREATION_MENU)], [true, true]),
      ],
    };
    for (const [window, [open, assertOpen]] of Object.entries(windows)) for (const wait of [0, 2]) for (let i = 0; i < count; i++) await each(async (t) => {
      const label = `${window} ${wait} ticks on, box ${i + 1} of ${count}`;
      const f = await atBox(t, talk, i), was = progress(f), had = items(f), reply = answer(f), said = f.said.length;
      open(f);
      h.ticks(f, wait);
      await f.connection.dispatch([reply]);
      f.connection.processTurnPackets();
      h.ticks(f, SETTLE);
      assertOpen(f);
      assert.equal(f.player.getDialogueManager().isActive(), false, label);
      assert.deepEqual(f.said.slice(said), [], label);
      sameState(f, was, had, label);
    });
  });

  test(`${name}: an amount prompt over it ends it and still takes its answer`, async () => {
    const count = await boxes(talk);
    for (const wait of [0, 2]) for (let i = 0; i < count; i++) await each(async (t) => {
      const label = `${wait} ticks on, box ${i + 1} of ${count}`;
      const f = await atBox(t, talk, i), was = progress(f), had = items(f), reply = answer(f), entered = [], said = f.said.length;
      f.player.setEnteredAmountAction({ execute: (amount) => entered.push(amount) });
      f.player.getPacketSender().sendEnterAmountPrompt("How many?");
      h.ticks(f, wait);
      await f.connection.dispatch([reply]);
      f.connection.processTurnPackets();
      h.ticks(f, 2);
      await f.connection.dispatch([{ type: "dialogue_amount", amount: 7 }]);
      f.connection.processTurnPackets();
      h.ticks(f, SETTLE);
      assert.deepEqual(entered, [7], label);
      assert.deepEqual(f.said.slice(said), [], label);
      sameState(f, was, had, label);
    });
  });
}

const { actor, begin, step, use, FORM, OFFICE, MAYOR, BOWL, DOCKS, AWAY, readyToTeleport } = require("./helpers/current-affairs.cjs");

test("a creation menu opens once over a form line", async (t) => {
  const f = await begin(t, TALKS["Catherine, the form"]);
  let opens = 0;
  h.PM.createApi("CurrentAffairsOpenCount").onCustomEvent("interface:opened", ({ player, groupId }) => {
    if (player === f.player && groupId === CREATION_MENU) opens++;
  });
  f.player.getPacketSender().sendCreationMenu(new h.core.CreationMenu("How many?", [CHARCOAL], { execute() {} }));
  assert.equal(opens, 1);
});

test("a creation pick frees the covered form on the same turn", async (t) => {
  const f = await begin(t, TALKS["Catherine, the form"]), sender = f.player.getPacketSender(), made = [];
  sender.sendCreationMenu(new h.core.CreationMenu("How many?", [CHARCOAL], {
    execute: (item, amount) => made.push([item, amount]),
  }));
  assert.ok(sender.isSubInterfaceOpen(CREATION_MENU));
  h.ticks(f, 2);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (CREATION_MENU << 16) | 15, childIndex: 1 }]);
  f.connection.processTurnPackets();
  assert.deepEqual(made, [[CHARCOAL, 1]]);
  for (const wait of [0, 5]) {
    h.ticks(f, wait);
    assert.equal(sender.isSubInterfaceOpen(CREATION_MENU), false);
    assert.deepEqual(box(f), [-1, undefined]);
    assert.equal(sender.hasModalInterface(), false);
    assert.equal(f.player.getDialogueManager().isActive(), false);
  }
});

function tClose(sender) {
  const remove = sender.sendInterfaceRemoval;
  let calls = 0;
  sender.sendInterfaceRemoval = function (...args) { calls++; return remove.apply(this, args); };
  return () => calls;
}

for (const [label, open, stays] of [
  ["text with action", (s, p) => {
    p.setEnteredSyntaxAction({ execute() {} });
    s.sendEnterInputPrompt("Name?");
  }, (s) => s.hasInputPrompt()],
  ["text", (s) => s.sendEnterInputPrompt("Name?")],
  ["amount", (s) => s.sendEnterAmountPrompt("How many?")],
  ...[(161 << 16) | 18, (164 << 16) | 16].map((target) => [
    String(target), (s) => s.sendSubInterface(target, 119, 0), (s) => s.getSubInterfaceAt(target)?.groupId === 119,
  ]),
]) {
  test(`audit menu and line yield to ${label} before the same turn's reply`, async () => {
    for (const menu of [true, false]) for (const wait of [0, 1]) await each(async (t) => {
      const f = await begin(t, TALKS["Catherine, the audit"]), sender = f.player.getPacketSender();
      for (let i = 0; menu && i < 30 && box(f)[0] !== 219; i++) await step(f);
      assert.equal(box(f)[0] === 219, menu);
      const reply = answer(f), was = progress(f), said = f.said.length;
      const close = tClose(sender);
      open(sender, f.player);
      h.ticks(f, wait);
      await f.connection.dispatch([reply]);
      f.connection.processTurnPackets();
      if (stays) assert.ok(stays(sender));
      assert.equal(close(), 0);
      assert.deepEqual(progress(f), was);
      assert.equal(f.said.length, said);
      assert.equal(f.player.getDialogueManager().isActive(), false);
    });
  });
}

test("the last form line closes only its own box", async (t) => {
  const talk = TALKS["Catherine, the form"], f = await atBox(t, talk, await boxes(talk) - 1);
  const close = t.mock.method(f.player.getPacketSender(), "sendInterfaceRemoval");
  await step(f);
  assert.equal(close.mock.callCount(), 0);
  assert.equal(box(f)[0], -1);
});

test("the charcoal refusal owns its box and yields to the bank", async (t) => {
  const f = actor(t, { at: OFFICE, stage: 10, items: [FORM] });
  await use(f, FORM, "Fill-in");
  assert.ok(box(f)[1]);
  assert.equal(box(f)[1], f.player.getDialogueManager().getOwner());
  const reply = answer(f);
  f.player.getBank(0).open();
  await f.connection.dispatch([reply]);
  f.connection.processTurnPackets();
  assert.equal(f.player.getInterfaceId(), BANK);
  assert.equal(f.player.getDialogueManager().isActive(), false);
});

const yes = { type: "dialogue_continue", widgetId: 584 << 16, childIndex: 1 };

async function destroy(t, id, ...following) {
  const f = actor(t, { at: DOCKS, stage: 20, items: [id] });
  readyToTeleport(f);
  await use(f, id, "Destroy");
  assert.equal(box(f)[0], 584);
  await f.connection.dispatch([yes, ...following]);
  f.connection.processTurnPackets();
  assert.equal(f.player.getInventory().getAmount(id), 0);
  return f;
}

for (const id of [MAYOR, BOWL]) test(`destroy ${id} leaves its item box open`, async (t) => {
  const f = await destroy(t, id);
  if (!f.player.getPacketSender().hasModalInterface()) h.core.StatementDialogue.send(f.player, ELSE);
  assert.equal(box(f)[0], 193);
  assert.ok(box(f)[1]);
  h.ticks(f, 2);
  assert.equal(box(f)[0], 193);
  assert.ok(box(f)[1]);
});

const { widget } = require("./helpers/tears-of-guthix-interrupts.cjs");
for (const [label, packet] of Object.entries({
  walk: { type: "move", worldX: 2803, worldY: 3429, modifierFlags: 0 },
  Escape: { type: "interface_close" },
  "run orb": { type: "varp_transmit", varpId: 173, value: 1 },
  emote: widget(216, 2, { slot: 0 }),
  "side tab": widget(541, 9),
})) test(`destroy followed by ${label} in the same turn leaves no box`, async (t) => {
  const f = await destroy(t, MAYOR, packet);
  assert.deepEqual(box(f), [-1, undefined]);
  h.ticks(f, 3);
  if (label === "walk") assert.equal(f.player.getLocation().getY(), 3429);
  assert.deepEqual(box(f), [-1, undefined]);
  assert.equal(f.player.getDialogueManager().isActive(), false);
});

for (const [label, leave] of Object.entries({
  ...AWAY,
  logout: (f) => { f.player.onLogout(); f.player.setRegistered(false); },
  modal: (f) => f.player.getPacketSender().sendSubInterface((161 << 16) | 18, 119, 0),
  prompt: (f) => {
    f.player.setEnteredAmountAction({ execute() {} });
    f.player.getPacketSender().sendEnterAmountPrompt("How many?");
  },
})) test(`destroy yields to ${label} on the confirming tick`, async (t) => {
  const f = await destroy(t, BOWL), sender = f.player.getPacketSender();
  assert.equal(box(f)[0], 193);
  await leave(f);
  h.ticks(f, 5);
  assert.notEqual(box(f)[0], 193);
  assert.equal(f.player.getDialogueManager().isActive(), false);
  if (label === "modal") assert.ok(sender.isSubInterfaceOpen(119));
  if (label === "prompt") assert.ok(sender.hasInputPrompt());
});
