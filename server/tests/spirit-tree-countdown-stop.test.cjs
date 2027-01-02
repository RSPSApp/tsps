"use strict";
// A stop that begins from the ::gameUpdate countdown starts inside a tick, and that tick is finished whole
// (Server.gracefulShutdown). Called off, it must leave a spirit tree trip as it was, as on main.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\spirit-trees-countdown-" + process.pid;
const { Server } = require("../dist/Server");
const { GameConstants } = require("../dist/game/GameConstants");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

before(() => h.setup([[2542, 3170], [2555, 3259]], { definitions: true }));
after(() => h.teardown());

const bytes = async (f, hex) => {
  await f.connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
  f.connection.processTurnPackets();
};
const short = v => [v >> 8, (v + 128) & 255];
const walk = (x, y) => Buffer.from([0x10, ...short(y), 0, ...short(x), 128, 0]).toString("hex");
const PICK_BATTLEFIELD = "3e008200bb0003", CONTINUE = "3e007f00c10000";

/** A player at the Gnome Village's tree with the list up, or `ticks` into the trip to the Battlefield; the countdown was there first, so it runs before the trip in each tick. */
async function travelling(t, ticks, hooks) {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const f = h.actor(t, { done: ["tree_gnome_village"], at: [2542, 3170, 0] });
  h.ticks(f, 3);
  f.player.getPacketSender().sendInterfaceRemoval();
  const start = { seconds: 60, beforeShutdown() {}, ...hooks };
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
  return f;
}

/** The countdown's last tick, in which the stop begins, and the wait until `done`. */
async function runOut(t, f, done) {
  const errors = t.mock.method(console, "error", () => {});
  h.tick(f);
  assert.equal(Server.isShuttingDown(), true, "the stop began inside the tick");
  for (let i = 0; i < 500 && !done(); i++) await new Promise(resolve => setTimeout(resolve, 10));
  errors.mock.restore();
}

// -1: the list is up. 0, 1: one or two ticks before the landing. 2: landed, before the second box.
for (const ticks of [-1, 0, 1, 2]) {
  const when = ticks < 0 ? "with the list up" : ticks + " ticks into the trip";
  test(`a countdown's stop that is called off, ${when}, leaves it as it was`, async t => {
    // The owner schedules the stop; its save step is refused, so it is called off.
    let calledOff = 0;
    const f = await travelling(t, ticks, { afterPersist() { throw new Error("test refusal"); }, onCancelled() { calledOff++; } });
    const sender = f.player.getPacketSender();
    await runOut(t, f, () => calledOff);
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

  test(`a countdown's stop that completes, ${when}, leaves nobody held after the next login`, async t => {
    let ended = 0;
    const exit = t.mock.method(process, "exit", () => { ended++; });
    // This process goes on with them.
    t.mock.method(h.core.ObjectManager, "removePluginObjects", () => 0);
    t.mock.method(h.PM, "removeUnownedPluginNpcs", () => 0);
    const saves = GameConstants.PLAYER_PERSISTENCE;
    const resume = () => { Server.shuttingDown = false; saves.resumeSaves(); };
    t.after(resume);
    const f = await travelling(t, ticks, {});
    f.player.setAttribute("bot-skip-persistence", null);
    await runOut(t, f, () => ended);
    exit.mock.restore();
    assert.equal(ended, 1);
    const name = f.player.getUsername(), save = saves.load(name);
    assert.ok(save, "the stop saved the player");
    resume();
    f.player.setAttribute("bot-skip-persistence", true);
    h.core.World.getPlayers().remove(f.player);

    const connection = new ClientConnection({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
    connection.pending = { username: name, credentialName: name, isNewLoginAccount: false, profile: "main", passwordHash: "x", save, loginTokens: null, reconnect: false };
    connection.enterWorld(0, 0);
    const player = connection.player;
    assert.ok(player, connection.getLoginFailure());
    player.setAttribute("bot-skip-persistence", true);
    t.after(() => {
      h.leave({ player, npcs: [] });
      h.core.TaskManager.cancelTasks(player);
    });
    const again = { player, connection, tick: 0, said: [] }, sender = player.getPacketSender();
    h.ticks(again, 4);
    // The tick the stop begins in is finished: one tick into the trip, it lands.
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], ticks >= 1 ? [2555, 3259] : [2542, 3170]);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(sender.getVarbit(12393), 0, "not busy");
    assert.equal(sender.getVarbit(6719), 0, "the minimap is there");
    assert.equal(sender.getCameraState().mode, "follow");
    const open = sender.getOpenSubInterfaces().map(mount => mount.groupId);
    assert.ok(open.includes(593) && open.includes(218), "the combat and magic tabs: " + open);
    assert.ok(![187, 193, 174].some(group => open.includes(group)), "no list, box or fade: " + open);
    const x = player.getLocation().getX() - 1, y = player.getLocation().getY();
    await bytes(again, walk(x, y));
    h.ticks(again, 2);
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [x, y], "and they walk");
  });
}
