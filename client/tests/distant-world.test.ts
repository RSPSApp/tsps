import "./register-render-assets";
import assert from "node:assert/strict";
import { test } from "node:test";
import { MapManager } from "../game/MapManager";
import { DistantWorldPerformance } from "../game/plugins/distantworld/DistantWorldPerformance";
import { newDrawRange } from "../render/DrawRange";
import { VertexBuffer } from "../render/buffer/VertexBuffer";
import { compactFarGeometry, compactFarMap, mapTransferables } from "../render/loader/FarMapData";
import { DistantWorldState, MAX_DISTANT_SPAWNS, idleFrame, cosmeticActor, selectDistantSpawns, type DistantSpawn } from "../game/plugins/distantworld/DistantWorldState";
import { DistantApproach } from "../game/plugins/distantworld/DistantApproach";
import { DistantNpcMotion, canDistantNpcStep } from "../game/plugins/distantworld/DistantNpcMotion";
import { packWorldPoint } from "../game/plugins/shortestpath/WorldPointUtil";
import type { PathSearchListener } from "../game/plugins/shortestpath/pathfinder/PathSearch";
import { MenuTargetType } from "../rs/MenuEntry";
import { minMenuSnapshot } from "../rs/cs2/minimenu";
import { MenuOpcode, MenuState } from "../ui/menu/MenuState";
import { chooseDefaultMenuEntry } from "../ui/menu/MenuEngine";
import { worldEntriesToSimple } from "../ui/menu/MenuBridge";
import { setMenuTransform } from "../ui/menu/menuTransforms";
import { dispatchMenuAction, menuClickListeners } from "../ui/menu/menuEvents";
import { ORBS, ORBS_NOMAP } from "../runelite/api/gameval/InterfaceID";
import { OrbComponent } from "../game/plugins/orbWidgets";
import { BLACK_DEMON, GREEN_DRAGON, MAN } from "@runelite/api/gameval/NpcID";
import { NpcModelLoader } from "../rs/config/npctype/NpcModelLoader";
import { NpcType } from "../rs/config/npctype/NpcType";
import { visualSequenceId } from "../common/cache/VisualAssetBundle";

const spawn: DistantSpawn = { key: "1:3300:3200:0", typeId: 1, x: 3300, y: 3200, plane: 0, name: "Guard" };
const catalog = (extra = {}) => ({ type: "catalog", request: 7, supported: true, viewDistance: 15, spawns: [spawn], links: [], ...extra });

test("catalog validation is atomic and stale messages cannot resurrect previews", () => {
    const state = new DistantWorldState();
    assert.equal(state.accept(catalog(), 7), true);
    assert.equal(state.accept(catalog({ request: 6 }), 7), false);
    assert.equal(state.accept(catalog({ spawns: [spawn, spawn] }), 7), false);
    assert.equal(state.accept(catalog({ links: [null] }), 7), false);
    assert.equal(state.accept(catalog({ spawns: [{ ...spawn, x: NaN }] }), 7), false);
    assert.equal(state.accept(catalog({ spawns: new Array(MAX_DISTANT_SPAWNS + 1).fill(spawn) }), 7), false);
    assert.deepEqual(state.spawns, [{ ...spawn, radius: 0 }]);
    assert.equal(state.accept(catalog({ links: [{ key: spawn.key, index: 42 }] }), 7), true);
    assert.equal(state.visible({ x: 3200, y: 3200, plane: 0 }, 384, 96, id => id === 42).length, 0);
    assert.equal(state.visible({ x: 3282, y: 3200, plane: 0 }, 384, 96, () => false).length, 0, "the update square has a three-tile handoff margin");
    assert.equal(state.visible({ x: 3200, y: 3200, plane: 1 }, 384, 96, () => false).length, 0);
    state.clear();
    assert.equal(state.spawns.length, 0);
    assert.equal(state.links.size, 0);
});

test("shared, quantized cosmetic poses have independent world coordinates", () => {
    assert.equal(idleFrame([5, 5, 10], 0), 0);
    assert.equal(idleFrame([5, 5, 10], 100), 1);
    assert.equal(idleFrame([5, 5, 10], 199), 1);
    assert.equal(idleFrame([5, 5, 10], 200), 2);
    assert.equal(idleFrame([], 1000), 0);
    assert.deepEqual(cosmeticActor(spawn, 2, 10, 3), { key: spawn.key, typeId: 1, x: 3301, y: 3201, plane: 0, rotation: 0, seqId: 10, frameId: 3 });
});

function geometryGroup() {
    const stride = VertexBuffer.STRIDE;
    const vertices = new Uint8Array(6 * stride);
    for (let i = 0; i < 6; i++) vertices.fill(i, i * stride, (i + 1) * stride);
    const far = newDrawRange(12, 3, 2); far.chunk = [8, 16]; far.bounds = [8, 0, 16, 16, 5, 24];
    const alpha = newDrawRange(24, 3);
    return { vertices, indices: new Int32Array([0, 1, 2, 3, 4, 3, 5, 4, 3]),
        drawRanges: [newDrawRange(0, 3)], drawRangesAlpha: [], drawRangesLod: [far], drawRangesLodAlpha: [alpha],
        modelTextureData: new Uint16Array([1]), modelTextureDataAlpha: new Uint16Array(0),
        modelTextureDataLod: new Uint16Array([22]), modelTextureDataLodAlpha: new Uint16Array([33]),
        drawRangesLodPlanes: new Uint8Array([1]), drawRangesLodAlphaPlanes: new Uint8Array([2]) };
}

test("far compaction preserves byte offsets, instances, bounds and shared vertices", () => {
    const g = geometryGroup();
    const packed = compactFarGeometry(g.vertices, g.indices, [g.drawRangesLod, g.drawRangesLodAlpha]);
    assert.equal(packed.vertices.byteLength, 3 * VertexBuffer.STRIDE, "unused full-detail vertices are dropped");
    assert.deepEqual([...packed.indices], [0, 1, 0, 2, 1, 0]);
    assert.deepEqual([...packed.vertices], [...new Array(VertexBuffer.STRIDE).fill(3), ...new Array(VertexBuffer.STRIDE).fill(4), ...new Array(VertexBuffer.STRIDE).fill(5)]);
    assert.equal(packed.ranges[0][0][0], 0);
    assert.equal(packed.ranges[1][0][0], 12);
    assert.equal(packed.ranges[0][0][2], 2);
    assert.deepEqual(packed.ranges[0][0].bounds, g.drawRangesLod[0].bounds);
    assert.deepEqual(packed.ranges[0][0].chunk, [8, 16]);
    assert.equal(g.drawRangesLod[0][0], 12, "source ranges stay unchanged");
});

test("far map drops pick meshes and authoritative actors and transfers aliased buffers once", () => {
    const data: any = { ...geometryGroup(), loc: geometryGroup(),
        locsAnimated: [{ mesh: new Uint8Array(1000) }], npcs: [{ id: 5 }],
        doorVertices: new Uint8Array(1000), doorIndices: new Int32Array(30), doorDrawRanges: [newDrawRange(0, 30)],
        doorDrawRangesPlanes: new Uint8Array([0]), doorModelTextureData: new Uint16Array(20),
        npcVertices: new Uint8Array(1000), npcIndices: new Int32Array(30),
        terrainPickTileOffsets: new Uint32Array(10), terrainPickVertices: new Float32Array(30), terrainPickPlanes: new Uint8Array(10),
        minimapBlobs: [], minimapIcons: [], worldMapIcons: [], heightMapTextureData: new Int16Array([3, 4]) };
    compactFarMap(data);
    assert.equal(data.farOnly, true);
    assert.equal(data.vertices.byteLength, 3 * VertexBuffer.STRIDE);
    assert.equal(data.loc.vertices.byteLength, 3 * VertexBuffer.STRIDE);
    assert.equal(data.drawRanges, data.drawRangesLod);
    assert.equal(data.modelTextureData, data.modelTextureDataLod);
    assert.equal(data.npcs.length + data.locsAnimated.length + data.terrainPickVertices.length + data.doorVertices.length, 0);
    const transfers = mapTransferables(data);
    assert.equal(new Set(transfers).size, transfers.length);
    const clone = structuredClone(data, { transfer: transfers });
    assert.equal(clone.vertices.byteLength, 3 * VertexBuffer.STRIDE);
    assert.deepEqual([...clone.heightMapTextureData], [3, 4]);
});

function approachFixture() {
    let now = 0, player = { x: 3200, y: 3200, plane: 0 }, listener: PathSearchListener | undefined;
    let cancelled = 0, stopped = 0, resolves = 0;
    const walks: [number, number][] = [], statuses: string[] = [];
    const approach = new DistantApproach({
        enabled: () => true,
        backend: () => ({ ready: Promise.resolve(), map: () => undefined, dispose() {}, search: (_request, next) => { listener = next; return () => cancelled++; } }),
        position: () => player, walk: (x, y) => walks.push([x, y]), stop: () => stopped++, resolve: () => resolves++,
        status: text => statuses.push(text), now: () => now,
    });
    return { approach, walks, statuses, setPlayer: (x: number, y = 3200, plane = 0) => player = { x, y, plane },
        advance: (ms: number) => now += ms, get cancelled() { return cancelled; }, get stopped() { return stopped; }, get resolves() { return resolves; },
        finish(reached = true, transport = -1) { listener!.done({ start: 0, target: 0, reached, path: Array.from({ length: 101 }, (_, i) => ({ packed: packWorldPoint(3200 + i, 3200, 0), transport })), cost: 100, nodesChecked: 100, transportsChecked: 0, elapsedMillis: 1, terminationReason: "TARGET_REACHED" }); },
    };
}

test("approach advances only on authoritative movement, sends bounded segments, and cancels stalled or teleported routes", async () => {
    const f = approachFixture();
    await f.approach.begin({ spawn }); f.finish(); f.approach.tick(15);
    assert.deepEqual(f.walks, [[3224, 3200]]);
    f.advance(500); f.approach.tick(15);
    assert.equal(f.walks.length, 1, "no packet spam while the waypoint is pending");
    for (let x = 3204; x <= 3224; x += 4) { f.setPlayer(x); f.advance(500); f.approach.tick(15); }
    assert.deepEqual(f.walks[1], [3248, 3200]);
    f.advance(13000); f.approach.tick(15);
    assert.equal(f.approach.intent, undefined);
    assert.equal(f.stopped, 1);
    await f.approach.begin({ spawn }); f.finish(); f.setPlayer(3300); f.approach.tick(15);
    assert.equal(f.approach.intent, undefined, "a teleport cancels deferred interaction");
});

test("cancelled searches cannot revive intents, and unreachable or transport routes never walk", async () => {
    const f = approachFixture();
    await f.approach.begin({ spawn }); f.approach.cancel(); f.finish(); f.approach.tick(15);
    assert.equal(f.walks.length, 0); assert.equal(f.cancelled, 1);
    await f.approach.begin({ spawn }); f.finish(false); f.approach.tick(15); assert.equal(f.walks.length, 0);
    await f.approach.begin({ spawn }); f.finish(true, 2); f.approach.tick(15); assert.equal(f.walks.length, 0);
});

test("approach resolves only near the real update square and rate limits resolution requests", async () => {
    const f = approachFixture(); f.setPlayer(3288);
    await f.approach.begin({ spawn, action: "Talk-to", actionIndex: 0 });
    f.approach.tick(15); assert.equal(f.resolves, 1);
    f.advance(500); f.approach.tick(15); assert.equal(f.resolves, 1);
    f.advance(1100); f.approach.tick(15); assert.equal(f.resolves, 2);
    f.setPlayer(3288, 3200, 1); f.approach.tick(15);
    assert.equal(f.approach.intent, undefined);
});

test("a walk-only approach reaches the spawn without resolving a real NPC", async () => {
    const f = approachFixture();
    await f.approach.begin({ spawn });
    f.finish();
    f.approach.tick(15);
    for (let x = 3204; x <= 3300; x += 4) {
        f.setPlayer(x);
        f.advance(200);
        f.approach.tick(15);
    }
    assert.deepEqual(f.walks.at(-1), [3300, 3200]);
    assert.equal(f.approach.intent, undefined);
    assert.equal(f.resolves, 0);
    assert.equal(f.statuses.at(-1), "Arrived at the known spawn location.");
});

test("sidebar lifecycle keeps proxies out of ECS, suppresses live actors, and clears late replies after disable", async (t) => {
    const { DistantWorldPlugin } = await import("../game/plugins/distantworld/DistantWorldPlugin");
    const { ClientPluginManager } = await import("../game/plugins/ClientPluginManager");
    const { PluginInjector, CLIENT_TOKEN } = await import("../runelite/client/plugins/PluginInjector");
    const { ConfigManager } = await import("../runelite/client/config/ConfigManager");
    const { ClientToolbar } = await import("../runelite/client/ui/ClientToolbar");
    const { ClientState } = await import("../game/ClientState");
    const { PluginMessage, GameStateChanged } = await import("../runelite/api/events");
    const { GameState } = await import("../runelite/api/GameState");
    const savedWindow = globalThis.window;
    const savedKeyboardEvent = globalThis.KeyboardEvent;
    (globalThis as any).KeyboardEvent = class extends Event { key = ""; };
    (globalThis as any).window = new EventTarget();
    const wasReady = ClientState.scenePositionReady, wasInstance = ClientState.inInstance;
    ClientState.scenePositionReady = true; ClientState.inInstance = false;
    const canvas = new EventTarget(), manager = new ConfigManager(), toolbar = new ClientToolbar();
    let linked = false, deck = -1, playerX = 3200, overWidget = false, stoppedWalking = 0;
    let gpuDistance: number | undefined, hd = false, hdps = false;
    const clientPlugins = new ClientPluginManager();
    clientPlugins.add({
        gpuSettings: () => gpuDistance === undefined ? undefined : { drawDistance: gpuDistance } as any,
        hdEnabled: () => hd || hdps,
        hdSettings: () => hd ? { detailDistance: 48 } as any : undefined,
    });
    clientPlugins.add({
        scenerySettingsPolicy: () => hdps ? { owner: "HDPS", mode: "shared", renderer: true } : undefined,
        scenerySettings: () => hdps ? { drawDistance: 64, detailDistance: 48, fallback: true } : undefined,
    });
    const routed: [number, number, boolean, boolean][] = [];
    const clickCrosses: unknown[][] = [];
    const spawnClickCross = (...args: unknown[]) => { clickCrosses.push(args); };
    const playerEcs = { getIndexForServerId: () => 0, getWorldViewId: () => deck, getX: () => playerX * 128, getY: () => 3200 * 128, getLevel: () => 0 };
    const npcEcs = { getEcsIdForServer: (index: number) => linked && index === 42 ? 0 : undefined, isActive: () => linked, isLinked: () => linked,
        getServerLinkedEcsIds: () => linked ? [0] : [], getWorldViewId: () => -1, getNpcTypeId: () => 1,
        getWorldX: () => 3300 * 128, getWorldY: () => 3200 * 128, getLevel: () => 0 };
    const type = new NpcType(1, { name: 'distant-world test', game: 'oldschool', revision: 242,
        environment: 'local', timestamp: '', size: 0 });
    type.name = 'Guard'; type.combatLevel = 22; type.idleSeqId = 1588; type.walkSeqId = 1589; type.actions[0] = 'Talk-to';
    const client: any = { playerEcs, npcEcs, controlledPlayerServerId: 1, isLoggedIn: () => true,
        clientPlugins,
        npcTypeLoader: { load: () => type }, renderer: { canvas, spawnClickCross, toGLClickXY: () => ({sx:100,sy:95}), stats: { geometryGpuBytes: 0 },
            resolveEffectiveRenderDistanceTiles: () => gpuDistance ?? 120,
            mapManager: { hasPendingMapLoads: () => false, hasPendingVisibleMapLoads: () => false, visibleMaps: [{ mapX: 51, mapY: 50 }] } },
        inputManager: { getInteractionMouseX: () => 100, getInteractionMouseY: () => 95 },
        sceneGeometry: { tileHeight: () => 0, npcHeight: () => 128, worldToScreen: (_x: number, h: number) => [100, 100 + h * 10] },
        runMode: true, stopPlayerWalking() { stoppedWalking++; }, isPointOverWidget: () => overWidget,
        routePlayerTo: (x: number, y: number, running: boolean, immediate: boolean) => routed.push([x, y, running, immediate]) };
    const injector = new PluginInjector(manager).provide(CLIENT_TOKEN, client).provide(ConfigManager, manager).provide(ClientToolbar, toolbar);
    const plugin = injector.runWith(() => new DistantWorldPlugin());
    clientPlugins.add(plugin);
    try {
        assert.equal(plugin.isEnabled(), false);
        await plugin.start();
        assert.equal(plugin.config.deferredActions(), false);
        plugin.setConfig('npcLimit', 500);
        assert.equal(plugin.getState().previewLimit, 500, 'the configured count applies immediately rather than growing from a hidden 96-NPC cap');
        assert.equal(toolbar.getNavigations().length, 1);
        plugin.onClientTick();
        const request = (plugin as any).catalogRequest;
        plugin.onPluginMessage(new PluginMessage('distant-world', catalog({ request })));
        (plugin as any).buildActors(plugin.player(), performance.now());
        assert.equal(plugin.cosmeticNpcs().length, 1);
        assert.equal(plugin.cosmeticNpcs()[0].seqId, type.idleSeqId, 'stock previews use the stock idle sequence');
        assert.equal(npcEcs.getServerLinkedEcsIds().length, 0, 'previews never create an entity');
        const standaloneDistance = plugin.scenerySettings()!.drawDistance;
        assert.equal(standaloneDistance, 154);
        assert.equal(plugin.scenerySettings()!.fogHeight, 16);
        plugin.setConfig('fogHeight', 0);
        assert.equal(plugin.scenerySettings()!.fogHeight, 0, 'unlimited fog is saved explicitly');
        plugin.setConfig('fogHeight', 16);
        gpuDistance = 60;
        assert.equal(plugin.scenerySettings(), undefined);
        (plugin as any).buildActors(plugin.player(), performance.now());
        assert.equal(plugin.cosmeticNpcs().length, 0, 'NPC selection follows GPU render distance rather than the saved distant scenery distance');
        gpuDistance = 140;
        (plugin as any).buildActors(plugin.player(), performance.now());
        assert.equal(plugin.cosmeticNpcs().length, 1);
        client.renderer.stats.geometryGpuBytes = 1024 * 1048576;
        const stats = client.renderer.stats;
        stats.frameBudgetMs = 0;
        for (const now of [1000, 2000, 3000]) {
            stats.frameCount = now / 16;
            stats.lastFrameTime = now;
            (plugin as any).updatePerformance(now);
        }
        assert.equal((plugin as any).terrainDistance(), gpuDistance);
        assert.equal((plugin as any).scaledDistance("distance"), standaloneDistance,
            'graphics-plugin scenery budgets are not adjusted by Distant World');
        gpuDistance = undefined; hd = true;
        assert.equal(plugin.scenerySettings()?.drawDistance, standaloneDistance);
        assert.equal(plugin.scenerySettings()?.detailDistance, 48);
        (plugin as any).buildActors(plugin.player(), performance.now());
        assert.equal(plugin.cosmeticNpcs().length, 1, '117 HD retains distant NPC previews inside its horizon');
        (plugin as any).publish();
        assert.equal(plugin.getState().sceneryOwner, undefined);
        assert.equal(plugin.getState().distance, standaloneDistance);
        hd = false; client.renderer.stats.geometryGpuBytes = 0;
        assert.equal(plugin.scenerySettings()!.drawDistance, standaloneDistance);
        hdps = true;
        type.visualIdleSequenceId = visualSequenceId(9128);
        type.visualWalkSequenceId = visualSequenceId(9129);
        (plugin as any).buildActors(plugin.player(), performance.now());
        assert.equal(plugin.cosmeticNpcs()[0].seqId, type.visualIdleSequenceId,
            'a preview animates its native body with the authored idle sequence');
        const moving = t.mock.method((plugin as any).motion, "advance", () => ({ moving: true }));
        try {
            (plugin as any).buildActors(plugin.player(), performance.now());
            assert.equal(plugin.cosmeticNpcs()[0].seqId, type.visualWalkSequenceId);
            type.visualIdleSequenceId = undefined; type.visualWalkSequenceId = undefined;
            (plugin as any).buildActors(plugin.player(), performance.now());
            assert.equal(plugin.cosmeticNpcs()[0].seqId, type.walkSeqId);
        } finally { moving.mock.restore(); }
        (plugin as any).buildActors(plugin.player(), performance.now());
        assert.equal(plugin.cosmeticNpcs()[0].seqId, type.idleSeqId);
        assert.equal(clientPlugins.scenerySettings()?.drawDistance, standaloneDistance,
            "Distant World takes precedence over the HDPS fallback distance");
        assert.equal(clientPlugins.scenerySettings()?.fogHeight, 16, "Distant World retains its fog height with HDPS on");
        (plugin as any).publish();
        assert.equal(plugin.getState().sceneryOwner, undefined);
        hdps = false;
        const baseMenu = [{ option: 'Walk here', opcode: MenuOpcode.WalkHere }, { option: 'Cancel', opcode: MenuOpcode.Cancel }];
        const menuContext = { surface: 'world', menu: true } as const;
        assert.deepEqual(plugin.transformMenuEntries(baseMenu, menuContext).map(row => row.option),
            ['Walk here', 'Walk to', 'Cancel'], 'default context menus offer walking only');
        plugin.setConfig('deferredActions', true);
        (plugin as any).buildActors(plugin.player(), performance.now());
        const menu = plugin.transformMenuEntries(baseMenu, { surface: 'world', menu: true });
        const preview = menu[1];
        assert.deepEqual(menu.map(row => row.option), ['Walk here', 'Talk-to', 'Examine', 'Cancel']);
        assert.match(preview.target!, /^<col=ffff00>Guard<col=[a-f0-9]+>  \(level-22\)<\/col> \(distant preview\)$/);
        client.menuActiveSimpleEntries = menu;
        assert.equal(minMenuSnapshot(client).option, 'Walk here');
        assert.equal(chooseDefaultMenuEntry(menu, { hasSelectedItem: true, hasSelectedSpell: true }), baseMenu[0]);
        assert.equal(preview.npcServerId, undefined);
        assert.equal(preview.cosmeticNpcKey, spawn.key, 'native NPC menus retain a separate identity for cosmetic highlighting');
        assert.equal(preview.opcode, MenuOpcode.Custom, 'NPC appearance must not dispatch an NPC packet for a preview');
        assert.equal(preview.identifier, undefined);
        assert.equal(preview.actionIndex, undefined, 'preview slots cannot be chosen as native shift-click actions');
        const banker = { option: 'Talk-to', target: 'Banker', opcode: MenuOpcode.NpcFirstOption, npcServerId: 77 };
        const door = { option: 'Open', target: 'Door', opcode: MenuOpcode.GameObjectFirstOption };
        const doorExamine = { option: 'Examine', target: 'Door', opcode: MenuOpcode.ExamineObject };
        const withRealTargets = plugin.transformMenuEntries([banker, door, baseMenu[0], doorExamine, baseMenu[1]], menuContext);
        assert.deepEqual(withRealTargets.slice(0, 4), [banker, door, baseMenu[0], doorExamine]);
        assert.equal(chooseDefaultMenuEntry(withRealTargets), banker);
        const cancelOnly = [baseMenu[1]];
        assert.equal(plugin.transformMenuEntries(cancelOnly, menuContext), cancelOnly);
        type.actions = ['Talk-to', 'Attack', 'Trade'];
        const previousAttackOption = ClientState.npcAttackOption;
        const previousCombatLevel = ClientState.localPlayerCombatLevel;
        try {
            ClientState.npcAttackOption = 2;
            assert.deepEqual(plugin.transformMenuEntries(baseMenu, { surface: 'world', menu: true }).map(row => row.option),
                ['Walk here', 'Attack', 'Talk-to', 'Trade', 'Examine', 'Cancel']);
            ClientState.npcAttackOption = 1;
            assert.deepEqual(plugin.transformMenuEntries(baseMenu, { surface: 'world', menu: true }).map(row => row.option),
                ['Walk here', 'Talk-to', 'Trade', 'Attack', 'Examine', 'Cancel']);
            ClientState.npcAttackOption = 3;
            assert.equal(plugin.transformMenuEntries(baseMenu, { surface: 'world', menu: true }).some(row => row.option === 'Attack'), false);
            ClientState.npcAttackOption = 0; ClientState.localPlayerCombatLevel = 3;
            assert.equal(plugin.transformMenuEntries(baseMenu, { surface: 'world', menu: true })[1].option, 'Talk-to');
            ClientState.localPlayerCombatLevel = 99;
            assert.equal(plugin.transformMenuEntries(baseMenu, { surface: 'world', menu: true })[1].option, 'Attack');
            client.minimenuBlockModes = [];
            client.minimenuBlockModes[2] = 0;
            assert.deepEqual(plugin.transformMenuEntries(baseMenu, { surface: 'world', menu: true }).map(row => row.option), ['Walk here', 'Examine', 'Cancel']);
            client.minimenuBlockModes[9] = 0;
            assert.deepEqual(plugin.transformMenuEntries(baseMenu, { surface: 'world', menu: true }), baseMenu);
        } finally {
            ClientState.npcAttackOption = previousAttackOption; ClientState.localPlayerCombatLevel = previousCombatLevel;
            type.actions = ['Talk-to']; client.minimenuBlockModes = [];
        }

        const selected: any[] = [];
        const begin = plugin.approach.begin;
        plugin.approach.begin = async intent => { selected.push(intent); };
        setMenuTransform((entries, context) => plugin.transformMenuEntries(entries, context));
        try {
            const state = new MenuState();
            const rows = worldEntriesToSimple([{ option: 'Walk here', targetId: -1, targetType: MenuTargetType.NONE, targetName: '', targetLevel: -1 }], { menuState: state });
            client.menuActiveSimpleEntries = rows;
            const talk = rows.find(row => row.option === 'Talk-to')!;
            assert.equal(minMenuSnapshot(client).option, 'Walk here', 'native mouseover scripts see the regular default action');
            assert.equal(chooseDefaultMenuEntry(rows), rows[0]);
            assert.equal(talk.cosmeticNpcKey, spawn.key, 'menu registration retains the preview identity');
            assert.equal(clickCrosses.length, 0, 'hovering does not animate a click cross');
            const actor = plugin.cosmeticNpcs()[0];
            const clickedTile = {tileX:Math.floor(actor.x),tileY:Math.floor(actor.y),plane:actor.plane};
            state.invoke(talk.menuStateIndex!, 102, 96, {source:'primary'});
            assert.deepEqual(selected, [], 'a primary click cannot start an automated approach');
            assert.deepEqual(clickCrosses, []);
            state.invoke(talk.menuStateIndex!, 103, 97, {source:'menu'});
            assert.deepEqual(clickCrosses, [[clickedTile,{sx:103,sy:97},'red']],
                'selecting a preview option immediately uses the native targeted cross');
            // WebGPU exposes the same native feedback through its interaction host.
            (client.renderer as any).interactionHost = {spawnClickCross};
            state.invoke(rows.find(row => row.option === 'Examine')!.menuStateIndex!, 125, 115, {source:'menu'});
            assert.deepEqual(clickCrosses[1], [clickedTile,{sx:125,sy:115},'red'],
                'context-menu actions also animate through the WebGPU interaction host');
            assert.deepEqual(selected, [{ spawn: plugin.world.spawns[0], action: 'Talk-to', actionIndex: 0 }, { spawn: plugin.world.spawns[0], examine: true }],
                'native-looking rows must invoke deferred intents through the real menu-state path');
            plugin.setConfig('deferredActions', false);
            state.invoke(talk.menuStateIndex!, 110, 105, {source:'menu'});
            assert.equal(clickCrosses.length, 2, 'stale preview rows cannot act after disabling the switch');
            delete (client.renderer as any).interactionHost;
            assert.equal(selected.length, 2);
            const walkingState = new MenuState();
            const walkingRows = worldEntriesToSimple([{ option: 'Walk here', targetId: -1, targetType: MenuTargetType.NONE,
                targetName: '', targetLevel: -1 }], { menuState: walkingState });
            const walk = walkingRows.find(row => row.option === 'Walk to')!;
            assert.equal(chooseDefaultMenuEntry(walkingRows), walkingRows[0]);
            walkingState.invoke(walk.menuStateIndex!, 111, 106, {source:'primary'});
            assert.equal(selected.length, 2);
            walkingState.invoke(walk.menuStateIndex!, 111, 106, {source:'menu'});
            assert.deepEqual(clickCrosses[2], [clickedTile,{sx:111,sy:106},'yellow']);
            assert.deepEqual(selected[2], { spawn: plugin.world.spawns[0] });
            plugin.setConfig('deferredActions', true);
        } finally { setMenuTransform(undefined); plugin.approach.begin = begin; delete (client.renderer as any).interactionHost; }
        (plugin as any).backend = { ready: Promise.resolve(), dispose() {}, search: (_request: unknown, listener: PathSearchListener) => {
            listener.done({ start: 0, target: 0, reached: true, path: Array.from({ length: 101 }, (_, i) => ({ packed: packWorldPoint(3200 + i, 3200, 0), transport: -1 })),
                cost: 100, nodesChecked: 100, transportsChecked: 0, elapsedMillis: 1, terminationReason: 'TARGET_REACHED' });
            return () => {};
        } };
        const interaction = { spawn, action: 'Talk-to', actionIndex: 0 };
        await plugin.approach.begin(interaction);
        plugin.approach.tick(15);
        assert.deepEqual(routed[0], [3224, 3200, true, true], 'clicking a distant preview honors the enabled run toggle');
        const stopsBeforeToggle = stoppedWalking;
        const notifyPlugins = (action: any) => plugin.onMenuOptionClicked(action);
        menuClickListeners.add(notifyPlugins);
        const toggleRun = (group: number, child: number, running: boolean, opcode = MenuOpcode.CC_OP) => {
            overWidget = true;
            canvas.dispatchEvent(new Event('pointerdown'));
            assert.equal(plugin.approach.intent, interaction, 'pressing a native run widget must preserve the approach');
            dispatchMenuAction({param0:-1,param1:(group<<16)|child,opcode,identifier:1,itemId:-1,
                option:'Toggle Run',target:'',screenX:100,screenY:95}, () => { client.runMode = running; });
            assert.equal(plugin.approach.intent, interaction, 'the native run menu operation must preserve the deferred interaction');
            assert.equal(stoppedWalking, stopsBeforeToggle, 'toggling run must not send an interaction-stop request');
        };
        try {
            toggleRun(ORBS, OrbComponent.RUNBUTTON.orbs, false);
            playerX = 3212; plugin.approach.tick(15);
            playerX = 3224; plugin.approach.tick(15);
            assert.deepEqual(routed[1], [3248, 3200, false, true], 'later route segments pick up run being disabled');
            toggleRun(ORBS_NOMAP, OrbComponent.RUNBUTTON.nomap, true, MenuOpcode.CC_OP_LowPriority);
            playerX = 3236; plugin.approach.tick(15);
            playerX = 3248; plugin.approach.tick(15);
            assert.deepEqual(routed[2], [3272, 3200, true, true], 'later route segments pick up run being enabled again');
            overWidget = false;
            canvas.dispatchEvent(new Event('pointerdown'));
            assert.equal(plugin.approach.intent, undefined, 'an actual manual world click still cancels the deferred route');
            assert.equal(stoppedWalking, stopsBeforeToggle + 1);
            await plugin.approach.begin(interaction);
            overWidget = true;
            canvas.dispatchEvent(new Event('pointerdown'));
            assert.equal(plugin.approach.intent, interaction, 'a widget press waits for its operation before cancelling');
            const stopsBeforeOtherAction = stoppedWalking;
            dispatchMenuAction({param0:-1,param1:(ORBS<<16)|OrbComponent.RUNBUTTON.orbs,opcode:MenuOpcode.CC_OP,
                identifier:1,itemId:-1,option:'Open',target:'Bank',screenX:100,screenY:95}, () => {});
            assert.equal(plugin.approach.intent, undefined, 'unrelated widget operations still cancel the deferred interaction');
            assert.equal(stoppedWalking, stopsBeforeOtherAction + 1);
        } finally { menuClickListeners.delete(notifyPlugins); overWidget = false; }
        playerX = 3200;
        await plugin.approach.begin(interaction);
        plugin.approach.tick(15);
        const walksBeforeDisable = routed.length, stopsBeforeDisable = stoppedWalking;
        plugin.setConfig('deferredActions', false);
        assert.equal(stoppedWalking, stopsBeforeDisable + 1, 'disabling the option stops the active walk');
        await plugin.approach.begin(interaction);
        plugin.approach.tick(15);
        assert.equal(plugin.approach.intent, undefined);
        assert.equal(routed.length, walksBeforeDisable, 'disabled approaches send no more walks');
        plugin.setConfig('deferredActions', true);
        linked = true;
        (plugin as any).buildActors(plugin.player(), performance.now());
        assert.equal(plugin.cosmeticNpcs().length, 0, 'a real walking NPC suppresses a preview immediately');
        plugin.world.accept(catalog({ request, spawns: [{ ...spawn, radius: 10 }, { ...spawn, key: 'neighbor', x: spawn.x + 2, radius: 10 }] }), request);
        (plugin as any).buildActors(plugin.player(), performance.now());
        assert.equal(plugin.cosmeticNpcs().length, 1, 'one real NPC must not hide all neighboring spawns of the same type');
        plugin.world.accept(catalog({ request }), request);
        plugin.onGameStateChanged(new GameStateChanged(GameState.LOADING));
        assert.equal(plugin.world.spawns.length, 1, 'scene rebases do not reset walking intents');
        // A server reply may arrive after the chosen option changes or after a newer request.
        const dispatched: any[] = [];
        const capture = (action: any) => { dispatched.push(action); return true; };
        menuClickListeners.add(capture);
        try {
            playerX = 3290;
            const intent = { spawn, action: "Talk-to", actionIndex: 0 };
            plugin.approach.intent = intent; (plugin as any).pendingResolve = { request: 91, intent };
            const resolved = (request = 91, typeId = 1) => new PluginMessage('distant-world', { type: 'resolved', request, key: spawn.key, index: 42, typeId });
            plugin.setConfig('deferredActions', false);
            plugin.onPluginMessage(resolved());
            assert.equal(dispatched.length, 0, 'disabling the option blocks a pending final interaction');
            plugin.setConfig('deferredActions', true);
            plugin.approach.intent = { ...intent };
            plugin.onPluginMessage(resolved());
            assert.equal(dispatched.length, 0, 'an old reply cannot act on a replacement intent for the same spawn');
            plugin.approach.intent = intent; (plugin as any).pendingResolve = { request: 91, intent };
            plugin.onPluginMessage(resolved(90));
            assert.equal(plugin.approach.intent, intent);
            plugin.onPluginMessage(resolved(91, 2));
            assert.equal(dispatched.length, 0, 'a changed NPC type is not the intended real actor');
            type.actions[0] = "Trade"; plugin.onPluginMessage(resolved());
            assert.equal(dispatched.length, 0, 'a changed action is cancelled');
            assert.equal(plugin.approach.intent, undefined);
            type.actions[0] = "Talk-to"; plugin.approach.intent = intent;
            plugin.onPluginMessage(resolved());
            assert.equal(dispatched.length, 1);
            assert.equal(dispatched[0].opcode, 9); assert.equal(dispatched[0].identifier, 42);
            assert.equal(plugin.approach.intent, undefined, 'the deferred action dispatches only once');
            const examineIntent = { spawn, examine: true };
            plugin.approach.intent = examineIntent; (plugin as any).pendingResolve = { request: 91, intent: examineIntent };
            plugin.onPluginMessage(resolved());
            assert.equal(dispatched.length, 2);
            assert.equal(dispatched[1].opcode, MenuOpcode.ExamineNpc); assert.equal(dispatched[1].identifier, 42);
            assert.equal(plugin.approach.intent, undefined, 'Examine resolves a real NPC before dispatching its native opcode');
        } finally { menuClickListeners.delete(capture); playerX = 3200; }
        plugin.onPluginMessage(new PluginMessage('distant-world', { type: 'unavailable' }));
        assert.match(plugin.getState().status, /has not loaded/);
        assert.equal(plugin.cosmeticNpcs().length, 0);
        plugin.setConfig("distance", 384);
        plugin.setConfig('performanceMode', 'custom');
        plugin.setConfig('scaleTerrain', false);
        plugin.setConfig('npcDistance', 100);
        plugin.setConfig('npcDistanceFloor', 90);
        plugin.setConfig('scaleNpcCount', false);
        client.renderer.stats.frameTimeFps = 20;
        for (let i = 1; i <= 10; i++) {
            client.renderer.stats.frameCount = i * 4;
            client.renderer.stats.lastFrameTime = i * 200;
            (plugin as any).updatePerformance(i * 200);
        }
        (plugin as any).publish();
        assert.equal(plugin.scenerySettings()!.drawDistance, 384);
        assert.equal(plugin.getState().npcDistance, 90);
        assert.equal(plugin.getState().previewLimit, 500);
        plugin.setConfig('performanceMode', 'off');
        assert.equal(plugin.getState().npcDistance, 100, 'off immediately restores requested values');
        plugin.setConfig("npcs", false);
        plugin.setConfig("performanceMode", "automatic");
        const start = Math.ceil(performance.now());
        stats.frameCount = 100; stats.lastFrameTime = start; stats.geometryGpuBytes = 0;
        (plugin as any).updatePerformance(start);
        stats.frameCount += 12; stats.lastFrameTime += 600;
        (plugin as any).updatePerformance(start + 600);
        assert.equal(plugin.scenerySettings()!.drawDistance, 368);
        assert.ok(plugin.scenerySettings()!.retainReducedSceneryUntil! > start + 600);
        const budgetBytes = plugin.getNumber("memoryBudget") * 1048576;
        stats.geometryGpuBytes = budgetBytes;
        (plugin as any).updatePerformance(start + 650);
        assert.equal(plugin.scenerySettings()!.retainReducedSceneryUntil, undefined, "release parked geometry when the budget is reached");
        assert.equal(plugin.scenerySettings()!.trimOffscreenScenery, true, "budget pressure frees offscreen preloads");
        stats.geometryGpuBytes = 0;
        (plugin as any).updatePerformance(start + 700);
        assert.equal(plugin.scenerySettings()!.trimOffscreenScenery, true, "do not reload the warm ring after freeing it");
        (plugin as any).updatePerformance(start + 5600);
        assert.equal(plugin.scenerySettings()!.trimOffscreenScenery, true, "a brief period below budget does not re-enable preloading");
        stats.geometryGpuBytes = budgetBytes * .75;
        (plugin as any).updatePerformance(start + 5650);
        stats.geometryGpuBytes = 0;
        (plugin as any).updatePerformance(start + 5700);
        (plugin as any).updatePerformance(start + 10699);
        assert.equal(plugin.scenerySettings()!.trimOffscreenScenery, true, "returning to the recovery threshold restarts the wait");
        assert.equal((plugin as any).updatePerformance(start + 10700), true, "publish the recovered streaming policy even without a new FPS sample");
        assert.equal(plugin.scenerySettings()!.trimOffscreenScenery, false, "sustained memory headroom permits scenery warming again");

        stats.geometryGpuBytes = budgetBytes;
        (plugin as any).updatePerformance(start + 10800);
        assert.equal(plugin.scenerySettings()!.trimOffscreenScenery, true, "later memory pressure can trim again");
        stats.geometryGpuBytes = 0;
        (plugin as any).updatePerformance(start + 10900);
        client.renderer.shouldPauseAdaptiveQuality = () => true;
        (plugin as any).updatePerformance(start + 11000);
        client.renderer.shouldPauseAdaptiveQuality = () => false;
        (plugin as any).updatePerformance(start + 16000);
        assert.equal(plugin.scenerySettings()!.trimOffscreenScenery, true, "adaptive quality pauses interrupt the recovery window");
        plugin.setConfig("memoryBudget", plugin.getNumber("memoryBudget") + 128);
        assert.equal(!!plugin.scenerySettings()!.trimOffscreenScenery, false, "a revised budget permits warming again");

        // A reduced quality from the previous session must not survive reconnect.
        plugin.onGameStateChanged(new GameStateChanged(GameState.LOGIN_SCREEN));
        assert.equal(plugin.scenerySettings()!.drawDistance, 384);
        // The visible grid can recover independently of background preloading.
        client.renderer.mapManager.hasPendingMapLoads = () => true;
        client.renderer.mapManager.hasPendingVisibleMapLoads = () => false;
        stats.geometryGpuBytes = 0;
        let now = start + 17000;
        stats.frameCount += 20; stats.lastFrameTime = now;
        (plugin as any).updatePerformance(now);
        now += 600; stats.frameCount += 12; stats.lastFrameTime = now;
        (plugin as any).updatePerformance(now);
        assert.equal(plugin.scenerySettings()!.drawDistance, 368);
        now += 2000; stats.frameCount += 120; stats.lastFrameTime = now;
        (plugin as any).updatePerformance(now);
        assert.equal(plugin.scenerySettings()!.drawDistance, 376);

        ClientState.inInstance = true;
        assert.equal(plugin.scenerySettings(), undefined);
        assert.equal(plugin.cosmeticNpcs().length, 0);
        ClientState.inInstance = false; deck = 2;
        assert.equal(plugin.scenerySettings(), undefined);
        deck = -1;
        await plugin.stop();
        assert.equal(toolbar.getNavigations().length, 0);
        plugin.onPluginMessage(new PluginMessage('distant-world', catalog({ request })));
        assert.equal(plugin.world.spawns.length, 0);
        assert.equal(plugin.scenerySettings(), undefined);
    } finally {
        await plugin.stop(); ClientState.scenePositionReady = wasReady; ClientState.inInstance = wasInstance;
        (globalThis as any).window = savedWindow;
        if (savedKeyboardEvent === undefined) delete (globalThis as any).KeyboardEvent;
        else (globalThis as any).KeyboardEvent = savedKeyboardEvent;
    }
});

test("paged spawn catalogs publish atomically, out of order, and discard obsolete partial requests", () => {
    const state = new DistantWorldState();
    state.accept(catalog({ revision: 1 }), 7);
    const page = (part: number, request = 8, revision = 2) =>
        catalog({ request, revision, part, parts: 2, spawns: [{ ...spawn, key: `page:${part}`, x: 3300 + part }] });
    assert.equal(state.accept(page(1), 8), false);
    assert.equal(state.spawns[0].key, spawn.key, 'a partial catalog does not replace the visible one');
    assert.equal(state.revision, 1, 'only a completed catalog can be acknowledged');
    assert.equal(state.accept(page(0, 8, 3), 8), false, 'pages from a different revision cannot be mixed');
    assert.equal(state.accept(page(1), 8), false, 'duplicate pages are ignored');
    assert.equal(state.accept(page(0), 8), true);
    assert.equal(state.revision, 2);
    assert.deepEqual(state.spawns.map(s => s.key), ['page:0', 'page:1']);
    assert.equal(state.accept(page(0, 9), 9), false);
    assert.equal(state.accept(page(1, 9), 10), false, 'old request cannot finish after the next request');
    assert.equal(state.accept(page(1, 10), 10), false);
    state.clear();
    assert.equal(state.accept(page(0, 10), 10), false, 'clear also drops pending assemblies');
    assert.equal(state.spawns.length, 0);
});

test("camera-visible previews take priority over closer off-screen spawns", () => {
    const state = new DistantWorldState();
    const offscreen = { ...spawn, key: 'offscreen', x: 3220 };
    assert.equal(state.accept(catalog({ spawns: [offscreen, spawn] }), 7), true);
    assert.deepEqual(state.visible({ x: 3200, y: 3200, plane: 0 }, 384, 1, () => false,
        s => s.key === spawn.key ? 0 : 1).map(s => s.key), [spawn.key]);
});

test("incoming pages survive while waiting for the first catalog or replacing an expired one", async () => {
    const { DistantWorldPlugin } = await import('../game/plugins/distantworld/DistantWorldPlugin');
    for (const hasOldCatalog of [false, true]) {
        const plugin: any = Object.create(DistantWorldPlugin.prototype), world = new DistantWorldState();
        if (hasOldCatalog) assert.equal(world.accept(catalog({ revision: 1 }), 7), true);
        const page = (part: number) => catalog({ request: 8, revision: 2, part, parts: 2, spawns: [{ ...spawn, key: String(part) }] });
        Object.assign(plugin, { world, isStarted: () => true, bindCanvas() {}, player: () => ({ x: 3200, y: 3200, plane: 0 }),
            context: '0:50:50', nextTick: 0, nextCatalog: Infinity, nextBudget: Infinity, catalogAt: -10000,
            updatePerformance: () => false, buildActors() {}, approach: { tick() {} } });
        assert.equal(world.accept(page(0), 8), false);
        plugin.onClientTick();
        assert.equal(world.spawns.length, 0);
        assert.equal(world.revision, undefined);
        assert.equal(world.accept(page(1), 8), true);
        assert.equal(world.spawns.length, 2);
    }
});

test("links-only refreshes update the live handoff and retain complete spawn rows", () => {
    const state = new DistantWorldState();
    const response = { type: 'links', request: 8, revision: 1, viewDistance: 20, links: [{ key: spawn.key, index: 42 }] };
    assert.equal(state.accept(response, 8), false, 'links need a complete catalog');
    assert.equal(state.accept(catalog({ revision: 1, truncated: true }), 7), true);
    const spawns = state.spawns;
    assert.equal(state.accept({ ...response, revision: 2 }, 8), false);
    assert.equal(state.accept({ ...response, links: [{ key: 'obsolete', index: 42 }] }, 8), false);
    assert.equal(state.accept(response, 9), false, 'links from a superseded request are ignored');
    assert.equal(state.accept(response, 8), true);
    assert.equal(state.spawns, spawns);
    assert.equal(state.truncated, true);
    assert.equal(state.links.get(spawn.key), 42);
    assert.equal(state.viewDistance, 20);
    assert.equal(state.accept({ ...response, request: 9, links: [] }, 9), true);
    assert.equal(state.links.size, 0, 'unlinked NPCs are removed at the next refresh');
    state.clear();
    assert.equal(state.revision, undefined);
    assert.equal(state.accept(response, 8), false);
});

test("cosmetic wandering stays in its radius, respects walls and interpolates without simulating skipped time", () => {
    const motion = new DistantNpcMotion(), replay = new DistantNpcMotion();
    const walker = { ...spawn, radius: 5 };
    const actor = cosmeticActor(walker, 1, 0, 0), copy = { ...actor };
    const flags = (_plane: number, x: number) => x === 3301 ? 0x100 : 0;
    const positions = new Set<string>();
    let interpolated = false;
    for (let now = 0; now < 120000; now += 100) {
        motion.advance(walker, 1, true, now, flags); replay.advance(walker, 1, true, now, flags);
        motion.apply(actor, now + 50); replay.apply(copy, now + 50);
        assert.deepEqual(actor, copy, 'each spawn has deterministic, independent motion');
        assert.ok(Math.abs(actor.x - 3300.5) <= 5 && Math.abs(actor.y - 3200.5) <= 5);
        assert.ok(actor.x <= 3300.5, 'the wall east of the spawn cannot be crossed');
        positions.add(`${actor.x}:${actor.y}`);
        interpolated ||= !Number.isInteger(actor.x - .5) || !Number.isInteger(actor.y - .5);
    }
    assert.ok(positions.size > 10, 'a walking spawn must move around its area');
    assert.ok(interpolated, 'render-time positions must interpolate between simulation steps');
    const before = { ...actor };
    motion.advance(walker, 1, true, 7200000, flags); motion.apply(actor, 7200000);
    assert.ok(Math.max(Math.abs(actor.x - before.x), Math.abs(actor.y - before.y)) <= 1, 'a background tab must not catch up millions of steps');
    assert.equal(canDistantNpcStep(() => undefined, 0, 3300, 3200, 1, 0, 1), false, 'unloaded collision holds position');
    assert.equal(canDistantNpcStep((_p, x, y) => x === 3301 && y === 3200 ? 0x100 : 0, 0, 3300, 3200, 1, 1, 1), false, 'cannot cut a diagonal corner');
    assert.equal(canDistantNpcStep((_p, x) => x === 3302 ? 0x100 : 0, 0, 3300, 3200, 1, 0, 2), false, 'the whole large-NPC footprint must fit');
});

test("cosmetic wandering resets when its next tile crosses the allowed boundary", () => {
    const motion = new DistantNpcMotion();
    const walker = { ...spawn, radius: 5 };
    const flags = () => 0;
    let now = 0;
    let state = motion.advance(walker, 1, true, now, flags);
    while (!state.moving && now < 60000) {
        now += 100;
        state = motion.advance(walker, 1, true, now, flags);
    }
    assert.ok(state.moving, "the preview has started a step before the boundary changes");
    const allowed = (x: number, y: number) => x === walker.x && y === walker.y;
    assert.equal(allowed(state.toX, state.toY), false);
    const reset = motion.advance(walker, 1, true, now + 100, flags, allowed);
    assert.equal(reset.moving, false);
    const actor = cosmeticActor(walker, 1, 0, 0);
    motion.apply(actor, now + 100);
    assert.deepEqual([actor.x, actor.y], [walker.x + .5, walker.y + .5]);
});

test("real stationary banker spawns and non-walking types stay fixed", () => {
    const bankers = require('../../server/data/definitions/npc-spawns.json').filter((s: { name: string; wanderRadius: number }) => s.name === 'Banker' && s.wanderRadius === 0);
    assert.ok(bankers.length > 100);
    const motion = new DistantNpcMotion();
    for (const row of bankers) {
        const banker = { ...spawn, key: `${row.id}:${row.x}:${row.y}:${row.level}`, typeId: row.id, x: row.x, y: row.y, plane: row.level,
            name: row.name, radius: row.wanderRadius, rotation: 1024 };
        const actor = cosmeticActor(banker, 1, 0, 0);
        for (let now = 0; now <= 60000; now += 600) {
            motion.advance(banker, 1, true, now, () => 0); motion.apply(actor, now);
            assert.equal(actor.x, row.x + .5); assert.equal(actor.y, row.y + .5); assert.equal(actor.rotation, 1024);
        }
    }
    const actor = cosmeticActor(spawn, 1, 0, 0);
    for (let now = 0; now <= 60000; now += 600) {
        motion.advance({ ...spawn, radius: 5 }, 1, false, now, () => 0); motion.apply(actor, now);
        assert.equal(actor.x, spawn.x + .5); assert.equal(actor.y, spawn.y + .5);
    }
    motion.retain([]);
    assert.equal((motion as any).states.size, 0, 'catalog eviction releases cosmetic walk state');
});

test("quality alternates NPC cuts immediately below the floor and leaves terrain until Vanilla", () => {
    const performance = new DistantWorldPerformance();
    const ranges = {
        distance: { maximum: 384, floor: 25 },
        npcDistance: { maximum: 384, floor: 0 },
        density: "full" as const,
    };
    const sample = (now: number, fps: number, geometryAtBudget = false) => performance.updateFps(now, fps, 59, 31, 0, ranges, {
        npcDistance: performance.limit("npcDistance", ranges.npcDistance), handoff: 18, geometryAtBudget,
    });
    const quality = () => [performance.density("full"), performance.limit("npcDistance", ranges.npcDistance),
        performance.limit("distance", ranges.distance)];
    const expected = [["half", 384, 384], ["half", 128, 384], ["quarter", 128, 384], ["quarter", 64, 384],
        ["minimal", 64, 384], ["minimal", 0, 384], ["minimal", 0, 256], ["minimal", 0, 154], ["minimal", 0, 25]];
    for (const [index, step] of expected.entries()) {
        assert.equal(sample((index + 1) * 200, 30), true);
        assert.deepEqual(quality(), step);
    }
    assert.equal(sample(3600, 31.8), false, "hold without one FPS of headroom");
    assert.equal(sample(4800, 32), true);
    assert.deepEqual(quality(), ["minimal", 0, 33], "recover terrain by one streaming step with headroom");
    assert.equal(sample(8000, 32, true), true);
    assert.deepEqual(quality(), ["minimal", 64, 33], "memory can hold terrain recovery while NPCs recover");
});

test("sustained dips above the floor stop at Quarter and Farther and allow at most one view step", () => {
    const performance = new DistantWorldPerformance();
    const ranges = {
        distance: { maximum: 384, floor: 25 },
        npcDistance: { maximum: 384, floor: 0 },
        density: "full" as const,
    };
    const sample = (now: number, fps: number, enabled = true, cap = 0) => performance.updateFps(now, fps, 59, 31, cap, ranges, {
        npcDistance: enabled ? performance.limit("npcDistance", ranges.npcDistance) : 0, handoff: 18, geometryAtBudget: false,
    });
    for (let now = 0; now < 4000; now += 200) assert.equal(sample(now, 45), false);
    assert.equal(sample(4000, 45), true);
    assert.equal(performance.density("full"), "half");
    for (let now = 4200; now <= 24000; now += 200) sample(now, 45);
    assert.equal(performance.density("full"), "quarter");
    assert.equal(performance.limit("npcDistance", ranges.npcDistance), 128);
    assert.equal(performance.limit("distance", ranges.distance), 384);
    for (let now = 24200; now <= 48000; now += 200) sample(now, 45, false);
    assert.equal(performance.limit("distance", ranges.distance), 256, "with Vanilla NPCs, mild pressure can drop one view step");
    assert.equal(sample(48200, 30, false), true);
    assert.equal(performance.limit("distance", ranges.distance), 240, "a new floor miss immediately trims terrain");
    assert.equal(sample(48800, 30, false), true);
    assert.equal(performance.limit("distance", ranges.distance), 154, "a sustained floor miss unlocks the next preset");

    performance.reset();
    for (let now = 0; now < 6000; now += 200) sample(now, 30, true, 1000 / 30);
    assert.equal(performance.density("full"), "full", "a deliberate render cap should not trigger cuts");

});

test("an empty view skips NPC tiers below the floor, and custom terrain scaling still works", () => {
    const performance = new DistantWorldPerformance();
    const distance = { maximum: 256, floor: 25 };
    const npcDistance = { maximum: 128, floor: 0 };
    const load = { npcDistance: 128, handoff: 18, geometryAtBudget: false, eligiblePreviews: 0 };
    assert.equal(performance.updateFps(200, 30, 29, 31, 0,
        { distance, npcDistance, density: "full" }, load), true, "the explicit floor wins over a lower target");
    assert.equal(performance.limit("npcDistance", npcDistance), 0);
    assert.equal(performance.limit("distance", distance), 240, "empty NPC presets need no settling time");
    assert.equal(performance.density("full"), "full");
    performance.reset();
    assert.equal(performance.updateFps(200, 30, 59, 31, 0, { distance }, { ...load, eligiblePreviews: 20 }), true);
    assert.equal(performance.limit("distance", distance), 240, "terrain can be the only enabled quality adjustment");
});

test("a correctly paced 30 FPS cap preserves quality through uneven frame gaps", () => {
    const quality = new DistantWorldPerformance();
    const distance = { maximum: 384, floor: 25 };
    const npcDistance = { maximum: 128, floor: 0 };
    const ranges = { distance, npcDistance, density: "full" as const };
    const budget = 1000 / 30;
    let debt = 0, count = 0, lastFrame = 0, lastCallback = 0, nextPoll = 0;
    let minimumSample = Infinity, cuts = 0;
    for (let callback = 0; callback < 3600; callback++) {
        // Match the renderer's debt limiter on 60 Hz callbacks with tightly bounded jitter.
        const now = callback * 1000 / 60 + Math.sin(callback) * 0.3;
        debt = Math.min(budget * 2, debt + now - lastCallback);
        lastCallback = now;
        if (count === 0 || debt >= budget) {
            debt = Math.max(0, debt - budget);
            count++;
            lastFrame = now;
        }
        if (now < nextPoll) continue;
        nextPoll += 20;
        const fps = quality.measureFps(now, count, lastFrame);
        if (fps === undefined) continue;
        minimumSample = Math.min(minimumSample, fps);
        if (quality.updateFps(now, fps, 59, 31, budget, ranges, {
            npcDistance: quality.limit("npcDistance", npcDistance), handoff: 18,
            geometryAtBudget: false, terrainSettled: true, eligiblePreviews: 10,
        })) cuts++;
    }
    assert.equal(count, 1800);
    assert.ok(minimumSample >= 29, "the averaged sample remains above the adjusted FPS floor");
    assert.equal(cuts, 0);
    assert.equal(quality.limit("distance", distance), 384);
    assert.equal(quality.limit("npcDistance", npcDistance), 128);
    assert.equal(quality.density("full"), "full");

    const overloaded = (now: number, fps = 24) => quality.updateFps(now, fps, 59, 31, budget, ranges, {
        npcDistance: quality.limit("npcDistance", npcDistance), handoff: 18, geometryAtBudget: false,
    });
    assert.equal(overloaded(61000, 30), false);
    assert.equal(overloaded(61100), false);
    assert.equal(overloaded(61200), false);
    assert.equal(overloaded(61400), true, "the debounce still catches sustained overload");
    assert.equal(quality.density("full"), "half");
});

test("a completed recovery resumes gentle cuts under sustained misses of the target", () => {
    const quality = new DistantWorldPerformance();
    const npcDistance = { maximum: 128, floor: 0 };
    const sample = (now: number, fps: number) => quality.updateFps(now, fps, 59, 31, 0,
        { npcDistance, density: "full" }, {
            npcDistance: quality.limit("npcDistance", npcDistance), handoff: 18, geometryAtBudget: false,
        });
    assert.equal(sample(200, 30), true);
    assert.equal(quality.density("full"), "half");
    assert.equal(sample(1400, 45), true);
    assert.equal(quality.density("full"), "full");
    assert.equal(sample(1600, 45), false);
    assert.equal(sample(5600, 45), true);
    assert.equal(quality.density("full"), "half");
    assert.equal(sample(7400, 45), false);
});

test("geometry budget holds upward probes without cutting healthy terrain or NPCs", () => {
    const performance = new DistantWorldPerformance();
    const distance = { maximum: 384, floor: 25 };
    const sample = (now: number, fps: number, geometryAtBudget: boolean) => performance.updateFps(
        now, fps, 59, 31, 0, { distance }, { npcDistance: 0, handoff: 18, geometryAtBudget, terrainSettled: true },
    );
    assert.equal(sample(0, 60, true), false);
    assert.equal(sample(1600, 60, true), false);
    assert.equal(performance.limit("distance", distance), 384);
    assert.equal(sample(2000, 28, true), true, "the FPS floor still applies");
    assert.equal(performance.limit("distance", distance), 368);
    assert.equal(sample(4000, 60, true), false, "memory pressure delays recovery");
    assert.equal(sample(4200, 60, false), true, "after reclaiming geometry, recovery can resume");
    assert.equal(performance.limit("distance", distance), 376);
});

test("quality holds terrain recovery while map streaming is still busy", () => {
    const performance = new DistantWorldPerformance();
    const distance = { maximum: 269, floor: 25 };
    const ranges = { distance };
    const sample = (now: number, fps: number, terrainSettled: boolean) => performance.updateFps(
        now, fps, 59, 31, 0, ranges, { npcDistance: 0, handoff: 18, geometryAtBudget: false, terrainSettled },
    );
    assert.equal(sample(200, 28, false), true, "emergency reductions still apply during streaming");
    assert.equal(performance.limit("distance", distance), 256);
    assert.equal(sample(1800, 60, false), false, "foreground FPS can recover before the map queue settles");
    assert.equal(performance.limit("distance", distance), 256);
    assert.equal(sample(2000, 60, true), true);
    assert.equal(performance.limit("distance", distance), 264);
    assert.equal(sample(4000, 60, true), true);
    assert.equal(performance.limit("distance", distance), 269, "stop at the exact configured ceiling");
});

test("automatic terrain recovery advances one streaming step and cuts immediately if the floor is missed", () => {
    const performance = new DistantWorldPerformance();
    const distance = { maximum: 154, floor: 25 };
    const sample = (now: number, fps: number, terrainSettled = true) => performance.updateFps(
        now, fps, 59, 31, 0, { distance }, { npcDistance: 0, handoff: 18, geometryAtBudget: false, terrainSettled },
    );
    const range = () => performance.limit("distance", distance);
    const increment = MapManager.SCENE_EXPANDED_STEP_TILES;
    assert.equal(sample(200, 28), true);
    assert.equal(sample(800, 28), true);
    assert.equal(range(), 25);
    assert.equal(sample(2000, 32), true);
    assert.equal(range(), 25 + increment);
    assert.equal(sample(2100, 28, false), true, "a floor miss immediately cancels the expansion during streaming");
    assert.equal(range(), 25);

    let now = 5000;
    for (let previous = range(); previous < distance.maximum; previous = range()) {
        assert.equal(sample(now, 60), true);
        assert.equal(range(), Math.min(previous + increment, distance.maximum));
        assert.ok(MapManager.getSceneryPadding(range()) - MapManager.getSceneryPadding(previous) <= 1);
        now += 4000;
    }
    assert.equal(sample(now, 60), false);
});

test("a failed intermediate terrain probe rolls back once before ordinary floor reductions", () => {
    const performance = new DistantWorldPerformance();
    const distance = { maximum: 154, floor: 25 };
    const sample = (now: number, fps: number, terrainSettled = true) => performance.updateFps(
        now, fps, 59, 31, 0, { distance }, { npcDistance: 0, handoff: 18, geometryAtBudget: false, terrainSettled },
    );
    const range = () => performance.limit("distance", distance);
    assert.equal(sample(200, 28), true);
    assert.equal(sample(800, 28), true);
    assert.equal(range(), 25);
    let now = 2000;
    for (; range() < 121; now += 2000) assert.equal(sample(now, 60), true);
    assert.equal(range(), 121);
    assert.equal(sample(now, 60), true);
    assert.equal(range(), 129);
    assert.equal(sample(now + 100, 30, false), true);
    assert.equal(range(), 121, "the first floor miss restores the last tested distance");
    assert.ok(performance.nextRecoveryAt > now + 100, "the failed probe starts the retry backoff");
    assert.equal(sample(now + 200, 30, true), true, "backoff never delays a further emergency reduction after streaming settles");
    assert.equal(range(), 105, "a sustained floor miss continues the reductions while terrain is streaming");
});

test("FPS sampling smooths transient stalls while responding to sustained low frame rates", () => {
    const performance = new DistantWorldPerformance();
    const measure = (now: number, count: number, frameTime = now) => performance.measureFps(now, count, frameTime);
    assert.equal(measure(0, 1), undefined);
    assert.equal(measure(200, 13), undefined);
    assert.equal(measure(400, 25), undefined);
    assert.equal(measure(600, 37), 60);
    assert.equal(measure(800, 43), 50, "one slow interval does not report an emergency");
    assert.equal(measure(1000, 55), 50);
    assert.equal(measure(1200, 67), 50);
    assert.equal(measure(1400, 79), 60);
    assert.ok(measure(1600, 83)! > 31);
    assert.ok(measure(1800, 87)! > 31);
    assert.equal(measure(2000, 91), 20, "sustained 20 FPS reaches the floor");
    assert.ok(measure(2200, 91, 2000)! < 31, "the first stalled-frame interval is counted");
    assert.equal(measure(2400, 91, 2000), undefined, "an unchanged stalled frame cannot repeatedly cut quality");
    assert.equal(measure(2600, 103), 20);
    assert.equal(measure(2800, 115), 40);
    assert.equal(measure(3000, 127), 60, "the stall leaves the rolling window");
    performance.resetSample();
    assert.equal(measure(3200, 139), undefined, "loading or changing renderers discards the old sample window");
});

test("a single floor miss in a fully loaded world cannot collapse the whole horizon", () => {
    const performance = new DistantWorldPerformance();
    const distance = { maximum: 154, floor: 25 };
    const sample = (now: number, fps: number) => performance.updateFps(
        now, fps, 59, 31, 0, { distance }, { npcDistance: 0, handoff: 18, geometryAtBudget: false, terrainSettled: true },
    );
    assert.equal(sample(10000, 60), false);
    assert.equal(sample(20000, 25), true);
    assert.equal(performance.limit("distance", distance), 138, "react immediately without removing the entire horizon");
    assert.equal(sample(20100, 60), false);
    assert.equal(sample(21200, 60), true);
    assert.equal(sample(23000, 60), true);
    assert.equal(performance.limit("distance", distance), 154);
    for (let now = 24000; now <= 26000; now += 100) sample(now, 28);
    assert.equal(performance.limit("distance", distance), 25, "sustained misses still rapidly reach the floor");
});

test("a streaming-time frame spike trims the horizon incrementally before evaluating new frames", () => {
    const performance = new DistantWorldPerformance();
    const distance = { maximum: 154, floor: 25 };
    const sample = (now: number, fps: number, terrainSettled: boolean) => performance.updateFps(
        now, fps, 59, 31, 0, { distance }, { npcDistance: 0, handoff: 18, geometryAtBudget: false, terrainSettled },
    );
    assert.equal(sample(200, 28, false), true);
    assert.equal(performance.limit("distance", distance), 138);
    assert.equal(sample(300, 28, false), true, "continued floor misses still lower quality promptly");
    assert.equal(performance.limit("distance", distance), 122);
    assert.equal(sample(400, 60, false), false);
    assert.equal(sample(1600, 60, true), true);
    assert.equal(performance.limit("distance", distance), 130);
});

test("healthy FPS can retry recovery if a visible map never settles", () => {
    const performance = new DistantWorldPerformance();
    const distance = { maximum: 154, floor: 25 };
    const sample = (now: number, fps: number, terrainSettled = false) => performance.updateFps(
        now, fps, 59, 31, 0, { distance }, { npcDistance: 0, handoff: 18, geometryAtBudget: false, terrainSettled },
    );
    assert.equal(sample(200, 28, true), true);
    assert.equal(sample(800, 28, true), true);
    assert.equal(sample(2000, 60), false);
    assert.equal(sample(8600, 60), false);
    assert.equal(sample(10000, 60), true, "a stuck visible map cannot hold the reduced view indefinitely");
    assert.equal(performance.limit("distance", distance), 33);
    assert.equal(sample(10100, 29), true, "a genuine new floor miss cancels the retry");
    assert.equal(performance.limit("distance", distance), 25);
    const due = performance.nextRecoveryAt;
    assert.equal(sample(due, 60), false);
    performance.resetSample(); // A scene transition or unfocused window invalidates the healthy interval.
    assert.equal(sample(due + 8000, 60), false);
    assert.equal(sample(due + 16000, 60), true);
});

test("successful recovery steps reduce the backoff left by earlier floor misses", () => {
    const performance = new DistantWorldPerformance();
    const distance = { maximum: 154, floor: 25 };
    const sample = (now: number, fps: number) => performance.updateFps(
        now, fps, 59, 31, 0, { distance }, { npcDistance: 0, handoff: 18, geometryAtBudget: false, terrainSettled: true },
    );
    assert.equal(sample(200, 28), true);
    assert.equal(sample(800, 28), true);
    for (let i = 0; i < 3; i++) {
        const due = performance.nextRecoveryAt;
        assert.equal(sample(due, 60), true);
        assert.equal(sample(due + 100, 28), true);
    }
    assert.equal(performance.limit("distance", distance), 25);
    let due = performance.nextRecoveryAt;
    assert.equal(sample(due, 60), true);
    let delay = performance.nextRecoveryAt - due;
    assert.ok(delay > 1800, "the first new probe keeps its retry delay");
    for (let i = 0; i < 3; i++) {
        due = performance.nextRecoveryAt;
        assert.equal(sample(due, 60), true);
        const next = performance.nextRecoveryAt - due;
        assert.ok(next < delay, "each successful probe reduces the accumulated delay");
        delay = next;
    }
    assert.equal(delay, 1800);
});

test("density presets keep distinct NPCs and independent groups", () => {
    const cows = Array.from({ length: 50 }, (_, i) => ({
        ...spawn, key: `cow-${i}`, typeId: 2790 + i % 2, name: "Cow", x: 3300 + (i % 10) * 3, y: 3200 + (i / 10 | 0),
    }));
    const otherHerd = { ...cows[0], key: "other-herd", x: 3350 };
    const named = { ...cows[0], key: "named", x: 3302, name: "Gertrude" };
    const inputs = [...cows, otherHerd, named];
    assert.deepEqual(selectDistantSpawns(inputs, 256, "minimal").selected, [cows[0], otherHerd, named]);
    assert.equal(selectDistantSpawns(inputs, 256, "half").selected.length, 27);
    assert.equal(selectDistantSpawns(inputs, 256, "quarter").selected.length, 15);
    assert.equal(selectDistantSpawns(inputs, 256, "full").selected.length, 52);
    const higherTier = selectDistantSpawns(inputs, 256, "minimal", "full", 20);
    assert.equal(higherTier.density, "half", "a custom preview floor keeps enough previews by holding a higher tier");
    assert.equal(higherTier.selected.length, 27);
});

test("real Varrock and Barbarian Village catalogs keep all NPC types and produce guard/barbarian geometry", async () => {
    const { CacheSystem } = await import('../rs/cache/CacheSystem');
    const { getCacheLoaderFactory } = await import('../rs/cache/loader/CacheLoaderFactory');
    const { VarManager } = await import('../rs/config/vartype/VarManager');
    const { loadCache, loadCacheInfos, loadCacheList } = await import('../scripts/cache/load-util');
    const { DynamicNpcAnimLoader } = await import('../render/npc/DynamicNpcAnimLoader');
    const { SceneBuilder, LocLoadType } = await import('../rs/scene/SceneBuilder');
    const { LocModelLoader } = await import('../rs/config/loctype/LocModelLoader');
    const { DistantWorldPlugin } = await import('../game/plugins/distantworld/DistantWorldPlugin');
    const server = require('../../server/plugins/world/DistantWorld.plugin.js');
    const rows: { id: number; x: number; y: number; level: number; wanderRadius?: number }[] = require('../../server/data/definitions/npc-spawns.json');
    const cache = loadCache(loadCacheList(loadCacheInfos()).latest);
    const factory = getCacheLoaderFactory(cache.info, CacheSystem.fromFiles(cache.info, cache.files));
    const types = factory.getNpcTypeLoader(), vars = new VarManager(factory.getVarBitTypeLoader());
    const seqs = factory.getSeqTypeLoader();
    const locs = factory.getLocTypeLoader(), textures = factory.getTextureLoader();
    const models = new NpcModelLoader(types, factory.getModelLoader(), textures, seqs, factory.getSeqFrameLoader(),
        factory.getSkeletalSeqLoader(), vars, 2);
    for (const id of [MAN, BLACK_DEMON, MAN, GREEN_DRAGON]) {
        assert.ok(models.getModel(types.load(id), -1, -1), `NPC ${id} produces a cacheable model`);
    }
    assert.deepEqual([...models.modelCache.keys()], [MAN, GREEN_DRAGON], 'preview model cache evicts the least recently used model');
    const locModels = new LocModelLoader(locs, factory.getModelLoader(), textures, seqs, factory.getSeqFrameLoader(), factory.getSkeletalSeqLoader());
    const builder = new SceneBuilder(cache.info, factory.getMapFileLoader(), factory.getUnderlayTypeLoader(), factory.getOverlayTypeLoader(), locs, locModels, cache.xteas);
    const maps = new Map([48, 49].map(mapX => {
        const mapY = 53, border = 6;
        const scene = builder.buildScene(mapX * 64 - border, mapY * 64 - border, 76, 76, false, LocLoadType.NO_MODELS);
        return [(mapX << 8) | mapY, { mapX, mapY, border, collisionMaps: scene.collisionMaps }];
    }));
    const renderer = { mapManager: { mapSquares: maps, visibleMaps: [...maps.values()] }, getCollisionFlagAt: (plane: number, x: number, y: number) => {
        const map = maps.get(((x >> 6) << 8) | (y >> 6));
        return map?.collisionMaps[plane]?.getFlag((x & 63) + map.border, (y & 63) + map.border) ?? 0x100;
    } };
    const geometry = new DynamicNpcAnimLoader(types, factory.getModelLoader(), factory.getTextureLoader(),
        factory.getSeqTypeLoader(), factory.getSeqFrameLoader(), factory.getSkeletalSeqLoader(), vars);
    geometry.setTextureIdIndexMap(new Map());
    const point = (x: number, y: number, z = 0) => ({ getX: () => x, getY: () => y, getZ: () => z });
    const definitions = rows.map(s => ({ getPosition: () => point(s.x, s.y, s.level), getId: () => s.id, getRadius: () => s.wanderRadius ?? 5 }));
    for (const origin of [{ x: 3130, y: 3425, plane: 0 }, { x: 3140, y: 3420, plane: 0 }]) {
        const pages: any[] = [];
        const player = { getLocation: () => point(origin.x, origin.y), getPrivateArea: () => null, getArea: () => null,
            getNpcViewDistance: () => 15, getPacketSender: () => vars, getLocalNpcs: () => [], getSession: () => ({ sendClientPacket: (p: any) => pages.push(p) }) };
        const core = { NpcSpawnDefinition: { all: () => definitions }, CacheDefinitions: { getNpc: (id: number) => types.load(id),
            resolveNpc: (id: number) => types.load(id).transform(vars, types) }, World: { getNpcs: () => new Map() }, encodePluginMessage: (_c: string, d: any) => d };
        server._test.receive({ core }, { channel: 'distant-world', player, data: { type: 'catalog', request: 1, radius: 128 } });
        const world = new DistantWorldState();
        for (const page of pages) world.accept(page, 1);
        assert.ok(world.spawns.length > 384, 'catalog pages must preserve the local population beyond the old cap');
        let poseUpdates = 0;
        const plugin: any = Object.create(DistantWorldPlugin.prototype);
        Object.assign(plugin, { world, catalogAt: 0, performance: new DistantWorldPerformance(), poses: new Map(), motion: new DistantNpcMotion(), poseCursor: 0,
            config: { npcs: () => true, npcLimit: () => 500, distance: () => 128, npcDistance: () => 128, npcDensity: () => "full",
                performanceMode: () => "off" }, client: { clientPlugins: { scenerySettingsOwner: () => undefined }, npcEcs: { getEcsIdForServer: () => undefined, getServerLinkedEcsIds: () => [] },
                npcTypeLoader: types, basTypeLoader: factory.getBasTypeLoader(), seqTypeLoader: { load: (id: number) => { poseUpdates++; return seqs.load(id); } }, varManager: vars, renderer } });
        const targets = world.spawns.filter(s => /^(Guard|Barbarian)$/.test(s.name) && s.x >= 3065 && s.x <= 3190 && s.y >= 3400 && s.y <= 3440);
        assert.ok(targets.some(s => s.name === 'Guard') && targets.some(s => s.name === 'Barbarian'));
        const moved = new Set<string>();
        for (let tick = 0; tick < 600; tick++) {
            poseUpdates = 0;
            plugin.catalogAt = tick * 100;
            plugin.buildActors(origin, tick * 100);
            assert.ok(poseUpdates <= 64, 'pose updates remain bounded even as type coverage increases');
            assert.ok(targets.every(s => plugin.actors.some((a: any) => a.key === s.key)), `missing guards/barbarians at ${origin.x},${origin.y}`);
            assert.ok(new Set(plugin.actors.map((a: any) => a.typeId)).size > 16, 'animation budgeting must not remove NPC types');
            for (const s of targets) {
                const actor = plugin.actors.find((a: any) => a.key === s.key);
                if (actor.x !== s.x + .5 || actor.y !== s.y + .5) moved.add(s.name);
            }
        }
        assert.ok(moved.has('Guard') && moved.has('Barbarian'), 'both real populations must wander using their actual map collision');
        for (const id of new Set(targets.map(s => s.typeId))) {
            const actor = plugin.actors.find((a: any) => a.typeId === id);
            const mesh = geometry.getFrameGeometry(id, actor.seqId, actor.frameId);
            assert.ok(mesh && mesh.opaqueIndices.length + mesh.alphaIndices.length > 0, `real cache model ${id} must render`);
        }
    }
});
