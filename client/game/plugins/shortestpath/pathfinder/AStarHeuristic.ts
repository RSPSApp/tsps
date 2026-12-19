// Adapted from Skretzo/shortest-path docs/astar-heuristic.md (reverse labels,
// carried/banked layers and Chebyshev generators). Collision comes from TSPS.
import { distanceBetween, unpackWorldPlane, unpackWorldX, unpackWorldY } from "../WorldPointUtil";
import { IntMinHeap } from "./NodeGraph";
import type { PathfinderConfig, PathTransport } from "./PathfinderConfig";
import { isInWilderness } from "./WildernessChecker";
import type { SplitFlagMap } from "./SplitFlagMap";

function chunk(p: number): number {
    return (unpackWorldPlane(p) << 24) | ((unpackWorldY(p) >> 3) << 12) | (unpackWorldX(p) >> 3);
}

const walking = new WeakMap<SplitFlagMap, Map<number, number>>();

// Relax walls inside and between touching occupied chunks. Include every
// transport endpoint because even a blocked origin can be entered on foot.
function components(config: PathfinderConfig): Map<number, number> {
    const flags = config.map.flags;
    const previous = walking.get(flags);
    const cells = new Set<number>();
    for (const layer of [config.transports, config.bankedTransports]) {
        layer?.forEach((list, origin) => {
            cells.add(chunk(origin));
            for (const edge of list) cells.add(chunk(edge.destination));
        });
    }
    for (const list of [config.teleports, config.bankedTeleports]) {
        list?.forEach(edge => cells.add(chunk(edge.destination)));
    }
    // An old endpoint can only relax walking further. Reuse the partition
    // across account changes whenever it already covers all current endpoints.
    if (previous) {
        for (const cell of cells) if (previous.has(cell)) cells.delete(cell);
        if (!cells.size) return previous;
        for (const cell of previous.keys()) cells.add(cell);
    } else {
        for (const cell of flags.walkingChunks()) cells.add(cell);
    }
    const ids = new Map<number, number>();
    const stack: number[] = [];
    let id = 0;
    for (const cell of cells) {
        if (ids.has(cell)) continue;
        ids.set(cell, ++id);
        stack.push(cell);
        while (stack.length) {
            const here = stack.pop()!;
            for (let dy = -4096; dy <= 4096; dy += 4096) {
                for (let next = here + dy - 1; next <= here + dy + 1; next++) {
                    if (cells.has(next) && !ids.has(next)) {
                        ids.set(next, id);
                        stack.push(next);
                    }
                }
            }
        }
    }
    walking.set(flags, ids);
    return ids;
}

type Site = { tile: number; cost: number };
type Layer = { estimate(tile: number): number; hub: number };
const price = (edge: PathTransport) => Math.trunc(edge.duration + edge.additionalCost);

class ReverseGraph {
    private readonly incoming = new Map<number, PathTransport[]>();
    private readonly globals: PathTransport[] = [];

    constructor(private readonly ids: Map<number, number>, config: PathfinderConfig, banked: boolean) {
        for (const layer of [config.transports, banked ? config.bankedTransports : undefined]) {
            layer?.forEach(list => {
                for (const edge of list) {
                    const id = ids.get(chunk(edge.destination))!;
                    // A more expensive edge inside a relaxed component never improves a label.
                    if (id === ids.get(chunk(edge.origin)) && distanceBetween(edge.origin, edge.destination) <= price(edge)) continue;
                    let group = this.incoming.get(id);
                    if (!group) this.incoming.set(id, group = []);
                    group.push(edge);
                }
            });
        }
        this.globals.push(...config.teleports);
        if (banked && config.bankedTeleports) this.globals.push(...config.bankedTeleports);
    }

    labels(goals: ReadonlySet<number>, seedGlobals: boolean, limit: number, banks?: ReadonlySet<number>, visit = 0, after?: Layer): Layer {
        const generators = new Map<number, Site[]>();
        const pending: Site[] = [];
        const best = new Map<number, number>();
        const heap = new IntMinHeap({ compareCost: i => pending[i].cost }, 256);
        function offer(tile: number, cost: number) {
            if (cost >= limit || cost >= (best.get(tile) ?? Infinity)) return;
            best.set(tile, cost);
            heap.add(pending.push({ tile, cost }) - 1);
        }
        for (const goal of goals) offer(goal, 0);
        if (after) banks?.forEach(tile => offer(tile, visit + after.estimate(tile)));
        // For nearby targets stop reverse Dijkstra early. Every omitted
        // generator costs at least limit, so clamp every lookup to it too.
        let hub = limit;
        while (!heap.isEmpty()) {
            const site = pending[heap.poll()];
            if (best.get(site.tile) !== site.cost || site.cost >= hub) continue;
            const id = this.ids.get(chunk(site.tile));
            if (id === undefined) continue;
            let group = generators.get(id);
            if (!group) generators.set(id, group = []);
            // Triangle inequality: only goals and explicit edge origins can
            // improve on a single relaxed walk from a cheaper generator.
            if (group.some(s => s.cost + distanceBetween(s.tile, site.tile) <= site.cost)) continue;
            group.push(site);
            for (const edge of this.incoming.get(id) ?? []) {
                offer(edge.origin, site.cost + distanceBetween(edge.destination, site.tile) + price(edge));
            }
            if (seedGlobals) continue;
            for (const edge of this.globals) {
                if (this.ids.get(chunk(edge.destination)) === id) {
                    hub = Math.min(hub, site.cost + distanceBetween(edge.destination, site.tile) + price(edge));
                }
            }
        }
        const buckets = new Map<number, Site[]>();
        return {
            hub: seedGlobals ? 0 : hub,
            estimate: tile => {
                const cell = chunk(tile);
                let sites = buckets.get(cell);
                if (!sites) {
                    const id = this.ids.get(cell);
                    if (id === undefined) return 0; // e.g. a start on a blocked tile
                    const group = generators.get(id) ?? [];
                    let min = hub;
                    for (const s of group) min = Math.min(min, s.cost + distanceBetween(tile, s.tile));
                    // Two distances can each vary by at most seven within this chunk.
                    sites = group.filter(s => s.cost + distanceBetween(tile, s.tile) <= min + 14);
                    buckets.set(cell, sites);
                }
                let h = hub;
                for (const s of sites) h = Math.min(h, s.cost + distanceBetween(tile, s.tile));
                return h;
            },
        };
    }
}

export type Heuristic = { carried: Layer; banked: Layer };

export class AStarSession {
    private account?: { config: PathfinderConfig; carried: ReverseGraph; banked?: ReverseGraph };
    private last?: { key: string; h: Heuristic };

    prepare(config: PathfinderConfig, goals: ReadonlySet<number>, start: number): Heuristic | undefined {
        const old = this.account?.config;
        if (!this.account || !old || old.map !== config.map || old.transports !== config.transports
            || old.bankedTransports !== config.bankedTransports || old.bankLocations !== config.bankLocations
            || old.teleports !== config.teleports || old.bankedTeleports !== config.bankedTeleports) {
            // The quetzal whistle threshold changes queue order without
            // changing path cost. Preserve legacy competition at shared landings.
            const delayed = (edge: PathTransport) => edge.delayedVisit && edge.differentialCost > 0;
            if (config.teleports.some(delayed) || config.bankedTeleports?.some(delayed)) return undefined;
            for (const layer of [config.transports, config.bankedTransports]) {
                if (layer) for (const list of layer.values()) if (list.some(delayed)) return undefined;
            }
            const ids = components(config);
            const banks = config.bankLocations?.size && (config.bankedTransports?.size || config.bankedTeleports?.length);
            this.account = { config, carried: new ReverseGraph(ids, config, false),
                banked: banks ? new ReverseGraph(ids, config, true) : undefined };
            this.last = undefined;
        }
        // Outside the Wilderness all carried globals are available at g=0.
        // The first expansion queues that hub, so later walks need no global
        // cap. Keep the cap if a Wilderness source could unlock another edge.
        const seed = !isInWilderness(start)
            && !(config.avoidWilderness && config.teleports.some(t => isInWilderness(t.destination)));
        let distance = Infinity;
        for (const goal of goals) distance = Math.min(distance, distanceBetween(start, goal));
        const limit = distance <= 32 ? 48 : distance <= 96 ? 128 : Infinity;
        const key = [seed, limit, config.bankVisitCost ?? 0, ...goals].join(",");
        if (this.last?.key === key) return this.last.h;
        const banked = this.account.banked?.labels(goals, false, limit);
        const carried = this.account.carried.labels(goals, seed, limit, config.bankLocations, Math.trunc(config.bankVisitCost ?? 0), banked);
        const h = { carried, banked: banked ?? carried };
        this.last = { key, h };
        return h;
    }
}
