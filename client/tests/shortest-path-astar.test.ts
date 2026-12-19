import { strict as assert } from "node:assert";
import test from "node:test";
import { packWorldPoint as p } from "../game/plugins/shortestpath/WorldPointUtil";
import { CollisionMap } from "../game/plugins/shortestpath/pathfinder/CollisionMap";
import { SearchSession, type PathSearchRequest } from "../game/plugins/shortestpath/pathfinder/PathSearch";
import type { PathTransport } from "../game/plugins/shortestpath/pathfinder/PathfinderConfig";
import { packRegionPosition, SplitFlagMap } from "../game/plugins/shortestpath/pathfinder/SplitFlagMap";
import { WorkerSearchBackend, type ShortestPathWorkerRequest } from "../game/plugins/shortestpath/pathfinder/WorkerSearchBackend";

// Two planes, with no open edges crossing out of the region.
const data = new Uint8Array(4096);
for (let i = 0; i < 8192; i++) {
    const edges = ((i & 63) < 63 ? 2 : 0) | ((i & 4032) < 4032 ? 1 : 0);
    data[i >> 1] |= edges << ((i & 1) * 4);
}
const map = new CollisionMap(new SplitFlagMap(new Map([
    [packRegionPosition(50, 50), data], [packRegionPosition(50, 59), data],
])));
const tile = (x: number, y = 10, plane = 0) => p(3200 + x, 3200 + y, plane);
const edge = (origin: number, destination: number, duration: number, index = 0): PathTransport => ({
    origin, destination, duration, index, additionalCost: 0, delayedVisit: false,
    differentialCost: 0, isTeleport: origin === -1, maxWildernessLevel: 20,
});
const base: PathSearchRequest = {
    start: tile(3), targets: [tile(60)], avoidWilderness: true, unreachableTargetDistance: 0,
    collisionAwareBlockedTargets: true, calculationCutoffMillis: 1000, transports: [],
    transportDestinations: [], useAStar: true,
};

test("A* settles fewer nodes and matches 256 walking costs with legal adjacent steps", () => {
    const session = new SearchSession();
    for (let i = 0; i < 256; i++) {
        const request = { ...base, start: tile(i % 16, i >> 4), targets: [tile(60, 35)] };
        const legacy = session.create(map, { ...request, useAStar: false }).run();
        const route = session.create(map, request).run();
        assert.equal(route.reached, true);
        assert.equal(route.cost, legacy.cost);
        assert(route.nodesChecked < legacy.nodesChecked);
        for (let j = 1; j < route.path.length; j++) {
            assert(map.ordinaryWalkingNeighbors(route.path[j - 1].packed).includes(route.path[j].packed));
        }
    }
});

test("reverse labels permit detours away from the target and stairs across planes", () => {
    const session = new SearchSession();
    const transports = [edge(tile(0), tile(58, 10, 1), 2), edge(tile(59, 10, 1), tile(60), 1, 1)];
    const route = session.create(map, { ...base, transports }).run();
    assert.equal(route.cost, 7);
    assert.deepEqual(route.path.filter(s => s.transport >= 0).map(s => s.transport), [0, 1]);
    assert.equal(session.create(map, base).run().cost, 57);
    assert.equal(session.create(map, { ...base, targets: [tile(1), tile(60)] }).run().cost, 2);
    assert.equal(session.create(map, { ...base, targets: [tile(64)], unreachableTargetDistance: 1 }).run().cost, 60);
});

test("banked teleports require a paid visit and changed costs invalidate target labels", () => {
    const session = new SearchSession();
    const request = { ...base, bankedTransports: [edge(-1, tile(60), 3)], bankLocations: [tile(5)] };
    const route = session.create(map, { ...request, bankVisitCost: 4 }).run();
    assert.equal(route.cost, 9);
    assert.deepEqual(route.path.filter(s => s.banked).map(s => s.packed), [tile(5), tile(60)]);
    assert.equal(session.create(map, { ...request, bankVisitCost: 60 }).run().cost, 57);
    assert.equal(session.create(map, { ...request, bankLocations: [] }).run().cost, 57);
});

test("deep Wilderness cannot use a level 20 teleport, and searches can be cancelled", () => {
    const session = new SearchSession();
    const request = { ...base, start: p(3205, 3790, 0), transports: [edge(-1, tile(60), 1)] };
    assert.equal(session.create(map, request).run().reached, false);
    const search = session.create(map, base);
    search.cancel();
    assert.equal(search.run().terminationReason, "CANCELLED");
});

test("the worker reuses only identical transport snapshots, including after cancellation", () => {
    const messages: ShortestPathWorkerRequest[] = [];
    const original = globalThis.Worker;
    try {
        globalThis.Worker = class {
            postMessage(message: ShortestPathWorkerRequest) { messages.push(message); }
            terminate() {}
        } as unknown as typeof Worker;
        const backend = new WorkerSearchBackend("map.zip");
        const listener = { progress() {}, done() {} };
        backend.search(base, listener)();
        backend.search({ ...base, start: tile(5), useAStar: false }, listener);
        backend.search({ ...base, bankLocations: [tile(4)] }, listener);
        assert.deepEqual(messages.map(m => m.type), ["init", "search", "cancel", "repeat", "search"]);
        const repeat = messages[3];
        assert(repeat.type === "repeat");
        assert.equal(repeat.options.start, tile(5));
        assert.equal(repeat.options.useAStar, false);
        assert(!("transports" in repeat.options));
        backend.dispose();
    } finally {
        globalThis.Worker = original;
    }
});

test("the whistle threshold still lets a competing landing site win", () => {
    const whistle = { ...edge(-1, tile(60), 5), delayedVisit: true, additionalCost: 15, differentialCost: 15 };
    const flight = { ...edge(tile(23), tile(60), 5, 1), delayedVisit: true };
    const request = { ...base, transports: [whistle, flight] };
    const session = new SearchSession();
    const legacy = session.create(map, { ...request, useAStar: false }).run();
    const route = session.create(map, request).run();
    assert.equal(legacy.cost, 25);
    assert.deepEqual(route.path, legacy.path);
});

test("a disconnected teleport still competes for the closest reachable tile", () => {
    const split = data.slice();
    for (let y = 0; y < 64; y++) split[y * 32 + 15] &= ~0x20;
    const islands = new CollisionMap(new SplitFlagMap(new Map([
        [packRegionPosition(50, 50), split], [packRegionPosition(52, 50), data],
    ])));
    const target = tile(60, 10, 1), landing = tile(128, 10, 1);
    const request = { ...base, targets: [target], transports: [edge(tile(50), target, 1), edge(-1, landing, 1, 1)] };
    const session = new SearchSession();
    const route = session.create(islands, request).run();
    assert.equal(route.terminationReason, "SEARCH_EXHAUSTED");
    assert.equal(route.path[route.path.length - 1].packed, landing);
    assert.deepEqual(route.path, session.create(islands, { ...request, useAStar: false }).run().path);
});

test("exhausting a sealed region does not allocate duplicate walking arrivals", () => {
    const split = data.slice();
    for (let y = 0; y < 64; y++) split[y * 32 + 15] &= ~0x20;
    const sealed = new CollisionMap(new SplitFlagMap(new Map([[packRegionPosition(50, 50), split]])));
    const result = new SearchSession().create(sealed, base).run();
    assert.equal(result.terminationReason, "SEARCH_EXHAUSTED");
    // Uniform Chebyshev costs can improve earlier arrivals, but almost all
    // adjacent candidates on the closed side should be rejected before allocation.
    assert(result.nodesChecked < 2 * 32 * 64, String(result.nodesChecked));
});

test("delayed transports cannot settle on a missing plane in a visited region", () => {
    const target = tile(30, 10, 2);
    const request = { ...base, targets: [target], transportDestinations: [target],
        transports: [{ ...edge(base.start, target, 3), delayedVisit: true }] };
    const session = new SearchSession();
    const legacy = session.create(map, { ...request, useAStar: false }).run();
    const route = session.create(map, request).run();
    assert.equal(route.reached, false);
    assert.deepEqual(route.path, legacy.path);
});
