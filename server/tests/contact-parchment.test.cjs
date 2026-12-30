const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SCROLL = 10585;
const BITS = "quest.contact.bits";
const at = [2284, 4314, 0];
before(async () => {
  h.key = "contact";
  await h.setup([at, [2258, 4317]], { definitions: true });
  h.tick = h.worldTick;
});
after(() => h.teardown());

function actor(t, stage = 40, bits = 16, items = []) {
  const f = h.actor(t, { at, stage, items, attributes: { [BITS]: bits, "account:onboarded": true } });
  h.ticks(f, 3);
  return f;
}

async function search(f) {
  await h.dispatch(f, { type: "object_option", id: 44597, x: 2284, y: 4315, clickType: 1 });
  h.ticks(f, 3);
}

const read = (f, slot) => h.dispatch(f, { type: "inventory_action", itemId: SCROLL, slot, widgetId: 149 << 16, option: "Read" });

test("a lost unread parchment can be recovered once, then read directly from the item box", async (t) => {
  const f = actor(t, 40, 24);
  const p = f.player;
  await search(f);
  assert.equal(p.getInventory().getAmount(SCROLL), 1);
  assert.equal(p.getPacketSender().getChatboxGroupId(), 193);
  assert.equal(p.getPacketSender().getVarbit(13867), 1);
  assert.equal(h.stage(f), 40);
  await read(f, 0);
  assert.equal(p.getInterfaceId(), 498);
  assert.equal(h.stage(f), 50);
  await h.dispatch(f, { type: "interface_close" });
  p.getInventory().deleteAtSlot(0, 1);
  await search(f);
  assert.equal(p.getInventory().getAmount(SCROLL), 0);
});

for (const staleSearch of [true, false]) {
  const entry = staleSearch ? "stale bank search result" : "zero-count bank placeholder";
  test("a " + entry + " does not block parchment recovery", async t => {
    const f = actor(t, 40, 24);
    const bank = f.player.getBank(staleSearch ? h.core.Bank.BANK_SEARCH_TAB_INDEX : 0);
    bank.setItem(0, new h.core.Item(SCROLL, staleSearch ? 1 : 0));
    assert.equal(bank.get(0).getId(), SCROLL);
    assert.equal(bank.getAmount(SCROLL), staleSearch ? 1 : 0);
    await search(f);
    assert.equal(f.player.getInventory().getAmount(SCROLL), 1);
    assert.equal(h.stage(f), 40);
  });
}

for (const where of ["inventory", "bank", "later bank tab", "full", "before Jex", "after reading"]) {
  test("no parchment or extra message for " + where, async (t) => {
    const f = actor(t, where === "before Jex" ? 30 : where === "after reading" ? 50 : 40, 0,
      where === "full" ? Array(28).fill(590) : where === "inventory" ? [SCROLL] : []);
    const p = f.player;
    if (where === "bank") p.getBank(0).adds(SCROLL, 1);
    if (where === "later bank tab") {
      p.getBank(0).adds(590, 1);
      p.getBank(1).adds(995, 1);
      p.getBank(2).adds(SCROLL, 1);
      assert.equal(p.getBank(2).getAmount(SCROLL), 1);
    }
    if (where === "full") assert.ok(p.getInventory().isFull());
    const count = p.getInventory().getAmount(SCROLL);
    const from = f.messages.length;
    await search(f);
    assert.equal(p.getInventory().getAmount(SCROLL), count);
    assert.equal(p.getAttribute(BITS), 0);
    assert.deepEqual(f.messages.slice(from), []);
  });
}

for (const replacement of [null, 590, SCROLL]) test("queued Read resolves the current slot with " + replacement, async t => {
  const f = actor(t, 40, 24, [SCROLL, SCROLL]);
  const inventory = f.player.getInventory();
  const old = inventory.get(0);
  await f.connection.dispatch([{ type: "inventory_action", itemId: SCROLL, slot: 0, widgetId: 149 << 16, option: "Read" }]);
  inventory.deleteAtSlot(0, 1);
  if (replacement) inventory.adds(replacement, 1);
  assert.equal(inventory.get(0).getId(), replacement ?? -1);
  if (replacement) assert.notEqual(inventory.get(0), old);
  assert.equal(h.stage(f), 40);
  f.connection.processTurnPackets();
  assert.equal(h.stage(f), replacement === SCROLL ? 50 : 40);
  assert.equal(f.player.getInterfaceId() === 498, replacement === SCROLL);
});

test("missing and zero Contact flags use the omitted PlayerSave default", t => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { player } = h.actor(t, { at, stage: 40 });
  PlayerSave.applyAttributeDefaults(player);
  assert.equal(player.getAttribute(BITS), 0);
  player.setAttribute(BITS, 0);
  assert.equal(Object.hasOwn(PlayerSave.fromPlayer(player).attributes, BITS), false);
  player.setAttribute(BITS, 24);
  assert.equal(PlayerSave.fromPlayer(player).attributes[BITS], 24);
});

for (const value of ["24", [24], true, -1, 32, 8.5, { toString: null }]) {
  test("search replaces malformed flags " + JSON.stringify(value), async t => {
    const f = actor(t, 40, value);
    await search(f);
    assert.equal(f.player.getAttribute(BITS), 8);
  });
}

for (const [group, child] of [[193, 0], [229, 4]]) test("parchment reply leaves replacement " + group + " usable", async t => {
  const f = actor(t);
  await search(f);
  const manager = f.player.getDialogueManager();
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 193);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: -1 }]);
  const line = group === 193 ? new h.core.ItemStatementDialogue(0, 590, "Replacement.")
    : new h.core.StatementDialogue(0, "Replacement.");
  manager.startDialogues(new h.core.DialogueChainBuilder().add(line));
  h.tick(f);
  assert.equal(manager.getCurrent(), line);
  await h.continueLine(f);
  assert.equal(manager.isActive(), false);
});

test("Maisa cannot skip the unread orders", async (t) => {
  const f = actor(t, 40, 24, [SCROLL]);
  f.player.moveTo(new h.core.Location(2263, 4317, 0));
  const npc = h.spawn(f, 6164, [2258, 4317, 0]);
  h.ticks(f, 3);
  await h.talk(f, npc);
  assert.equal(h.shown(f), null);
  assert.equal(h.stage(f), 40);
});

test("a malformed saved stage cannot produce or read orders", async (t) => {
  const f = actor(t);
  f.player.setAttribute("quest.contact.stage", 40.5);
  await search(f);
  assert.equal(f.player.getInventory().getAmount(SCROLL), 0);
  f.player.getInventory().adds(SCROLL, 1);
  await read(f, 0);
  assert.equal(f.player.getAttribute("quest.contact.stage"), 40.5);
  assert.notEqual(f.player.getInterfaceId(), 498);
});
