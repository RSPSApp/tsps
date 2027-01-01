const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, enter } = require("./sleeping-giants-harness.cjs");
const { send, widget, each, AWAY, CLICKS } = require("./helpers/tears-of-guthix-interrupts.cjs");
const Shared = require("../plugins/minigames/giantsfoundry/Shared.GiantsFoundry");
const Mould = require("../plugins/minigames/giantsfoundry/Mould.GiantsFoundry");

before(setup);
after(h.teardown);

const V = Shared.VARBIT;
const MAIN = (161 << 16) | 16;
const sender = f => f.player.getPacketSender();
const busy = f => sender(f).getVarbit(12393);
const button = (child, slot = -1, op = 1) => widget(718, child, { slot, buttonNum: op, opId: op, itemId: -1 });
const selection = f => Mould.selectionOf(f.player);
const jig = f => Shared.get(f.player, Shared.VARBIT.MOULD_STATE);

function smith(t) {
  const f = enter(t, { stage: h.quest().completionValue, at: [3370, 11487, 0], items: ["BRONZE_BAR"] });
  Shared.set(f.player, Shared.VARBIT.COMMISSION_WORD_1, 1);
  Shared.set(f.player, Shared.VARBIT.COMMISSION_WORD_2, 2);
  return f;
}

async function open(f) {
  await f.connection.dispatch([{ type: "object_option", id: 44777, x: 3370, y: 11488, clickType: 1 }]);
  for (let i = 0; i < 10 && f.player.getInterfaceId() !== 718; i++) h.tick(f);
  assert.equal(sender(f).getSubInterfaceAt(MAIN)?.groupId, 718, JSON.stringify(f.messages));
}

async function pick(f) {
  for (let i = 0; i < 3; i++) {
    await send(f, button(12, i * 9));
    await send(f, button(9, 85));
    assert.equal(sender(f).getVarbit(13910 + i), 6);
  }
}

test("Setup raises busy immediately and releases it on Set and Escape", async t => {
  const f = smith(t);
  await open(f);
  assert.equal(busy(f), 1);
  await send(f, widget(161, 62));
  h.tick(f);
  assert.equal(f.player.getInventory().getAmount(2349), 1);
  await send(f, widget(239, 15));
  await pick(f);
  await send(f, { type: "interface_close" });
  assert.equal(busy(f), 0);
  assert.equal(jig(f), 0);
  await open(f);
  await send(f, button(6));
  assert.equal(jig(f), 1);
  assert.equal(busy(f), 0);
  assert.equal(f.player.getInterfaceId(), -1);
});

test("Set on a jig that is already set closes the screen and releases busy", async () => {
  for (const change of [() => {}, f => f.player.getSkillManager().setCurrentLevel(h.core.Skill.SMITHING, 1, false)]) await each(async t => {
    const f = smith(t);
    for (const [key, value] of [[V.MOULD_STATE, 1], [V.MOULD_FORTE, 6], [V.MOULD_BLADE, 6], [V.MOULD_TIP, 6]]) Shared.set(f.player, key, value);
    change(f);
    for (let i = 0; i < 2; i++) {
      await open(f);
      assert.equal(busy(f), 1);
      // The parts of a jig that is set stay as they are, and the screen stays up, as on main.
      for (const packet of [button(5), button(12, 9), button(9, 17)]) await send(f, packet);
      assert.deepEqual([selection(f), f.player.getInterfaceId()], [[6, 6, 6], 718]);
      await send(f, button(6));
      assert.deepEqual([f.player.getInterfaceId(), busy(f), jig(f), selection(f)], [-1, 0, 1, [6, 6, 6]]);
    }
  });
});

test("only row starts and first operations select parts or change the jig", async t => {
  const f = smith(t);
  await open(f);
  for (const packet of [button(12, 10), button(12, 9, 2), button(9, 86), button(9, 85, 2), button(9, 0)]) {
    await send(f, packet);
    assert.equal(sender(f).getVarbit(13909), 0);
    assert.deepEqual(selection(f), [0, 0, 0]);
  }
  await pick(f);
  for (const packet of [button(5, 0), button(5, -1, 2), button(6, 0), button(6, -1, 2)]) {
    await send(f, packet);
    assert.deepEqual(selection(f), [6, 6, 6]);
    assert.equal(jig(f), 0);
  }
  await send(f, button(5));
  assert.deepEqual(selection(f), [0, 0, 0]);
});

test("a queued Set and Reset cannot target a replacement mount", async t => {
  const f = smith(t);
  await open(f);
  await pick(f);
  await f.connection.dispatch([button(6), button(5)]);
  sender(f).sendSubInterface(MAIN, 718, 0);
  f.connection.processTurnPackets();
  assert.equal(jig(f), 0);
  assert.deepEqual(selection(f), [6, 6, 6]);
  assert.equal(sender(f).getSubInterfaceAt(MAIN)?.groupId, 718);
});

test("interrupted setup cannot set a sword or release another busy write", async () => {
  for (const stop of [CLICKS["a one-tile walk"], AWAY["a death"], AWAY["a move"],
    f => f.player.requestLogout(), f => f.player.moveTo(f.player.getLocation().clone()),
    f => f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
    f => force(f, true)]) await each(async t => {
    const f = smith(t);
    await open(f);
    await pick(f);
    const writes = sender(f).getBusyWrites();
    await stop(f);
    const replaced = sender(f).getBusyWrites() !== writes && busy(f);
    await send(f, button(6));
    assert.equal(jig(f), 0, String(stop));
    if (replaced) assert.equal(busy(f), 1);
  });
});

test("a chatbox or a busy write beside Setup leaves it usable", async () => {
  for (const beside of [f => h.core.StatementDialogue.send(f.player, "Other"), f => sender(f).sendVarbit(12393, 1)]) {
    await each(async t => {
      const f = smith(t);
      await open(f);
      await beside(f);
      h.tick(f);
      await pick(f);
      await send(f, button(6));
      assert.equal(jig(f), 1, String(beside));
    });
  }
});

test("a cancelled shutdown retires Setup and permits a fresh attempt", async t => {
  const f = smith(t);
  await open(f);
  await pick(f);
  await stopCalledOff(t);
  await send(f, button(6));
  assert.equal(jig(f), 0);
  await open(f);
  await send(f, button(6));
  assert.equal(jig(f), 1);
});

function force(f, cancel) {
  const { ForceMovement, ForceMovementTask, Location, TaskManager } = h.core;
  const movement = new ForceMovement(f.player.getLocation().clone(), new Location(0, 1, 0), 0, 90, 0, -1);
  const task = new ForceMovementTask(f.player, 3, movement);
  TaskManager.submit(task);
  if (cancel) task.stop();
}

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
