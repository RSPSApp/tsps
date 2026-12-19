import type { Heuristic } from "./AStarHeuristic";
import { IntMinHeap, NO_NODE, type NodeGraph } from "./NodeGraph";

// Store the cheapest node id + 1 for each state. Allocate 32x32 pages on demand.
class Costs {
    private readonly pages = new Map<number, Uint32Array>();

    page(tile: number): Uint32Array {
        const key = tile & ~0xf801f;
        let page = this.pages.get(key);
        if (!page) this.pages.set(key, page = new Uint32Array(1024));
        return page;
    }
}

export class AStarFrontier {
    private readonly costs = [new Costs(), new Costs()];
    private readonly special = new Map<number, number>();
    private readonly heap = new IntMinHeap(this, 1024);
    private priorities = new Float64Array(4096);

    constructor(private readonly graph: NodeGraph, private readonly h: Heuristic) {}

    compareCost(id: number): number { return this.priorities[id]; }
    isEmpty(): boolean { return this.heap.isEmpty(); }

    // A delayed arrival has a different onward price when chaining transports.
    // Keep it distinct from a normal arrival at the same tile.
    private best(id: number, update: boolean): number {
        const g = this.graph;
        const layer = Number(g.isBanked(id));
        const tile = g.packed(id);
        const penalty = g.differentialCost(id);
        if (!g.isTile(id) || penalty > 0) {
            const key = !g.isTile(id) ? -1 - g.abstractKind(id) * 2 - layer
                : ((tile >>> 0) + penalty * 0x100000000) * 2 + layer;
            const old = this.special.get(key) ?? NO_NODE;
            if (update && (old === NO_NODE || g.nodeCost(id) < g.nodeCost(old))) this.special.set(key, id);
            return old;
        }
        const page = this.costs[layer].page(tile);
        const index = (tile & 31) | ((tile >>> 10) & 992);
        const old = page[index] - 1;
        if (update && (old === NO_NODE || g.nodeCost(id) < g.nodeCost(old))) page[index] = id + 1;
        return old;
    }

    add(id: number): void {
        const g = this.graph;
        const old = this.best(id, true);
        const cost = g.nodeCost(id);
        if (old !== NO_NODE && cost >= g.nodeCost(old)) return;
        const layer = g.isBanked(id) ? this.h.banked : this.h.carried;
        const remaining = g.isTile(id) ? layer.estimate(g.packed(id)) : layer.hub;
        if (remaining === Infinity) return;
        if (id >= this.priorities.length) {
            const next = new Float64Array(Math.max(this.priorities.length * 2, id + 1));
            next.set(this.priorities);
            this.priorities = next;
        }
        // Prefer greater g on equal integer f, without changing primary order.
        this.priorities[id] = cost + remaining - cost / 0x100000000;
        this.heap.add(id);
    }

    poll(): number {
        const id = this.heap.poll();
        return this.best(id, false) === id ? id : NO_NODE;
    }
}
