const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, enter } = require("./sleeping-giants-harness.cjs");
const { send, widget, each, AWAY, CLICKS } = require("./helpers/tears-of-guthix-interrupts.cjs");
const Shared = require("../plugins/minigames/giantsfoundry/Shared.GiantsFoundry");
const Mould = require("../plugins/minigames/giantsfoundry/Mould.GiantsFoundry");
const Crucible = require("../plugins/minigames/giantsfoundry/Crucible.GiantsFoundry");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const consumed = new WeakMap();
before(async () => {
  await setup();
  // Observe the input boundary before native dialogue fallback can reject the packet.
  h.PM.createApi("FoundryInputObserver").onCustomEvent("player:input", event => {
    consumed.set(event.packet, event.handled);
  });
});
after(h.teardown);

const CHAT = (162 << 16) | 568;
const MAKE = 270, OPTIONS = 219, STATEMENT = 229, PLAYER = 217, ITEM = 193, DOUBLE = 11;
const MUSIC = 239, INVENTORY = 161, BACKPACK = 149;
const sender = f => f.player.getPacketSender();
const V = Shared.VARBIT;
const read = (f, id) => Shared.get(f.player, id);
const assets = f => [f.player.getInventory().getAmount(2351), Crucible.total(f.player)];
const option = { type: "object_option", id: 44776, x: 3373, y: 11488, clickType: 1 };
const reply = (group, child, childIndex) => ({ type: "dialogue_continue", widgetId: (group << 16) | child, childIndex });
const ironOnCrucible = () => ({ type: "item_on_object", objectId: 44776, x: 3373, y: 11488, itemId: 2351, slot: 0, widgetId: BACKPACK << 16 });
const answer = { type: "dialogue_amount", amount: 2 };

function smith(t, count = 2) {
  return enter(t, { stage: h.quest().completionValue, at: [3374, 11492, 0], items: Array(count).fill("IRON_BAR") });
}

async function openFill(f) {
  await f.connection.dispatch([{ ...option }]);
  for (let i = 0; i < 8 && !f.player.getCreationMenu(); i++) h.tick(f);
  assert.equal(f.player.getCreationMenu()?.getOptions().mode, 13, JSON.stringify(f.messages));
}

async function fill(f) {
  await openFill(f);
  await send(f, reply(MAKE, 16, 14));
}

async function quantity(f, slot = 0) {
  await f.connection.dispatch([{ ...ironOnCrucible(), slot }]);
  for (let i = 0; i < 8 && !h.core.MultiChatboxPrompt.getPending(f.player); i++) h.tick(f);
  assert.deepEqual(h.core.MultiChatboxPrompt.getPending(f.player)?.options, ["1", "X", "All"]);
}

async function use(f) {
  await quantity(f);
  await send(f, reply(OPTIONS, 1, 2));
  assert.ok(f.player.getEnteredAmountAction());
}

test("Fill credits all fourteen iron bars three ticks after the lever", async t => {
  const f = smith(t, 14);
  await fill(f);
  h.ticks(f, 2);
  assert.deepEqual(assets(f), [14, 0]);
  h.tick(f);
  assert.deepEqual(assets(f), [0, 14]);
  assert.equal(sender(f).getChatboxGroupId(), ITEM);
  assert.equal(sender(f).getVarbit(12393), 1);
  await send(f, reply(ITEM, 0, 0));
  assert.equal(sender(f).getVarbit(12393), 0);
  assert.match(f.messages.map(m => m.text).join(" "), /14 more metal bars/);
});

test("interrupted Fill preserves the bars", async () => {
  for (const stop of [f => f.player.moveTo(f.player.getLocation().clone()),
    f => f.player.getSkillManager().setCurrentLevel(h.core.Skill.SMITHING, 1, false),
    f => {
      const movement = new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(0, 1, 0), 0, 90, 0, -1);
      f.player.setForceMovement(movement).setForceMovement(null);
      f.player.getUpdateFlag().reset();
    }, AWAY["a move"]]) await each(async t => {
    const f = smith(t);
    await fill(f);
    await stop(f);
    h.ticks(f, 4);
    assert.deepEqual(assets(f), [2, 0], String(stop));
  });
});

test("a boost that runs out during the lever says which level the metal needs", async t => {
  const f = smith(t);
  await fill(f);
  h.tick(f);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.SMITHING, 1, false);
  h.ticks(f, 3);
  assert.equal(h.shown(f)?.text, "You need a Smithing level of 15 to add iron to the crucible.");
  assert.deepEqual(assets(f), [2, 0]);
  assert.equal(sender(f).getVarbit(12393), 0);
});

// The client's bytes: a button with no slot and no item (IF_BUTTON1), or a wield from the pack (IF_BUTTON3).
const button = (group, child) => [23, group >> 8, group & 255, 0, child, 255, 255, 255, 255];
const clicks = bytes => async f => {
  await f.connection.dispatch(decodeClientPackets(Buffer.from(bytes)));
};
/** What a smith does while the metal runs, and the window it leaves open. */
const PLAY = {
  "equipment stats": [clicks(button(387, 1)), 84],
  "items kept on death": [clicks(button(387, 5)), 4],
  "All Settings": [clicks(button(116, 32)), 134],
  "a one-tile walk": [CLICKS["a one-tile walk"], -1],
  "a walk to the jig": [f => f.connection.dispatch([{ type: "move", worldX: 3371, worldY: 11493, modifierFlags: 0 }]), -1],
  // e2b1ce33 t1967: the bucket is used on the waterfall a tick before the metal reaches the jig.
  "the waterfall": [f => f.connection.dispatch([{ ...option, id: 44632, x: 3357 }]), -1],
  "a wield": [async f => {
    const id = h.core.ItemIdentifiers.IRON_DAGGER;
    f.player.getInventory().setItem(20, new h.core.Item(id, 1));
    await clicks([31, 0, 149, 0, 0, 0, 20, id >> 8, id & 255])(f);
    h.tick(f);
    assert.equal(f.player.getEquipment().get(h.core.Equipment.WEAPON_SLOT)?.getId(), id);
  }, -1],
  "another chatbox": [f => h.core.StatementDialogue.send(f.player, "Other"), -1],
};

for (const [name, [play, window]] of Object.entries(PLAY)) {
  test(`Fill and Pour go on through ${name}`, async () => {
    for (let wait = 0; wait < 2; wait++) await each(async t => {
      const f = smith(t);
      await fill(f);
      h.ticks(f, wait);
      await play(f);
      h.tick(f);
      if (window > 0) assert.equal(f.player.getInterfaceId(), window);
      h.ticks(f, 4);
      assert.deepEqual(assets(f), [0, 2], `Fill +${wait}`);
    });
    for (let wait = 0; wait < 4; wait++) await each(async t => {
      const f = smith(t);
      await pour(f);
      h.ticks(f, wait);
      await play(f);
      h.ticks(f, 6);
      assert.deepEqual([Crucible.total(f.player), read(f, V.MOULD_STATE), read(f, V.ALLOY_DIFFICULTY)], [0, 2, 20], `Pour +${wait}`);
      if (window < 0) assert.equal(sender(f).getVarbit(12393), 0);
    });
  });
}

test("a window opened beside the Fill menu leaves the answer usable", async () => {
  for (const name of ["items kept on death", "All Settings"]) await each(async t => {
    const f = smith(t);
    await openFill(f);
    await PLAY[name][0](f);
    h.tick(f);
    await send(f, reply(MAKE, 16, 14));
    h.ticks(f, 4);
    assert.deepEqual(assets(f), [0, 2], name);
  });
});

test("another question during the lever neither stops it nor leaves busy up", async t => {
  const f = smith(t);
  await fill(f);
  await f.connection.dispatch([{ ...option }]);
  h.ticks(f, 5);
  assert.deepEqual(assets(f), [0, 2]);
  await send(f, { type: "interface_close" });
  h.tick(f);
  assert.equal(sender(f).getVarbit(12393), 0);
});

test("a wield that takes the Fill menu's recipe clears busy", async t => {
  const f = smith(t);
  await openFill(f);
  await PLAY["a wield"][0](f);
  h.tick(f);
  assert.equal(sender(f).getVarbit(12393), 0);
  assert.deepEqual(assets(f), [2, 0]);
});

test("a queued X answer leaves a new prompt usable", async t => {
  const f = smith(t);
  await use(f);
  await f.connection.dispatch([{ ...answer }]);
  let received = 0;
  f.player.setEnteredAmountAction({ execute: n => { received = n; } });
  sender(f).sendEnterAmountPrompt("Other");
  f.connection.processTurnPackets();
  assert.equal(received, 0);
  await send(f, { ...answer });
  assert.equal(received, 2);
  await use(f);
  await send(f, widget(MUSIC, 15));
  await send(f, { ...answer });
  h.ticks(f, 4);
  assert.deepEqual(assets(f), [0, 2]);
});

test("an old amount cannot answer a newly opened X", async t => {
  const f = smith(t);
  await f.connection.dispatch([ironOnCrucible()]);
  for (let i = 0; i < 8 && !h.core.MultiChatboxPrompt.getPending(f.player); i++) h.tick(f);
  await f.connection.dispatch([reply(OPTIONS, 1, 2), { ...answer }]);
  f.connection.processTurnPackets();
  assert.ok(f.player.getEnteredAmountAction());
  await send(f, { ...answer });
  h.ticks(f, 4);
  assert.deepEqual(assets(f), [0, 2]);
});

function preparePour(f) {
  for (const [key, value] of [[V.METAL_COUNT_FIRST, 14], [V.METAL_COUNT_FIRST + 1, 14],
    [V.CRUCIBLE_STATE, 2], [V.MOULD_STATE, 1], [V.MOULD_FORTE, 6], [V.MOULD_BLADE, 6], [V.MOULD_TIP, 6]]) {
    Shared.set(f.player, key, value);
  }
}

async function pour(f) {
  preparePour(f);
  await f.connection.dispatch([{ ...option }]);
  for (let i = 0; i < 8 && !read(f, V.ALLOY_DIFFICULTY); i++) h.tick(f);
  assert.equal(read(f, V.ALLOY_DIFFICULTY), 20, JSON.stringify(f.messages));
}

test("Pour holds busy for the push and lets the smith approach the jig during flow", async t => {
  const f = smith(t);
  await pour(f);
  assert.deepEqual(f.varbits.filter(v => v.id === 12393).map(v => v.value), [1, 0]);
  h.tick(f);
  for (let i = 0; i < 3; i++) {
    await f.connection.dispatch([{ ...option, id: 44777, x: 3370 }]);
    h.tick(f);
  }
  assert.equal(Crucible.total(f.player), 28);
  h.tick(f);
  assert.equal(Crucible.total(f.player), 0);
  assert.equal(read(f, V.MOULD_STATE), 2);
});

test("a displaced pour cannot consume metal or duplicate a stored preform", async () => {
  for (const stop of [f => Shared.set(f.player, V.PREFORM_STORED, 1),
    f => Shared.set(f.player, V.MOULD_STATE, 0), f => f.player.moveTo(f.player.getLocation().clone())]) await each(async t => {
    const f = smith(t);
    await pour(f);
    await stop(f);
    h.ticks(f, 6);
    assert.equal(Crucible.total(f.player), 28);
    assert.equal(read(f, V.ALLOY_DIFFICULTY), 0);
  });
});

test("the full crucible refuses another bar without taking it", async t => {
  const f = smith(t);
  Shared.set(f.player, V.METAL_COUNT_FIRST, 28);
  Shared.set(f.player, V.CRUCIBLE_STATE, 2);
  await f.connection.dispatch([ironOnCrucible()]);
  for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, Crucible.MESSAGE.ALREADY_FULL);
  assert.deepEqual(assets(f), [2, 28]);
});

test("a lost bar cancels the chosen batch instead of silently melting the rest", async t => {
  const f = smith(t);
  await fill(f);
  f.player.getInventory().deleteAtSlot(0, 1);
  h.ticks(f, 4);
  assert.deepEqual(assets(f), [1, 0]);
  assert.equal(sender(f).getVarbit(12393), 0);
});

test("a queued receipt cannot dismiss a replacement item box", async t => {
  const f = smith(t);
  await fill(f);
  h.ticks(f, 3);
  assert.equal(sender(f).getChatboxGroupId(), ITEM);
  await f.connection.dispatch([reply(ITEM, 0, 0)]);
  const { DialogueChainBuilder, ItemStatementDialogue, EndDialogue } = h.core;
  f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, 2349, "Another bar."), new EndDialogue(1)));
  f.connection.processTurnPackets();
  assert.equal(h.shown(f)?.text, "Another bar.");
  await send(f, reply(ITEM, 0, 0));
  assert.equal(sender(f).getChatboxGroupId(), -1);
});

const mount = f => sender(f).getSubInterfaceAt(CHAT);

async function tabs(f) {
  const current = mount(f);
  for (const packet of [widget(MUSIC, 15), widget(INVENTORY, 62)]) {
    await send(f, packet);
    assert.equal(consumed.get(packet), false);
  }
  assert.ok(current && mount(f) === current);
}

function redraw(f) {
  const old = mount(f);
  sender(f).forgetClosedSubInterfaces();
  f.player.getDialogueManager().refreshCurrent();
  assert.ok(mount(f) !== old && mount(f)?.groupId === old.groupId);
}

async function replace(f, packet, delay, open) {
  const old = mount(f);
  await f.connection.dispatch([packet]);
  open();
  const current = mount(f);
  assert.ok(current && current !== old && current.groupId === old.groupId);
  if (delay) {
    f.player.getSession().setTurnPacketProcessor(() => {});
    h.tick(f);
    f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  }
  f.connection.processTurnPackets();
  assert.ok(mount(f) === current);
  await tabs(f);
}

for (const delay of [0, 1]) {
  test(`queued Fill cannot run a replacement recipe at +${delay}`, async t => {
    const f = smith(t);
    await openFill(f);
    await tabs(f);
    let calls = 0;
    const packet = reply(MAKE, 16, 1);
    await replace(f, packet, delay, () => sender(f).sendCreationMenu(
      new h.core.CreationMenu("Other", [2349, 2351], { execute() { calls++; } })));
    assert.equal(calls, 0);
    await send(f, { ...packet });
    assert.equal(calls, 1);
  });

  for (const action of [reply, widget]) {
    test(`queued quantity ${action.name} cannot answer a new native option at +${delay}`, async t => {
      const f = smith(t);
      await quantity(f);
      await tabs(f);
      const packet = action === widget ? widget(OPTIONS, 1, { slot: 1 }) : reply(OPTIONS, 1, 1);
      let calls = 0;
      const { DialogueChainBuilder, OptionDialogue } = h.core;
      await replace(f, packet, delay, () => f.player.getDialogueManager().startDialogues(
        new DialogueChainBuilder().add(new OptionDialogue(0, { executeOption() { calls++; } }, "One", "Two"))));
      assert.equal(calls, 0);
      await send(f, { ...packet });
      assert.equal(calls, 1);
      assert.equal(consumed.get(packet), false, "core owns native options");
    });

    for (const [group, child] of [[STATEMENT, 4], [PLAYER, 5], [ITEM, 0], [DOUBLE, 4]]) {
      for (const placement of ["neither", "original", "replacement", "both"]) {
        test(`queued crucible ${group} ${action.name} leaves a new line at +${delay}, redraw ${placement}`, async t => {
          const f = smith(t, group === ITEM ? 0 : 2);
          const { DialogueChainBuilder, EndDialogue, ItemStatementDialogue, DoubleItemStatementDialogue,
            PlayerDialogue, StatementDialogue, Item, ItemIdentifiers } = h.core;
          let line;
          if (group === ITEM) {
            await fill(f);
            line = new ItemStatementDialogue(0, 2349, "Other");
          } else if (group === DOUBLE) {
            const itemId = ItemIdentifiers.IRON_PLATEBODY;
            f.player.getInventory().setItem(0, new Item(itemId, 1));
            await f.connection.dispatch([{ ...ironOnCrucible(), itemId }]);
            line = new DoubleItemStatementDialogue(0, itemId, 2351, "Other");
          } else {
            preparePour(f);
            Shared.set(f.player, V.MOULD_STATE, 0);
            await f.connection.dispatch([group === PLAYER ? { ...option } : ironOnCrucible()]);
            line = group === PLAYER ? new PlayerDialogue(0, "Other") : new StatementDialogue(0, "Other");
          }
          for (let i = 0; i < 12 && mount(f)?.groupId !== group; i++) h.tick(f);
          assert.equal(mount(f)?.groupId, group);
          if (placement === "original" || placement === "both") redraw(f);
          const packet = action(group, child, 0);
          await replace(f, packet, delay, () => {
            f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(line, new EndDialogue(1)));
            if (placement === "replacement" || placement === "both") redraw(f);
          });
          assert.equal(consumed.get(packet), true);
          await send(f, action(group, child, 0));
          assert.equal(sender(f).getChatboxGroupId(), -1);
        });
      }
    }
  }
}

for (const slot of [0, 4]) {
  test(`Fill rejects an identical replacement in slot ${slot}`, async t => {
    const f = smith(t);
    await fill(f);
    const inv = f.player.getInventory();
    inv.deleteAtSlot(0, 1);
    inv.setItem(slot, new h.core.Item(2351, 1));
    h.ticks(f, 4);
    assert.deepEqual(assets(f), [2, 0]);
    assert.equal(sender(f).getVarbit(12393), 0);
  });
}

test("item-on melts the selected copy even after a slot swap", async t => {
  const f = smith(t);
  const inv = f.player.getInventory(), other = inv.getItems()[0];
  await quantity(f, 1);
  await send(f, reply(OPTIONS, 1, 1));
  inv.swap(1, 4);
  h.ticks(f, 4);
  assert.deepEqual(assets(f), [1, 1]);
  assert.ok(inv.getItems()[0] === other);
});

for (const when of ["before push", "before score", "after score"]) {
  test(`Pour checks a Smithing boost ${when}`, async t => {
    const f = smith(t);
    preparePour(f);
    const expire = () => f.player.getSkillManager().setCurrentLevel(h.core.Skill.SMITHING, 1, false);
    if (when === "before push") expire();
    await f.connection.dispatch([{ ...option }]);
    if (when !== "before push") {
      for (let i = 0; i < 8 && !sender(f).getVarbit(12393); i++) h.tick(f);
      assert.equal(sender(f).getVarbit(12393), 1);
      if (when === "after score") {
        h.tick(f);
        assert.equal(read(f, V.ALLOY_DIFFICULTY), 20);
      }
      expire();
    }
    h.ticks(f, 12);
    assert.deepEqual([Crucible.total(f.player), read(f, V.MOULD_STATE), read(f, V.ALLOY_DIFFICULTY)], [28, 1, 0]);
    const line = "You need a Smithing level of 31 to pour metal into this mould.";
    assert.equal(f.messages.filter(m => m.text === line).length, 1, JSON.stringify(f.messages));
    assert.equal(h.shown(f)?.text, when === "before push" ? line : undefined);
    if (when === "before push") assert.ok(!f.varbits.some(v => v.id === 12393 && v.value));
  });
}

test("Pour names the highest level the mould needs, each time it is clicked", async t => {
  const f = smith(t);
  preparePour(f);
  Shared.set(f.player, V.MOULD_TIP, 1);
  Shared.set(f.player, Mould.unlockVarbit(2, Mould.part(2, 1).structId), 1); // a bought mould
  const needed = Math.max(...[6, 6, 1].map((index, tab) => Mould.part(tab, index).level));
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.SMITHING, needed - 1, false);
  for (let clicks = 1; clicks <= 2; clicks++) {
    await f.connection.dispatch([{ ...option }]);
    h.ticks(f, 8);
    assert.equal(h.shown(f)?.text, Crucible.MESSAGE.MOULD_LEVEL(needed));
    assert.equal(f.messages.length, clicks);
  }
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.SMITHING, needed, false);
  await f.connection.dispatch([{ ...option }]);
  h.ticks(f, 9);
  assert.deepEqual([Crucible.total(f.player), read(f, V.MOULD_STATE)], [0, 2]);
});

test("Pour never refuses in silence when its saved state does not fit", async () => {
  for (const [key, value, text] of [[V.MOULD_TIP, 0, Crucible.MESSAGE.SET_MOULD_FIRST],
    [V.METAL_COUNT_FIRST, 4, Crucible.MESSAGE.NEED_MORE(10)]]) await each(async t => {
    const f = smith(t);
    preparePour(f);
    Shared.set(f.player, key, value);
    await f.connection.dispatch([{ ...option }]);
    h.ticks(f, 9);
    assert.equal(f.messages.filter(m => m.text.endsWith(text)).length, 1, JSON.stringify(f.messages));
    assert.deepEqual([read(f, V.MOULD_STATE), read(f, V.ALLOY_DIFFICULTY), sender(f).getVarbit(12393)], [1, 0, 0]);
  });
});

test("changing the blade after score rolls back Pour", async t => {
  const f = smith(t);
  await pour(f);
  Shared.set(f.player, V.MOULD_BLADE, 7);
  h.ticks(f, 6);
  assert.deepEqual([Crucible.total(f.player), read(f, V.MOULD_STATE), read(f, V.ALLOY_DIFFICULTY)], [28, 1, 0]);
});

test("replacing the clicked source during the quantity prompt cancels item-on", async t => {
  const f = smith(t);
  await quantity(f, 1);
  f.player.getInventory().setItem(1, new h.core.Item(2351, 1));
  await send(f, reply(OPTIONS, 1, 1));
  h.ticks(f, 4);
  assert.deepEqual(assets(f), [2, 0]);
});

test("a cancelled Pour leaves a later busy write alone", async t => {
  const f = smith(t);
  await pour(f);
  Shared.set(f.player, V.MOULD_TIP, 7);
  sender(f).sendVarbit(12393, 1);
  h.ticks(f, 6);
  assert.equal(sender(f).getVarbit(12393), 1);
  assert.deepEqual([Crucible.total(f.player), read(f, V.ALLOY_DIFFICULTY)], [28, 0]);
});

// Swing on a bullroarer and Read on a dossier, from the last backpack slot (IF_BUTTON2 on 149:0). Both hold the player for a few ticks.
const HOLDS = { "a bullroarer swung": [716, "1900950000001b02cc"], "a dossier read": [9589, "1900950000001b2575"] };
async function holdWith(connection, [id, hex]) {
  const { player } = connection, queue = player.getMovementQueue(), before = queue.getBlockMovementGeneration();
  player.getInventory().setItem(27, new h.core.Item(id, 1));
  await connection.dispatch(require("../dist/net/protocol/ClientProtocol").decodeClientPackets(Buffer.from(hex, "hex")));
  connection.processTurnPackets();
  assert.notEqual(queue.getBlockMovementGeneration(), before, "the item holds the player");
}

test("Fill and Pour go on through a bullroarer and a dossier", async () => {
  for (const use of Object.values(HOLDS)) {
    await each(async t => {
      const f = smith(t);
      await fill(f);
      await holdWith(f.connection, use);
      h.ticks(f, 5);
      assert.deepEqual(assets(f), [0, 2]);
    });
    await each(async t => {
      const f = smith(t);
      await pour(f);
      await holdWith(f.connection, use);
      h.ticks(f, 6);
      assert.deepEqual([Crucible.total(f.player), read(f, V.MOULD_STATE)], [0, 2]);
    });
  }
});
