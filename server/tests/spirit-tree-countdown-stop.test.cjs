"use strict";
// A stop that begins from the ::gameUpdate countdown starts inside a tick, and that tick is finished whole
// (Server.gracefulShutdown). Called off, it must leave a spirit tree trip as it was, as on main.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\spirit-trees-countdown-" + process.pid;
const { Server } = require("../dist/Server");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

before(() => h.setup([[2542, 3170], [2555, 3259]], { definitions: true }));
after(() => h.teardown());

const bytes = async (f, hex) => {
  await f.connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
  f.connection.processTurnPackets();
};
const PICK_BATTLEFIELD = "3e008200bb0003", CONTINUE = "3e007f00c10000";

// -1: the list is up. 0, 1: one or two ticks before the landing. 2: landed, before the second box.
for (const ticks of [-1, 0, 1, 2]) {
  test(`a countdown's stop that is called off, ${ticks < 0 ? "with the list up" : ticks + " ticks into the trip"}, leaves it as it was`, async t => {
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    const f = h.actor(t, { done: ["tree_gnome_village"], at: [2542, 3170, 0] });
    h.ticks(f, 3);
    const sender = f.player.getPacketSender();
    sender.sendInterfaceRemoval();

    // The owner schedules the stop; its save step is refused, so it is called off.
    let calledOff = 0;
    const start = { seconds: 60, beforeShutdown() {}, afterPersist() { throw new Error("test refusal"); }, onCancelled() { calledOff++; } };
    h.PM.emitCustomEvent("GameUpdate:start", start);
    assert.equal(start.accepted, true, start.error);
    h.tick(f);

    const op = h.core.ObjectDefinition.forPlayer(1293, f.player).getInteractions().indexOf("Travel") + 1;
    await f.connection.dispatch([{ type: "object_option", id: 1293, x: 2543, y: 3168, clickType: op }]);
    for (let i = 0; i < 12 && f.player.getInterfaceId() !== 187; i++) h.tick(f);
    assert.equal(f.player.getInterfaceId(), 187);
    h.tick(f);
    if (ticks >= 0) await bytes(f, PICK_BATTLEFIELD);
    h.ticks(f, Math.max(ticks, 0));

    now += 61_000;
    const errors = t.mock.method(console, "error", () => {});
    h.tick(f); // the countdown's last tick: the stop begins in it
    assert.equal(Server.isShuttingDown(), true, "the stop began inside the tick");
    for (let i = 0; i < 500 && !calledOff; i++) await new Promise(resolve => setTimeout(resolve, 10));
    errors.mock.restore();
    assert.equal(calledOff, 1);
    assert.equal(Server.isShuttingDown(), false);

    if (ticks < 0) {
      assert.equal(f.player.getInterfaceId(), 187, "the list is still up");
      await bytes(f, PICK_BATTLEFIELD);
    }
    h.ticks(f, 4);
    assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2555, 3259], "the trip goes on");
    assert.equal(sender.getChatboxGroupId(), 193, "and ends with the second box");
    await bytes(f, CONTINUE);
    h.tick(f);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(sender.getChatboxGroupId(), -1);
  });
}
