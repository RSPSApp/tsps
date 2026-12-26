// Run after `yarn build`: node --test tests/teleport-destination-hint.test.cjs
// The client is told where a teleport will land, so that it can build the map there. When it is told:
// teleport-tablets.test.cjs and minigame-teleports.test.cjs.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { Location } = require('../dist/game/model/Location');
const { PacketSender } = require('../dist/net/packet/PacketSender');
const { TeleportHandler } = require('../dist/game/model/teleportation/TeleportHandler');

test('the packet is a plugin message with the tile and the plane', () => {
    const sent = [];
    const sender = Object.create(PacketSender.prototype);
    sender.player = { getSession: () => ({ sendClientPacket: (packet) => sent.push(packet) }) };
    sender.sendTeleportDestination(new Location(3213, 3424, 1));
    const text = Buffer.from(sent[0].data ?? sent[0]).toString('latin1');
    assert.match(text, /"channel":"teleport:destination"/);
    assert.match(text, /"x":3213,"y":3424,"level":1/);
});

test('a sender without the method (a test double) does not break the teleport', () => {
    const player = { getPacketSender: () => ({}) };
    assert.doesNotThrow(() => TeleportHandler.announceDestination(player, new Location(1, 1, 0)));
});
