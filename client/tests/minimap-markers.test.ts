import assert from "node:assert/strict";
import { test } from "node:test";
import { crc32 } from "node:zlib";

import { ClientState } from "../game/ClientState";
import { clearHintArrow, hintArrow } from "../game/HintArrow";
import { INTERACTION_WORLD_ROOT, TileInteractionMode, interactionModes } from "../game/InteractionModes";
import { headingIndicator } from "../game/sailing/HeadingIndicator";
import { WorldViewManager } from "../game/worldview/WorldViewManager";
import { MinimapRenderer } from "../widgets/gl/MinimapRenderer";
import { minimapRotation14 } from "../game/scene/minimapProjection";
import { drawMinimapMarkers, minimapDeck, minimapDecks, steeredBoat } from "../widgets/gl/minimapMarkers";

const raft = { baseXOffset: -64, baseYOffset: -64, basePlane: 1, spriteId: 7288 } as any;
const ROOT_X = 3168, ROOT_Y = 3144;
const RAFT = { x: ROOT_X * 128 + 6208, y: 0, z: ROOT_Y * 128 + 4931, orientation: 0 };
/** Boat 7's deck scene is one zone at this tile. */
const DECK_X = 6456, DECK_Y = 32;

function setup() {
    ClientState.baseX = ROOT_X;
    ClientState.baseY = ROOT_Y;
    const worlds = new WorldViewManager();
    worlds.createPrimaryWorldView(104, 104);
    const addBoat = (id: number, position = RAFT) => {
        const baseX = 6400 + id * 8;
        worlds.createWorldView(id, 8, 8, { baseX, baseY: DECK_Y, regionX: baseX >> 3, regionY: DECK_Y >> 3,
            sizeXEntity: 8, sizeZEntity: 8, configId: 1 });
        worlds.getWorldEntity(id)!.setPosition({ ...position });
        return worlds.getWorldEntity(id)!;
    };
    type Actor = { x: number; y: number; level: number; view?: number };
    const players = new Map<number, Actor>([[1, { x: RAFT.x, y: RAFT.z, level: 0 }]]);
    const npcs = new Map<number, Actor>();
    const items: { tile: { x: number; y: number; level: number } }[] = [];
    const client: any = {
        controlledPlayerServerId: 1, worldViewManager: worlds, activeWorldEntityIds: [7],
        worldEntityTypeLoader: { load: () => raft },
        npcTypeLoader: { load: () => ({ drawMapDot: true, isInteractable: true }) },
        groundItems: { getAllStacks: () => items },
        inputManager: { mouseX: -1, mouseY: -1 },
        playerEcs: {
            getIndexForServerId: (id: number) => (players.has(id) ? id : undefined),
            getAllServerIds: () => players.keys(),
            getX: (i: number) => players.get(i)!.x, getY: (i: number) => players.get(i)!.y,
            getLevel: (i: number) => players.get(i)!.level, getWorldViewId: (i: number) => players.get(i)!.view ?? -1,
        },
        npcEcs: {
            getAllActiveIds: () => npcs.keys(), isActive: () => true, getNpcTypeId: () => 1,
            getEcsIdForServer: (id: number) => (npcs.has(id) ? id : undefined),
            getWorldX: (i: number) => npcs.get(i)!.x, getWorldY: (i: number) => npcs.get(i)!.y,
            getLevel: (i: number) => npcs.get(i)!.level, getWorldViewId: (i: number) => npcs.get(i)!.view ?? -1,
        },
    };
    const calls: unknown[][] = [];
    let you: unknown[] = [];
    const mark = (texture: any, { east, north }: any) => calls.push([texture.name, east, north]);
    const minimap: any = Object.assign(Object.create(MinimapRenderer.prototype), {
        preparedPrograms: new Set(), dotLength: 0, queueDot: mark, flushDots() {}, drawMarker: mark, drawShip: mark,
        drawEdgeArrow: mark, drawHeading: (texture: any, heading: number) => calls.push([texture.name, heading]),
        drawLocalPlayer: ({ east, north }: any) => calls.push(["you", east, north]),
    });
    const textures: any = { getByNameToken: (name: string) => ({ name }), peekSpriteById: (id: number) => ({ name: `ship ${id}` }) };
    const draw = (now = 0) => {
        calls.length = 0;
        minimap.begin(76, 76, 76, 0, 1, { tex: {}, x: 0, y: 0, width: 152, height: 152, spriteWidth: 152,
            spriteHeight: 152, scale: 1, pixelsPerTile: 4, contains: (x: number, y: number) => Math.hypot(x - 76, y - 76) < 74 });
        const local = players.get(1)!, decks = minimapDecks(client);
        const at = local.view === undefined ? local : decks.get(local.view)!.project(local.x, local.y);
        const boat = steeredBoat(client, decks, local.view ?? -1);
        drawMinimapMarkers(minimap, textures, client, { decks, player: at, fineX: boat?.x ?? at.x, fineY: boat?.z ?? at.y, level: 0, now });
        const [name, ...place] = calls.pop()!;
        assert.equal(name, "you", "the local player is drawn over everything");
        you = place;
        return [...calls];
    };
    return { draw, you: () => you, client, worlds, players, npcs, items, addBoat, boat: addBoat(7) };
}
const fine = (tile: number) => tile * 128 + 64;

test("a deck point lands on the live client's fine coordinate at every heading", () => {
    const { worlds, boat } = setup();
    const view = worlds.getWorldView(7)!;
    const bytes = Buffer.alloc(2048 * 6 * 8);
    let offset = 0;
    for (let heading = 0; heading < 2048; heading++) {
        boat.position.orientation = heading;
        const deck = minimapDeck(view, boat, raft, 1, ROOT_X, ROOT_Y);
        for (const [x, y] of [[-448, -448], [-384, -128], [64, 64], [0, 256], [381, -227], [1024, 1152]]) {
            const p = deck.project(DECK_X * 128 + x + 448, DECK_Y * 128 + y + 448);
            offset = bytes.writeInt32LE(p.x - ROOT_X * 128, offset);
            offset = bytes.writeInt32LE(p.y - ROOT_Y * 128, offset);
        }
    }
    // Python_RS's checksum of the client's own Java sums.
    assert.equal(crc32(bytes), 3066729704);
});

test("each boat covers what is ashore, then carries its own deck; root players go on top", () => {
    const { draw, players, npcs, items } = setup();
    items.push({ tile: { x: 6459, y: 35, level: 1 } }, { tile: { x: 6459, y: 35, level: 1 } }, { tile: { x: 6459, y: 35, level: 0 } });
    items.push({ tile: { x: RAFT.x >> 7, y: RAFT.z >> 7, level: 0 } });
    npcs.set(4, { x: fine(DECK_X + 4), y: fine(DECK_Y + 3), level: 1, view: 7 });
    npcs.set(5, { x: RAFT.x + 128, y: RAFT.z, level: 0 });
    npcs.set(6, { x: fine(DECK_X + 4), y: fine(DECK_Y + 3), level: 0, view: 7 });
    players.set(2, { x: fine(6458), y: fine(35), level: 1, view: 7 });
    players.set(3, { x: RAFT.x, y: RAFT.z, level: 0 });
    const drawn = draw();
    // One dot for the pile, from its tile's south-west corner; the item and NPC below deck are left out.
    assert.deepEqual(drawn.map(([name]) => name),
        ["mapdots,0", "mapdots,1", "ship 7288", "mapdots,0", "mapdots,1", "mapdots,2", "mapdots,2"]);
    assert.deepEqual(drawn.slice(1), [["mapdots,1", 4, 0], ["ship 7288", 0, 0], ["mapdots,0", -2, -2],
        ["mapdots,1", 4, 0], ["mapdots,2", -4, 0], ["mapdots,2", 0, 0]]);
});

test("a replaced boat and its crew are not drawn", () => {
    const { draw, client, addBoat, npcs } = setup();
    npcs.set(4, { x: fine(DECK_X + 4), y: fine(DECK_Y + 3), level: 1, view: 7 });
    addBoat(3);
    client.activeWorldEntityIds = [3];
    assert.deepEqual(draw(), [["ship 7288", 0, 0]]);
    client.activeWorldEntityIds = [];
    assert.deepEqual(draw(), []);
});

test("aboard, the map is centred on the player and the deck's floor is the player's", () => {
    const { draw, players, npcs, boat } = setup();
    boat.position.orientation = 512;
    players.set(1, { x: fine(DECK_X + 4), y: fine(DECK_Y + 3), level: 2, view: 7 });
    npcs.set(4, { x: fine(DECK_X + 4), y: fine(DECK_Y + 3), level: 2, view: 7 });
    npcs.set(5, { x: fine(DECK_X + 5), y: fine(DECK_Y + 3), level: 1, view: 7 });
    assert.deepEqual(draw(), [["ship 7288", 0, 4], ["mapdots,1", 0, 0]]);
});

test("hint arrows follow targets on a deck, and turn into the rim arrow from 65 to 300 pixels", (t) => {
    t.after(clearHintArrow);
    const { draw, players, npcs, client } = setup();
    client.npcTypeLoader = { load: () => undefined };
    npcs.set(4, { x: fine(DECK_X + 4), y: fine(DECK_Y + 3), level: 1, view: 7 });
    players.set(2, { x: fine(6458), y: fine(35), level: 1, view: 7 });
    const hint = (values: Partial<typeof hintArrow>) => {
        Object.assign(hintArrow, values);
        return draw().at(-1);
    };
    t.mock.method(performance, "now", () => 0); // The arrow blinks.
    assert.deepEqual(hint({ type: 1, npcId: 4 }), ["mapmarker,1", 4, 0]);
    assert.deepEqual(hint({ type: 3, playerId: 2 }), ["mapmarker,1", -4, 0]);
    assert.deepEqual(hint({ type: 3, playerId: 1 }), ["mapmarker,1", 0, 0]);
    assert.deepEqual(hint({ type: 2, x: 6459, y: 35, position: 2 }), ["mapmarker,1", 0, 0]);
    assert.deepEqual(hint({ type: 4, worldEntityIndex: 7 }), ["mapmarker,1", 0, 0]);
    const east = (tiles: number) => {
        players.set(1, { x: RAFT.x - tiles * 128, y: RAFT.z, level: 0 });
        return draw().at(-1)?.[0];
    };
    assert.equal(east(16.25), "mapmarker,1");
    assert.equal(east(16.5), "mapedge,0");
    assert.equal(east(74.75), "mapedge,0");
    assert.equal(east(75), undefined);
});

test("the flag goes when the player arrives, and one on the deck clears against the deck", () => {
    const { draw, players } = setup();
    const flag = (x: number, y: number) => {
        ClientState.destinationWorldX = x;
        ClientState.destinationWorldY = y;
        return draw().at(-1)?.[0];
    };
    const tileX = RAFT.x >> 7, tileY = RAFT.z >> 7;
    assert.equal(flag(tileX + 3, tileY), "mapmarker,0");
    assert.equal(flag(tileX, tileY), "ship 7288");
    assert.equal(ClientState.destinationWorldX, 0);
    players.set(1, { x: fine(DECK_X + 4), y: fine(DECK_Y + 3), level: 1, view: 7 });
    assert.equal(flag(DECK_X + 5, DECK_Y + 3), "ship 7288", "the client draws a deck's flag off the map");
    assert.equal(ClientState.destinationWorldX, DECK_X + 5, "but it is still set");
    flag(DECK_X + 4, DECK_Y + 3);
    assert.equal(ClientState.destinationWorldX, 0);
});

test("at the helm the heading under the pointer shows, and the one set for 30 client cycles", (t) => {
    t.after(() => interactionModes.reset(INTERACTION_WORLD_ROOT));
    const { draw, client } = setup();
    client.inputManager = { mouseX: 76, mouseY: 35 };
    headingIndicator.onHeadingSet(12, 1000);
    assert.deepEqual(draw(1000), [["ship 7288", 0, 0]], "not away from the helm");
    interactionModes.set(INTERACTION_WORLD_ROOT, TileInteractionMode.Heading, 1);
    const preview = ["mapmarker,2", 8];
    assert.deepEqual(draw(1599).slice(1), [preview, ["mapmarker,3", 12]]);
    assert.deepEqual(draw(1600).slice(1), [preview]);
    for (const [mouseX, mouseY, heading] of [[76, 120, 0], [30, 76, 4], [120, 76, 12]]) {
        client.inputManager = { mouseX, mouseY };
        assert.deepEqual(draw(2000).at(-1), ["mapmarker,2", heading]);
    }
    client.inputManager = { mouseX: 2, mouseY: 2 };
    assert.equal(draw(2000).length, 1, "off the round minimap");
});

test("a boat turns with its heading and the camera, scaled to the zoom, about its trimmed middle", () => {
    const drawn: number[][] = [];
    const minimap: any = Object.assign(Object.create(MinimapRenderer.prototype), {
        preparedPrograms: new Set(), dotLength: 0, drawTurned: (_: unknown, ...values: number[]) => drawn.push(values),
    });
    const ship: any = { tex: {}, w: 48, h: 48, trim: { x: 14, y: 1, w: 20, h: 47 } };
    const draw = (pixelsPerTile: number, yaw: number, orientation: number) => {
        minimap.begin(76, 76, 76, yaw, 1, { tex: {}, x: 0, y: 0, width: 152, height: 152, spriteWidth: 152, spriteHeight: 152, scale: 1, pixelsPerTile });
        minimap.drawShip(ship, { east: 10, north: 5, distanceSquared: 125 }, orientation);
        return drawn.pop()!;
    };
    const near = (actual: number[], expected: number[]) => {
        assert.deepEqual(actual.slice(0, 6), expected.slice(0, 6));
        for (const i of [6, 7]) assert.ok(Math.abs(actual[i] - expected[i]) <= 150, `${actual} against ${expected}`);
    };
    // Left, top, width, height, the picture's pivot, then cos and sin * 65536 over the scale.
    near(draw(4, 0, 0), [62, 47, 48, 48, 24, 24, -65536, 0]);
    near(draw(4, 0, 512), [62, 47, 48, 48, 24, 24, 0, -65536]);
    near(draw(4, 512, 512), [62, 47, 48, 48, 24, 24, -65536, 0]);
    near(draw(2, 0, 1024), [74, 59, 24, 24, 24, 24, 131072, 0]);
});

test("at the helm the map follows the boat, and the player's square and hint stay on the player", (t) => {
    t.after(clearHintArrow);
    t.mock.method(performance, "now", () => 0);
    const { draw, you, client, players, boat, addBoat } = setup();
    addBoat(3);
    players.set(1, { x: 6458.75 * 128, y: 36.625 * 128, level: 1, view: 7 });
    assert.deepEqual(draw(), [["ship 7288", 3, -4]]);
    assert.deepEqual(you(), [0, 0]);
    client.cameraTarget = { worldEntityIndex: 7 };
    boat.position.x += 0.5; // Boats are drawn between whole units.
    assert.deepEqual(draw(), [["ship 7288", 0, 0]]);
    assert.deepEqual(you(), [-3, 4]);
    Object.assign(hintArrow, { type: 3, playerId: 1 });
    assert.deepEqual(draw().at(-1), ["mapmarker,1", -3, 4]);
    clearHintArrow();
    for (const target of [{ worldEntityIndex: 3 }, { playerServerId: 1 }, undefined]) {
        client.cameraTarget = target;
        draw();
        assert.deepEqual(you(), [0, 0], "only the boat the player is on");
    }
});

test("the steering player's square is on the live client's pixel at every zoom and interface scale", () => {
    const { worlds, boat } = setup();
    const corners: number[] = [];
    const minimap: any = Object.assign(Object.create(MinimapRenderer.prototype), { preparedPrograms: new Set(), dotLength: 0,
        gl: { uniform4fv() {} }, useMinimapProgram() {}, drawQuad: (x: number, y: number) => corners.push(x, y) });
    for (let quarter = 8; quarter <= 32; quarter++) for (let percent = 100; percent <= 400; percent++) for (let density = 1; density <= 3; density++) {
        const scale = (percent * density) / 100;
        minimap.begin(76, 76, 76, 0, 1, { x: 0, y: 0, spriteWidth: 152, spriteHeight: 152, scale, pixelsPerTile: quarter / 4 });
        Object.assign(minimap, minimapRotation14((quarter * 503 + percent * 137 + density * 601) & 16383));
        boat.position.orientation = (percent * 17 + quarter * 37 + density * 281) & 2047;
        const player = minimapDeck(worlds.getWorldView(7)!, boat, raft, 1, ROOT_X, ROOT_Y).project(6458.75 * 128, 36.625 * 128);
        minimap.drawLocalPlayer(minimap.projectMarker(player.x - RAFT.x, player.y - RAFT.z, Infinity));
    }
    // Python_RS's checksum of the client's own Java sums.
    assert.equal(crc32(Buffer.from(Int32Array.from(corners).buffer)), 1974268974);
});
