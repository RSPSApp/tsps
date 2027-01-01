const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, enter } = require("./sleeping-giants-harness.cjs");
const { send, widget, each, home, AWAY, CLICKS, readyToTeleport } = require("./helpers/tears-of-guthix-interrupts.cjs");
const Shared = require("../plugins/minigames/giantsfoundry/Shared.GiantsFoundry");
const Shop = require("../plugins/minigames/giantsfoundry/RewardShop.GiantsFoundry");
const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");

before(setup);
after(h.teardown);

const MAIN = (161 << 16) | 16;
const sender = f => f.player.getPacketSender();
const busy = f => sender(f).getVarbit(12393);
const selected = f => sender(f).getVarp(3435);
const button = (child, slot = -1, op = 1) => widget(753, child, { slot, buttonNum: op, opId: op, itemId: -1 });
const catalyst = () => button(22, 26);
const buy = () => button(15);
const assets = f => [Shared.reputation(f.player), f.player.getInventory().getAmount(27017)];

function smith(t, distance = 1) {
  const f = enter(t, { stage: h.quest().completionValue, at: [3368, distance === 1 ? 11486 : 11487 + distance, 0] });
  f.npc = h.spawn(f, Shared.NPC.KOVAC_MULTI, [3369, 11486, 0]);
  f.player.getBank(0);
  f.player.getInventory().adds(995, 1);
  Shared.setReputation(f.player, 53);
  return f;
}

async function shop(f) {
  await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: 5 }]);
  for (let i = 0; i < 12 && f.player.getInterfaceId() !== 753; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), 753, JSON.stringify([f.player.getLocation(), f.messages.slice(-2)]));
  assert.equal(sender(f).getSubInterfaceAt(MAIN)?.groupId, 753);
}

async function offer(f) {
  await h.talk(f, f.npc);
  await h.continueLine(f);
  await h.choose(f, "I'd like to buy something.");
  await h.continueLine(f);
  assert.match(h.shown(f).text, /Here's what Kovac have/);
}

test("Shop raises busy on the following tick through selection and clears on close", async t => {
  const f = smith(t);
  await shop(f);
  assert.equal(busy(f), 0);
  await send(f, widget(161, 62));
  h.tick(f);
  assert.equal(f.player.getInventory().getAmount(995), 1);
  assert.equal(busy(f), 1);
  await send(f, catalyst());
  assert.equal(selected(f), 3);
  await send(f, buy());
  assert.deepEqual(assets(f), [38, 1]);
  assert.equal(busy(f), 1);
  await send(f, { type: "interface_close" });
  assert.equal(busy(f), 0);
  assert.equal(f.player.getInterfaceId(), -1);
});

test("Talk-to switches to a busy shop on the final Continue", async t => {
  const f = smith(t);
  await offer(f);
  await h.continueLine(f);
  assert.equal(f.player.getInterfaceId(), 753, JSON.stringify([f.player.getLocation(), f.messages.slice(-2)]));
  assert.equal(busy(f), 1);
  await send(f, button(22, 286));
  assert.equal(selected(f), 23);
  await send(f, button(25, 3));
  assert.equal(selected(f), 0);
  assert.equal(sender(f).getVarbit(13915), 1);
});

test("Shop walks into range from two, three and five tiles", async () => {
  for (const distance of [2, 3, 5]) await each(async t => {
    const f = smith(t, distance);
    await shop(f);
    await send(f, catalyst());
    assert.equal(selected(f), 3);
  });
});

test("queued purchases belong to the old shop even after reopening", async t => {
  const f = smith(t);
  await shop(f);
  await f.connection.dispatch([catalyst(), buy(), button(22, 26, 2), button(25, 3)]);
  sender(f).sendInterfaceRemoval();
  Shop.open(f.player);
  f.connection.processTurnPackets();
  assert.deepEqual(assets(f), [53, 0]);
  assert.equal(selected(f), 0);
  assert.equal(sender(f).getVarbit(13915), 0);
  await send(f, button(22, 26, 2));
  assert.deepEqual(assets(f), [38, 1]);
});

async function interrupted(f, action) {
  await shop(f);
  h.tick(f);
  await send(f, catalyst());
  assert.equal(selected(f), 3);
  await action(f);
  await send(f, buy());
  assert.deepEqual(assets(f), [53, 0]);
}

function force(f, cancel) {
  const { ForceMovement, ForceMovementTask, Location, TaskManager } = h.core;
  const movement = new ForceMovement(f.player.getLocation().clone(), new Location(0, 1, 0), 0, 90, 0, -1);
  const task = new ForceMovementTask(f.player, 3, movement);
  TaskManager.submit(task);
  if (cancel) task.stop();
}

test("movement and ended holds retire the selected purchase", async () => {
  for (const action of [
    CLICKS["a one-tile walk"], CLICKS.Escape, AWAY["a death"], AWAY["a move"],
    f => f.player.moveTo(f.player.getLocation().clone()),
    f => f.player.getMovementQueue().addFirstStep(new h.core.Location(3368, 11487, 0)),
    f => f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
    f => runner.run({ player: f.player }, [{ wait: 3 }]),
    f => force(f, false), f => force(f, true),
  ]) await each(async t => interrupted(smith(t), action));
});

test("the shop cannot spend through equipment stats, a bank or a replacement mount", async () => {
  for (const id of [84, 12, 392, 753]) await each(async t => {
    const f = smith(t);
    await interrupted(f, async () => {
      if (id === 84) await send(f, widget(387, 1));
      else if (id === 12) f.player.getBank(0).open();
      else sender(f).sendSubInterface(MAIN, id, 0);
    });
    assert.equal(sender(f).getSubInterfaceAt(MAIN)?.groupId, id);
    if (id === 84 || id === 12) assert.equal(busy(f), 1);
  });
});

test("held and instant input replies survive without paying a stale Buy", async () => {
  for (const held of [true, false]) for (const amount of [true, false]) await each(async t => {
    const f = smith(t);
    let received;
    await interrupted(f, async () => {
      const action = { execute: value => { received = value; } };
      if (amount) {
        f.player.setEnteredAmountAction(action);
        sender(f).sendEnterAmountPrompt("How many?");
      } else {
        f.player.setEnteredSyntaxAction(action);
        sender(f).sendEnterInputPrompt("Who?");
      }
      if (held) h.tick(f);
      await send(f, amount ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "test" });
    });
    assert.equal(received, amount ? 7 : "test");
    await shop(f);
    await send(f, button(22, 26, 2));
    assert.deepEqual(assets(f), [38, 1]);
  });
});

test("teleports end shopping without clearing another busy write", async () => {
  for (const type of Object.values(h.core.TeleportType)) await each(async t => {
    const f = smith(t);
    await interrupted(f, () => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), type, false));
    h.ticks(f, 10);
    assert.equal(f.player.getLocation().getX(), 3222);
    assert.equal(busy(f), 0);
  });
  for (const method of ["a teleport spell", "a teleport tablet"]) await each(async t => {
    const f = smith(t);
    readyToTeleport(f);
    await interrupted(f, AWAY[method]);
    h.ticks(f, 10);
    assert.ok(home(f), method);
  });
});

test("logout prevents a purchase before world removal", async t => {
  const f = smith(t);
  await interrupted(f, () => {
    f.player.requestLogout();
    assert.ok(f.player.isLeavingWorld());
  });
  h.core.World.process();
  assert.ok(!f.player.isRegistered());
});

async function stopCalledOff(t) {
  const { Server } = require("../dist/Server");
  const saves = require("../dist/game/GameConstants").GameConstants.PLAYER_PERSISTENCE;
  const exit = t.mock.method(process, "exit", () => {});
  const refused = t.mock.method(saves, "refusedAtShutdown", () => Promise.reject(new Error("write failed")));
  const error = console.error;
  const log = t.mock.method(console, "error", (...args) => {
    if (!String(args[0]).startsWith("[shutdown] Persistence failed")) error(...args);
  });
  try {
    await Server.gracefulShutdown("test");
  } finally {
    log.mock.restore();
    refused.mock.restore();
    exit.mock.restore();
  }
  assert.deepEqual([refused.mock.callCount(), exit.mock.callCount(), Server.isShuttingDown()], [1, 0, false]);
}

test("a called-off shutdown retires the shop and allows another purchase", async t => {
  const f = smith(t);
  await interrupted(f, () => stopCalledOff(t));
  await shop(f);
  await send(f, button(22, 26, 2));
  assert.deepEqual(assets(f), [38, 1]);
});

test("the last Talk-to reply cannot displace a bank opened in the same turn", async t => {
  const f = smith(t);
  await offer(f);
  await send(f, { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });
  f.player.getBank(0).open();
  h.ticks(f, 3);
  assert.equal(f.player.getInterfaceId(), 12);
  assert.equal(busy(f), 1);
});

test("a reply followed by movement, a hold or shutdown cannot open the shop later", async () => {
  for (const cancel of [
    f => force(f, true),
    f => f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
    f => f.player.interactionCleared("interface"),
    f => f.player.moveTo(f.player.getLocation().clone()),
    () => h.PM.emitServerShutdown({}),
  ]) await each(async t => {
    const f = smith(t);
    await offer(f);
    await send(f, { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });
    cancel(f);
    h.ticks(f, 3);
    assert.notEqual(f.player.getInterfaceId(), 753);
    assert.equal(busy(f), 0);
    await shop(f);
  });
});

test("a competing busy write survives a stale purchase", async t => {
  const f = smith(t);
  await interrupted(f, () => sender(f).sendConfig(3077, sender(f).getVarp(3077)));
  assert.equal(busy(f), 1);
});

test("Shop cannot open during the tutorial sword", async t => {
  const f = enter(t, { stage: 3, at: [3368, 11486, 0] });
  f.npc = h.spawn(f, Shared.NPC.KOVAC_MULTI, [3369, 11486, 0]);
  await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: 5 }]);
  h.ticks(f, 4);
  assert.notEqual(f.player.getInterfaceId(), 753);
});

const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

test("the catalyst and debit are both visible at the reward save request", async t => {
  const f = smith(t);
  await shop(f);
  const saves = require("../dist/game/GameConstants").GameConstants.PLAYER_PERSISTENCE;
  const request = saves.requestSave.bind(saves), snapshots = [];
  t.mock.method(saves, "requestSave", (player, reason, ...args) => {
    if (player === f.player && reason === "reward-shop") snapshots.push(assets(f));
    return request(player, reason, ...args);
  });
  const session = f.player.getSession(), sendFrame = session.sendClientPacket.bind(session), points = [];
  t.mock.method(session, "sendClientPacket", frame => {
    if (frame[0] === 40 && frame.readUInt16BE(1) === 3436) points.push(frame[3]);
    return sendFrame(frame);
  });
  await send(f, catalyst());
  await send(f, buy());
  assert.deepEqual(points, [38]);
  assert.deepEqual(snapshots, [[38, 1]]);
  assert.ok(f.messages.some(line => line.text === Shop.MESSAGE.ITEM));
  PlayerSave.fromPlayer(f.player).applyToPlayer(f.player);
  assert.deepEqual(assets(f), [38, 1]);
});

test("all 24 list entries select in order and malformed child operations do nothing", async t => {
  const f = smith(t);
  await shop(f);
  for (let index = 1; index <= 24; index++) {
    await send(f, button(22, (index - 1) * 13));
    assert.equal(selected(f), index);
  }
  await send(f, catalyst());
  for (const click of [button(22, 1), button(22, 27, 2), button(22, 0, 5), button(25, 2), button(15, -1, 2)]) {
    await send(f, click);
    assert.equal(selected(f), 3);
    assert.deepEqual(assets(f), [53, 0]);
  }
});

test("five and ten catalysts need the full price and all slots", async () => {
  for (const [op, quantity] of [[2, 1], [3, 5], [4, 10]]) await each(async t => {
    const f = smith(t), inv = f.player.getInventory(), cost = quantity * 15;
    Shared.setReputation(f.player, cost - 1);
    await shop(f);
    const order = () => send(f, button(22, 26, op));
    await order();
    assert.deepEqual(assets(f), [cost - 1, 0]);
    Shared.setReputation(f.player, cost);
    inv.adds(1511, inv.getFreeSlots() - quantity + 1);
    await order();
    assert.deepEqual(assets(f), [cost, 0]);
    inv.deleteItem(1511, 1);
    await order();
    assert.deepEqual(assets(f), [0, quantity]);
  });
});

test("a locked double ammo mould and repeat library unlocks cost nothing", async t => {
  const f = smith(t), entries = [...Shop.entries().values()];
  const ammo = entries.find(entry => entry.itemId === 27012);
  Shared.setReputation(f.player, 10000);
  await shop(f);
  await send(f, button(22, (ammo.index - 1) * 13, 2));
  assert.equal(Shared.reputation(f.player), 10000);
  assert.equal(f.player.getInventory().getAmount(27012), 0);
  assert.ok(f.messages.some(line => line.text === Shop.MESSAGE.NEEDS_CANNON));
  f.player.getInventory().adds(1511, 27);
  for (const entry of entries.filter(entry => entry.mould)) {
    const before = Shared.reputation(f.player), slot = (entry.index - 1) * 13;
    await send(f, button(22, slot));
    await send(f, buy());
    assert.equal(selected(f), 0);
    assert.equal(Shared.get(f.player, entry.mould.varbit), 1);
    await send(f, button(22, slot));
    await send(f, buy());
    assert.equal(Shared.reputation(f.player), before - entry.cost);
  }
  assert.equal(Shared.reputation(f.player), 4600);
});

test("malformed saved balances cannot fund a purchase or be rewritten by it", async () => {
  for (const value of [[53], "5.3e1", 53.5, -1, 2147483648, true, { toString: null }]) await each(async t => {
    const f = smith(t), p = f.player;
    p.setAttribute(Shared.REPUTATION_ATTRIBUTE, value);
    PlayerSave.fromPlayer(p).applyToPlayer(p);
    await shop(f);
    await send(f, button(22, 26, 2));
    assert.equal(p.getInventory().getAmount(27017), 0);
    assert.deepEqual(p.getAttribute(Shared.REPUTATION_ATTRIBUTE), value);
  });
});

test("legacy decimal reputation and a locked mould agree on login and purchase", async t => {
  const f = smith(t), p = f.player;
  const entry = [...Shop.entries().values()].find(row => row.mould);
  p.setAttribute(Shared.REPUTATION_ATTRIBUTE, String(entry.cost));
  Shared.stateOf(p).vars[entry.mould.varbit] = "0";
  PlayerSave.fromPlayer(p).applyToPlayer(p);
  assert.equal(Shared.reputation(p), entry.cost);
  await shop(f);
  await send(f, button(22, (entry.index - 1) * 13));
  await send(f, buy());
  assert.equal(Shared.get(p, entry.mould.varbit), 1);
  assert.equal(Shared.reputation(p), 0);
});

test("malformed mould flags cannot charge for a library unlock", async t => {
  const f = smith(t), p = f.player;
  const entry = [...Shop.entries().values()].find(row => row.mould);
  Shared.setReputation(p, entry.cost);
  await shop(f);
  for (const value of [[], false, -1, 0.5, 2, { toString: null }]) {
    Shared.stateOf(p).vars[entry.mould.varbit] = value;
    await send(f, button(22, (entry.index - 1) * 13));
    assert.equal(selected(f), entry.index);
    await send(f, buy());
    assert.equal(Shared.reputation(p), entry.cost);
    assert.equal(Shared.stateOf(p).vars[entry.mould.varbit], value);
  }
});

const lastReply = () => ({ type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });

for (const packed of [false, true]) for (const value of [0, 1]) {
  test(`Talk-to yields to a ${packed ? "packed" : "direct"} busy write of ${value} and can retry`, async t => {
    const f = smith(t), out = sender(f);
    await offer(f);
    await send(f, lastReply());
    if (packed) {
      const { startBit } = h.core.CacheDefinitions.getVarbit(12393);
      out.sendConfig(3077, (out.getVarp(3077) & ~(1 << startBit)) | (value << startBit));
    } else out.sendVarbit(12393, value);
    const writes = out.getBusyWrites();
    h.ticks(f, 2);
    await send(f, button(22, 26, 2));
    assert.deepEqual([f.player.getInterfaceId(), busy(f), out.getBusyWrites(), ...assets(f)], [-1, value, writes, 53, 0]);
    out.sendVarbit(12393, 0);
    await offer(f);
    await h.continueLine(f);
    await send(f, button(22, 26, 2));
    assert.deepEqual(assets(f), [38, 1]);
  });
}

for (const packet of [lastReply(), widget(231, 5)]) {
  test(`Kovac's queued final ${packet.type} cannot advance a replacement NPC`, async t => {
    const f = smith(t);
    await offer(f);
    await f.connection.dispatch([packet]);
    sender(f).sendInterfaceRemoval();
    const chain = new h.core.DialogueChainBuilder();
    for (const [i, text] of ["First", "Second", "Third"].entries()) chain.add(new h.core.NpcDialogue(i, 7968, text, "Colin"));
    f.player.getDialogueManager().startDialogues(chain);
    f.connection.processTurnPackets();
    assert.equal(h.shown(f).text, "First");
    await send(f, lastReply());
    assert.equal(h.shown(f).text, "Second");
  });
}

async function requestShop(f, talk) {
  if (talk) {
    await offer(f);
    await h.continueLine(f);
  } else {
    await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: 5 }]);
    for (let i = 0; i < 12 && f.player.getInterfaceId() < 0; i++) h.tick(f);
  }
}

function lock(f) {
  const pin = require("../plugins/interface/bankpin/Common.BankPin");
  pin.set(f.player, "settings", 1);
  pin.set(f.player, "hash", pin.hash(f.player, "1234"));
  assert.ok(pin.hasPin(f.player) && !pin.isUnlocked(f.player));
  return pin;
}

for (const talk of [false, true]) {
  const route = talk ? "Talk-to" : "Shop";
  for (const raw of [{ toString: null }, "4", [4], true, -1, 6, 1.25]) {
    test(`${route} resets invalid saved filter ${JSON.stringify(raw)}`, async t => {
      const f = smith(t);
      Shared.stateOf(f.player).vars[13915] = raw;
      const errors = t.mock.method(console, "error");
      await requestShop(f, talk);
      assert.equal(errors.mock.callCount(), 0);
      assert.equal(f.player.getInterfaceId(), 753);
      assert.equal(sender(f).getVarbit(13915), 0);
      assert.equal(Shared.get(f.player, 13915), 0);
    });
  }

  test(`${route} respects PIN cancellation, correct entry and an unlocked session`, async t => {
    const f = smith(t), pin = lock(f);
    await requestShop(f, talk);
    assert.equal(f.player.getInterfaceId(), 213);
    await send(f, button(22, 26, 2));
    assert.deepEqual(assets(f), [53, 0]);
    await send(f, { type: "interface_close" });
    h.ticks(f, 2);
    assert.equal(f.player.getInterfaceId(), -1);
    assert.ok(!pin.isUnlocked(f.player));
    await requestShop(f, talk);
    assert.equal(f.player.getInterfaceId(), 213);
    await send(f, { type: "dialogue_amount", amount: 1234 });
    h.ticks(f, 2);
    assert.ok(pin.isUnlocked(f.player));
    assert.equal(f.player.getInterfaceId(), 753);
    await send(f, { type: "interface_close" });
    await requestShop(f, talk);
    assert.equal(f.player.getInterfaceId(), 753);
    await send(f, button(22, 26, 2));
    assert.deepEqual(assets(f), [38, 1]);
  });

  test(`${route} opens the shop for a PIN that takes three ticks to type`, async t => {
    const f = smith(t), pin = lock(f);
    await requestShop(f, talk);
    assert.equal(f.player.getInterfaceId(), 213);
    h.ticks(f, 3); // Busy rises under the keypad on the first of them.
    await send(f, { type: "dialogue_amount", amount: 1234 });
    h.ticks(f, 2);
    assert.ok(pin.isUnlocked(f.player));
    assert.equal(f.player.getInterfaceId(), 753);
  });

  // The keypad is the same request after Play draws it again, a lockout reopens it or anything writes busy under it.
  for (const [what, again] of Object.entries({
    "Play redrew": f => {
      sender(f).forgetClosedSubInterfaces();
      h.PM.emitCustomEvent("gameframe:ready", { player: f.player });
    },
    "a lockout reopened": async (f, pin, t) => {
      let now = Date.now();
      pin.setClock(() => now);
      t.after(() => pin.setClock(() => Date.now()));
      pin.set(f.player, "failures", 1);
      await send(f, { type: "dialogue_amount", amount: 9988 });
      assert.equal(f.player.getInterfaceId(), -1);
      for (let i = 0; i < 30; i++) { now += 600; h.tick(f); }
    },
    "a busy write reached": f => sender(f).sendVarbit(12393, 1),
  })) test(`${route} opens the shop from a keypad ${what}`, async t => {
    const f = smith(t), pin = lock(f);
    await requestShop(f, talk);
    h.ticks(f, 3);
    await again(f, pin, t);
    assert.equal(f.player.getInterfaceId(), 213);
    h.ticks(f, 3);
    await send(f, { type: "dialogue_amount", amount: 1234 });
    assert.ok(pin.isUnlocked(f.player));
    assert.equal(f.player.getInterfaceId(), 753);
  });

  test(`${route} cannot resume a displaced PIN request`, async () => {
    for (const interrupt of [f => f.player.moveTo(f.player.getLocation().clone()), f => sender(f).sendInterface(84),
      f => f.player.interactionCleared("interface"), () => h.PM.emitServerShutdown({})]) await each(async t => {
      const f = smith(t);
      lock(f);
      await requestShop(f, talk);
      h.ticks(f, 3);
      assert.equal(f.player.getInterfaceId(), 213);
      interrupt(f);
      await send(f, { type: "dialogue_amount", amount: 1234 });
      h.ticks(f, 2);
      assert.notEqual(f.player.getInterfaceId(), 753);
    });
  });

  test(`${route} does not keep a shop opened by the PIN through an interruption`, async () => {
    for (const interrupt of [f => f.player.moveTo(f.player.getLocation().clone()),
      f => sender(f).sendVarbit(12393, 1), f => sender(f).sendInterface(84),
      f => f.player.interactionCleared("interface"), () => h.PM.emitServerShutdown({})]) await each(async t => {
      const f = smith(t);
      const pin = lock(f);
      await requestShop(f, talk);
      assert.equal(f.player.getInterfaceId(), 213);
      h.ticks(f, 3);
      await send(f, { type: "dialogue_amount", amount: 1234 });
      assert.ok(pin.isUnlocked(f.player));
      assert.equal(f.player.getInterfaceId(), 753);
      interrupt(f);
      h.ticks(f, 2);
      assert.notEqual(f.player.getInterfaceId(), 753);
    });
  });
}

test("reopening keeps filter 4 until the dropdown resets it", async t => {
  const f = smith(t);
  await shop(f);
  await send(f, button(25, 9));
  assert.equal(sender(f).getVarbit(13915), 4);
  await send(f, { type: "interface_close" });
  await shop(f);
  assert.equal(sender(f).getVarbit(13915), 4);
  await send(f, button(25, 1));
  assert.equal(sender(f).getVarbit(13915), 0);
});

for (const delivered of [0, 2, 5]) {
  test(`five catalysts with ${delivered} delivered settle only a complete order`, async t => {
    const f = smith(t), inventory = f.player.getInventory(), api = Shared.api();
    Shared.setReputation(f.player, 100);
    await shop(f);
    await send(f, button(22, 26, 2));
    assert.deepEqual(assets(f), [85, 1]);
    const add = inventory.add.bind(inventory), emit = api.emitCustomEvent.bind(api);
    const events = [], start = f.messages.length;
    t.mock.method(api, "emitCustomEvent", (name, event, ...args) => {
      if (event?.player === f.player && (name === "collection-log:obtain" ||
          (name === "persistence:save" && event.reason === "reward-shop"))) events.push(name);
      return emit(name, event, ...args);
    });
    const attempt = t.mock.method(inventory, "add", item => {
      if (delivered === 5) return add(item);
      return delivered ? add(new h.core.Item(27017, delivered)) : inventory;
    });
    await send(f, button(22, 26, 3));
    assert.equal(attempt.mock.callCount(), 1);
    const complete = delivered === 5;
    assert.deepEqual(assets(f), complete ? [10, 6] : [85, 1]);
    assert.deepEqual(events, complete ? ["persistence:save", "collection-log:obtain"] : []);
    assert.equal(f.messages.slice(start).some(line => line.text === Shop.MESSAGE.ITEM), complete);
  });
}
