import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createMinimapGeometry } from "../game/scene/minimapProjection";
import {
    arrowHeadPolygon,
    type BankPickupHint,
    computeOffMinimapArrow,
    computeTeleportPulseRings,
    computeTracerIndex,
    directionChanges,
    drawWorldMapPath,
    findFirstTeleportOrigin,
    type OverlayTileStyle,
    PathMinimapOverlay,
    PathTileOverlay,
    projectOffCircleEdge,
    setTargetMarkerCanvasForTest,
    shortestPathMarkerUrl,
    SPRITE_ITEM_ID,
    SPRITE_STRIDE,
    TELEPORT_PULSE_MAX_ALPHA,
    TELEPORT_PULSE_PERIOD_MS,
    TELEPORT_PULSE_STROKE_WIDTH,
    TRACER_STEP_MS,
    TRACER_WINDOW_TILES,
} from "../game/plugins/shortestpath/ShortestPathOverlays";
import {
    BANK_CURRENTTAB_VARBIT,
    BANK_GROUP,
    BANK_ITEMS_CHILD,
    BankItemHighlightOverlay,
    type BankHighlightSource,
    clipRect,
    MAX_BANK_TAB,
} from "../game/plugins/shortestpath/overlay/BankItemHighlightOverlay";
import type { HighlightWidgetManager, HighlightWidgetNode } from "../game/plugins/shortestpath/overlay/TeleportHighlightOverlay";
import { packWorldPoint as p, unpackWorldPlane, unpackWorldX, unpackWorldY } from "../game/plugins/shortestpath/WorldPointUtil";

type DrawLog = {
    polygons: { points: [number, number][]; fill: [number, number, number, number] }[];
    polylines: { points: [number, number][]; width: number; stroke: [number, number, number, number]; closed: boolean }[];
    rects: { x: number; y: number; w: number; h: number; color: [number, number, number, number] }[];
    textures: { key: string; x: number; y: number; w: number; h: number }[];
};

function makeRenderer() {
    const log: DrawLog = { polygons: [], polylines: [], rects: [], textures: [] };
    const texMap = new Map<string, { tex: object; w: number; h: number; key: string }>();
    const renderer: any = {
        drawPolygon(points: [number, number][], fill: [number, number, number, number]) {
            log.polygons.push({ points, fill });
        },
        drawPolyline(points: [number, number][], width: number, stroke: [number, number, number, number], closed: boolean) {
            log.polylines.push({ points, width, stroke, closed });
        },
        drawRect(x: number, y: number, w: number, h: number, color: [number, number, number, number]) {
            log.rects.push({ x, y, w, h, color });
        },
        createTextureFromCanvas(key: string, canvas: { width: number; height: number }) {
            let entry = texMap.get(key);
            if (!entry) {
                entry = { tex: {}, w: canvas.width, h: canvas.height, key };
                texMap.set(key, entry);
            }
            return entry;
        },
        drawTexture(tex: { key: string }, x: number, y: number, w: number, h: number) {
            log.textures.push({ key: tex.key, x, y, w, h });
        },
    };
    return { renderer, log };
}

function makeOverlayContext(renderer: any, itemImage?: (itemId: number, qty: number, outline: number) => any) {
    return {
        renderer,
        fontLoader: (() => undefined) as any,
        sprite: () => undefined,
        itemImage,
        place: () => undefined,
    } as any;
}

function makePlugin(opts: {
    style: OverlayTileStyle;
    path: { packed: number; transport?: number }[];
    targets?: number[];
    player?: { x: number; y: number; plane: number };
    minimap?: any;
    transports?: { origin?: number; destination?: number; displayInfo?: string; type?: { isTeleport?: boolean } }[];
    settings?: Record<string, unknown>;
    bankPickupHint?: BankPickupHint | null;
    done?: boolean;
    unreachable?: boolean;
}) {
    const player = opts.player ?? { x: 3200, y: 3200, plane: 0 };
    const settings: Record<string, unknown> = {
        drawTiles: true,
        drawMinimap: true,
        drawMap: true,
        drawTransports: false,
        drawCollisionMap: false,
        pathStyle: opts.style,
        colourPath: 0xffff0000,
        colourPathCalculating: 0xff0000ff,
        colourText: 0xffffffff,
        colourTeleportPulse: 0xffffaa00,
        showTeleportPulse: false,
        showTileCounter: "DISABLED",
        tileCounterStep: 1,
        showTransportInfo: false,
        showBankPickupInfo: false,
        showUnreachableText: false,
        unreachableText: "Unreachable",
        ...opts.settings,
    };
    const path = opts.path.map((s) => ({ packed: s.packed, transport: s.transport ?? -1 }));
    const targets = opts.targets ?? (path.length > 0 ? [path[path.length - 1].packed] : []);
    return {
        isStarted: () => true,
        isLoggedIn: () => true,
        isDone: () => opts.done ?? true,
        isPathUnreachable: () => opts.unreachable ?? false,
        setting: (k: string) => settings[k],
        pathColor: () => 0xffff0000,
        playerTile: () => player,
        transports: opts.transports ?? [],
        usableTransports: new Set<number>(),
        debugMap: null,
        getBankPickupHint: () => opts.bankPickupHint ?? null,
        activeSearch: {
            start: path[0]?.packed ?? p(player.x, player.y, player.plane),
            targets,
            path,
            result: null,
            cancel: () => {},
        },
        toLocalInstance: (packed: number) => [{ x: unpackWorldX(packed), y: unpackWorldY(packed), plane: unpackWorldPlane(packed) }],
        toWorld: (x: number, y: number, plane: number) => p(x, y, plane),
        getClient: () => ({
            sceneGeometry: {
                tileHeight: () => 0,
                worldToScreen: (x: number, _h: number, y: number) => [100 + (x - 3200) * 32, 300 - (y - 3200) * 32],
            },
            minimapGeometry: opts.minimap,
        }),
    } as any;
}

// --- 1. Pure geometry helpers ---
{
    assert.equal(directionChanges(p(3200, 3200, 0), p(3201, 3200, 0), p(3202, 3200, 0)), false, "straight East has no turn");
    assert.equal(directionChanges(p(3200, 3200, 0), p(3201, 3200, 0), p(3201, 3201, 0)), true, "East -> North is a turn");

    const head = arrowHeadPolygon(0, 0, 20, 0, 12);
    assert.ok(head && head.length === 3, "arrowhead has 3 vertices");
    assert.deepEqual(head[0], [20, 0], "tip sits at (x2, y2)");
    assert.equal(Math.round(head[1][0]), 8, "base sits `size` behind tip");
    assert.equal(Math.round(head[2][0]), 8, "both base wings share x");
    assert.equal(Math.round(Math.abs(head[1][1] - head[2][1])), 12, "base width equals `size`");
    assert.equal(arrowHeadPolygon(5, 5, 5, 5, 12), undefined, "zero-length segment produces no arrowhead");

    assert.equal(computeTracerIndex(10, 0), 0);
    assert.equal(computeTracerIndex(10, TRACER_STEP_MS), 1);
    assert.equal(computeTracerIndex(10, TRACER_STEP_MS * 10), 0, "wraps around path length");
    assert.equal(computeTracerIndex(200, TRACER_STEP_MS * TRACER_WINDOW_TILES), 0, "caps wrap at TRACER_WINDOW_TILES");
}

// --- 2. All 6 TileStyle dispatch paths ---
// L-shaped path: 3 steps East (3200..3203, 3200), then 2 steps North (3203, 3201..3202) -> 6 tiles, 1 turn at index 3.
const lPath = [
    { packed: p(3200, 3200, 0) },
    { packed: p(3201, 3200, 0) },
    { packed: p(3202, 3200, 0) },
    { packed: p(3203, 3200, 0) },
    { packed: p(3203, 3201, 0) },
    { packed: p(3203, 3202, 0) },
];

{
    // TILES
    const { renderer, log } = makeRenderer();
    const overlay = new PathTileOverlay(makePlugin({ style: "TILES", path: lPath }));
    overlay.signature();
    overlay.draw(makeOverlayContext(renderer));
    assert.equal(log.polygons.length, 6, "TILES fills one quad per path tile");
    assert.equal(log.polylines.length, 0, "TILES emits no line strokes");
}

{
    // LINES
    const { renderer, log } = makeRenderer();
    const overlay = new PathTileOverlay(makePlugin({ style: "LINES", path: lPath }));
    overlay.signature();
    overlay.draw(makeOverlayContext(renderer));
    assert.equal(log.polylines.length, 5, "LINES emits one segment per step");
    assert.equal(log.polygons.length, 0, "LINES emits no arrowheads");
}

{
    // ARROW_LINE
    const { renderer, log } = makeRenderer();
    const overlay = new PathTileOverlay(makePlugin({ style: "ARROW_LINE", path: lPath }));
    overlay.signature();
    overlay.draw(makeOverlayContext(renderer));
    assert.equal(log.polylines.length, 5, "ARROW_LINE emits one segment per step");
    // Direction changes at index 3 (segment 2->3) + end at index 5 (segment 4->5) => 2 arrowheads.
    assert.equal(log.polygons.length, 2, "ARROW_LINE emits arrowheads only at turns and destination");
    assert.ok(log.polygons.every((poly) => poly.points.length === 3), "each arrowhead is a triangle");
}

{
    // TURN_MARKERS
    const { renderer, log } = makeRenderer();
    const overlay = new PathTileOverlay(makePlugin({ style: "TURN_MARKERS", path: lPath }));
    overlay.signature();
    overlay.draw(makeOverlayContext(renderer));
    // Marked tiles: start (0), turn (3), end (5) => 3 tile quads + 2 outgoing arrowheads = 5 filled polygons;
    // plus 1 destination ring polyline.
    assert.equal(log.polygons.length, 5, "TURN_MARKERS draws 3 tile fills + 2 directional arrowheads");
    assert.equal(log.polylines.length, 1, "TURN_MARKERS draws destination ring");
    assert.equal(log.polylines[0].closed, true, "destination ring is closed");
}

{
    // TRACER
    let clock = 0;
    const plugin = makePlugin({ style: "TRACER", path: lPath });
    const overlay = new PathTileOverlay(plugin, { now: () => clock });

    const sig0 = overlay.signature();
    const r0 = makeRenderer();
    overlay.draw(makeOverlayContext(r0.renderer));
    assert.equal(r0.log.polylines.length, 5, "TRACER draws faint underlying polyline");
    assert.equal(r0.log.polygons.length, 2, "TRACER draws moving dot + directional arrowhead");

    clock = TRACER_STEP_MS * 2;
    const sig2 = overlay.signature();
    assert.notEqual(sig2, sig0, "TRACER signature advances as wall clock progresses");
    const r2 = makeRenderer();
    overlay.draw(makeOverlayContext(r2.renderer));
    assert.equal(r2.log.polygons.length, 2, "TRACER still draws dot + arrowhead at step 2");
    assert.notDeepEqual(r2.log.polygons[0].points[0], r0.log.polygons[0].points[0], "tracer dot moved along the path");
}

{
    // SPRITE_MARKERS (15 tiles => markers at 0, 10, and destination 14)
    const longPath = Array.from({ length: 15 }, (_, i) => ({ packed: p(3200 + i, 3200, 0) }));
    assert.equal(SPRITE_STRIDE, 10);

    // Fallback (no itemImage): draws fallback dot polygons + destination ring
    const rFallback = makeRenderer();
    const ovFallback = new PathTileOverlay(makePlugin({ style: "SPRITE_MARKERS", path: longPath }));
    ovFallback.signature();
    ovFallback.draw(makeOverlayContext(rFallback.renderer));
    assert.equal(rFallback.log.polygons.length, 3, "SPRITE_MARKERS fallback draws 3 markers (0, 10, 14)");
    assert.equal(rFallback.log.polylines.length, 1, "SPRITE_MARKERS draws destination ring");

    // With itemImage: draws real item texture via GLRenderer
    const rSprite = makeRenderer();
    const ovSprite = new PathTileOverlay(makePlugin({ style: "SPRITE_MARKERS", path: longPath }));
    ovSprite.signature();
    ovSprite.draw(makeOverlayContext(rSprite.renderer, (id) => (id === SPRITE_ITEM_ID ? { width: 36, height: 32 } : undefined)));
    assert.equal(rSprite.log.textures.length, 3, "SPRITE_MARKERS draws 3 item textures (0, 10, 14)");
    assert.equal(rSprite.log.textures[0].w, 36, "non-destination sprite is 1x");
    assert.equal(rSprite.log.textures[2].w, 54, "destination sprite is 1.5x");
    assert.equal(rSprite.log.polylines.length, 1, "destination ring still drawn with item sprites");
}

// --- 3. World map target marker.png + ARROW_LINE on world map ---
{
    const markerPath = join(process.cwd(), "game", "plugins", "shortestpath", "assets", "marker.png");
    assert.equal(existsSync(markerPath), true, "game/plugins/shortestpath/assets/marker.png exists on disk");
    const bytes = readFileSync(markerPath);
    // PNG magic header
    assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "valid PNG header");
    // IHDR width/height (37x37)
    assert.equal(bytes.readUInt32BE(16), 37, "marker.png width is 37");
    assert.equal(bytes.readUInt32BE(20), 37, "marker.png height is 37");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    assert.equal(
        sha256,
        "01195cbe18973ee5971560d94c2c1a21fb4407fc092ab3da2bd26c8bb994f041",
        "marker.png matches upstream v1.23.1 byte-for-byte",
    );

    const prevPublicUrl = process.env.PUBLIC_URL;
    process.env.PUBLIC_URL = "/game/";
    assert.equal(shortestPathMarkerUrl(), "/game/shortestpath/marker.png", "respects PUBLIC_URL");
    if (prevPublicUrl === undefined) delete process.env.PUBLIC_URL;
    else process.env.PUBLIC_URL = prevPublicUrl;

    const makeWorldMapCtx = (renderer: any) => ({
        renderer,
        bounds: { x: 0, y: 0, w: 800, h: 600 },
        pixelsPerTileX: 4,
        pixelsPerTileY: 4,
        worldToScreen: (wx: number, wy: number) => ({ x: 200 + (wx - 3200) * 4, y: 300 - (wy - 3200) * 4 }),
    } as any);

    // Without loaded marker canvas: falls back to diamond polyline
    setTargetMarkerCanvasForTest(null);
    const rFallback = makeRenderer();
    drawWorldMapPath(makePlugin({ style: "TILES", path: lPath }), makeWorldMapCtx(rFallback.renderer));
    assert.equal(rFallback.log.textures.length, 0, "no texture drawn before marker loads");
    assert.equal(rFallback.log.polylines.length, 1, "diamond fallback drawn while marker loads");
    assert.equal(rFallback.log.polylines[0].points.length, 4);

    // With loaded marker canvas: draws marker.png texture centered on target
    setTargetMarkerCanvasForTest({ width: 37, height: 37 } as any);
    const rLoaded = makeRenderer();
    drawWorldMapPath(makePlugin({ style: "TILES", path: lPath }), makeWorldMapCtx(rLoaded.renderer));
    assert.equal(rLoaded.log.textures.length, 1, "draws marker.png texture on target");
    assert.equal(rLoaded.log.textures[0].key, "shortestpath:marker");
    assert.equal(rLoaded.log.textures[0].w, 37);
    assert.equal(rLoaded.log.textures[0].h, 37);
    assert.equal(rLoaded.log.polylines.length, 0, "diamond fallback is NOT drawn once marker.png is loaded");

    // World map ARROW_LINE draws compressed straight runs with arrowheads
    const rArrow = makeRenderer();
    drawWorldMapPath(makePlugin({ style: "ARROW_LINE", path: lPath }), makeWorldMapCtx(rArrow.renderer));
    assert.equal(rArrow.log.polylines.length, 2, "L-path compresses into 2 straight segments on world map");
    assert.equal(rArrow.log.polygons.length, 1, "segment >= 10px gets an arrowhead (East run is 12px, North run is 8px)");
    assert.equal(rArrow.log.textures.length, 1, "target marker still drawn in ARROW_LINE mode");
    setTargetMarkerCanvasForTest(null);
}

// --- 4. Off-minimap directional arrow ---
{
    // Pure circle-edge projection math
    const inside = projectOffCircleEdge(100, 100, 72, 120, 100, 6);
    assert.equal(inside.edge, false, "point within radius-padding is inside");
    const eastEdge = projectOffCircleEdge(100, 100, 72, 300, 100, 6);
    assert.equal(eastEdge.edge, true, "far East point clamps to edge");
    assert.ok(Math.abs(eastEdge.x - 166) < 0.01 && Math.abs(eastEdge.y - 100) < 0.01, "clamped to centerX + (radius - padding)");
    assert.ok(Math.abs(eastEdge.angle - 0) < 1e-6, "angle points East (0 rad)");

    // Real createMinimapGeometry: circle of radius 72 centered at (200, 100), scale 1
    const centerX = 200, centerY = 100, radius = 72;
    const now = 1000;
    const minimap = createMinimapGeometry({
        plane: 0,
        scale: 1,
        worldX: 3200,
        worldY: 3200,
        centerX,
        centerY,
        project: (relX, relY) => ({ x: centerX + relX, y: centerY + relY }),
        contains: (x, y) => Math.hypot(x - centerX, y - centerY) <= radius,
        now,
    });

    // All waypoints inside minimap => NO arrow
    const nearPath = [
        { packed: p(3200, 3200, 0) },
        { packed: p(3202, 3200, 0) },
        { packed: p(3205, 3200, 0) },
    ];
    assert.equal(
        computeOffMinimapArrow(
            nearPath.map((s) => ({ x: unpackWorldX(s.packed), y: unpackWorldY(s.packed), plane: 0 })),
            0,
            minimap,
        ),
        undefined,
        "no off-minimap arrow when all waypoints are inside",
    );
    const rNear = makeRenderer();
    const ovNear = new PathMinimapOverlay(makePlugin({ style: "TILES", path: nearPath, minimap }), { now: () => now + 10 });
    ovNear.signature();
    ovNear.draw(makeOverlayContext(rNear.renderer));
    assert.equal(rNear.log.polygons.length, 3, "only the 3 tile squares drawn when path stays inside minimap");
    assert.equal(rNear.log.polylines.length, 0, "no arrow outline when inside minimap");

    // Path exits minimap to the East (tile 3225 is 100px right of center > 72px radius)
    const farEastPath = [
        { packed: p(3200, 3200, 0) },
        { packed: p(3210, 3200, 0) },
        { packed: p(3225, 3200, 0) },
    ];
    const arrow = computeOffMinimapArrow(
        farEastPath.map((s) => ({ x: unpackWorldX(s.packed), y: unpackWorldY(s.packed), plane: 0 })),
        0,
        minimap,
    );
    assert.ok(arrow, "off-minimap arrow computed when path exits minimap");
    assert.ok(Math.abs(arrow.angle) < 0.05, `arrow angle points East, got ${arrow.angle}`);
    assert.ok(arrow.x > centerX + 55 && arrow.x < centerX + radius, `arrow anchored near East rim, got x=${arrow.x}`);
    assert.equal(arrow.points.length, 3, "arrow is a triangle");

    const rFar = makeRenderer();
    const ovFar = new PathMinimapOverlay(makePlugin({ style: "TILES", path: farEastPath, minimap }), { now: () => now + 10 });
    ovFar.signature();
    ovFar.draw(makeOverlayContext(rFar.renderer));
    // 2 visible tile squares (3200, 3210) + 1 off-minimap arrow triangle
    assert.equal(rFar.log.polygons.length, 3, "draws 2 visible squares + 1 off-minimap arrow");
    assert.equal(rFar.log.polygons[2].points.length, 3, "last polygon is the directional arrow triangle");
    assert.equal(rFar.log.polylines.length, 1, "off-minimap arrow has dark outline");

    // Empty path (still calculating) with an off-minimap target to the North
    const rTargetOnly = makeRenderer();
    const ovTargetOnly = new PathMinimapOverlay(
        makePlugin({ style: "TILES", path: [], targets: [p(3200, 3230, 0)], minimap }),
        { now: () => now + 10 },
    );
    ovTargetOnly.signature();
    ovTargetOnly.draw(makeOverlayContext(rTargetOnly.renderer));
    assert.equal(rTargetOnly.log.polygons.length, 1, "draws off-minimap arrow toward target even before path arrives");
    assert.equal(rTargetOnly.log.polygons[0].points.length, 3);
}

// --- 5. Teleport pulse (upstream PathTileOverlay.drawTeleportPulseOnce / drawTeleportPulse) ---
{
    assert.equal(TELEPORT_PULSE_PERIOD_MS, 1400, "pulse period matches upstream 1400ms");
    assert.equal(TELEPORT_PULSE_MAX_ALPHA, 170, "pulse max alpha matches upstream 170/255");
    assert.equal(TELEPORT_PULSE_STROKE_WIDTH, 2.2, "pulse stroke width matches upstream 2.2f");

    const transports = [
        { type: { isTeleport: false } }, // 0: non-teleport (e.g. agility shortcut)
        { type: { isTeleport: true } },  // 1: teleport spell
        { type: { isTeleport: true } },  // 2: second teleport
    ];
    const tpPath = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3201, 3200, 0), transport: 0 }, // non-teleport edge from 3200 -> 3201
        { packed: p(3210, 3210, 0), transport: 1 }, // first teleport edge from 3201 -> 3210
        { packed: p(3220, 3220, 0), transport: 2 }, // second teleport edge from 3210 -> 3220
    ];
    assert.equal(
        findFirstTeleportOrigin(tpPath, transports),
        p(3201, 3200, 0),
        "selects origin tile of the first teleport edge, skipping non-teleport transports",
    );
    assert.equal(
        findFirstTeleportOrigin(
            [
                { packed: p(3200, 3200, 0), transport: -1 },
                { packed: p(3201, 3200, 0), transport: 0 },
            ],
            transports,
        ),
        undefined,
        "returns undefined when no teleport exists on path",
    );

    // Pure ring geometry & alpha decay checks
    const unitQuad: [number, number][] = [
        [100, 200],
        [120, 200],
        [120, 220],
        [100, 220],
    ];
    const pulseColor = 0xffffaa00;
    const rings0 = computeTeleportPulseRings(unitQuad, 0, pulseColor);
    assert.equal(rings0.length, 2, "emits 2 staggered rings at t=0");
    assert.ok(Math.abs(rings0[0].scale - 1.0) < 1e-6, "ring 0 starts at scale 1.0");
    assert.ok(Math.abs(rings0[1].scale - 2.3) < 1e-6, "ring 1 is staggered half a period ahead (scale 2.3)");
    assert.ok(Math.abs(rings0[0].alpha - 170 / 255) < 1e-6, "ring 0 starts at alpha 170/255");
    assert.ok(Math.abs(rings0[1].alpha - 85 / 255) < 1e-6, "ring 1 starts at alpha 85/255");
    assert.deepEqual(rings0[0].points, unitQuad, "scale 1.0 preserves tile quad vertices");
    // Center is (110, 210); half-size is 10; at scale 2.3 half-size is 23 => [87..133, 187..233]
    assert.ok(Math.abs(rings0[1].points[0][0] - 87) < 1e-6 && Math.abs(rings0[1].points[0][1] - 187) < 1e-6);

    const rings350 = computeTeleportPulseRings(unitQuad, 350, pulseColor);
    assert.equal(rings350.length, 2);
    assert.ok(Math.abs(rings350[0].scale - 1.65) < 1e-6, "ring 0 expands to 1.65 at quarter period");
    assert.ok(Math.abs(rings350[1].scale - 2.95) < 1e-6, "ring 1 expands to 2.95 at three-quarter period");
    assert.ok(rings350[0].alpha < rings0[0].alpha, "ring 0 alpha decays linearly over time");
    assert.ok(rings350[1].alpha < rings0[1].alpha, "ring 1 alpha decays linearly over time");
    assert.ok(Math.abs(rings350[0].alpha - Math.round(170 * 0.75) / 255) < 1e-6);
    assert.ok(Math.abs(rings350[1].alpha - Math.round(170 * 0.25) / 255) < 1e-6);

    // PathTileOverlay integration: first step is a teleport, showTeleportPulse = true
    const firstStepTeleportPath = [
        { packed: p(3200, 3200, 0) },
        { packed: p(3210, 3210, 0), transport: 1 },
        { packed: p(3211, 3210, 0) },
        { packed: p(3220, 3220, 0), transport: 2 },
    ];
    let clock = 0;
    const pulsePlugin = makePlugin({
        style: "TILES",
        path: firstStepTeleportPath,
        transports,
        settings: {
            showTeleportPulse: true,
            colourTeleportPulse: 0xff33aaee,
            showTransportInfo: false, // pulse must still draw even when transport info is off
        },
    });
    const pulseOverlay = new PathTileOverlay(pulsePlugin, { now: () => clock });
    const sig0 = pulseOverlay.signature();
    const r0 = makeRenderer();
    pulseOverlay.draw(makeOverlayContext(r0.renderer));
    assert.equal(r0.log.polylines.length, 2, "emits 2 diamond ring polylines for the first teleport only");
    assert.equal(r0.log.polylines[0].points.length, 4, "each pulse ring is a 4-vertex tile diamond");
    assert.equal(r0.log.polylines[0].closed, true, "pulse ring polyline is closed");
    assert.equal(r0.log.polylines[0].width, TELEPORT_PULSE_STROKE_WIDTH);
    // Verify colourTeleportPulse RGB channels (0x33, 0xaa, 0xee) and alpha decay
    assert.ok(Math.abs(r0.log.polylines[0].stroke[0] - 0x33 / 255) < 1e-4);
    assert.ok(Math.abs(r0.log.polylines[0].stroke[1] - 0xaa / 255) < 1e-4);
    assert.ok(Math.abs(r0.log.polylines[0].stroke[2] - 0xee / 255) < 1e-4);
    assert.ok(Math.abs(r0.log.polylines[0].stroke[3] - 170 / 255) < 1e-4);
    assert.ok(Math.abs(r0.log.polylines[1].stroke[3] - 85 / 255) < 1e-4);

    // Advance wall clock: signature changes, rings scale out and alpha decays
    clock = 350;
    const sig350 = pulseOverlay.signature();
    assert.notEqual(sig350, sig0, "PathTileOverlay.signature() changes over time while teleport pulse is active");
    const r350 = makeRenderer();
    pulseOverlay.draw(makeOverlayContext(r350.renderer));
    assert.equal(r350.log.polylines.length, 2);
    assert.ok(r350.log.polylines[0].stroke[3] < r0.log.polylines[0].stroke[3], "ring 0 alpha decreases as clock advances");
    const span = (pts: [number, number][]) => Math.max(...pts.map(([x]) => x)) - Math.min(...pts.map(([x]) => x));
    assert.ok(span(r350.log.polylines[0].points) > span(r0.log.polylines[0].points), "ring 0 expands as clock advances");

    // Disabled when showTeleportPulse = false
    let offClock = 0;
    const offOverlay = new PathTileOverlay(
        makePlugin({
            style: "TILES",
            path: firstStepTeleportPath,
            transports,
            settings: { showTeleportPulse: false },
        }),
        { now: () => offClock },
    );
    const offSig0 = offOverlay.signature();
    const rOff = makeRenderer();
    offOverlay.draw(makeOverlayContext(rOff.renderer));
    assert.equal(rOff.log.polylines.length, 0, "no pulse rings when showTeleportPulse is false");
    offClock = 350;
    assert.equal(offOverlay.signature(), offSig0, "signature stays stable when showTeleportPulse is false");

    // No teleport on path => no pulse rings even when showTeleportPulse = true
    const noTpOverlay = new PathTileOverlay(
        makePlugin({
            style: "TILES",
            path: [
                { packed: p(3200, 3200, 0) },
                { packed: p(3201, 3200, 0), transport: 0 },
                { packed: p(3202, 3200, 0) },
            ],
            transports,
            settings: { showTeleportPulse: true },
        }),
        { now: () => 100 },
    );
    noTpOverlay.signature();
    const rNoTp = makeRenderer();
    noTpOverlay.draw(makeOverlayContext(rNoTp.renderer));
    assert.equal(rNoTp.log.polylines.length, 0, "no pulse rings when path has no teleport step");
}

// --- 6. BankItemHighlightOverlay (upstream BankItemHighlightOverlay.java) ---
{
    assert.equal(BANK_GROUP, 12, "BANK_GROUP matches InterfaceID.BANKMAIN");
    assert.equal(BANK_ITEMS_CHILD, 12, "BANK_ITEMS_CHILD matches InterfaceID.Bankmain.ITEMS");
    assert.equal(MAX_BANK_TAB, 9, "MAX_BANK_TAB is 9");
    assert.equal(BANK_CURRENTTAB_VARBIT, 4150, "BANK_CURRENTTAB_VARBIT matches VarbitID.BANK_CURRENTTAB");

    // Pure clipRect checks
    const bounds = { x: 50, y: 100, w: 300, h: 200 }; // y: 100..300
    assert.deepEqual(clipRect({ x: 60, y: 120, w: 36, h: 32 }, bounds), { x: 60, y: 120, w: 36, h: 32 });
    assert.equal(clipRect({ x: 60, y: 50, w: 36, h: 32 }, bounds), null, "item scrolled completely above container is clipped out");
    assert.equal(clipRect({ x: 60, y: 310, w: 36, h: 32 }, bounds), null, "item scrolled completely below container is clipped out");
    assert.deepEqual(
        clipRect({ x: 60, y: 285, w: 36, h: 32 }, bounds),
        { x: 60, y: 285, w: 36, h: 15 },
        "partially visible item at bottom edge is clamped to container bounds",
    );

    const CYAN = 0xff00ffff;
    const makeBankSource = (opts: {
        enabled?: boolean;
        color?: number;
        bankItemIds?: number[];
        currentTab?: number;
        container?: HighlightWidgetNode | undefined;
    }): BankHighlightSource => {
        const manager: HighlightWidgetManager = {
            findWidget(groupId: number, fileId: number) {
                if (groupId === BANK_GROUP && fileId === BANK_ITEMS_CHILD) return opts.container;
                return undefined;
            },
        };
        const ids = new Set(opts.bankItemIds ?? []);
        return {
            getClient: () => ({
                widgetManager: manager,
                varManager: {
                    getVarbit: (id: number) => (id === BANK_CURRENTTAB_VARBIT ? (opts.currentTab ?? 0) : 0),
                },
            }),
            getBankPickupItemIds: () => ids,
            getOptions: () => ({
                enabled: opts.enabled ?? true,
                color: opts.color ?? CYAN,
            }),
        };
    };

    const bankContainer: HighlightWidgetNode = {
        uid: (BANK_GROUP << 16) | BANK_ITEMS_CHILD,
        _absX: 50,
        _absY: 100,
        _absWidth: 300,
        _absHeight: 200,
        children: [
            // Visible matching item (Varrock teleport tablet: 8007)
            { itemId: 8007, _absX: 60, _absY: 110, _absWidth: 36, _absHeight: 32 },
            // Non-matching item (Coins: 995)
            { itemId: 995, _absX: 104, _absY: 110, _absWidth: 36, _absHeight: 32 },
            // Scrolled completely above container (Law rune: 563)
            { itemId: 563, _absX: 60, _absY: 40, _absWidth: 36, _absHeight: 32 },
            // Scrolled completely below container (Law rune: 563)
            { itemId: 563, _absX: 104, _absY: 320, _absWidth: 36, _absHeight: 32 },
            // Partially scrolled at bottom edge (Law rune: 563)
            { itemId: 563, _absX: 148, _absY: 288, _absWidth: 36, _absHeight: 32 },
            // Hidden matching item (should be ignored)
            { itemId: 8007, hidden: true, _absX: 192, _absY: 110, _absWidth: 36, _absHeight: 32 },
        ],
    };

    // 6a. Highlights matching visible bank items in cyan, clipping scrolled-out items
    const bankOverlay = new BankItemHighlightOverlay(
        makeBankSource({ bankItemIds: [8007, 563], currentTab: 0, container: bankContainer }),
    );
    const sigA = bankOverlay.signature();
    assert.ok(sigA.length > 0, "BankItemHighlightOverlay produces non-empty signature when items match");
    assert.equal(bankOverlay.signature(), sigA, "BankItemHighlightOverlay signature is deterministic");

    const rBank = makeRenderer();
    const rects = bankOverlay.draw(makeOverlayContext(rBank.renderer));
    assert.equal(rects.length, 2, "draws 2 matching visible/clipped bank items (skips scrolled-out & hidden)");
    assert.deepEqual(rects[0], { x: 60, y: 110, w: 36, h: 32 }, "fully visible item rect preserved");
    assert.deepEqual(rects[1], { x: 148, y: 288, w: 36, h: 12 }, "partially scrolled item clipped to container bottom (y=300)");
    assert.equal(rBank.log.rects.length, 2, "emits 25% alpha fill rect per highlighted bank item");
    assert.equal(rBank.log.polylines.length, 2, "emits 2px outline polyline per highlighted bank item");
    assert.equal(rBank.log.polylines[0].width, 2);
    assert.equal(rBank.log.polylines[0].closed, true);
    // Verify cyan (0, 1, 1) stroke and 25% alpha fill
    assert.deepEqual(rBank.log.polylines[0].stroke, [0, 1, 1, 1]);
    assert.deepEqual(rBank.log.rects[0].color, [0, 1, 1, 0.25]);

    // 6b. Tab 9 (last bank tab) still draws; tab > 9 (potion storage = 15) draws nothing
    const tab9Overlay = new BankItemHighlightOverlay(
        makeBankSource({ bankItemIds: [8007], currentTab: 9, container: bankContainer }),
    );
    assert.equal(tab9Overlay.resolveTargets().length, 1, "tab 9 (MAX_BANK_TAB) still highlights bank items");

    const potionStorageOverlay = new BankItemHighlightOverlay(
        makeBankSource({ bankItemIds: [8007, 563], currentTab: 15, container: bankContainer }),
    );
    assert.equal(potionStorageOverlay.signature(), "", "empty signature when BANK_CURRENTTAB > 9 (potion storage)");
    const rPotion = makeRenderer();
    assert.deepEqual(potionStorageOverlay.draw(makeOverlayContext(rPotion.renderer)), []);
    assert.equal(rPotion.log.rects.length, 0);
    assert.equal(rPotion.log.polylines.length, 0);

    // 6c. Disabled, empty bankItemIds, or hidden/missing 12:13 container draw nothing
    const disabledBank = new BankItemHighlightOverlay(
        makeBankSource({ enabled: false, bankItemIds: [8007], container: bankContainer }),
    );
    assert.equal(disabledBank.signature(), "", "empty signature when disabled");
    assert.deepEqual(disabledBank.draw(makeOverlayContext(makeRenderer().renderer)), []);

    const emptyIdsBank = new BankItemHighlightOverlay(
        makeBankSource({ bankItemIds: [], container: bankContainer }),
    );
    assert.equal(emptyIdsBank.signature(), "", "empty signature when bankItemIds is empty");
    assert.deepEqual(emptyIdsBank.draw(makeOverlayContext(makeRenderer().renderer)), []);

    const hiddenContainerBank = new BankItemHighlightOverlay(
        makeBankSource({ bankItemIds: [8007], container: { ...bankContainer, hidden: true } }),
    );
    assert.equal(hiddenContainerBank.signature(), "", "empty signature when bank container 12:13 is hidden");

    const missingContainerBank = new BankItemHighlightOverlay(
        makeBankSource({ bankItemIds: [8007], container: undefined }),
    );
    assert.equal(missingContainerBank.signature(), "", "empty signature when bank container 12:13 is missing");
}

// --- 7. PathTileOverlay bank-pickup world label (upstream commit 7132de3) ---
{
    const bankTile = p(3202, 3200, 0);
    // Bank visit path has two consecutive steps on the bank tile (CARRIED -> BANKED)
    // followed by a teleport from the bank tile.
    const bankVisitPath = [
        { packed: p(3200, 3200, 0) },
        { packed: p(3201, 3200, 0) },
        { packed: bankTile }, // pre-bank step (CARRIED)
        { packed: bankTile }, // post-bank step (BANKED)
        { packed: p(3210, 3210, 0), transport: 0 }, // teleport after banking
    ];
    const bankTransports = [
        { displayInfo: "Varrock Teleport", type: { isTeleport: true } },
    ];
    const hint: BankPickupHint = { tile: bankTile, label: "Pick up: Varrock teleport" };

    // 7a. Draws bank-pickup label ONCE at the bank visit tile when showTransportInfo is true
    const ovBankLabel = new PathTileOverlay(
        makePlugin({
            style: "TILES",
            path: bankVisitPath,
            transports: bankTransports,
            bankPickupHint: hint,
            settings: { showTransportInfo: true, colourText: 0xffffffff },
        }),
    );
    const sig = ovBankLabel.signature();
    const parsed = JSON.parse(sig) as [unknown, [string, number, number, number, number][]];
    const texts = parsed[1];
    const pickupTexts = texts.filter(([t]) => t === hint.label);
    assert.equal(pickupTexts.length, 1, "bank-pickup label is drawn exactly ONCE even with duplicate bank tile steps");
    assert.equal(pickupTexts[0][3], 0xffffffff, "bank-pickup label uses colourText");
    // By default (showBankPickupInfo = false), pickup label suppresses the transport hint on the bank tile
    assert.equal(
        texts.filter(([t]) => t === "Varrock Teleport").length,
        0,
        "default transport hint on bank tile is suppressed while showBankPickupInfo is false",
    );
    // Ensure draw() executes cleanly with texts present
    const rLabel = makeRenderer();
    ovBankLabel.draw(makeOverlayContext(rLabel.renderer));

    // 7b. When showBankPickupInfo is true, both pickup label and transport hint are drawn (stacked)
    const ovBoth = new PathTileOverlay(
        makePlugin({
            style: "TILES",
            path: bankVisitPath,
            transports: bankTransports,
            bankPickupHint: hint,
            settings: { showTransportInfo: true, showBankPickupInfo: true, colourText: 0xffffffff },
        }),
    );
    const bothTexts = (JSON.parse(ovBoth.signature()) as [unknown, [string, number, number, number, number][]])[1];
    assert.equal(bothTexts.filter(([t]) => t === hint.label).length, 1, "pickup label drawn once");
    assert.equal(bothTexts.filter(([t]) => t === "Varrock Teleport").length, 1, "transport hint also drawn when showBankPickupInfo is true");

    // 7c. Does NOT draw when showTransportInfo is false
    const ovInfoOff = new PathTileOverlay(
        makePlugin({
            style: "TILES",
            path: bankVisitPath,
            transports: bankTransports,
            bankPickupHint: hint,
            settings: { showTransportInfo: false },
        }),
    );
    const infoOffTexts = (JSON.parse(ovInfoOff.signature()) as [unknown, [string, number, number, number, number][]])[1];
    assert.equal(infoOffTexts.length, 0, "no bank-pickup label when showTransportInfo is false");

    // 7d. Does NOT draw when getBankPickupHint() is null
    const ovNoHint = new PathTileOverlay(
        makePlugin({
            style: "TILES",
            path: [{ packed: p(3200, 3200, 0) }, { packed: p(3201, 3200, 0) }],
            bankPickupHint: null,
            settings: { showTransportInfo: true },
        }),
    );
    const noHintTexts = (JSON.parse(ovNoHint.signature()) as [unknown, [string, number, number, number, number][]])[1];
    assert.equal(noHintTexts.length, 0, "no bank-pickup label when getBankPickupHint() is null");

    // 7e. Does NOT draw when search is still running or path is unreachable
    const ovNotDone = new PathTileOverlay(
        makePlugin({
            style: "TILES",
            path: bankVisitPath,
            bankPickupHint: hint,
            done: false,
            settings: { showTransportInfo: true },
        }),
    );
    assert.equal((JSON.parse(ovNotDone.signature()) as [unknown, unknown[]])[1].length, 0, "no bank-pickup label before search is done");

    const ovUnreachable = new PathTileOverlay(
        makePlugin({
            style: "TILES",
            path: bankVisitPath,
            bankPickupHint: hint,
            unreachable: true,
            settings: { showTransportInfo: true },
        }),
    );
    assert.equal((JSON.parse(ovUnreachable.signature()) as [unknown, unknown[]])[1].length, 0, "no bank-pickup label when path is unreachable");
}

console.log("shortest-path-overlays: all assertions passed");
