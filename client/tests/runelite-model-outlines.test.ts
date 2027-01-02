import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, beforeEach, test } from "node:test";
import { Color } from "@runelite/awt/Color";
import type { Graphics2D } from "@runelite/awt/Graphics2D";
import type { Actor, NPC } from "@runelite/api/Client";
import type { TileObject } from "@runelite/api/TileObject";
import { ClientThread } from "@runelite/client/callback/ClientThread";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { HighlightedNpc } from "@runelite/client/game/npcoverlay/HighlightedNpc";
import { NpcOverlayService } from "@runelite/client/game/npcoverlay/NpcOverlayService";
import { NpcUtil } from "@runelite/client/game/NpcUtil";
import { ModelOutlineRenderer } from "@runelite/client/ui/overlay/outline/ModelOutlineRenderer";
import { Overlay } from "@runelite/client/ui/overlay/Overlay";
import { OverlayLayer } from "@runelite/client/ui/overlay/OverlayLayer";
import { OverlayManager } from "@runelite/client/ui/overlay/OverlayManager";
import { OverlayPosition } from "@runelite/client/ui/overlay/OverlayPosition";
import { ClientState } from "../game/ClientState";
import { createNpcEcs } from "../game/ecs/createNpcEcs";
import { PlayerEcs } from "../game/ecs/PlayerEcs";
import { ModelHighlightManager } from "../game/highlights/ModelHighlightManager";
import { WorldViewManager } from "../game/worldview/WorldViewManager";
import { ClientPluginManager } from "../game/plugins/ClientPluginManager";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { convexHull } from "../runelite/impl/convexHull";
import { TileObjectImpl } from "../runelite/impl/TileObjectImpl";

// The outlines and hulls plugins ask for, from an overlay's render to what both renderers draw.

type Points = Array<[number, number, number]>;
const GOBLIN = 655, TREE = 1276, BOAT = 3, DECK_MAP = 77;
/** A box of model points around a tile's middle: half a tile wide and two high. */
const box = (x: number, y: number): Points => [[x + 0.25, 0, y + 0.25], [x + 0.75, 0, y + 0.25], [x + 0.75, -2, y + 0.75], [x + 0.25, -2, y + 0.75]];
/** A deck that lies 30 tiles west of where its map has it. */
const deck = Float32Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -30, 0, 0, 1]);
/** 10 pixels a tile on an 800 by 600 canvas, with north and height upwards. */
const camera = () => ({
    screenWidth: 800, screenHeight: 600,
    viewMatrix: Float32Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -3200, 0, -3200, 1]),
    projectionMatrix: Float32Array.from([1 / 40, 0, 0, 0, 0, -1 / 30, 0, 0, 0, 1 / 30, 0, 0, -1, -1, 0, 1]),
});

let getInteractHighlightDrawTargets: any, InteractHighlightLayer: any, InteractHighlightOverlay: any, RenderPhase: any;
let client: any, api: ClientImpl, host: any, outlines: ModelOutlineRenderer, overlays: OverlayManager;
let loggedIn = true, behind = (_y: number) => false;

before(async () => {
    (globalThis as any).self = globalThis;
    // Outside the bundler picogl's build has no named PicoGL export for the overlay to read.
    const picogl = require("picogl");
    picogl.PicoGL ??= picogl;
    for (const extension of [".glsl", ".wgsl", ".vert", ".frag"]) {
        require.extensions[extension] = (module: any, file: string) => { module.exports = readFileSync(file, "utf8"); };
    }
    ({ getInteractHighlightDrawTargets } = await import("../render/render/interact/highlight"));
    ({ InteractHighlightLayer } = await import("../render/webgpu/overlays/InteractHighlightLayer"));
    ({ InteractHighlightOverlay } = await import("../ui/devoverlay/InteractHighlightOverlay"));
    ({ RenderPhase } = await import("../ui/devoverlay/Overlay"));
});

beforeEach(() => {
    Object.assign(ClientState, { baseX: 3200, baseY: 3200, plane: 0 });
    loggedIn = true;
    behind = () => false;
    // As the camera's matrices.
    const worldToScreen = (x: number, height: number, y: number) => behind(y) ? undefined : [(x - 3200) * 10, 600 - (y - 3200) * 10 + height * 10];
    client = {
        npcEcs: createNpcEcs(() => undefined, () => {}), playerEcs: new PlayerEcs(), worldViewManager: new WorldViewManager(),
        npcTypeLoader: { load: () => ({ name: "Goblin", size: 1 }) }, modelHighlightManager: new ModelHighlightManager(),
        locTypeLoader: { load: () => ({ sizeX: 1, sizeY: 1 }) },
        camera: camera(),
        sceneGeometry: { worldToScreen, npcHeight: () => 150, npcModelPoints: (slot: number) => box(client.npcEcs.getWorldX(slot) >> 7, client.npcEcs.getWorldY(slot) >> 7) },
        clientPlugins: new ClientPluginManager([]),
    };
    api = new ClientImpl(client);
    host = {
        interactHighlightDrawTargets: [], osrsClient: client,
        buildNpcModelHighlightTriangles: ({ ecsId }: any) => client.sceneGeometry.npcModelPoints(ecsId),
        buildLocModelHighlightTriangles: ({ tileX, tileY }: any) => box(tileX, tileY),
        // The player is on the boat whose deck is the map square east of 3264.
        getPreferredMapForWorldTile: (x: number) => ({ id: x >= 3264 ? DECK_MAP : 1 }),
        mapManager: { worldEntityMapIds: new Set([DECK_MAP]), mapSquares: new Map() }, getWorldEntityIndexForMapId: () => BOAT,
        worldEntityAnimator: { getTransform: (id: number) => id === BOAT ? deck : undefined },
    };
    outlines = new ModelOutlineRenderer();
    overlays = new OverlayManager(() => loggedIn);
    client.clientPlugins.replace([outlines, overlays]);
});

let index = 0;
function goblin(x = 3210, y = 3212, view = -1, size = 1): NPC {
    const { npcEcs } = client;
    const slot = npcEcs.createNpc(x >> 6, y >> 6, GOBLIN, size, ((x & 63) << 7) + 64, ((y & 63) << 7) + 64, 0, 0, x & 63, y & 63);
    if (view >= 0) npcEcs.setWorldViewId(slot, view);
    npcEcs.setServerMapping(slot, ++index);
    return api.getNpcs().find((npc) => (npc as any).slot === slot)!;
}
const tree = (x = 3205, y = 3206, rotation = 0, view = api.getTopLevelWorldView()): TileObject =>
    new TileObjectImpl(client, view, { id: TREE, tileX: x, tileY: y, plane: 0, shape: 10, rotation }, () => undefined);

/** Adds an overlay that outlines these, and gives what undoes that. */
function outline(...asked: Array<[target: Actor | TileObject, width: number, color: Color, feather: number]>) {
    const overlay = new (class extends Overlay {
        constructor() { super("Outlines", OverlayPosition.DYNAMIC); }
        render(_graphics: Graphics2D) {
            for (const one of asked) outlines.drawOutline(...one);
            return null;
        }
    })();
    overlays.add(overlay);
    return () => overlays.remove(overlay);
}
/** What the client does as it draws its interfaces, after the scene. */
const drawInterfaces = () => { for (const overlay of client.clientPlugins.widgetOverlays()) overlay.signature(); };
const drawn = () => getInteractHighlightDrawTargets(host).map(({ trianglePoints, color, alpha, outlineRadius, feather }: any) =>
    [trianglePoints[0][0] - 3200.25, color, Math.round(alpha * 100), outlineRadius, feather]);

test("an overlay's outlines are drawn with the scene until it draws again", () => {
    const npc = goblin(), undo = outline([npc, 3, new Color(0, 255, 255), 2], [tree(), 1, new Color(255, 128, 0, 51), 0]);
    assert.deepEqual(drawn(), [], "nothing has drawn yet");
    drawInterfaces();
    const both = [[5, 0xff8000, 20, 1, 0], [10, 0x00ffff, 100, 3, 2]];
    assert.deepEqual(drawn(), both);
    assert.deepEqual(drawn(), both, "a frame without new interfaces keeps them");
    client.npcEcs.setXY(((npc as any).slot), (11 << 7) + 64, (12 << 7) + 64);
    assert.equal(drawn()[1][0], 11, "around the model as it is now");
    drawInterfaces();
    assert.equal(drawn().length, 2, "once each");
    undo();
    drawInterfaces();
    assert.deepEqual(drawn(), []);
});

test("nothing is outlined after a logout, and a goblin that left isn't the next one in its place", () => {
    const npc = goblin();
    outline([npc, 2, Color.RED, 0]);
    drawInterfaces();
    client.npcEcs.destroyNpc((npc as any).slot);
    const next = goblin(3220, 3220);
    assert.equal((next as any).slot, (npc as any).slot);
    assert.deepEqual([drawn(), npc.getConvexHull()], [[], null]);
    outline([next, 2, Color.RED, 0]);
    drawInterfaces();
    assert.equal(drawn().length, 1);
    outlines.clear();
    assert.deepEqual(drawn(), [], "what the client does as it leaves the scene");
    loggedIn = false;
    drawInterfaces();
    assert.deepEqual(drawn(), []);
});

test("widths, colours and feathers are RuneLite's", () => {
    const npc = goblin(), at = (width: number, feather: number, color = Color.RED) => {
        const undo = outline([npc, width, color, feather]);
        drawInterfaces();
        undo();
        return drawn().map((one: any) => one.slice(3));
    };
    assert.deepEqual(at(2.9, 1.9), [[2, 1]]);
    assert.deepEqual(at(80, 250), [[50, 4]]);
    assert.deepEqual(at(1, -3), [[1, 0]]);
    for (const width of [0, 0.5, -2, NaN]) assert.deepEqual(at(width, 0), [], `width ${width}`);
    assert.deepEqual(at(2, 0, new Color(255, 0, 0, 0)), [], "a colour that can't be seen");
});

test("two looks of one model are both drawn, and the same one only once", () => {
    const npc = goblin();
    outline([npc, 4, Color.BLUE, 4], [npc, 1, Color.RED, 0], [npc, 1, Color.RED, 0], [tree(), 1, Color.RED, 0], [tree(), 1, Color.RED, 0], [tree(3206), 1, Color.RED, 0]);
    drawInterfaces();
    assert.deepEqual(drawn().map(([x, color]: any) => [x, color]), [[5, 0xff0000], [6, 0xff0000], [10, 0x0000ff], [10, 0xff0000]]);
});

test("two objects that only differ in the way they face are both outlined", () => {
    outline([tree(), 1, Color.RED, 0], [tree(3205, 3206, 1), 1, Color.RED, 0]);
    drawInterfaces();
    assert.equal(drawn().length, 2);
});

test("only the part of the canvas an outline reaches is drawn, and a deck moves its own", () => {
    const near = goblin();
    outline([near, 3, Color.RED, 0], [tree(3270), 3, Color.RED, 0], [goblin(3230, 3212, BOAT), 3, Color.RED, 0]);
    drawInterfaces();
    const [onDeck, still, aboard] = getInteractHighlightDrawTargets(host);
    // The box is at 102.5 to 107.5 across and 452.5 to 477.5 down.
    assert.deepEqual(still.bounds, { x: 98, y: 448, width: 14, height: 34 });
    assert.equal(still.worldEntityTransform, undefined);
    // 70 tiles east less the deck's 30.
    assert.deepEqual([onDeck.worldEntityTransform, onDeck.bounds], [deck, { x: 398, y: 508, width: 14, height: 34 }]);
    assert.deepEqual([aboard.trianglePoints[0][0], aboard.worldEntityTransform, aboard.bounds.x], [3230.25, deck, -2]);
    client.camera.projectionMatrix.set([0, 0, -1], 9);
    client.camera.projectionMatrix[15] = 12.5;
    assert.equal(getInteractHighlightDrawTargets(host)[1].bounds, undefined, "part of it is behind the camera");
});

test("the bounds are those of the camera the scene was drawn with", () => {
    outline([goblin(), 3, Color.RED, 0]);
    drawInterfaces();
    // A shake moved it 5 tiles west, and the camera is back before the overlays draw.
    const { viewMatrix, projectionMatrix } = camera();
    viewMatrix[12] -= 5;
    host.drawnCamera = { view: viewMatrix, projection: projectionMatrix };
    assert.equal(getInteractHighlightDrawTargets(host)[0].bounds.x, 48);
});

test("an object on a boat is outlined there, also when the player isn't aboard", () => {
    const { overlayMapId } = client.worldViewManager.createWorldView(BOAT, 8, 8);
    host.getPreferredMapForWorldTile = () => undefined;
    host.mapManager.mapSquares.set(overlayMapId, { id: overlayMapId });
    host.mapManager.worldEntityMapIds = new Set([overlayMapId]);
    outline([tree(3270, 3206, 0, { getId: () => BOAT } as any), 3, Color.RED, 0]);
    drawInterfaces();
    assert.deepEqual(getInteractHighlightDrawTargets(host).map((one: any) => one.worldEntityTransform), [deck]);
});

test("a model that can't be seen isn't drawn, one whose outline just can is", () => {
    // Each box ends 2.5 pixels off the canvas: right, left, below (it is 2 tiles high) and above.
    const seen = [tree(3280, 3212), tree(3199, 3212), tree(3210, 3197), tree(3210, 3260)];
    for (const [width, count] of [[1, 0], [6, 4]]) {
        const undo = outline(...seen.map((one) => [one, width, Color.RED, 0] as [TileObject, number, Color, number]));
        host.mapManager.worldEntityMapIds.clear();
        drawInterfaces();
        undo();
        assert.equal(drawn().length, count, `width ${width}`);
    }
});

test("the older hooks keep their glow", () => {
    client.clientPlugins.replace([{ npcOutlines: () => [{ ecsId: (goblin() as any).slot, serverId: 1, color: 1, alpha: 1, width: 2 }] }]);
    const [target] = getInteractHighlightDrawTargets(host);
    assert.deepEqual([target.outlineRadius, target.feather, target.bounds], [1.9, undefined, undefined]);
});

test("an NPC's hull is the one around its model", () => {
    const npc = goblin();
    assert.deepEqual(npc.getConvexHull()?.points, [[102.5, 452.5], [107.5, 452.5], [107.5, 477.5], [102.5, 477.5]]);
    behind = (y) => y > 3212.5;
    assert.equal(npc.getConvexHull(), null, "only a line is left of it");
    behind = () => false;
    assert.equal(goblin(3230, 3212, BOAT).getConvexHull(), null, "a deck has no place in the main scene");
    client.sceneGeometry.npcModelPoints = () => undefined;
    assert.equal(npc.getConvexHull(), null);
    client.sceneGeometry = undefined;
    assert.equal(npc.getConvexHull(), null);
});

test("NpcOverlayService draws what a highlighted NPC asks for", () => {
    const AREA = 3, type = { name: "<col=ff0000>Ogre</col>", size: AREA, isInteractable: true, actions: [] };
    let cutscene = 0;
    Object.assign(client, { npcTypeLoader: { load: () => type }, varManager: { getVarbit: (id: number) => id === 542 ? cutscene : 0 }, minimapGeometry: { plane: 0, worldToMinimap: (x: number, y: number) => [x - 3200, y - 3200] } });
    client.sceneGeometry.tileHeight = () => 0;
    const npc = goblin(3210, 3212, -1, AREA) as any, { npcEcs } = client;
    // Drawn one tile east of where the server has it: its middle is at 3212.5 and 3213.5.
    npcEcs.setServerState(npc.slot, { subX: 0, subY: 0, tileX: 3210, tileY: 3212, plane: 0 });
    npcEcs.setXY(npc.slot, (12 << 7) + 64, (13 << 7) + 64);
    const service = new NpcOverlayService(api, client, new ClientThread(), overlays, outlines, new EventBus());
    const shapes: unknown[] = [], texts: unknown[] = [], dots: unknown[] = [];
    let color = Color.BLACK, stroke = 1;
    const graphics: any = {
        setColor: (to: Color) => void (color = to), getStroke: () => stroke, setStroke: (to: number) => void (stroke = to), getFontMetrics: () => ({ stringWidth: () => 20, getHeight: () => 12 }),
        draw: (shape: any) => shapes.push([...corner(shape), color.getRed(), stroke]), fill: () => shapes.push(color.getAlpha()),
        drawString: (text: string, x: number, y: number) => color !== Color.BLACK && texts.push([text, x, y]), fillOval: () => color !== Color.BLACK && dots.push(color.getAlpha()),
    };
    /** A shape's south-west tile and how many tiles wide it is. */
    const corner = (shape: any) => { const { x, y, width, height } = shape.getBounds(); return [x / 10, (600 - y - height) / 10, width / 10]; };
    const marked = (ask: (npc: ReturnType<typeof HighlightedNpc.builder>) => unknown) => {
        const one = HighlightedNpc.builder().npc(npc).highlightColor(new Color(200, 0, 0, 128));
        ask(one);
        const highlighter = () => one.build();
        service.registerHighlighter(highlighter);
        service.rebuild();
        shapes.length = texts.length = dots.length = 0;
        outlines.clear();
        for (const overlay of (overlays as any).overlays) overlay.render(graphics);
        service.unregisterHighlighter(highlighter);
        return shapes.slice();
    };
    assert.deepEqual(marked(() => {}), []);
    assert.deepEqual([texts, dots, outlines.npcOutlines()], [[], [255], []], "always a dot on the minimap");
    assert.deepEqual(marked((one) => one.tile(true)), [[11, 12, 3, 200, 2], 50], "where it is drawn");
    assert.deepEqual(marked((one) => one.trueTile(true).borderWidth(4).fillColor(new Color(0, 0, 0, 7))), [[10, 12, 3, 200, 4], 7], "where the server has it");
    assert.deepEqual(marked((one) => one.swTile(true)), [[11, 12, 1, 200, 2], 50]);
    assert.deepEqual(marked((one) => one.swTrueTile(true)), [[10, 12, 1, 200, 2], 50]);
    assert.equal(marked((one) => one.hull(true)).length, 2);
    marked((one) => one.outline(true).borderWidth(3.7).outlineFeather(2));
    assert.deepEqual(outlines.npcOutlines().map(({ width, feather, serverId }) => [width, feather, serverId]), [[3, 2, npc.getIndex()]]);
    marked((one) => one.name(true));
    assert.deepEqual(texts.map((text: any) => text[0]), ["Ogre"]);
    marked((one) => one.nameOnMinimap(true));
    assert.deepEqual(texts, [["Ogre", 12.5, 13.5]]);
    assert.deepEqual([marked((one) => one.tile(true).render(() => false)), dots.length], [[], 0]);
    cutscene = 1;
    assert.deepEqual([marked((one) => one.tile(true)), dots.length], [[], 1], "a cutscene keeps only the minimap");
    cutscene = 0;
    type.isInteractable = false;
    assert.deepEqual([marked((one) => one.tile(true)), dots.length], [[], 0]);
});

test("plugins get the renderer the client draws from", async () => {
    Object.assign(globalThis, { window: undefined });
    const { RuneLite } = await import("../runelite/client/RuneLite");
    const { CORE_PLUGINS } = await import("../runelite/client/plugins");
    const { HUB_PLUGINS } = await import("../runelite/client/plugins/hub");
    for (const plugins of [CORE_PLUGINS, HUB_PLUGINS]) (plugins as unknown[]).length = 0;
    const manager = new ClientPluginManager([]);
    const runeLite = RuneLite.start({ loginState: {}, stateMachine: { subscribe: () => () => {} }, clientPlugins: manager,
        inputManager: { addInputFilter() {}, addKeyFilter() {} } } as any, true);
    const given = (runeLite as any).pluginManager.getInjector().get(ModelOutlineRenderer) as ModelOutlineRenderer;
    const injector = (runeLite as any).pluginManager.getInjector(), managed = (runeLite as any).overlayManager.overlays;
    const service = injector.get(NpcOverlayService), before = managed.length, highlighter = () => null;
    assert.deepEqual([injector.get(NpcOverlayService) === service, injector.get(NpcUtil) === injector.get(NpcUtil)], [true, true]);
    class PluginsOwn extends Overlay {
        override render() { return null; }
    }
    const own = [OverlayLayer.ABOVE_SCENE, OverlayLayer.ABOVE_WIDGETS].map((layer) => Object.assign(new PluginsOwn("own", OverlayPosition.DYNAMIC), { layer }));
    for (const overlay of own) (runeLite as any).overlayManager.add(overlay);
    service.registerHighlighter(highlighter);
    const order = (runeLite as any).overlayManager.sorted.map((overlay: Overlay) => overlay.getName()).filter((name: string) => /^Npc|^own/.test(name));
    assert.deepEqual(order, ["NpcOverlay", "own", "NpcMinimapOverlay", "own"], "under a plugin's own");
    service.unregisterHighlighter(highlighter);
    for (const overlay of own) (runeLite as any).overlayManager.remove(overlay);
    assert.equal(managed.length, before);
    const ask = () => given.drawOutline(tree(), 2, Color.RED, 0);
    ask();
    assert.equal(manager.locOutlines().length, 1);
    manager.widgetOverlays();
    assert.equal(manager.locOutlines().length, 0);
    ask();
    runeLite.leaveScene();
    assert.equal(manager.locOutlines().length, 0);
    const shared = readFileSync(require.resolve("../runelite/client/plugins/releaseApi.js"), "utf8");
    for (const [, key, path] of shared.matchAll(/"([^"]+)": \(\) => import\("(?:\.\.\/){3}([^"]+)"\)/g)) assert.equal(path.replace("../", ""), key.replace("../", ""));
    assert.match(shared, /"runelite\/client\/ui\/overlay\/outline\/ModelOutlineRenderer"/);
});

const LOOKS = [{ outlineRadius: 3, feather: 2, bounds: { x: 90, y: 440, width: 40, height: 50 } }, { outlineRadius: 1.9 }, { outlineRadius: 1, feather: 0, bounds: { x: -20, y: 590, width: 60, height: 40 } }];
const targets = () => LOOKS.map((look) => ({ trianglePoints: box(3210, 3212), color: 0xff0000, alpha: 1, ...look }));

test("WebGL draws each outline inside its bounds and the scene's", () => {
    const calls: unknown[] = [], uniforms: Record<string, unknown> = {};
    const chain: any = new Proxy({}, { get: (_, name) => name === "uniform" ? (key: string, value: unknown) => (uniforms[key] = value, chain)
        : name === "draw" ? () => { if ("u_color" in uniforms) calls.push([scissor, uniforms.u_outlineRadius, uniforms.u_feather]); delete uniforms.u_color; } : () => chain });
    let scissor: unknown = "clip";
    const app: any = new Proxy({ width: 800, height: 600, scissor: (...box: number[]) => { scissor = box; }, disable: (what: unknown) => { calls.push(["off", what]); } },
        { get: (own: any, name) => name in own ? own[name] : () => chain });
    const overlay = new InteractHighlightOverlay({ getTargets: targets });
    overlay.init({ app, sceneUniforms: {} });
    calls.length = 0;
    delete uniforms.u_color;
    overlay.draw(RenderPhase.PostPresent, [100, 0, 700, 600]);
    // From the bottom left: 440 + 50 down is 110 up.
    const clip = [100, 0, 700, 600];
    assert.deepEqual(calls.filter(([, width]: any) => width !== undefined && typeof width === "number" && width < 10),
        [[[100, 110, 30, 50], 3, 2], [clip, 1.9, -1], [[100, 0, 0, 10], 1, 0]]);
    assert.deepEqual(scissor, clip, "the next overlay has the whole scene again");
});

test("WebGPU draws each outline inside its bounds and the scene's", () => {
    const calls: unknown[] = [], written: number[][] = [];
    const device: any = new Proxy({
        createCommandEncoder: () => ({ beginRenderPass: () => new Proxy({}, { get: () => () => {} }), finish() {} }),
        createTexture: () => ({ createView: () => ({}), destroy() {} }),
        queue: { writeBuffer: (_b: unknown, _o: number, data: Float32Array) => { if (data.length === 8) written.push([...data.slice(6)]); }, submit() {} },
    }, { get: (own: any, name) => own[name] ?? (() => ({ destroy() {} })) });
    const layer = new InteractHighlightLayer({ canvas: { width: 800, height: 600 }, getInteractHighlightDrawTargets: targets } as any, device, "bgra8unorm", {}, {}, { layerOf: () => 0 } as any);
    layer.init();
    layer.update();
    assert.deepEqual(written.map(([radius, feather]) => [Math.round(radius * 10) / 10, feather]), [[3, 2], [1.9, -1], [1, 0]]);
    const pass: any = new Proxy({ setScissorRect: (...box: number[]) => calls.push(box), draw: () => calls.push("draw") }, { get: (own: any, name) => own[name] ?? (() => {}) });
    layer.drawScreen(pass, { x: 100, y: 0, width: 700, height: 600 });
    const clip = [100, 0, 700, 600];
    assert.deepEqual(calls, [[100, 440, 30, 50], "draw", clip, "draw"], "the last is left of the scene");
});

test("WebGPU frees the masks nothing needs, and outlines nothing while the UI is hidden", async () => {
    let count = 5, masks = 0;
    const formats = new Set<string>();
    const device: any = new Proxy({
        createCommandEncoder: () => ({ beginRenderPass: () => new Proxy({}, { get: () => () => {} }), finish() {} }),
        createTexture: ({ format }: any) => (masks++, formats.add(format), ((view) => ({ createView: () => view, destroy: () => (masks--, view.gone = true) }))({ gone: false })),
        createBindGroup: ({ entries }: any) => entries[0].resource,
        createRenderPipeline: ({ label, fragment }: any) => { if (label.includes("mask")) formats.add(fragment.targets[0].format); return {}; },
        queue: { writeBuffer() {}, submit() {} },
    }, { get: (own: any, name) => own[name] ?? (() => ({ destroy() {} })) });
    const layer = new InteractHighlightLayer({ canvas: { width: 800, height: 600 },
        getInteractHighlightDrawTargets: () => Array.from({ length: count }, () => targets()[0]) } as any, device, "bgra8unorm", {}, {}, { layerOf: () => 0 } as any);
    layer.init();
    const draws = () => {
        let draws = 0;
        layer.drawScreen(new Proxy({ draw: () => draws++, setBindGroup: (_: number, mask: any) => assert.ok(!mask.gone) }, { get: (own: any, name) => own[name] ?? (() => {}) }), { x: 0, y: 0, width: 800, height: 600 });
        return draws;
    };
    layer.update();
    assert.deepEqual([masks, draws(), formats.size], [5, 5, 1]);
    count = 2;
    for (let frame = 0; frame < 700; frame++) layer.update();
    assert.deepEqual([masks, draws()], [2, 2]);
    layer.update(true);
    assert.equal(draws(), 0);
    count = 0;
    for (let frame = 0; frame < 700; frame++) layer.update();
    assert.equal(masks, 0);
    count = 1;
    layer.update();
    assert.deepEqual([masks, draws()], [1, 1]);

    const { WebGPUOverlays } = await import("../render/webgpu/overlays/WebGPUOverlays");
    const passed: unknown[] = [], clip = { x: 4, y: 5, width: 6, height: 7 };
    const all = Object.assign(Object.create(WebGPUOverlays.prototype), {
        initialized: true, screen: { flush() {} }, renderer: { canvas: {} }, sceneClip: () => clip,
        interactHighlight: { drawScreen: (_pass: unknown, box: unknown) => passed.push(box) },
    });
    all.drawScreen({ setScissorRect() {} } as any);
    assert.deepEqual(passed, [clip]);
});

test("the hull of many points is the one of all of them", () => {
    let seed = 1;
    const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
    for (let round = 0; round < 200; round++) {
        // Round, flat and blocky clouds, with points that are the same.
        const wide = 1 + random() * 50, tall = round % 5 ? 1 + random() * 50 : 0.5, step = round % 3 ? 1 : 0.01;
        const points = Array.from({ length: 40 + round }, () => {
            const angle = random() * 7, far = Math.sqrt(random());
            return [Math.round(Math.cos(angle) * far * wide / step) * step, Math.round(Math.sin(angle) * far * tall / step) * step] as [number, number];
        });
        const hull = convexHull(points)?.points ?? [];
        const turn = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
        hull.forEach((from, i) => {
            const to = hull[(i + 1) % hull.length];
            assert.ok(points.some(([x, y]) => x === from[0] && y === from[1]));
            assert.ok(points.every((point) => turn(from as any, to as any, point) >= -1e-9), `round ${round}: a point is outside`);
            assert.ok(turn(from as any, to as any, hull[(i + 2) % hull.length] as any) > 0, `round ${round}: a corner too many`);
        });
        assert.ok(hull.length >= 3 || tall === 0.5, `round ${round}: no hull`);
    }
});
