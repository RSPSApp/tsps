// Real inventory submenu, Rub prompt and equipment packets through the normal teleport task.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
require("./helpers/keeps-shooting-stars.cjs");
const { encodeChatMessage } = require("../dist/net/protocol/ClientProtocol");

// The isolated harness supplies a Unix socket path. Windows needs a named pipe.
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = `\\\\.\\pipe\\wealth-${process.pid}`;

before(() => h.setup([[3222, 3218], [3163, 3478]]));
after(() => h.teardown());

const chains = [
  [11980, 11982, 11984, 11986, 11988, 2572],
  [20786, 20787, 20788, 20789, 20790, 12785],
];
const results = [
  "four charges left", "three charges left", "two charges left", "one charge left", "run out of charges",
];

const uses = chains.flatMap((chain) => results.map((result, i) => [chain[i], chain[i + 1], result]));

function button(groupId, childId, buttonNum, slot, itemId) {
  return { type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, slot, itemId, buttonNum, opId: buttonNum };
}

function actor(t, id, worn) {
  const f = h.actor(t, { at: [3222, 3218, 0], items: worn ? [] : [id] });
  if (worn) f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(id, 1));
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  f.notices = [];
  session.sendClientPacket = (frame) => {
    if (frame.includes("Ring of Wealth has") || frame.includes("ring of wealth has")) f.notices.push({ tick: f.tick, frame });
    return send(frame);
  };
  return f;
}

const rub = (id) => button(149, 0, 6, 0, id);

for (const route of ["submenu", "worn", "Rub"]) {
  for (const [id, next, result] of uses) {
    test(`Ring of wealth ${id} via ${route} reports ${result} once on arrival`, async (t) => {
      const worn = route === "worn", f = actor(t, id, worn);
      const ring = () => worn ? f.player.getEquipment().get(h.core.Equipment.RING_SLOT) : f.player.getInventory().getItems()[0];
      if (route === "Rub") {
        await h.dispatch(f, rub(id));
        const childIndex = h.MultiChatboxPrompt.getPending(f.player).options.indexOf("Grand Exchange") + 1;
        await h.dispatch(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex });
      } else {
        const click = worn ? button(387, 24, 3, -1, -1) : { ...rub(id), subOpId: 2 };
        await h.dispatch(f, click);
        // World 544, t993: another submenu click while casting, still only one use at t995.
        if (!worn && id === 11980) await f.connection.dispatch([click]);
      }
      assert.equal(ring().getId(), id);
      assert.deepEqual(f.notices, []);
      for (let i = 0; i < 8 && ring().getId() === id; i++) h.tick(f);
      assert.equal(ring().getId(), next);
      const arrival = f.tick;
      h.ticks(f, 2);
      assert.deepEqual(f.notices, [{ tick: arrival, frame: encodeChatMessage("game", `<col=7f007f>Your Ring of Wealth has ${result}.</col>`) }]);
    });
  }
}

// Unlike a direct worn or submenu click, Rub leaves a choice across turns.
// Send stale replies even with a window open, without waiting for busy to clear.
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}

const move = { type: "move", worldX: 3225, worldY: 3218, modifierFlags: 0, run: false };
const modal = (161 << 16) | 16;
const chat = (162 << 16) | 568;
const full = 11980;
const busy = 12393;
const other = (p) => p.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Another talk.")));
const widget = (id) => button(id >>> 16, id & 65535, 1, -1, -1);

async function open(f) {
  await h.dispatch(f, rub(full));
  const menu = h.MultiChatboxPrompt.getPending(f.player);
  assert.ok(menu?.options.includes("Grand Exchange"));
  return { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: menu.options.indexOf("Grand Exchange") + 1 };
}

function kept(f) {
  assert.equal(f.player.getInventory().getItems()[0].getId(), full);
  assert.deepEqual(f.notices, []);
  assert.equal(h.MultiChatboxPrompt.getPending(f.player), null);
}

async function land(f, choice) {
  const start = f.calls.length;
  await send(f, choice);
  h.ticks(f, 8);
  assert.equal(f.notices.length, 1);
  assert.equal(f.player.getInventory().getItems()[0].getId(), 11982);
  const writes = f.calls.slice(start).filter(c => c.name === "sendVarbit" && c.args[0] === busy);
  assert.equal(writes[0]?.args[1], 1, "no busy clear on handoff");
  assert.ok(writes.every(c => c.args[1] || c.tick >= f.notices[0].tick));
}

const interruptions = {
  "far moveTo": p => p.moveTo(new h.core.Location(3210, 3210, 0)),
  "same tile moveTo": p => p.moveTo(p.getLocation().clone()),
  "one step": p => p.getMovementQueue().walkStep(1, 0),
  "walk packet": (p, f) => send(f, move),
  "forced move": p => p.setForceMovement(new h.core.ForceMovement(p.getLocation().clone(), new h.core.Location(2, 0), 0, 300, 1, -1)),
  logout: p => { h.PM.emitPlayerLogout({ player: p, username: p.getUsername() }); p.setRegistered(false); },
  Escape: (p, f) => send(f, { type: "interface_close" }),
  run: (p, f) => send(f, { type: "varp_transmit", varpId: 173, value: p.isRunningReturn() ? 0 : 1 }),
  prayer: (p, f) => send(f, widget(h.core.CacheDefinitions.getComponentId("orbs:prayerbutton"))),
  emote: (p, f) => send(f, button(216, 2, 1, 2, -1)),
  dialogue: other,
  bank: p => p.getBank(0).open(),
  window: p => p.getPacketSender().sendInterface(392),
  creation: p => p.getPacketSender().sendCreationMenu(new h.core.CreationMenu("Make?", [1985], { execute() {} })),
  "modal 0": p => p.getPacketSender().sendSubInterface(modal, 392, 0),
  "modal 3": p => p.getPacketSender().sendSubInterface(modal, 392, 3),
};

for (const [name, interrupt] of Object.entries(interruptions)) {
  test(`Rub stops at ${name}`, async t => {
    const f = actor(t, full, false), p = f.player, sender = p.getPacketSender();
    const choice = await open(f);
    await interrupt(p, f);
    h.tick(f);
    await send(f, choice);
    h.ticks(f, 6);
    kept(f);
    if (name === "bank") assert.equal(p.getInterfaceId(), 12);
    if (name === "window" || name.startsWith("modal")) assert.equal(sender.getSubInterfaceAt(modal)?.groupId, 392);
    if (name === "creation") assert.equal(sender.getSubInterfaceAt(chat)?.groupId, 270);
    if (name === "dialogue") assert.equal(h.shown(f)?.text, "Another talk.");
  });
}

for (const change of ["direct close", "direct remount", "remount over creation"]) {
  test(`Rub loses its chatbox after ${change}`, async t => {
    const f = actor(t, full, false), p = f.player, sender = p.getPacketSender();
    const choice = await open(f), original = sender.getSubInterfaceAt(chat);
    const start = p.getLocation().clone();
    assert.equal(original?.groupId, 219);
    if (change === "remount over creation") {
      interruptions.creation(p);
      h.tick(f);
      assert.equal(sender.getSubInterfaceAt(chat)?.groupId, 270);
    }
    if (change === "direct close") sender.closeSubInterface(chat);
    else sender.sendSubInterface(chat, 219, 0);
    const replacement = sender.getSubInterfaceAt(chat);
    assert.notEqual(replacement, original);
    if (change !== "direct close") assert.equal(replacement?.groupId, 219);
    h.tick(f);
    assert.equal(sender.getSubInterfaceAt(chat), replacement);
    await send(f, choice);
    h.ticks(f, 8);
    kept(f);
    assert.ok(start.equals(p.getLocation()));
    assert.equal(sender.getSubInterfaceAt(chat), replacement);
    await land(f, await open(f));
  });
}

for (const amount of [true, false]) for (const instant of [true, false]) {
  test(`Rub yields to a ${instant ? "same-turn" : "held"} ${amount ? "number" : "text"} reply and can be retried`, async t => {
    const f = actor(t, full, false), p = f.player, sender = p.getPacketSender();
    const choice = await open(f), answers = [];
    const action = { execute: value => answers.push(value) };
    if (amount) {
      p.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("How many?");
    } else {
      p.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("Who?");
    }
    if (!instant) h.tick(f);
    await send(f, amount ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "abc" });
    await send(f, choice);
    h.ticks(f, 6);
    assert.deepEqual(answers, [amount ? 7 : "abc"]);
    kept(f);
    await land(f, await open(f));
  });
}

test("Rub survives Inventory, a prior walk and another player's choice, and works over another box", async t => {
  const f = actor(t, full, false), second = actor(t, full, false);
  await h.dispatch(f, move);
  const choice = await open(f);
  h.ticks(f, 4);
  await h.dispatch(f, button(161, 62, 1, -1, -1));
  assert.equal(f.player.getInventory().getItems()[0].getId(), full);
  assert.ok(h.MultiChatboxPrompt.getPending(f.player));
  other(second.player);
  await land(second, await open(second));
  assert.equal(f.notices.length, 0);
  await land(f, choice);
});

test("Rub cannot spend a moved, dropped, substituted or changed ring", async t => {
  for (const change of ["move", "drop", "replace", "change"]) {
    const f = actor(t, full, false), inv = f.player.getInventory(), ring = inv.getItems()[0];
    inv.setItem(2, new h.core.Item(full, 1));
    const choice = await open(f);
    if (change === "move") {
      inv.setItem(1, ring);
      inv.setItem(0, new h.core.Item(-1, 0));
    } else if (change === "drop") {
      await send(f, button(149, 0, 7, 0, full));
      assert.notEqual(inv.getItems()[0]?.getId(), full);
    } else if (change === "replace") inv.setItem(0, new h.core.Item(full, 1));
    else ring.setId(11982);
    await send(f, choice);
    h.ticks(f, 6);
    assert.deepEqual(f.notices, []);
    assert.equal(inv.getItems()[2].getId(), full);
    assert.equal(f.player.getLocation().getX(), 3222);
    assert.equal(h.MultiChatboxPrompt.getPending(f.player), null);
  }
});

test("death, a spell and a tablet take precedence over Rub", async t => {
  for (const kind of ["death", "spell", "tablet"]) {
    const f = actor(t, full, false), p = f.player;
    for (const id of [8007, 563, 554, 556, 556, 556]) p.getInventory().add(new h.core.Item(id, 1), false);
    p.getSkillManager().setMaxLevels(h.core.Skill.MAGIC, 99, false).setCurrentLevels(h.core.Skill.MAGIC, 99, false);
    const choice = await open(f);
    if (kind === "death") {
      p.setHitpoints(0);
      p.appendDeath();
    } else if (kind === "spell") await send(f, widget(h.core.CacheDefinitions.getSpellByName("Varrock Teleport").widgetId));
    else await send(f, { type: "inventory_action", widgetId: 149 << 16, slot: 1, itemId: 8007, option: "Break" });
    await send(f, choice);
    h.ticks(f, 8);
    assert.deepEqual(f.notices, []);
    assert.notEqual(p.getLocation().getX(), 3222, kind);
    assert.equal(h.MultiChatboxPrompt.getPending(p), null);
    if (kind !== "death") {
      kept(f);
      assert.ok(Math.abs(p.getLocation().getX() - 3212) <= 5);
    }
  }
});

test("a called-off shutdown retires Rub and leaves a fresh teleport usable", async t => {
  const f = actor(t, full, false), choice = await open(f);
  h.PM.emitServerShutdown({});
  await send(f, choice);
  h.ticks(f, 6);
  kept(f);
  await land(f, await open(f));
});
