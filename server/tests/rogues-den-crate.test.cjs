"use strict";
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, send, widget, AWAY, CLICKS, readyToTeleport, each } = require("./helpers/tears-of-guthix-interrupts.cjs");
const { Server } = require("../dist/Server");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

const CRATE = 21307, KIT = 5558, BUSY = 12393, CHAT = (162 << 16) | 568;
const AT = [3043, 4972, 1];
const pieces = [5554, 5553, 5555, 5557, 5556];
const out = f => f.player.getPacketSender();
const inv = f => f.player.getInventory();
const pending = f => h.MultiChatboxPrompt.getPending(f.player);
const resume = n => ({ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: n });
const choose = (f, n) => send(f, resume(n));
const bytes = async (f, hex) => { for (const packet of decodeClientPackets(Buffer.from(hex, "hex"))) await send(f, packet); };

before(() => h.setup([AT], { definitions: true }));
after(h.teardown);

function actor(t) {
  const f = h.actor(t, { at: AT });
  f.player.setNeedsPlacement(false);
  inv(f).setItem(2, new h.core.Item(CRATE, 1));
  return f;
}

async function search(f, second = false) {
  await send(f, { type: "inventory_action", widgetId: 3214, slot: 2, itemId: CRATE, option: "Search" });
  assert.deepEqual(pending(f), { title: "What can you see in the crate?", options: ["A piece of Rogue equipment.", "A Rogue kit."] });
  if (second) {
    await choose(f, 1);
    assert.deepEqual(pending(f), { title: "Which outfit piece do you want?", options: ["Mask.", "Top.", "Trousers.", "Boots.", "Gloves."] });
  }
}

function untouched(f) {
  assert.equal(inv(f).getAmount(CRATE), 1);
  for (const id of [...pieces, KIT]) assert.equal(inv(f).getAmount(id), 0);
  assert.equal(f.player.getAttribute("rogues-den:pieces") || 0, 0);
}

test("one busy interval spans both pages, with one collection credit for each piece", async t => {
  const f = actor(t);
  for (const [index, id] of pieces.entries()) {
    inv(f).setItem(2, new h.core.Item(CRATE, 1));
    const start = f.calls.length;
    await search(f);
    assert.equal(out(f).getVarbit(BUSY), 1);
    await choose(f, 1);
    h.tick(f);
    assert.equal(out(f).getVarbit(BUSY), 1);
    await choose(f, index + 1);
    assert.equal(inv(f).getItems()[0].getId(), id);
    assert.equal(inv(f).getAmount(CRATE), 0);
    assert.equal(f.player.getAttribute("rogues-den:pieces"), (2 << index) - 1);
    assert.deepEqual(f.calls.slice(start).filter(c => c.name === "sendVarbit" && c.args[0] === BUSY).map(c => c.args[1]), [1, 0]);
    assert.equal(pending(f), null);
    inv(f).delete(id, 1);
  }
  assert.equal(out(f).getVarbit(12012), 1);
});

for (const second of [false, true]) {
  const page = second ? "outfit" : "crate";
  test(page + " consumes the clicked copy in a full bag", async t => {
    const f = actor(t);
    inv(f).setItem(0, new h.core.Item(CRATE, 1));
    for (let i = 0; i < 26; i++) inv(f).adds(526, 1);
    const first = inv(f).getItems()[0];
    assert.equal(inv(f).getFreeSlots(), 0);
    await search(f, second);
    await choose(f, 2);
    assert.equal(inv(f).getItems()[0], first);
    assert.equal(inv(f).getItems()[2].getId(), second ? 5553 : KIT);
    assert.equal(inv(f).getAmount(CRATE), 1);
  });

  test(page + " rejects even an identical replacement in the same slot", async t => {
    const f = actor(t);
    await search(f, second);
    inv(f).setItem(2, new h.core.Item(CRATE, 1));
    await choose(f, 2);
    untouched(f);
    assert.equal(pending(f), null);
    await search(f);
    await choose(f, 2);
    assert.equal(inv(f).getAmount(KIT), 1);
  });

  test(page + " ends with its menu and leaves the window that replaced it", async () => {
    const exits = {
      ...AWAY, walk: CLICKS["a one-tile walk"], escape: CLICKS.Escape, run: CLICKS["the run orb"], emote: CLICKS["an emote"],
      same: f => f.player.moveTo(f.player.getLocation().clone()),
      bank: f => f.player.getBank(0).open(),
      creation: f => out(f).sendSubInterface(CHAT, 270, 0),
      replacement: f => out(f).withChatboxOwner({}, () => out(f).sendChatboxInterface(231, true)),
    };
    for (const [name, exit] of Object.entries(exits)) await each(async t => {
      const f = actor(t);
      if (name.includes("teleport")) readyToTeleport(f);
      await search(f, second);
      await exit(f);
      if (name.includes("teleport")) assert.ok(f.player.getTeleportStarts() > 0, name + JSON.stringify(f.messages.slice(-2)));
      const mount = out(f).getSubInterfaceAt(CHAT);
      await choose(f, 2);
      h.tick(f);
      assert.equal(inv(f).getAmount(CRATE), 1, name);
      untouched(f);
      assert.equal(pending(f), null, name);
      if (name === "bank") assert.equal(f.player.getInterfaceId(), 12);
      if (["creation", "replacement"].includes(name)) assert.equal(out(f).getSubInterfaceAt(CHAT), mount);
    });
  });

  test(page + " stays open through windows, prompts and holds that leave the menu up", async () => {
    const stays = {
      // The client's own bytes: IF_BUTTON1 (23) and IF_BUTTON2 (25) without a slot, and the inventory drag (242).
      "All Settings": f => bytes(f, "1700740020ffffffff"),
      "equipment stats": f => bytes(f, "1701830001ffffffff"),
      "items kept on death": f => bytes(f, "1701830005ffffffff"),
      "the price checker": f => bytes(f, "1701830003ffffffff"),
      "the XP drops setup": f => bytes(f, "19" + h.core.CacheDefinitions.getComponentId("orbs:xp_drops").toString(16).padStart(8, "0") + "ffffffff"),
      "a dragged crate": f => bytes(f, "f200020007"),
      force(f) {
        f.player.setForceMovement(new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, -1));
        f.player.setForceMovement(null);
      },
      block: f => f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
      async "a held walk click"(f) {
        f.player.getMovementQueue().setBlockMovement(true);
        await CLICKS["a one-tile walk"](f);
      },
      busy: f => out(f).sendVarbit(BUSY, 1),
      minimap: f => out(f).sendVarbit(6719, 2),
      camera: f => out(f).sendCameraReset(),
    };
    const windows = { "All Settings": 134, "equipment stats": 84, "items kept on death": 4, "the price checker": 464, "the XP drops setup": 137 };
    for (const [name, step] of Object.entries(stays)) await each(async t => {
      const f = actor(t);
      await search(f, second);
      await step(f);
      if (windows[name]) assert.equal(f.player.getInterfaceId(), windows[name], name);
      if (name === "a dragged crate") assert.equal(inv(f).getItems()[7]?.getId(), CRATE);
      h.tick(f);
      h.tick(f);
      await bytes(f, "3e0082" + "00db0001"); // RESUME_PAUSEBUTTON, 219:1 option 2
      assert.equal(inv(f).getAmount(second ? 5553 : KIT), 1, name);
      assert.equal(inv(f).getAmount(CRATE), 0, name);
      assert.equal(pending(f), null, name);
      if (name === "busy") assert.equal(out(f).getVarbit(BUSY), 1);
      else assert.equal(out(f).getVarbit(BUSY), 0, name);
    });
  });

  test(page + " gives instant and held input replies to their own prompt", async () => {
    for (const held of [true, false]) for (const amount of [true, false]) await each(async t => {
      const f = actor(t);
      await search(f, second);
      let received;
      const action = { execute: value => { received = value; } };
      if (amount) {
        f.player.setEnteredAmountAction(action);
        out(f).sendEnterAmountPrompt("How many?");
      } else {
        f.player.setEnteredSyntaxAction(action);
        out(f).sendEnterInputPrompt("Who?");
      }
      if (held) h.tick(f);
      await send(f, amount ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "test" });
      assert.equal(received, amount ? 7 : "test");
      await choose(f, 2);
      assert.equal(inv(f).getAmount(second ? 5553 : KIT), 1);
      assert.equal(inv(f).getAmount(CRATE), 0);
    });
  });

  test(page + " ends on a logout request before World removes the player", async t => {
    const f = actor(t);
    await search(f, second);
    f.player.requestLogout();
    assert.equal(f.player.isLeavingWorld(), true);
    await choose(f, 2);
    untouched(f);
    for (let i = 0; i < 10 && f.player.isRegistered(); i++) h.core.World.process();
    assert.equal(f.player.isRegistered(), false);
    assert.equal(pending(f), null);
  });

  test(page + " can be reopened after a cancelled shutdown", async t => {
    const f = actor(t);
    await search(f, second);
    const saves = require("../dist/game/GameConstants").GameConstants.PLAYER_PERSISTENCE;
    const exit = t.mock.method(process, "exit", () => {});
    const refused = t.mock.method(saves, "refusedAtShutdown", () => Promise.reject(new Error("write failed")));
    const error = console.error;
    const log = t.mock.method(console, "error", (...args) => {
      if (!String(args[0]).startsWith("[shutdown] Persistence failed")) error(...args);
    });
    try { await Server.gracefulShutdown("test"); } finally {
      log.mock.restore();
      refused.mock.restore();
      exit.mock.restore();
    }
    assert.deepEqual([refused.mock.callCount(), exit.mock.callCount(), Server.isShuttingDown()], [1, 0, false]);
    await choose(f, 2);
    untouched(f);
    await search(f);
    await choose(f, 2);
    assert.equal(inv(f).getAmount(KIT), 1);
  });
}

test("both queued reply forms leave the outfit page for a fresh click", async () => {
  for (const reply of [resume(2), widget(219, 1, { slot: 2 })]) await each(async t => {
    const f = actor(t);
    await search(f);
    await f.connection.dispatch([resume(1), reply]);
    f.connection.processTurnPackets();
    h.tick(f);
    untouched(f);
    assert.equal(pending(f)?.options.length, 5);
    await send(f, widget(161, 62, { slot: 2 }));
    h.tick(f);
    assert.equal(pending(f)?.options.length, 5);
    await choose(f, 5);
    assert.equal(inv(f).getAmount(5556), 1);
  });
});

test("a capped kit stack leaves the crate alone", async t => {
  const f = actor(t);
  inv(f).setItem(0, new h.core.Item(KIT, 2147483647));
  await search(f);
  await choose(f, 2);
  assert.equal(inv(f).getAmount(KIT), 2147483647);
  assert.equal(inv(f).getAmount(CRATE), 1);
});

test("Search works with equipment stats open and while the player is held", async () => {
  for (const before of [f => bytes(f, "1701830001ffffffff"), f => f.player.getMovementQueue().setBlockMovement(true)]) await each(async t => {
    const f = actor(t);
    await before(f);
    await search(f, true);
    await choose(f, 1);
    assert.equal(inv(f).getAmount(5554), 1);
    assert.equal(inv(f).getAmount(CRATE), 0);
  });
});

test("two crates swapped under the menu still open the one clicked", async t => {
  const f = actor(t);
  inv(f).setItem(9, new h.core.Item(CRATE, 1));
  const other = inv(f).getItems()[9];
  await search(f, true);
  await bytes(f, "f200020009");
  await choose(f, 1);
  assert.equal(inv(f).getItems()[2], other);
  assert.equal(other.getId(), CRATE);
  assert.equal(inv(f).getAmount(CRATE), 1);
  assert.equal(inv(f).getAmount(5554), 1);
});

test("two players can search independently with optional movement and leaving probes absent", async t => {
  const f = actor(t), other = actor(t);
  f.player.getForceMovementGeneration = f.player.isLeavingWorld = undefined;
  f.player.getMovementQueue().getBlockMovementGeneration = undefined;
  await search(f, true);
  await choose(f, 1);
  delete f.player.isLeavingWorld;
  delete f.player.getForceMovementGeneration;
  delete f.player.getMovementQueue().getBlockMovementGeneration;
  await search(other);
  await send(other, { type: "interface_close" });
  assert.equal(inv(f).getAmount(5554), 1);
  untouched(other);
  assert.equal(out(other).getVarbit(BUSY), 0);
});
