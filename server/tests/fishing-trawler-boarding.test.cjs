"use strict";

const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, AWAY, CLICKS, readyToTeleport, each } = require("./helpers/tears-of-guthix-interrupts.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Lobby = require("../plugins/minigames/fishingtrawler/Lobby.FishingTrawler");
const Sea = require("../plugins/minigames/fishingtrawler/Sea.FishingTrawler");

h.tick = h.worldTick;
before(() => h.setup([[2675, 3170], [3222, 3218]], { definitions: true }));
after(h.teardown);

function passenger(t, at) {
  const f = h.actor(t, { at, amulet: false });
  t.after(() => {
    const deck = Lobby.lobby.area;
    if (deck.hasMember(f.player)) deck.leave(f.player, true);
  });
  return f;
}

test("the recorded gangplank click starts the deck reminder with every plugin loaded", async () => {
  for (const distance of [1, 2, 3, 5]) await each(async t => {
    const f = passenger(t, [2676, distance === 1 ? 3170 : 3170 - distance, 0]);
    await h.clickObject(f, h.core.ObjectIdentifiers.GANGPLANK_17, [2675, 3170]);
    assert.ok(Lobby.lobby.area.hasMember(f.player), "from " + distance);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229);
    assert.equal(f.messages.filter(m => m.text === "Trawler will leave in 1 minute.").length, 1);
  });
});

test("interruptions retire the deck notice and leave replacement interfaces in place", async () => {
  const exits = {
    ...AWAY, ...CLICKS,
    force: f => f.player.setForceMovement(new h.core.ForceMovement(
      f.player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, -1)),
    bank: f => f.player.getBank(0).open(),
    modal: f => f.player.getPacketSender().sendSubInterface((161 << 16) | 16, 392, 0),
    creation: f => f.player.getPacketSender().sendSubInterface((162 << 16) | 568, 270, 0),
  };
  for (const [name, exit] of Object.entries(exits)) await each(async t => {
    const f = passenger(t, [2672, 3170, 1]);
    if (name.includes("teleport")) readyToTeleport(f);
    h.tick(f);
    h.tick(f);
    const sender = f.player.getPacketSender();
    assert.equal(sender.getChatboxGroupId(), 229, name);
    const owner = sender.getChatboxOwner();
    await exit(f);
    for (let i = 0; i < 3; i++) h.tick(f);
    assert.ok(sender.getChatboxOwner() !== owner, name);
    if (name === "creation") assert.ok(sender.isSubInterfaceOpen(270));
    if (name === "modal") assert.ok(sender.isSubInterfaceOpen(392));
  });
});

const MAIN = (161 << 16) | 16, JOURNEY = 299;
// The button that opens the window, and the window. Play goes on with All Settings open.
const WINDOWS = {
  "All Settings": [116, 32, 134],
  "equipment stats": [387, 1, 84],
  "items kept on death": [387, 5, 4],
};

/** IF_BUTTON1 as the client sends it for a button with no slot and no item. */
function button(group, child) {
  const frame = Buffer.alloc(9, 0xff);
  frame[0] = 23;
  frame.writeInt32BE((group << 16) | child, 1);
  return decodeClientPackets(frame);
}

for (const paired of [false, true]) {
  test("a passenger with a window open sails " + (paired ? "with the others" : "alone"), async () => {
    for (const [name, [group, child, opens]] of Object.entries(WINDOWS)) for (const early of [true, false]) await each(async t => {
      const f = passenger(t, [2672, 3170, 1]), label = name + (early ? " before the calls" : " during them");
      const other = paired && passenger(t, [2672, 3168, 1]);
      t.after(() => {
        Sea.sea.voyage = null;
        for (let i = 0; i < 22; i++) h.tick(f);
      });
      const window = () => f.player.getPacketSender().getSubInterfaceAt(MAIN)?.groupId;
      if (other) h.tick(other);
      h.tick(f);
      if (early) await f.connection.dispatch(button(group, child));
      while (Lobby.lobby.departAt === null) h.tick(f);
      if (!early) await f.connection.dispatch(button(group, child));
      while (Lobby.lobby.departAt - h.core.World.getProcessCycle() > 1) h.tick(f);
      assert.equal(window(), opens, label);
      assert.equal(Sea.atSea(), false, label);
      h.tick(f);
      assert.deepEqual(Sea.sea.voyage?.crewList().map(player => player.getUsername()).sort(),
        [f, other].filter(Boolean).map(({ player }) => player.getUsername()).sort(), label);
      assert.equal(window(), JOURNEY, label);
    });
  });
}
