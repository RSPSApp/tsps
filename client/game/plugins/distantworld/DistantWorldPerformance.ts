import { MapManager } from "../../MapManager";
import { NPC_DENSITIES, NPC_DISTANCE_PRESETS, VIEW_DISTANCE_PRESETS, type NpcDensity } from "./DistantWorldPresets";

type DistanceSetting = "distance" | "npcDistance";
export type ScalingRange = { maximum: number; floor: number };
export type ScalingRanges = Partial<Record<DistanceSetting, ScalingRange>> & { density?: NpcDensity };
export type QualityLoad = {
    npcDistance: number;
    handoff: number;
    geometryAtBudget: boolean;
    eligiblePreviews?: number;
    terrainSettled?: boolean;
};

const FPS_SAMPLE_MS = 200;
const FPS_AVERAGE_MS = 600;
const SUSTAINED_FLOOR_MISS_MS = 500;
const PACED_CUT_DELAY_MS = 250;
const DISTANCE_TIERS = {
    distance: Object.values(VIEW_DISTANCE_PRESETS),
    npcDistance: Object.values(NPC_DISTANCE_PRESETS),
};
const FULL_DISTANCE = { distance: Infinity, npcDistance: Infinity };
const MODERATE_CUT_DELAY_MS = 4000;
const RESTORE_FAILURE_WINDOW_MS = 2500;
const MAX_VISIBLE_RECOVERY_WAIT_MS = 8000;
const RECOVERY_BACKOFF_STEP_MS = 1500;

export class DistantWorldPerformance {
    private caps = { ...FULL_DISTANCE };
    private densityCap: NpcDensity = "full";
    private nextNpcCut: "density" | "npcDistance" = "density";
    private readonly frameSamples: { count: number; time: number; checkedAt: number }[] = [];
    private reportedStallFrame?: number;
    private belowTargetSince?: number;
    private belowFloorSince?: number;
    private restoreAt = 0;
    private retryDelay = 0;
    private lastRestore = -Infinity;
    private recovering = false;
    private terrainProbe?: { previous: number; attempted: number; time: number };
    private terrainRecoveryWaitingSince?: number;

    /** Earliest time at which the controller can attempt another recovery step. */
    get nextRecoveryAt(): number {
        return this.restoreAt;
    }

    reset(): void {
        this.caps = { ...FULL_DISTANCE };
        this.densityCap = "full";
        this.nextNpcCut = "density";
        this.resetSample();
        this.restoreAt = this.retryDelay = 0;
        this.lastRestore = -Infinity;
        this.recovering = false;
        this.terrainProbe = undefined;
    }

    resetSample(): void {
        this.frameSamples.length = 0;
        this.reportedStallFrame = undefined;
        this.belowTargetSince = undefined;
        this.belowFloorSince = undefined;
        this.terrainRecoveryWaitingSince = undefined;
    }

    measureFps(now: number, count: number, time: number | undefined): number | undefined {
        if (time === undefined || count <= 0) return;
        const previous = this.frameSamples.at(-1);
        if (!previous || count < previous.count || time < previous.time || now < previous.checkedAt) {
            this.resetSample();
            this.frameSamples.push({ count, time, checkedAt: now });
            return;
        }
        if (now - previous.checkedAt < FPS_SAMPLE_MS) return;
        this.frameSamples.push({ count, time, checkedAt: now });
        // Average completed frames over elapsed wall time so an isolated late callback cannot
        // decide quality. Retain the last checkpoint before the window's start.
        while (this.frameSamples.length > 1 && this.frameSamples[1].checkedAt <= now - FPS_AVERAGE_MS) {
            this.frameSamples.shift();
        }
        const oldest = this.frameSamples[0];
        const elapsed = now - oldest.checkedAt;
        if (elapsed < FPS_AVERAGE_MS) return;
        if (now - time >= FPS_SAMPLE_MS) {
            // A long stall counts once until the renderer produces fresh frame data.
            if (this.reportedStallFrame === count) return;
            this.reportedStallFrame = count;
        } else {
            this.reportedStallFrame = undefined;
        }
        return (count - oldest.count) * 1000 / elapsed;
    }

    updateFps(now: number, fps: number, target: number, minimum: number, frameBudgetMs: number,
        ranges: ScalingRanges, load: QualityLoad): boolean {
        if (!Number.isFinite(fps) || fps < 0) return false;
        const rendererCap = frameBudgetMs > 0 ? 1000 / frameBudgetMs : Infinity;
        // An intentional frame cap leaves at most one FPS of headroom.
        minimum = Math.max(0, Math.min(minimum, rendererCap - 1));
        target = Math.min(Math.max(target, minimum), rendererCap);
        const atTarget = fps + 0.01 >= target;
        if (fps + 0.01 < minimum + 1) this.terrainRecoveryWaitingSince = undefined;
        if (fps + 0.01 < minimum) {
            this.belowFloorSince ??= now;
            this.belowTargetSince = undefined;
            // Intentional frame caps near the floor can cause a short missed pacing sample.
            const pacedSampleFloor = rendererCap * FPS_SAMPLE_MS / (FPS_SAMPLE_MS + frameBudgetMs);
            if (minimum > pacedSampleFloor && now - this.belowFloorSince < PACED_CUT_DELAY_MS) return false;
            if (!this.lower(ranges, load, true, now)) return false;
            if (now - this.lastRestore < RESTORE_FAILURE_WINDOW_MS) {
                this.retryDelay = Math.min(8000, this.retryDelay + RECOVERY_BACKOFF_STEP_MS);
                this.lastRestore = -Infinity;
            }
            this.recovering = true;
            this.restoreAt = now + 1200 + this.retryDelay;
            return true;
        }

        this.belowFloorSince = undefined;
        if (fps + 0.01 < minimum + 1) {
            this.belowTargetSince = undefined;
            this.restoreAt = Math.max(this.restoreAt, now + 1200);
            return false;
        }

        if (this.recovering || atTarget) {
            this.belowTargetSince = undefined;
            if (now < this.restoreAt || !this.restore(ranges, load, now)) return false;
            // A successfully sustained probe earns back the delay from earlier failures.
            if (this.lastRestore !== -Infinity && now - this.lastRestore >= RESTORE_FAILURE_WINDOW_MS) {
                this.retryDelay = Math.max(0, this.retryDelay - RECOVERY_BACKOFF_STEP_MS);
            }
            this.lastRestore = now;
            this.restoreAt = now + (atTarget ? 1800 : 3200) + this.retryDelay;
            if (this.caps.distance === Infinity && this.caps.npcDistance === Infinity && this.densityCap === "full") {
                this.recovering = false;
                this.retryDelay = 0;
                this.nextNpcCut = "density";
            }
            return true;
        }

        this.terrainRecoveryWaitingSince = undefined;
        this.belowTargetSince ??= now;
        if (now - this.belowTargetSince < MODERATE_CUT_DELAY_MS || !this.lower(ranges, load, false, now)) return false;
        this.belowTargetSince = now;
        this.restoreAt = now + 1800;
        return true;
    }

    private lower(ranges: ScalingRanges, load: QualityLoad, urgent: boolean, now: number): boolean {
        let skippedInvisiblePreviews = false;
        if (load.npcDistance > load.handoff) {
            const npcRange = ranges.npcDistance;
            const canReachVanilla = npcRange !== undefined && npcRange.floor <= load.handoff;
            if (urgent && load.eligiblePreviews === 0 && canReachVanilla) {
                // An empty view gets no FPS back from walking through NPC presets.
                this.caps.npcDistance = npcRange.floor;
                this.nextNpcCut = "density";
                skippedInvisiblePreviews = true;
            } else {
                const lowered = this.nextNpcCut === "npcDistance"
                    ? this.lowerNpcDistance(ranges, load, urgent) || this.lowerDensity(ranges.density, urgent)
                    : this.lowerDensity(ranges.density, urgent) || this.lowerNpcDistance(ranges, load, urgent);
                if (lowered || !urgent || canReachVanilla) return lowered;
            }
        }
        const range = ranges.distance;
        if (!range) return skippedInvisiblePreviews;
        const current = this.limit("distance", range);
        const probe = this.terrainProbe;
        this.terrainProbe = undefined;
        // Undo one recent recovery before resuming emergency tier cuts on later samples.
        if (urgent && probe?.attempted === current && now - probe.time < RESTORE_FAILURE_WINDOW_MS &&
            probe.previous >= range.floor && probe.previous < current) {
            this.caps.distance = probe.previous;
            return true;
        }
        // A moderate miss gets one terrain step, with Far and Vanilla reserved for the floor.
        const nextFromRequested = DISTANCE_TIERS.distance.find(tier => tier < range.maximum) ?? range.maximum;
        const floor = urgent ? range.floor : Math.max(range.floor, nextFromRequested, VIEW_DISTANCE_PRESETS.Farther);
        // React immediately to floor misses but reserve large preset cuts for sustained
        // render pressure. Map uploads and recent failed probes always use smaller steps.
        const briefMiss = now - (this.belowFloorSince ?? now) < SUSTAINED_FLOOR_MISS_MS;
        const stepFloor = urgent && (briefMiss || load.terrainSettled === false || this.retryDelay > 0)
            ? Math.max(floor, current - MapManager.SCENE_EXPANDED_STEP_TILES * 2) : floor;
        return this.lowerDistance("distance", current, range, stepFloor) || skippedInvisiblePreviews;
    }

    private lowerNpcDistance(ranges: ScalingRanges, load: QualityLoad, urgent: boolean): boolean {
        const range = ranges.npcDistance;
        if (!range) return false;
        const floor = urgent ? range.floor : Math.max(range.floor, NPC_DISTANCE_PRESETS.Farther);
        if (!this.lowerDistance("npcDistance", load.npcDistance, range, floor)) return false;
        this.nextNpcCut = "density";
        return true;
    }

    private lowerDensity(requested: NpcDensity | undefined, urgent: boolean): boolean {
        if (!requested) return false;
        const current = NPC_DENSITIES.indexOf(this.density(requested));
        const lowest = NPC_DENSITIES.indexOf(urgent ? "minimal" : "quarter");
        if (current >= lowest) return false;
        this.densityCap = NPC_DENSITIES[current + 1];
        this.nextNpcCut = "npcDistance";
        return true;
    }

    private lowerDistance(key: DistanceSetting, current: number, range: ScalingRange, floor: number): boolean {
        const tier = DISTANCE_TIERS[key].find(value => value < current);
        if (tier === undefined) return false;
        const next = Math.min(range.maximum, Math.max(floor, tier));
        if (next >= current) return false;
        this.caps[key] = next;
        return true;
    }

    private restore(ranges: ScalingRanges, load: QualityLoad, now: number): boolean {
        // Wait for visible terrain before expanding again. A failed optional map must
        // not permanently block recovery while the actual frame rate remains healthy.
        if (!load.geometryAtBudget && ranges.distance && this.caps.distance !== Infinity) {
            if (load.terrainSettled === false) this.terrainRecoveryWaitingSince ??= now;
            const waitedLongEnough = this.terrainRecoveryWaitingSince !== undefined &&
                now - this.terrainRecoveryWaitingSince >= MAX_VISIBLE_RECOVERY_WAIT_MS;
            if ((load.terrainSettled !== false || waitedLongEnough) && this.raiseDistance("distance", ranges.distance, now)) {
                this.terrainRecoveryWaitingSince = undefined;
                return true;
            }
        } else {
            this.terrainRecoveryWaitingSince = undefined;
        }
        if (this.raiseDistance("npcDistance", ranges.npcDistance, now)) return true;
        const requested = ranges.density;
        if (!requested) return false;
        const current = NPC_DENSITIES.indexOf(this.density(requested));
        const ceiling = NPC_DENSITIES.indexOf(requested);
        if (current <= ceiling) return false;
        this.densityCap = current - 1 === ceiling ? "full" : NPC_DENSITIES[current - 1];
        this.nextNpcCut = "density";
        return true;
    }

    private raiseDistance(key: DistanceSetting, range: ScalingRange | undefined, now: number): boolean {
        if (!range || this.caps[key] === Infinity) return false;
        const current = this.limit(key, range);
        // A terrain recovery adds at most one streaming padding step before the
        // next FPS and map-readiness check. NPCs can still return by preset.
        const next = key === "distance"
            ? current + MapManager.SCENE_EXPANDED_STEP_TILES
            : DISTANCE_TIERS.npcDistance.findLast(value => value > current) ?? range.maximum;
        this.caps[key] = next >= range.maximum ? Infinity : next;
        if (key === "distance" && current < range.maximum) {
            this.terrainProbe = { previous: current, attempted: Math.min(next, range.maximum), time: now };
        }
        return current < range.maximum;
    }

    limit(key: DistanceSetting, range: ScalingRange): number {
        return Math.min(range.maximum, Math.max(range.floor, this.caps[key]));
    }

    density(requested: NpcDensity): NpcDensity {
        return NPC_DENSITIES[Math.max(NPC_DENSITIES.indexOf(requested), NPC_DENSITIES.indexOf(this.densityCap))];
    }
}
