import { AStarFrontier } from "./AStarFrontier";
import type { AStarSession } from "./AStarHeuristic";
import {
    distanceBetween,
    EUCLIDEAN_SQUARED_DISTANCE_METRIC,
    MANHATTAN_DISTANCE_METRIC,
    packWorldPoint,
    UNDEFINED,
    unpackWorldPlane,
    unpackWorldX,
    unpackWorldY,
} from "../WorldPointUtil";
import { avoidWilderness, type CollisionMap } from "./CollisionMap";
import {
    abstractKindFromWildernessLevel,
    IntDeque,
    IntMinHeap,
    maxWildernessLevelOf,
    NO_NODE,
    NodeGraph,
    type PathStep,
} from "./NodeGraph";
import {
    DEFAULT_BANK_VISIT_COST,
    EMPTY_BANK_LOCATIONS,
    EMPTY_TRANSPORT_MAP,
    EMPTY_TRANSPORTS,
    isUsableAtWildernessLevel,
    type PathfinderConfig,
    type PathTransport,
} from "./PathfinderConfig";
import { TargetGoals } from "./TargetGoals";
import { VisitedTiles } from "./VisitedTiles";
import { anyInWilderness, isInLevel20Wilderness, isInLevel30Wilderness, isInWilderness } from "./WildernessChecker";

export type PathTerminationReason = "TARGET_REACHED" | "CUTOFF_REACHED" | "SEARCH_EXHAUSTED" | "CANCELLED";

export type PathfinderResult = {
    readonly start: number;
    readonly reached: boolean;
    readonly target: number;
    readonly path: PathStep[];
    readonly cost: number;
    readonly nodesChecked: number;
    readonly transportsChecked: number;
    readonly elapsedMillis: number;
    readonly terminationReason: PathTerminationReason;
};

const INT_MAX = 2147483647;
const ORDINAL: readonly [number, number][] = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/**
 * Shortest Path's legacy Pathfinder (the default backend): a breadth-first search over walking
 * tiles, with transports on a cost-ordered heap that wins ties, so a transport strictly cheaper
 * than walking claims its destination first. Supports the 2-layer CARRIED -> BANKED state space
 * when `bankLocations` and banked transports/teleports are supplied. Runs in slices (`runFor`) so
 * a Web Worker can post the partial path and take a cancel between them.
 */
export class Pathfinder {
    readonly targets: ReadonlySet<number>;
    private readonly map: CollisionMap;
    private readonly goals: TargetGoals;
    private readonly hasViableGoal: boolean;
    private readonly graph = new NodeGraph(1 << 14);
    private readonly boundary = new IntDeque(4096);
    private readonly astar?: AStarFrontier;
    private readonly pending: IntMinHeap;
    private readonly visited: VisitedTiles;
    private readonly targetInWilderness: boolean;
    private readonly bankedTransports: ReadonlyMap<number, readonly PathTransport[]>;
    private readonly bankedTeleports: readonly PathTransport[];
    private readonly bankLocations: ReadonlySet<number>;
    private readonly bankVisitCost: number;
    private readonly hasBankRouting: boolean;
    private readonly traversable = new Array<boolean>(8).fill(false);
    private started = false;
    private startTime = 0;
    private lastProgress = 0;
    private finished = false;
    private cancelled = false;
    private bestLastNode = NO_NODE;
    private bestRemainingDistance = INT_MAX;
    private bestTravelledDistance = INT_MAX;
    private bestX = INT_MAX;
    private bestY = INT_MAX;
    private shortestAcceptedNode = NO_NODE;
    private shortestAcceptedTarget = UNDEFINED;
    private reachedTarget = UNDEFINED;
    private terminationReason: PathTerminationReason | null = null;
    private nodesChecked = 0;
    private transportsChecked = 0;
    private result: PathfinderResult | null = null;
    /**
     * Teleports allowed per BankVisitState (0 = CARRIED, 1 = BANKED): 0 all (e.g. Chronicle),
     * 20 most (e.g. Varrock Teleport), 30 some (e.g. Amulet of glory), 31 none.
     */
    private readonly wildernessLevel = [31, 31];

    constructor(private readonly config: PathfinderConfig, readonly start: number, targets: Iterable<number>, session?: AStarSession) {
        this.targets = new Set(targets);
        this.map = config.map;
        this.goals = TargetGoals.resolve(config, start, this.targets);
        this.hasViableGoal = this.goals.hasViableGoal();
        // Legacy resolves proximity across multiple targets in travel-cost order.
        // Preserve that ordering and its closest-reachable fallback.
        if (session && this.hasViableGoal && !(this.targets.size > 1 && config.unreachableTargetDistance > 0)) {
            const h = session.prepare(config, this.goals.goals, start);
            if (h && Number.isFinite(h.carried.estimate(start))) this.astar = new AStarFrontier(this.graph, h);
        }
        this.pending = new IntMinHeap(this.graph, 256);
        this.visited = new VisitedTiles(this.map.flags);
        this.targetInWilderness = anyInWilderness(this.targets);
        this.bankedTransports = config.bankedTransports ?? EMPTY_TRANSPORT_MAP;
        this.bankedTeleports = config.bankedTeleports ?? EMPTY_TRANSPORTS;
        this.bankLocations = config.bankLocations ?? EMPTY_BANK_LOCATIONS;
        this.bankVisitCost = Math.max(0, config.bankVisitCost ?? DEFAULT_BANK_VISIT_COST);
        this.hasBankRouting = this.bankLocations.size > 0
            && (this.bankedTransports.size > 0 || this.bankedTeleports.length > 0);
    }

    isDone(): boolean { return this.finished; }

    cancel(): void { this.cancelled = true; }

    /** Runs the whole search. */
    run(): PathfinderResult {
        while (!this.runFor(Infinity));
        return this.result!;
    }

    /** Searches for up to `millis`; true once finished. */
    runFor(millis: number): boolean {
        if (this.finished) return true;
        if (!this.started) {
            this.started = true;
            this.startTime = this.lastProgress = now();
            const root = this.graph.createStart(this.start);
            if (this.astar) this.astar.add(root);
            else this.boundary.addFirst(root);
        }
        const sliceEnd = now() + millis;
        let checks = 0;
        while (!this.cancelled && this.hasViableGoal && (this.astar ? !this.astar.isEmpty() : !this.boundary.isEmpty() || !this.pending.isEmpty())) {
            if ((++checks & 1023) === 0 && now() >= sliceEnd) return false;
            if (this.step()) break;
        }
        this.finish();
        return true;
    }

    /** One node; true when the search must stop. */
    private poll(): number {
        if (this.astar) {
            const node = this.astar.poll();
            if (node === NO_NODE) return NO_NODE;
            // Delayed transports bypass the visited check when queued. Apply
            // the same map bounds and settlement check as the legacy heap.
            if (this.graph.isTransport(node) && this.visited.getNode(node, this.graph)) return NO_NODE;
            this.visited.setNode(node, this.graph);
            return node;
        }
        const graph = this.graph;
        const boundaryHead = this.boundary.peekFirst();
        const pendingHead = this.pending.peek();
        let node: number;
        // On a cost tie the pending heap wins: a queued transport strictly cheaper than walking must
        // claim its destination before an equal-cost boundary node can emit a walking edge to it.
        if (pendingHead !== NO_NODE && (boundaryHead === NO_NODE || graph.compareCost(pendingHead) <= graph.nodeCost(boundaryHead))) {
            node = this.pending.poll();
            // Transports and bank-visit transitions claim their (tile, banked) when dequeued:
            // the cheapest wins, duplicates drop here.
            const packed = graph.packed(node);
            const banked = graph.isBanked(node);
            if (this.visited.get(packed, banked)) return NO_NODE;
            this.visited.set(packed, banked);
        } else {
            node = this.boundary.pollFirst();
        }
        return node;
    }

    private step(): boolean {
        const graph = this.graph;
        const node = this.poll();
        if (node === NO_NODE) return false;

        const nodeIsTile = graph.isTile(node);
        const nodePacked = nodeIsTile ? graph.packed(node) : UNDEFINED;
        const banked = graph.isBanked(node);
        if (nodeIsTile) {
            this.updateWildernessLevel(nodePacked, banked);
            if (this.goals.goals.has(nodePacked)) {
                this.bestLastNode = node;
                this.reachedTarget = nodePacked;
                if (this.shortestAcceptedNode !== NO_NODE) {
                    this.bestLastNode = this.shortestAcceptedNode;
                    this.reachedTarget = this.shortestAcceptedTarget;
                }
                this.terminationReason = "TARGET_REACHED";
                return true;
            }
            if (this.updateBestPathWhenUnreachable(node, nodePacked)) this.lastProgress = now();
            this.updateCustomPathWhenUnreachable(node, nodePacked);
        }

        // The cutoff counts time without progress towards the target.
        if (now() - this.lastProgress > this.config.calculationCutoffMillis) {
            this.terminationReason = "CUTOFF_REACHED";
            return true;
        }

        this.addNeighbors(node, nodeIsTile, nodePacked, banked);
        return false;
    }

    private enqueueWalk(id: number): void {
        if (this.astar) {
            this.astar.add(id);
        } else {
            this.visited.setNode(id, this.graph);
            this.boundary.addLast(id);
        }
        this.nodesChecked++;
    }

    private addNeighbors(node: number, nodeIsTile: boolean, nodePacked: number, banked: boolean): void {
        if (banked) {
            this.addBankedNeighbors(node, nodeIsTile, nodePacked);
            return;
        }
        const graph = this.graph;
        const neighbors = this.map.getNeighbors(node, this.visited, this.config, this.wildernessLevel[0],
            this.targetInWilderness, graph, this.astar);
        for (const neighbor of neighbors) {
            const neighborIsTile = graph.isTile(neighbor);
            if (nodeIsTile && neighborIsTile && avoidWilderness(this.config, nodePacked, graph.packed(neighbor), this.targetInWilderness)) {
                continue;
            }
            if (graph.isTransport(neighbor)) {
                // Queued by cost; marked visited when dequeued, so a pricier queued transport can't
                // shadow a cheaper route found later.
                (this.astar ?? this.pending).add(neighbor);
                this.transportsChecked++;
            } else {
                this.enqueueWalk(neighbor);
            }
        }
        if (nodeIsTile && this.hasBankRouting && this.bankLocations.has(nodePacked) && !this.visited.get(nodePacked, true)) {
            (this.astar ?? this.pending).add(graph.createBankVisit(nodePacked, node, this.bankVisitCost));
        }
    }

    private addBankedNeighbors(node: number, nodeIsTile: boolean, nodePacked: number): void {
        const graph = this.graph;
        if (!nodeIsTile) {
            const sourceTile = graph.getClosestTilePosition(node);
            const maxWildernessLevel = maxWildernessLevelOf(graph.abstractKind(node));
            this.enqueueBankedTeleports(node, sourceTile, maxWildernessLevel, this.config.teleports);
            this.enqueueBankedTeleports(node, sourceTile, maxWildernessLevel, this.bankedTeleports);
            return;
        }

        const x = unpackWorldX(nodePacked), y = unpackWorldY(nodePacked), z = unpackWorldPlane(nodePacked);
        const inherited = graph.isTransport(node) && graph.isDelayedVisit(node) ? graph.differentialCost(node) : 0;
        this.enqueueBankedLocalTransports(node, inherited, this.config.transports.get(nodePacked));
        this.enqueueBankedLocalTransports(node, inherited, this.bankedTransports.get(nodePacked));

        const kind = abstractKindFromWildernessLevel(this.wildernessLevel[1]);
        if (!this.visited.getAbstract(kind, true)) {
            const abs = graph.createAbstract(kind, node, true);
            this.enqueueWalk(abs);
        }

        const map = this.map;
        const t = this.traversable;
        if (map.isBlocked(x, y, z)) {
            const westBlocked = map.isBlocked(x - 1, y, z);
            const eastBlocked = map.isBlocked(x + 1, y, z);
            const southBlocked = map.isBlocked(x, y - 1, z);
            const northBlocked = map.isBlocked(x, y + 1, z);
            t[0] = !westBlocked;
            t[1] = !eastBlocked;
            t[2] = !southBlocked;
            t[3] = !northBlocked;
            t[4] = !map.isBlocked(x - 1, y - 1, z) && !westBlocked && !southBlocked;
            t[5] = !map.isBlocked(x + 1, y - 1, z) && !eastBlocked && !southBlocked;
            t[6] = !map.isBlocked(x - 1, y + 1, z) && !westBlocked && !northBlocked;
            t[7] = !map.isBlocked(x + 1, y + 1, z) && !eastBlocked && !northBlocked;
        } else {
            const w = map.w(x, y, z);
            const e = map.e(x, y, z);
            const s = map.s(x, y, z);
            const n = map.n(x, y, z);
            t[0] = w;
            t[1] = e;
            t[2] = s;
            t[3] = n;
            t[4] = s && map.w(x, y - 1, z) && w && map.s(x - 1, y, z);
            t[5] = s && map.e(x, y - 1, z) && e && map.s(x + 1, y, z);
            t[6] = n && map.w(x, y + 1, z) && w && map.n(x - 1, y, z);
            t[7] = n && map.e(x, y + 1, z) && e && map.n(x + 1, y, z);
        }

        for (let i = 0; i < 8; i++) {
            const [dx, dy] = ORDINAL[i];
            const neighbor = packWorldPoint(x + dx, y + dy, z);
            if (this.visited.get(neighbor, true) || this.astar?.skipWalk(node, neighbor, true)) continue;
            if (t[i]) {
                if (avoidWilderness(this.config, nodePacked, neighbor, this.targetInWilderness)) continue;
                this.enqueueWalk(graph.createTile(neighbor, node, true));
            } else if (Math.abs(dx + dy) === 1 && map.isBlocked(x + dx, y + dy, z)) {
                this.enqueueBankedBlockedOrigin(node, nodePacked, neighbor, this.config.transports.get(neighbor));
                this.enqueueBankedBlockedOrigin(node, nodePacked, neighbor, this.bankedTransports.get(neighbor));
            }
        }
    }

    private enqueueBankedLocalTransports(node: number, inherited: number, list: readonly PathTransport[] | undefined): void {
        if (!list) return;
        const graph = this.graph;
        for (const transport of list) {
            if (!transport.delayedVisit && this.visited.get(transport.destination, true)) continue;
            const chainPenalty = transport.delayedVisit && inherited > 0 ? inherited : 0;
            (this.astar ?? this.pending).add(graph.createTransport(transport.destination, node, transport.duration,
                transport.additionalCost + chainPenalty, transport.delayedVisit,
                transport.delayedVisit ? transport.differentialCost : 0, transport, true));
            this.transportsChecked++;
        }
    }

    private enqueueBankedTeleports(node: number, sourceTile: number, maxWildernessLevel: number, list: readonly PathTransport[]): void {
        const graph = this.graph;
        for (const transport of list) {
            if (!transport.delayedVisit && this.visited.get(transport.destination, true)) continue;
            if (!isUsableAtWildernessLevel(transport, maxWildernessLevel)) continue;
            if (avoidWilderness(this.config, sourceTile, transport.destination, this.targetInWilderness)) continue;
            (this.astar ?? this.pending).add(graph.createTransport(transport.destination, node, transport.duration,
                transport.additionalCost, transport.delayedVisit,
                transport.delayedVisit ? transport.differentialCost : 0, transport, true));
            this.transportsChecked++;
        }
    }

    private enqueueBankedBlockedOrigin(node: number, nodePacked: number, neighbor: number, list: readonly PathTransport[] | undefined): void {
        if (!list) return;
        for (const transport of list) {
            if (!isUsableAtWildernessLevel(transport, this.wildernessLevel[1]) || this.visited.get(transport.origin, true)) continue;
            if (avoidWilderness(this.config, nodePacked, transport.origin, this.targetInWilderness)) continue;
            this.enqueueWalk(this.graph.createTile(transport.origin, node, true));
            return;
        }
    }

    /**
     * Towards an unreachable target, favour the closest reachable tile: the least squared Euclidean
     * distance, then the least travelled, then the least x, then the least y.
     */
    private updateBestPathWhenUnreachable(node: number, packed: number): boolean {
        let update = false;
        const travelled = this.graph.nodeCost(node);
        const x = unpackWorldX(packed);
        const y = unpackWorldY(packed);
        for (const target of this.targets) {
            const remaining = distanceBetween(target, packed, EUCLIDEAN_SQUARED_DISTANCE_METRIC);
            if (remaining < this.bestRemainingDistance
                || (remaining === this.bestRemainingDistance && travelled < this.bestTravelledDistance)
                || (remaining === this.bestRemainingDistance && travelled === this.bestTravelledDistance && x < this.bestX)
                || (remaining === this.bestRemainingDistance && travelled === this.bestTravelledDistance && x === this.bestX && y < this.bestY)) {
                this.bestRemainingDistance = remaining;
                this.bestTravelledDistance = travelled;
                this.bestX = x;
                this.bestY = y;
                this.bestLastNode = node;
                update = true;
            }
        }
        return update;
    }

    private updateCustomPathWhenUnreachable(node: number, packed: number): void {
        if (this.targets.size <= 1 || this.shortestAcceptedNode !== NO_NODE) return;
        for (const target of this.targets) {
            if (distanceBetween(target, packed, MANHATTAN_DISTANCE_METRIC) <= this.config.unreachableTargetDistance) {
                this.shortestAcceptedNode = node;
                this.shortestAcceptedTarget = target;
                return;
            }
        }
    }

    private updateWildernessLevel(packed: number, banked: boolean): void {
        const idx = banked ? 1 : 0;
        // A* expands out of travel-cost order. Only the current tile can
        // authorize a teleport from this state.
        let level = this.astar ? 31 : this.wildernessLevel[idx];
        if (level <= 0) return;
        // Overlapping boundaries: outside level 30 means 0-29, outside level 20 means 0-19.
        if (level > 30 && !isInLevel30Wilderness(packed)) level = 30;
        if (level > 20 && !isInLevel20Wilderness(packed)) level = 20;
        if (level > 0 && !isInWilderness(packed)) level = 0;
        this.wildernessLevel[idx] = level;
    }

    /** The best path so far (the closest tile reached), while the search runs. */
    getPath(): PathStep[] {
        if (this.result) return this.result.path;
        return this.bestLastNode === NO_NODE ? [] : this.graph.getPathSteps(this.bestLastNode);
    }

    getResult(): PathfinderResult | null {
        return this.result;
    }

    private finish(): void {
        if (this.cancelled) this.terminationReason = "CANCELLED";
        else if (this.terminationReason === null) this.terminationReason = "SEARCH_EXHAUSTED";
        const last = this.bestLastNode;
        const reached = this.reachedTarget !== UNDEFINED;
        this.result = {
            start: this.start,
            reached,
            target: reached ? this.reachedTarget : (this.targets.values().next().value ?? UNDEFINED),
            path: last !== NO_NODE ? this.graph.getPathSteps(last) : [],
            cost: last !== NO_NODE ? this.graph.nodeCost(last) : -1,
            nodesChecked: this.nodesChecked,
            transportsChecked: this.transportsChecked,
            elapsedMillis: now() - this.startTime,
            terminationReason: this.terminationReason!,
        };
        this.finished = true;
        this.boundary.clear();
        this.pending.clear();
    }
}
