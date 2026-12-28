import assert from "node:assert/strict";

// Every minimap element sits on tile-centre coordinates, the same as the local player.
// Standing next to someone must show their dot exactly one tile (4 px) away, as in OSRS.
const noop = () => {};
const tex = (name: string) => ({ name, tex: {}, w: 4, h: 4 });
const canvas: any = {
    width: 200, height: 200, style: {},
    addEventListener: noop, removeEventListener: noop,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
    __textureCache: {
        beginFrame: noop, endFrame: noop,
        getByNameToken: (token: string) => tex(token),
        getBySpriteId: (id: number) => tex(`sprite:${id}`),
        getTextureFromUrl: (url: string) => tex(url),
        getWidgetSpriteMaskById: () => ({ width: 200, height: 200, texture: {},
            contains: (x: number, y: number) => Math.hypot(x - 100, y - 100) < 100 }),
    },
};
type Call = { name: string; relX: number; relY: number; size?: number };
let calls: Call[] = [];
canvas.__minimapRenderer = new Proxy({
    relativeToScreen: (x: number, y: number) => ({ x: 100 + x, y: 100 + y }),
    queueDot: (t: any, relX: number, relY: number) => calls.push({ name: t.name, relX, relY }),
    // The raster and the icons take the position in 1/128 tiles, y north; record both as pixels from the centre.
    drawFloors: (maps: any[], _sprites: unknown, fineX: number, fineY: number, zoom: number) => {
        for (const { baseX, baseY, size, name } of maps) {
            calls.push({ name, relX: (baseX - fineX / 128) * zoom, relY: (fineY / 128 - baseY - size) * zoom, size: size * zoom });
        }
    },
    drawIcon: (t: any, fineX: number, fineY: number, zoom: number) =>
        calls.push({ name: t.name, relX: (fineX / 128) * zoom, relY: (-fineY / 128) * zoom }),
    // Overlays are drawn at screen positions; store them relative to the centre.
    drawOverlay: (t: any, x: number, y: number) => calls.push({ name: t.name, relX: x - 100, relY: y - 100 }),
}, { get: (object, key) => (object as any)[key] ?? noop });
(globalThis as any).window ??= { addEventListener: noop, removeEventListener: noop, devicePixelRatio: 1 };
(globalThis as any).document ??= { createElement: () => canvas, addEventListener: noop, removeEventListener: noop };
(globalThis as any).WebSocket ??= { OPEN: 1 };

const TX = 3205, TY = 3210; // map square (50, 50), local tile (5, 10)
const LOCAL = 1;

async function main() {
    const { ClientState } = await import("../game/ClientState");
    const { getPacketWriter } = await import("../network/packet");
    const { UIInputBridge } = await import("../widgets/gl/ui-input");
    const { renderWidgetTreeGL } = await import("../widgets/gl/widgetsGl/renderWidgetTree");

    // ECS positions are world-fine units; a standing actor is at (tile << 7) + 64.
    const players = new Map<number, [number, number]>();
    const playerEcs: any = {
        getIndexForServerId: (id: number) => (players.has(id) ? id : -1),
        getAllServerIds: () => [...players.keys()],
        getX: (i: number) => players.get(i)![0], getY: (i: number) => players.get(i)![1],
        getWorldViewId: () => -1, getIsHidden: () => false, getLevel: () => 0,
        getName: (i: number) => `p${i}`, getTeam: () => 0,
    };
    const fine = (tile: number, sub = 64) => (tile << 7) + sub;
    // NPCs are map-square local; a single NPC on the local player's tile.
    const npcEcs: any = {
        getAllActiveIds: () => [0], isActive: () => true, getLevel: () => 0,
        getNpcTypeId: () => 1, getMapId: () => (50 << 8) | 50,
        getX: () => fine(TX - 3200), getY: () => fine(TY - 3200),
    };
    const client: any = {
        camera: { yaw: 0 }, controlledPlayerServerId: LOCAL, playerEcs, npcEcs,
        playerMovementSync: { getState: () => ({ tileX: TX, tileY: TY, level: 0 }) },
        npcTypeLoader: { load: () => ({ drawMapDot: true, isInteractable: true }) },
        groundItems: { getAllStacks: () => [{ tile: { x: TX, y: TY, level: 0 } }] },
        getMinimapFloor: (mapX: number, mapY: number) => ({ name: `map:${mapX},${mapY}` }),
        renderer: {
            instanceActive: false,
            getMinimapIcons: (mapX: number, mapY: number) =>
                mapX === 50 && mapY === 50 ? [{ localX: TX - 3200, localY: TY - 3200, spriteId: 77 }] : [],
        },
    };
    const bridge = new UIInputBridge(canvas);
    canvas.__inputBridge = bridge;
    const wm: any = new Proxy({
        getWidgetFlags: () => 0, getWidgetFlagsVersion: () => 0,
        getStaticChildrenByParentUid: () => [], getDynamicChildrenByParent: () => [],
        interfaceParents: new Map(), groups: new Map(),
    }, { get: (obj, key) => (obj as any)[key] ?? noop });
    const glr: any = new Proxy({ canvas, width: 200, height: 200,
        gl: new Proxy({}, { get: () => noop }) }, { get: (obj, key) => (obj as any)[key] ?? noop });
    const minimap: any = { uid: (161 << 16) | 30, parentUid: -1, type: 5, isIf3: true,
        contentType: 1338, spriteId: 1, x: 0, y: 0, width: 200, height: 200 };
    const render = () => {
        calls = [];
        renderWidgetTreeGL(glr, minimap, {
            widgetManager: wm, spriteIndex: {} as any, fontLoader: () => undefined,
            hostW: 200, hostH: 200, skipTooltip: true, visible: new Map(), game: { osrsClient: client } as any,
        });
        return calls;
    };
    const near = (actual: number, expected: number, message: string) =>
        assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: expected ${expected}, got ${actual}`);
    const at = (call: Call | undefined, relX: number, relY: number, message: string) => {
        assert.ok(call, `${message}: drawn`);
        near(call.relX, relX, `${message} x`);
        near(call.relY, relY, `${message} y`);
    };

    // Players on the same tile and the four neighbouring tiles.
    const neighbours: Array<[number, number, number, number, string]> = [
        [TX, TY, 0, 0, "same tile"],
        [TX + 1, TY, 4, 0, "1 tile East"],
        [TX, TY - 1, 0, 4, "1 tile South"],
        [TX - 1, TY, -4, 0, "1 tile West"],
        [TX, TY + 1, 0, -4, "1 tile North"],
    ];
    players.set(LOCAL, [fine(TX), fine(TY)]);
    neighbours.forEach(([x, y], i) => players.set(10 + i, [fine(x), fine(y)]));
    ClientState.destinationWorldX = TX + 1;
    ClientState.destinationWorldY = TY;
    let drawn = render();
    const playerDots = drawn.filter(c => c.name === "mapdots,2");
    assert.equal(playerDots.length, neighbours.length, "one dot per other player");
    neighbours.forEach(([, , relX, relY, label], i) => at(playerDots[i], relX, relY, `player ${label}`));

    // Everything else on the local player's tile lands on the local player marker.
    at(drawn.find(c => c.name === "mapdots,1"), 0, 0, "NPC on the player's tile");
    at(drawn.find(c => c.name === "mapdots,0"), 0, 0, "ground item on the player's tile");
    at(drawn.find(c => c.name === "sprite:77"), 0, 0, "map icon on the player's tile");
    // The flag clears once the player stands on it, so it sits one tile East, on that player's dot.
    at(drawn.find(c => c.name === "mapmarker,0"), 4, 0, "destination flag 1 tile East");

    // Terrain: the player's tile centre inside map square (50, 50) is at the minimap centre.
    const tile = drawn.find(c => c.name === "map:50,50")!;
    assert.equal(tile.size, 64 * 4);
    near(tile.relX + (TX - 3200 + 0.5) * 4, 0, "terrain tile centre x");
    // North is at the top: local row y spans pixels [(63 - y) * 4, (64 - y) * 4).
    near(tile.relY + (64 - (TY - 3200) - 0.5) * 4, 0, "terrain tile centre y");

    // Clicks inside an adjacent tile walk to exactly that tile.
    ClientState.baseX = 3152;
    ClientState.baseY = 3152;
    const writer = getPacketWriter();
    writer.setSocket({ readyState: 1, send: noop } as any);
    const walk = (x: number, y: number): [number, number] => {
        const target = bridge.getClicks().pick(x, y);
        assert.equal(target?.id, "minimap:click-to-walk");
        target!.onDown!(x, y, target!.id);
        writer.flush();
        return [ClientState.destinationWorldX, ClientState.destinationWorldY];
    };
    // Tile TX + 1 spans minimap pixels [102, 106) East of the centre at 100.
    assert.deepEqual(walk(104, 100), [TX + 1, TY], "centre of the East tile");
    assert.deepEqual(walk(102, 100), [TX + 1, TY], "western edge of the East tile");
    assert.deepEqual(walk(105.9, 100), [TX + 1, TY], "eastern edge of the East tile");
    assert.deepEqual(walk(101.9, 100), [TX, TY], "just inside the player's own tile");
    assert.deepEqual(walk(106, 100), [TX + 2, TY], "next tile over");
    // Tile TY - 1 (South) spans minimap pixels (102, 106] below the centre.
    assert.deepEqual(walk(100, 104), [TX, TY - 1], "centre of the South tile");
    assert.deepEqual(walk(100, 96), [TX, TY + 1], "centre of the North tile");
    assert.deepEqual(walk(96, 100), [TX - 1, TY], "centre of the West tile");
    assert.deepEqual(walk(100, 100), [TX, TY], "centre of the player's tile");

    // Mid-walk: the local player is three quarters of the way East (subX = 96).
    players.clear();
    players.set(LOCAL, [fine(TX, 96), fine(TY)]);
    players.set(20, [fine(TX + 1), fine(TY)]);
    players.set(21, [fine(TX), fine(TY)]);
    ClientState.destinationWorldX = ClientState.destinationWorldY = 0;
    drawn = render();
    const moving = drawn.filter(c => c.name === "mapdots,2");
    at(moving[0], 4 * (1 - 0.25), 0, "East neighbour while a quarter tile East of centre");
    at(moving[1], -4 * 0.25, 0, "player left behind on the previous tile centre");
    at(drawn.find(c => c.name === "mapdots,0"), -1, 0, "ground item on the previous tile");
    // The local player is at world X TX + 0.75, so a click 1 px East (0.25 tiles) is the next tile.
    assert.deepEqual(walk(101, 100), [TX + 1, TY], "a click past the tile boundary walks there");
    assert.deepEqual(walk(99, 100), [TX, TY], "a click before the tile boundary stays");

    writer.setSocket(null);
    console.log("minimap dot alignment: players, NPCs, items, icons, flag, terrain and clicks share tile centres");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
