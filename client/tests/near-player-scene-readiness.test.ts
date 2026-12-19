import assert from "node:assert/strict";
import { test } from "node:test";
import { ClientState } from "../game/ClientState";
import { MapManager } from "../game/MapManager";
import { getMapSquareId } from "../rs/map/MapFileIndex";

const id = getMapSquareId;
const square = (x: number, y: number) => ({ mapX: x, mapY: y, canRender: () => true, delete() {} });
function fixture() {
    const queued: number[] = [];
    const manager = new MapManager<any>(4, (x, y) => queued.push(id(x, y)));
    const update = (frame: number, x = 3240, y = 3240, baseX: number | undefined = 3180,
        baseY: number | undefined = 3180, range = 90) => manager.update(x, y,
        { getPosX: () => x, getPosZ: () => y } as any, frame, 1, baseX, baseY, 10, range);
    const add = (x: number, y: number) => manager.addMap(x, y, square(x, y));
    const near = [id(50, 50), id(50, 51), id(51, 50), id(51, 51)];
    return { manager, queued, update, add, near };
}

test("large views publish the complete near scene without waiting for far server-scene or padding squares", () => {
    const f = fixture();
    f.manager.setStreamingPolicy({ concurrency: 4, waitForVisible: false, preloadOffscreen: true, retainOffscreen: true });
    f.update(0);
    assert.equal(f.manager.isSceneReady(0), false);
    assert.equal(f.manager.hasPendingVisibleMapLoads(0), true);
    for (const n of f.near) f.add(n >> 8, n & 255);
    f.update(1);
    assert.equal(f.manager.isViewSquareReady(1), true, "the real loading UI's player square must be published");
    assert.equal(f.manager.isSceneReady(1), true, "camera and sparse prefetch readiness must not wait on distant work");
    assert.equal(f.manager.hasPendingMapLoads(1), true, "far maps must still stream");
    assert.equal(f.manager.hasPendingVisibleMapLoads(1), true, "visible distant terrain is not settled");
    assert.deepEqual(new Set(f.manager.visibleMaps.map(m => id(m.mapX, m.mapY))), new Set(f.near));
    const revision = f.manager.getGridRevision();
    f.add(49, 50); f.update(2);
    assert.ok(f.manager.visibleMaps.some(m => id(m.mapX, m.mapY) === id(49, 50)), "a far server-scene square joins when ready");
    assert.equal(f.manager.getGridRevision(), revision, "optional completion keeps the published grid");
});

test("a reduced visible scene settles independently of incomplete background preloads", () => {
    const f = fixture();
    f.manager.setStreamingPolicy({ concurrency: 4, waitForVisible: false, preloadOffscreen: true, retainOffscreen: true });
    f.update(0, 3240, 3240, 3180, 3180, 25);
    for (const n of f.near) f.add(n >> 8, n & 255);
    f.update(1, 3240, 3240, 3180, 3180, 25);
    assert.equal(f.manager.isSceneReady(1), true);
    assert.equal(f.manager.hasPendingMapLoads(1), true, "the background ring still needs loading");
    assert.equal(f.manager.hasPendingVisibleMapLoads(1), false, "background work must not delay quality recovery");
    const background = f.queued.find(map => !f.near.includes(map));
    assert.ok(background !== undefined, "at least one offscreen preload is queued");
    f.manager.deferFailedMapLoad(background >> 8, background & 255);
    assert.equal(f.manager.hasPendingVisibleMapLoads(1), false, "an offscreen worker retry cannot prevent quality recovery");

    const own = f.near[0];
    f.manager.removeMap(own >> 8, own & 255);
    f.manager.addMap(own >> 8, own & 255, { ...square(own >> 8, own & 255), farOnly: true });
    f.update(2, 3240, 3240, 3180, 3180, 25);
    assert.equal(f.manager.hasPendingVisibleMapLoads(2), true, "a near far-only mesh still needs full detail");
});

test("a short automatic terrain reduction keeps ready horizon maps for its recovery window", () => {
    const manager = new MapManager(4, () => {});
    const camera = { getPosX: () => 3239, getPosZ: () => 3204 } as any;
    const update = (frame: number, range: number, retainUntil?: number) => manager.update(
        3239, 3204, camera, frame, 1, 3152, 3152, MapManager.getSceneryPadding(range), range, retainUntil,
    );
    update(0, 90);
    const horizon = square(52, 50);
    for (const mapId of manager.getGridMapIdsSnapshot()) {
        const map = mapId === id(52, 50) ? horizon : square(mapId >> 8, mapId & 255);
        manager.addMap(map.mapX, map.mapY, map);
    }
    update(1, 90);
    assert.ok(manager.visibleMaps.includes(horizon));

    const regainUntil = performance.now() + 5000;
    update(2, 25, regainUntil);
    assert.equal(manager.visibleMaps.includes(horizon), false, "the requested terrain reduction culls immediately");
    assert.equal(manager.isMapInTargetGrid(52, 50), false, "retention does not widen streaming requests");
    assert.equal(manager.mapSquares.get(id(52, 50)), horizon, "the already-built region stays available");
    assert.equal(manager.isRetainedSceneryMap(id(52, 50)), true, "conservative shadows can skip the parked region");
    assert.equal(manager.isRetainedSceneryMap(id(50, 50)), false, "ordinary resident maps are not parked");
    update(3, 90, regainUntil);
    assert.ok(manager.visibleMaps.includes(horizon), "the recovered view reuses its ready horizon in the first frame");
    assert.equal(manager.isRetainedSceneryMap(id(52, 50)), false, "the restored map can immediately cast shadows again");

    update(4, 25, regainUntil);
    update(5, 25, performance.now() - 1);
    assert.equal(manager.mapSquares.has(id(52, 50)), false, "expired retention frees outer geometry without another range change");
    assert.equal(manager.isRetainedSceneryMap(id(52, 50)), false);

    update(6, 90);
    manager.addMap(52, 50, horizon);
    update(7, 90);
    update(8, 25);
    assert.equal(manager.mapSquares.has(id(52, 50)), false, "manual reductions use ordinary pruning");
});

test("HD's CPU limit issues only one terrain request until its slot is released", () => {
    const f = fixture();
    f.manager.setStreamingPolicy({ concurrency: 1, waitForVisible: false, preloadOffscreen: true, retainOffscreen: true });
    f.update(0);
    assert.equal(f.queued.length, 1);
    assert.ok(f.near.includes(f.queued[0]));
    f.update(1);
    assert.equal(f.queued.length, 1, "Wherever the player looks, inflight work is not re-queued");
    const [first] = f.queued;
    f.add(first >> 8, first & 255);
    f.update(2);
    assert.equal(f.queued.length, 2);
    assert.ok(f.near.includes(f.queued[1]));
});

test("disabling HD zone streaming waits for distant visible meshes, including far-only ones", () => {
    const f = fixture();
    f.manager.setStreamingPolicy({ concurrency: 4, waitForVisible: true, preloadOffscreen: true, retainOffscreen: true });
    f.update(0);
    for (const n of f.near) f.add(n >> 8, n & 255);
    f.update(1);
    assert.equal(f.manager.isViewSquareReady(1), false);
    assert.equal(f.manager.isWaitingForFullScene(1), true);
    assert.equal(f.manager.visibleMaps.length, 0, "An unfinished foreground grid is not presented");
    for (const n of f.manager.getGridMapIdsSnapshot()) {
        if (!f.near.includes(n)) f.manager.addMap(n >> 8, n & 255, { ...square(n >> 8, n & 255), farOnly: true });
    }
    f.update(2);
    assert.equal(f.manager.isViewSquareReady(2), true);
    assert.equal(f.manager.isWaitingForFullScene(2), false);
    assert.ok(f.manager.visibleMaps.some(map => map.farOnly), "A deliberately simplified far mesh completes its visible slot");
});

test("HD low memory releases completed offscreen preloads and keeps the visible grid ready", () => {
    const f = fixture();
    f.manager.setStreamingPolicy({ concurrency: 1, waitForVisible: false, preloadOffscreen: false, retainOffscreen: false });
    f.update(0);
    const targets = f.manager.getGridMapIdsSnapshot();
    for (const n of targets) f.add(n >> 8, n & 255);
    f.update(1);
    assert.ok(f.manager.mapSquares.size < targets.length, "No warm ring occupies browser memory");
    assert.equal(f.manager.isViewSquareReady(1), true);
    assert.equal(f.manager.hasPendingMapLoads(1), false, "Missing preloads are not treated as pending visible work");
    const before = f.queued.length;
    f.update(2);
    assert.equal(f.queued.length, before, "Low memory does not reload the evicted preloads");
});

test("a near square hidden by camera sorting still queues before distant foreground", () => {
    const f = fixture();
    f.manager.update(3240, 3240, { getPosX: () => 3150, getPosZ: () => 3150 } as any, 0, 1, 3180, 3180, 10, 90);
    assert.deepEqual(new Set(f.queued.slice(0,4)),new Set(f.near), "all four required near squares load before optional scenery");
});

test("a target scene arriving before player coordinates cannot publish an empty or old scene", () => {
    const f = fixture(); f.update(0);
    for (const n of f.manager.getGridMapIdsSnapshot()) f.add(n >> 8, n & 255);
    f.update(1);
    f.update(2, 3240, 3240, 2042, 3861);
    assert.equal(f.manager.isSceneReady(2), false);
    assert.equal(f.manager.isSquareReadyAt(2094,3913,2), false);
    // The next renderer update catches up with the network's new player position.
    f.update(3,2094,3913,2042,3861);
    const own = id(32,61); f.add(own >> 8,own & 255);
    f.update(4,2094,3913,2042,3861);
    assert.equal(f.manager.isSceneReady(4),false,"neighboring near squares must also be built");
});


test("near padding still gates publication at a server rebase edge", () => {
    const f = fixture();
    f.update(0, 3310, 3240, 3224, 3180, 90);
    for (const n of f.manager.getGridMapIdsSnapshot()) {
        if (n !== id(52,50) && n !== id(52,51)) f.add(n >> 8,n & 255);
    }
    f.update(1,3310,3240,3224,3180,90);
    assert.equal(f.manager.isViewSquareReady(1),false,"padding within the default near view must not leave visible holes");
    f.add(52,50); f.add(52,51);
    f.update(2,3310,3240,3224,3180,90);
    assert.equal(f.manager.isViewSquareReady(2),true);
});

test("unknown authoritative base preserves full requested-view readiness", () => {
    const f=fixture();
    const update=(frame:number)=>f.manager.update(3240,3240,{getPosX:()=>3240,getPosZ:()=>3240} as any,frame,2,undefined,undefined,0,90);
    update(0);
    for (const n of f.near) f.add(n >> 8,n & 255);
    update(1);
    assert.equal(f.manager.isSceneReady(1),false);
    for (const n of f.manager.getGridMapIdsSnapshot()) f.add(n >> 8,n & 255);
    update(2);
    assert.equal(f.manager.isSceneReady(2),true);
});


test("an optional failed square becomes required as the player walks toward it", () => {
    const oldNow=Date.now;let now=1000;Date.now=()=>now;
    try {
        const f=fixture();f.update(0);for(const n of f.near)f.add(n>>8,n&255);f.update(1);
        const far=id(49,50);f.manager.deferFailedMapLoad(49,50);
        f.update(2,3210,3240);assert.equal(f.manager.isSceneReady(2),false,"a failed square entering the near view cannot be ready");
        assert.equal(f.manager.isViewSquareReady(2),false,"the actual loading UI must wait for a newly required neighbor");
        assert.equal(f.manager.isSquareReadyAt(3199,3240,2),false,"the unbuilt optional square is not ready");assert.equal(f.manager.isSquareDrawnAt(3199,3240,2),false,"and the frame hold rejects it once the player stands in it");
        const calls=f.queued.filter(n=>n===far).length;now=1249;f.update(3,3210,3240);
        assert.equal(f.queued.filter(n=>n===far).length,calls,"required retries retain backoff");
        now=1250;f.update(4,3210,3240);assert.equal(f.queued.filter(n=>n===far).length,calls+1);
        f.add(49,50);f.add(49,51);f.update(5,3210,3240);
        assert.equal(f.manager.isSceneReady(5),true);assert.equal(f.manager.isSquareReadyAt(3199,3240,5),true);
    } finally {Date.now=oldNow}
});

test("a second teleport supersedes an unfinished target before it can publish", () => {
    const f=fixture();f.update(0);for(const n of f.near)f.add(n>>8,n&255);f.update(1);
    f.update(2,2094,3913,2042,3861);f.add(32,61);
    f.update(3,3100,3500,3048,3448);assert.equal(f.manager.isSceneReady(3),false);
    f.add(32,60);f.add(33,60);f.add(33,61);f.update(4,3100,3500,3048,3448);
    assert.equal(f.manager.isSquareReadyAt(2094,3913,4),false,"late previous-target work is not active");
    assert.equal(f.manager.isSceneReady(4),false);
    for(const n of f.manager.getGridMapIdsSnapshot())f.add(n>>8,n&255);f.update(5,3100,3500,3048,3448);
    assert.equal(f.manager.isSquareReadyAt(3100,3500,5),true);assert.equal(f.manager.isSquareReadyAt(2094,3913,5),false);
});

test("instance readiness still requires its own scene and excludes retained world/boat maps", () => {
    const old=ClientState.inInstance;const f=fixture();
    try{f.update(0);for(const n of f.near)f.add(n>>8,n&255);f.update(1);ClientState.inInstance=true;
        assert.equal(f.manager.isSceneReady(1),false);f.manager.cleanUp();
        f.manager.worldEntityMapIds.add(id(200,200));f.add(200,200);assert.equal(f.manager.isSceneReady(2),false);
        f.add(100,100);assert.equal(f.manager.isSceneReady(3),true);
    }finally{ClientState.inInstance=old}
});


test("low-end culling and a zero range retain a required own square",()=>{
    const old=MapManager.lowEnd;MapManager.lowEnd=true;
    try{const f=fixture();f.update(0,3240,3240,3180,3180,0);assert.equal(f.manager.isViewSquareReady(0),false);
        f.add(50,50);f.update(1,3240,3240,3180,3180,0);assert.equal(f.manager.isViewSquareReady(1),true);
        assert.ok(f.manager.getGridMapIdsSnapshot().includes(id(50,50)));
    }finally{MapManager.lowEnd=old}
});

test("low-end streaming includes visible diagonal regions when the full footprint fits the budget", t => {
    const oldLowEnd = MapManager.lowEnd;
    MapManager.lowEnd = true;
    t.after(() => { MapManager.lowEnd = oldLowEnd; });
    const camera = { getPosX: () => 3239, getPosZ: () => 3239 } as any;
    const requests: number[] = [];
    const manager = new MapManager(4, (x, y) => requests.push(id(x, y)));
    manager.setStreamingPolicy({ concurrency: 2, waitForVisible: false, preloadOffscreen: true, retainOffscreen: true });
    let frame = 0;
    for (const [budget, diagonalExpected] of [[16, true], [15, false]] as const) {
        manager.setMaxResidentMaps(budget);
        manager.update(3239, 3239, camera, frame++, 1, 3152, 3152, MapManager.getSceneryPadding(90), 90);
        assert.equal(manager.isMapInTargetGrid(52, 52), diagonalExpected);
        assert.equal(manager.gridMapCount, diagonalExpected ? budget : 19, "oversized footprints keep the existing circular target");
        assert.equal(requests.length, 2, "the requested regions still use the streaming concurrency limit");
    }
});

test("an unspecified view range keeps the entire target scene required",()=>{
    const f=fixture();const update=(n:number)=>f.manager.update(3240,3240,{getPosX:()=>3240,getPosZ:()=>3240} as any,n,1,3180,3180);
    update(0);for(const n of f.near)f.add(n>>8,n&255);update(1);assert.equal(f.manager.isViewSquareReady(1),false);
    for(const n of f.manager.getGridMapIdsSnapshot())if(!f.near.includes(n))f.manager.addInvalidMap(n>>8,n&255);
    update(2);assert.equal(f.manager.isViewSquareReady(2),true,"known absent cache regions do not block readiness");
});

test("walking toward an unbuilt neighbour keeps drawing; a teleport is held until its near group is built", () => {
    const f = fixture();
    // A phone: 12 tiles of view, so a neighbour is asked for only as it comes into view.
    const at = (frame: number, x: number, y: number, baseX = 3152, baseY = 3152) => f.update(frame, x, y, baseX, baseY, 12);
    at(0, 3232, 3232);
    f.add(50, 50);
    at(1, 3232, 3232);
    assert.equal(f.manager.isViewSquareReady(1), true);
    assert.equal(f.manager.isSquareDrawnAt(3232, 3232, 1), true);

    // 10 tiles from the east edge: square 51,50 is now required and not built.
    for (let x = 3236; x < 3254; x += 4) at(2, x, 3232);
    at(2, 3254, 3232);
    assert.ok(f.queued.includes(id(51, 50)), "the neighbour starts building");
    assert.equal(f.manager.isViewSquareReady(2), false, "the loading box still waits for the near group");
    assert.equal(f.manager.isSquareDrawnAt(3254, 3232, 2), true, "but the player's square is drawn: no frame hold");
    assert.ok(f.manager.visibleMaps.some(m => id(m.mapX, m.mapY) === id(50, 50)), "and it is what the frame draws");
    f.add(51, 50);
    at(3, 3254, 3232);
    assert.equal(f.manager.isViewSquareReady(3), true);
    assert.ok(f.manager.visibleMaps.some(m => id(m.mapX, m.mapY) === id(51, 50)), "the neighbour joins when built");

    // A teleport to an unbuilt square: nothing of it can be drawn, so the last frame is held.
    at(4, 2976, 3360, 2880, 3304);
    assert.equal(f.manager.isSquareDrawnAt(2976, 3360, 4), false, "the destination is not drawn yet");
    f.add(46, 52);
    at(5, 2976, 3360, 2880, 3304);
    assert.equal(f.manager.isSquareDrawnAt(2976, 3360, 5), true, "drawn once its near group is built");

    // A teleport inside the drawn square, next to an unbuilt neighbour (5 tiles from the west
    // edge): the own square is drawn, but the jump is held until the neighbour is built.
    assert.equal(f.manager.isSquareDrawnAt(2949, 3360, 5), false,
        "WebGL asks before the frame's update: the jump already counts, so that frame is not drawn and kept");
    assert.equal(f.manager.isSquareDrawnAt(2978, 3361, 5), true, "a step is not a jump");
    at(6, 2949, 3360, 2880, 3304);
    assert.equal(f.manager.isSquareDrawnAt(2949, 3360, 6), false, "a jump waits for its near group");
    f.add(45, 52);
    at(7, 2949, 3360, 2880, 3304);
    assert.equal(f.manager.isSquareDrawnAt(2949, 3360, 7), true);
    // A short teleport whose near group is already built is not held at all.
    at(8, 2976, 3360, 2880, 3304);
    assert.equal(f.manager.isSquareDrawnAt(2976, 3360, 8), true, "nothing to wait for");
});
