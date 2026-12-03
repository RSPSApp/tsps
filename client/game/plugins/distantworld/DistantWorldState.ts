import { NPC_DENSITIES, type NpcDensity } from "./DistantWorldPresets";
import type { CosmeticNpc } from "../ScenePresentation";

export interface DistantSpawn { key: string; typeId: number; x: number; y: number; plane: number; name: string; radius?: number; rotation?: number }
export type Tile = { x: number; y: number; plane: number };
export const distanceTo = (a: Tile, b: Tile): number => a.plane === b.plane ? Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) : Infinity;
export const MAX_DISTANT_SPAWNS = 1024;
const MAX_CATALOG_PAGES = MAX_DISTANT_SPAWNS / 32;

/** Wire validation and presentation state contain no authoritative entities. */
export class DistantWorldState {
    spawns: DistantSpawn[] = [];
    links = new Map<string, number>();
    viewDistance = 15;
    supported = true;
    request = -1;
    revision?: number;
    truncated = false;
    private keys = new Set<string>();
    private assembly?: { request: number; revision: unknown; parts: number; viewDistance: unknown; supported: unknown; truncated: unknown; pages: Map<number, Record<string, unknown>> };
    clear(): void {
        this.expireCatalog();
        this.assembly = undefined;
    }

    /** Discard expired previews and links while receiving a replacement catalog. */
    expireCatalog(): void {
        this.spawns = []; this.keys.clear(); this.links.clear(); this.request = -1;
        this.revision = undefined; this.truncated = false;
    }

    accept(data: Record<string, unknown>, request: number): boolean {
        if (data.request !== request || !Number.isInteger(data.viewDistance) || Number(data.viewDistance) < 1 || Number(data.viewDistance) > 127) return false;
        if (data.type === "links") {
            if (!this.supported || this.revision === undefined || data.revision !== this.revision) return false;
            const links = parseLinks(data.links, this.keys);
            if (!links) return false;
            this.links = links; this.viewDistance = Number(data.viewDistance); this.request = request;
            return true;
        }
        if (data.type !== "catalog" || data.revision !== undefined && (!Number.isSafeInteger(data.revision) || Number(data.revision) < 1)) return false;
        if (data.parts !== undefined) {
            const parts = Number(data.parts), part = Number(data.part);
            if (!Number.isInteger(parts) || parts < 1 || parts > MAX_CATALOG_PAGES || !Number.isInteger(part) || part < 0 || part >= parts
                || !Array.isArray(data.spawns) || data.spawns.length > 32 || !Array.isArray(data.links) || data.links.length > 32) return false;
            if (this.assembly?.request !== request) this.assembly = {
                request, revision: data.revision, parts, viewDistance: data.viewDistance,
                supported: data.supported, truncated: data.truncated, pages: new Map(),
            };
            const assembly = this.assembly;
            if (assembly.parts !== parts || assembly.revision !== data.revision || assembly.viewDistance !== data.viewDistance
                || assembly.supported !== data.supported || assembly.truncated !== data.truncated || assembly.pages.has(part)) return false;
            assembly.pages.set(part, data);
            if (assembly.pages.size !== parts) return false;
            const pages = [...assembly.pages.entries()].sort((a, b) => a[0] - b[0]).map(entry => entry[1]);
            this.assembly = undefined;
            return this.accept({ ...data, parts: undefined, part: undefined, spawns: pages.flatMap(page => page.spawns as unknown[]), links: pages.flatMap(page => page.links as unknown[]) }, request);
        }
        if (!Array.isArray(data.spawns) || data.spawns.length > MAX_DISTANT_SPAWNS) return false;
        const spawns: DistantSpawn[] = [], keys = new Set<string>();
        for (const raw of data.spawns) {
            if (!raw || typeof raw !== "object") return false;
            const s = raw as DistantSpawn;
            if (typeof s.key !== "string" || s.key.length > 100 || keys.has(s.key) || !Number.isInteger(s.typeId) || s.typeId < 0
                || !Number.isInteger(s.x) || s.x < 0 || s.x > 16383 || !Number.isInteger(s.y) || s.y < 0 || s.y > 16383
                || !Number.isInteger(s.plane) || s.plane < 0 || s.plane > 3 || typeof s.name !== "string") return false;
            keys.add(s.key);
            spawns.push({ key: s.key, typeId: s.typeId, x: s.x, y: s.y, plane: s.plane, radius: Math.max(0, Math.min(32, Number(s.radius) || 0)),
                ...(Number.isInteger(s.rotation) && s.rotation! >= 0 && s.rotation! <= 2047 ? { rotation: s.rotation } : {}),
                name: s.name.replace(/<[^>]*>/g, "").slice(0, 80) });
        }
        const links = parseLinks(data.links, keys);
        if (!links) return false;
        this.spawns = spawns; this.keys = keys; this.links = links;
        this.viewDistance = Number(data.viewDistance); this.supported = data.supported === true; this.request = request;
        this.revision = this.supported && typeof data.revision === "number" ? data.revision : undefined;
        this.truncated = data.truncated === true;
        return true;
    }

    visible(player: Tile, distance: number, limit: number, isLinked: (index: number) => boolean,
        priority: (spawn: DistantSpawn) => number | undefined = () => 0): DistantSpawn[] {
        const nearby: { spawn: DistantSpawn; distance: number; rank: number }[] = [];
        for (const spawn of this.spawns) {
            const separation = distanceTo(player, spawn);
            if (separation <= this.viewDistance + 3 || separation > distance || isLinked(this.links.get(spawn.key) ?? -1)) continue;
            const rank = priority(spawn);
            if (rank !== undefined) nearby.push({ spawn, distance: separation, rank });
        }
        return nearby.sort((a, b) => a.rank - b.rank || a.distance - b.distance)
            .slice(0, limit).map(candidate => candidate.spawn);
    }
}

function parseLinks(data: unknown, keys: ReadonlySet<string>): Map<string, number> | undefined {
    if (!Array.isArray(data) || data.length > 255) return;
    const links = new Map<string, number>();
    for (const link of data) {
        if (!link || typeof link.key !== "string" || !keys.has(link.key)
            || !Number.isInteger(link.index) || link.index <= 0 || link.index > 65534) return;
        links.set(link.key, link.index);
    }
    return links;
}

const SPAWN_GROUP_RADIUS = 16;
const DENSITY_DIVISOR = { full: 1, half: 2, quarter: 4, minimal: Infinity };

/** Keep a representative of each local group before spending slots on extra copies. */
export function selectDistantSpawns(spawns: readonly DistantSpawn[], limit: number, density: NpcDensity,
    requested: NpcDensity = density, floor = 0): { selected: DistantSpawn[]; density: NpcDensity } {
    if (density === "full") return { selected: spawns.slice(0, limit), density };
    const parents = spawns.map((_, index) => index);
    const rootOf = (index: number): number => {
        while (parents[index] !== index) {
            parents[index] = parents[parents[index]];
            index = parents[index];
        }
        return index;
    };
    const cells = new Map<string, number[]>();
    spawns.forEach((spawn, index) => {
        const name = spawn.name.trim().toLowerCase() || String(spawn.typeId);
        const cellX = Math.floor(spawn.x / SPAWN_GROUP_RADIUS);
        const cellY = Math.floor(spawn.y / SPAWN_GROUP_RADIUS);
        const cellKey = (x: number, y: number) => `${spawn.plane}:${name}:${x}:${y}`;
        // Adjacent groups can meet across a cell edge. Each cell is connected internally.
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                const neighbors = cells.get(cellKey(cellX + dx, cellY + dy));
                if (!neighbors || rootOf(neighbors[0]) === rootOf(index)) continue;
                if (neighbors.some(other => distanceTo(spawn, spawns[other]) <= SPAWN_GROUP_RADIUS)) {
                    parents[rootOf(neighbors[0])] = rootOf(index);
                }
            }
        }
        const key = cellKey(cellX, cellY);
        const cell = cells.get(key);
        if (cell) cell.push(index);
        else cells.set(key, [index]);
    });

    const roots = spawns.map((_, index) => rootOf(index));
    const sizes = new Map<number, number>();
    for (const root of roots) sizes.set(root, (sizes.get(root) ?? 0) + 1);
    const quota = (size: number) => Math.max(1, Math.ceil(size / DENSITY_DIVISOR[density]));
    if (floor > 0) {
        const ceiling = NPC_DENSITIES.indexOf(requested);
        for (let tier = NPC_DENSITIES.indexOf(density); tier > ceiling; tier--) {
            let kept = 0;
            for (const size of sizes.values()) kept += quota(size);
            if (kept >= Math.min(floor, limit)) break;
            density = NPC_DENSITIES[tier - 1];
        }
    }
    if (density === "full") return { selected: spawns.slice(0, limit), density };
    const copies = new Map<number, number>();
    const byCopy: DistantSpawn[][] = [];
    spawns.forEach((spawn, index) => {
        const root = roots[index];
        const copy = copies.get(root) ?? 0;
        copies.set(root, copy + 1);
        const size = sizes.get(root)!;
        if (copy < quota(size)) {
            (byCopy[copy] ??= []).push(spawn);
        }
    });
    return { selected: byCopy.flat().slice(0, limit), density };
}

/** Shared quantized poses keep identical NPCs from requesting a distinct mesh every frame. */
export function idleFrame(lengths: readonly number[], now: number, phase = 0): number {
    const total = lengths.reduce((sum, n) => sum + Math.max(1, n), 0);
    if (total <= 0) return 0;
    let cycle = (Math.floor(now / 100) * 5 + phase) % total;
    for (let i = 0; i < lengths.length; i++) { cycle -= Math.max(1, lengths[i]); if (cycle < 0) return i; }
    return 0;
}

export function cosmeticActor(spawn: DistantSpawn, size: number, seqId: number, frameId: number): CosmeticNpc {
    return { key: spawn.key, typeId: spawn.typeId, x: spawn.x + size / 2, y: spawn.y + size / 2,
        plane: spawn.plane, rotation: spawn.rotation ?? 0, seqId, frameId };
}
