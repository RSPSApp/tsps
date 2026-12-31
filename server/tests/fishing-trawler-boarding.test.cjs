"use strict";

const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, AWAY, CLICKS, readyToTeleport, each } = require("./helpers/tears-of-guthix-interrupts.cjs");
const Lobby = require("../plugins/minigames/fishingtrawler/Lobby.FishingTrawler");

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
