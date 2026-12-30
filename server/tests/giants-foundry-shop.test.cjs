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
