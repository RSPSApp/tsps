import type { PerformancePolicy } from "./PerformancePolicy";

export type ResourceKind =
    | "sceneTargets"
    | "textures"
    | "geometry"
    | "actorGeometry"
    | "uiTextures"
    | "staging"
    | "workerCache"
    | "idbCache"
    | "audio";

type Pool = "gpu" | "cpu" | "worker" | "idb";

const KIND_POOL: Readonly<Record<ResourceKind, Pool>> = {
    sceneTargets: "gpu",
    textures: "gpu",
    geometry: "gpu",
    actorGeometry: "gpu",
    uiTextures: "gpu",
    staging: "gpu",
    workerCache: "worker",
    idbCache: "idb",
    audio: "cpu",
};

export interface ResourceCeilings {
    gpuBytes: number;
    cpuBytes: number;
    workerBytes: number;
    idbBytes: number;
}

export interface ResourceReservation {
    readonly id: number;
    readonly owner: string;
    readonly kind: ResourceKind;
    readonly bytes: number;
}

export interface ResourceSnapshot {
    ceilings: ResourceCeilings;
    usage: Record<ResourceKind, number>;
    pools: Record<Pool, { used: number; ceiling: number; pressure: "ok" | "soft" | "hard" }>;
    reservations: ReadonlyArray<ResourceReservation>;
}

export const DEFAULT_RESOURCE_CEILINGS: ResourceCeilings = {
    gpuBytes: 256 << 20,
    cpuBytes: 224 << 20,
    workerBytes: 96 << 20,
    idbBytes: 256 << 20,
};

function usable(bytes: number): number {
    return Number.isFinite(bytes) && bytes > 0 ? Math.floor(bytes) : 0;
}

/**
 * Aggregate budget for optional GPU/CPU/cache memory. A reservation is denied rather than
 * overcommitting; callers must have a smaller-atlas/no-MSAA/skip-prefetch fallback.
 */
export class ResourceLedger {
    readonly ceilings: ResourceCeilings;
    private readonly usageByKind = new Map<ResourceKind, number>();
    private readonly reservations = new Map<number, ResourceReservation>();
    private readonly poolUsage: Record<Pool, number> = { gpu: 0, cpu: 0, worker: 0, idb: 0 };
    private nextId = 1;

    constructor(ceilings: Partial<ResourceCeilings> = {}) {
        this.ceilings = {
            gpuBytes: usable(ceilings.gpuBytes ?? DEFAULT_RESOURCE_CEILINGS.gpuBytes),
            cpuBytes: usable(ceilings.cpuBytes ?? DEFAULT_RESOURCE_CEILINGS.cpuBytes),
            workerBytes: usable(ceilings.workerBytes ?? DEFAULT_RESOURCE_CEILINGS.workerBytes),
            idbBytes: usable(ceilings.idbBytes ?? DEFAULT_RESOURCE_CEILINGS.idbBytes),
        };
    }

    reserve(owner: string, kind: ResourceKind, bytes: number): ResourceReservation | undefined {
        const amount = Math.max(0, Math.ceil(Number.isFinite(bytes) ? bytes : 0));
        if (amount === 0) return undefined;
        const pool = KIND_POOL[kind];
        if (this.poolUsage[pool] + amount > this.poolCeiling(pool)) return undefined;
        const reservation: ResourceReservation = { id: this.nextId++, owner, kind, bytes: amount };
        this.reservations.set(reservation.id, reservation);
        this.poolUsage[pool] += amount;
        this.usageByKind.set(kind, (this.usageByKind.get(kind) ?? 0) + amount);
        return reservation;
    }

    release(reservation: ResourceReservation | undefined): void {
        if (!reservation) return;
        const stored = this.reservations.get(reservation.id);
        if (!stored) return;
        this.reservations.delete(reservation.id);
        const pool = KIND_POOL[stored.kind];
        this.poolUsage[pool] = Math.max(0, this.poolUsage[pool] - stored.bytes);
        this.usageByKind.set(stored.kind, Math.max(0, (this.usageByKind.get(stored.kind) ?? 0) - stored.bytes));
    }

    usage(kind: ResourceKind): number {
        return this.usageByKind.get(kind) ?? 0;
    }

    poolUsageBytes(pool: Pool): number {
        return this.poolUsage[pool];
    }

    poolCeiling(pool: Pool): number {
        switch (pool) {
            case "gpu": return this.ceilings.gpuBytes;
            case "cpu": return this.ceilings.cpuBytes;
            case "worker": return this.ceilings.workerBytes;
            case "idb": return this.ceilings.idbBytes;
        }
    }

    pressure(): "ok" | "soft" | "hard" {
        let worst = 0;
        for (const pool of ["gpu", "cpu", "worker", "idb"] as const) {
            const ceiling = this.poolCeiling(pool);
            if (ceiling > 0) worst = Math.max(worst, this.poolUsage[pool] / ceiling);
        }
        if (worst >= 1) return "hard";
        if (worst >= 0.85) return "soft";
        return "ok";
    }

    snapshot(): ResourceSnapshot {
        const usage = {} as Record<ResourceKind, number>;
        for (const kind of Object.keys(KIND_POOL) as ResourceKind[]) usage[kind] = this.usage(kind);
        const pools = {} as ResourceSnapshot["pools"];
        for (const pool of ["gpu", "cpu", "worker", "idb"] as const) {
            const ceiling = this.poolCeiling(pool);
            const used = this.poolUsage[pool];
            const ratio = ceiling > 0 ? used / ceiling : 0;
            pools[pool] = { used, ceiling, pressure: ratio >= 1 ? "hard" : ratio >= 0.85 ? "soft" : "ok" };
        }
        return {
            ceilings: { ...this.ceilings },
            usage,
            pools,
            reservations: [...this.reservations.values()],
        };
    }

    clear(): void {
        this.usageByKind.clear();
        this.reservations.clear();
        this.poolUsage.gpu = 0;
        this.poolUsage.cpu = 0;
        this.poolUsage.worker = 0;
        this.poolUsage.idb = 0;
    }
}

export function createResourceLedger(policy: Pick<
    PerformancePolicy,
    "gpuMemoryCeiling" | "cpuCacheCeiling" | "idbCacheCeiling" | "workerCacheTotalBytes"
>): ResourceLedger {
    return new ResourceLedger({
        gpuBytes: policy.gpuMemoryCeiling,
        cpuBytes: policy.cpuCacheCeiling,
        idbBytes: policy.idbCacheCeiling,
        workerBytes: policy.workerCacheTotalBytes,
    });
}

let currentLedger = new ResourceLedger();

export function getResourceLedger(): ResourceLedger {
    return currentLedger;
}

export function setResourceLedger(ledger: ResourceLedger): void {
    currentLedger = ledger;
}

export function resetResourceLedgerForTests(): void {
    currentLedger = new ResourceLedger();
}
