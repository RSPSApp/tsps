// Run after `yarn build`: node --test tests/teleport-destination-hint.test.cjs
// The client is told where a teleport will land, so that it can build the map there. When it is told:
// teleport-tablets.test.cjs and minigame-teleports.test.cjs.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { Location } = require('../dist/game/model/Location');
const { PacketSender } = require('../dist/net/packet/PacketSender');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { MapRegionReplacementManager } = require('../dist/game/collision/MapRegionReplacementManager');
const { TeleportHandler } = require('../dist/game/model/teleportation/TeleportHandler');

/** A session that records its packets, on its first scene around Edgeville. */
function session(network = true) {
    const sent = [];
    const result = new PlayerSession({ isOpen: true, kind: network ? 'websocket' : 'test' });
    result.sendClientPacket = (packet) => { sent.push(packet); return true; };
    result.setPlayer({
        getUsername: () => 'hint', getLocation: () => result.at, getArea: () => null, getPrivateArea: () => null,
        getAudioSettings: () => ({ 18: 1 }), getSession: () => result,
        getPacketSender: () => new Proxy({}, { get: () => () => {} }),
    });
    result.at = new Location(3087, 3496, 0);
    result.sendRebuildNormal = () => true;
    Object.assign(result, {
        hasReplayedScene: true, playerSyncState: {}, replayedPrivateArea: null, replayedSceneLevel: 0, replayedSceneVersion: 0,
        sceneBaseX: 3032, sceneBaseY: 3448, replayedSceneBaseX: 3032, replayedSceneBaseY: 3448,
    });
    const sender = Object.create(PacketSender.prototype);
    sender.player = result.player;
    return { session: result, sender, sent };
}

/** Varrock's 50,53 and 49,53 replaced, and a region far from it. */
function replaceRegions(t) {
    const terrain = new Uint8Array([1, 2, 3]);
    const ids = [(49 << 8) | 53, (50 << 8) | 53, (30 << 8) | 30];
    const before = MapRegionReplacementManager.replacements;
    MapRegionReplacementManager.replacements = new Map();
    t.after(() => { MapRegionReplacementManager.replacements = before; });
    for (const id of ids) MapRegionReplacementManager.replaceMapRegionTerrain(id, terrain);
    return ids;
}

test('the client gets the replaced regions there, then the tile and the plane', (t) => {
    const [west, varrock] = replaceRegions(t);
    const { sender, sent } = session();
    sender.sendTeleportDestination(new Location(3213, 3424, 1));
    assert.deepEqual(sent.slice(0, -1).map((packet) => Buffer.from(packet).includes(Buffer.from([1, 2, 3]))), [true, true],
        `regions ${west} and ${varrock}, not the far one`);
    const text = Buffer.from(sent.at(-1)).toString('latin1');
    assert.match(text, /"channel":"teleport:destination"/);
    assert.match(text, /"x":3213,"y":3424,"level":1/);
});

test('the landing leaves out the regions sent ahead, once', (t) => {
    const [west, varrock] = replaceRegions(t);
    const { session: landing, sender } = session();
    const send = MapRegionReplacementManager.sendVisibleReplacementsToPlayer;
    t.after(() => { MapRegionReplacementManager.sendVisibleReplacementsToPlayer = send; });
    const left = [];
    let open = true;
    landing.isBinaryChannelOpen = () => open;
    MapRegionReplacementManager.sendVisibleReplacementsToPlayer = (_player, _x, _y, _radius, excluded) => {
        left.push([...excluded]);
        open = false; // Ends the flush after the regions.
    };
    const arrive = (x, y) => { open = true; landing.at = new Location(x, y, 0); landing.flush(); };
    sender.sendTeleportDestination(new Location(3213, 3424, 0));
    arrive(3213, 3424);
    assert.deepEqual(left, [[west, varrock]]);
    arrive(2965, 3379);
    assert.deepEqual(left[1], [], 'a later scene change sends every region again');
});

test('a hop within the present scene sends no region again: the client has them', (t) => {
    replaceRegions(t);
    const { session: here, sender, sent } = session();
    sender.sendTeleportDestination(new Location(3213, 3424, 0));
    assert.equal(sent.length, 3);
    // Landed: the scene is Varrock's now.
    Object.assign(here, { sceneBaseX: 3160, sceneBaseY: 3376 });
    sent.length = 0;
    sender.sendTeleportDestination(new Location(3220, 3430, 0));
    assert.equal(sent.length, 1, 'only the tile');
});

test('a bot, with no client on the other end, is sent nothing', (t) => {
    replaceRegions(t);
    const { sender, sent } = session(false);
    sender.sendTeleportDestination(new Location(3213, 3424, 0));
    assert.deepEqual(sent, []);
});

test('a sender without the method (a test double) does not break the teleport', () => {
    const player = { getPacketSender: () => ({}) };
    assert.doesNotThrow(() => TeleportHandler.announceDestination(player, new Location(1, 1, 0)));
});
