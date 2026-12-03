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

const FPS_WINDOW_MS = 100;
const DISTANCE_TIERS = {
    distance: Object.values(VIEW_DISTANCE_PRESETS),
    npcDistance: Object.values(NPC_DISTANCE_PRESETS),
};
const FULL_DISTANCE = { distance: Infinity, npcDistance: Infinity };
const MODERATE_CUT_DELAY_MS = 4000;
const PACED_CUT_DELAY_MS = 250;
const RESTORE_FAILURE_WINDOW_MS = 2500;
const MEMORY_CUT_DELAY_MS = 1500;

export class DistantWorldPerformance {
    private caps = { ...FULL_DISTANCE };
    private densityCap: NpcDensity = "full";
    private nextNpcCut: "density" | "npcDistance" = "density";
    private frameSample?: { count: number; time: number; checkedAt: number };
    private belowTargetSince?: number;
    private belowMinimumSince?: number;
    private overBudgetSince?: number;
    private restoreAt = 0;
    private retryDelay = 0;
    private lastRestore = -Infinity;
    private recovering = false;
    private terrainProbe?: { previous: number; attempted: number; time: number };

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
        this.frameSample = undefined;
        this.belowTargetSince = this.belowMinimumSince = this.overBudgetSince = undefined;
    }

    measureFps(now: number, count: number, time: number | undefined): number | undefined {
        if (time === undefined || count <= 0) return;
        const previous = this.frameSample;
        if (!previous || count < previous.count || time < previous.time) {
            this.frameSample = { count, time, checkedAt: now };
            return;
        }
        if (now - previous.checkedAt < FPS_WINDOW_MS) return;
        this.frameSample = { count, time, checkedAt: now };
        // Include time already spent waiting for a stalled frame.
        if (now - time >= FPS_WINDOW_MS) {
            return Math.min(1000 / (now - time), (count - previous.count) * 1000 / (now - previous.time));
        }
        if (count > previous.count && time > previous.time) return (count - previous.count) * 1000 / (time - previous.time);
    }

    updateFps(now: number, fps: number, target: number, minimum: number, frameBudgetMs: number,
        ranges: ScalingRanges, load: QualityLoad): boolean {
        if (!Number.isFinite(fps) || fps < 0) return false;
        const rendererCap = frameBudgetMs > 0 ? 1000 / frameBudgetMs : Infinity;
        // An intentional frame cap leaves at most one FPS of headroom.
        minimum = Math.max(0, Math.min(minimum, rendererCap - 1));
        target = Math.min(Math.max(target, minimum), rendererCap);
        const atTarget = fps + 0.01 >= target;
        const belowMinimumSince = fps + 0.01 < minimum ? this.belowMinimumSince ?? now : undefined;
        this.belowMinimumSince = belowMinimumSince;
        if (!load.geometryAtBudget || !ranges.distance) {
            this.overBudgetSince = undefined;
        } else {
            this.overBudgetSince ??= now;
            const distance = ranges.distance;
            if (now - this.overBudgetSince >= MEMORY_CUT_DELAY_MS &&
                this.lowerDistance("distance", this.limit("distance", distance), distance, distance.floor)) {
                this.overBudgetSince = now;
                this.restoreAt = now + MEMORY_CUT_DELAY_MS;
                this.recovering = true;
                this.terrainProbe = undefined;
                return true;
            }
        }
        if (belowMinimumSince !== undefined) {
            this.belowTargetSince = undefined;
            // A short sample near the frame cap can measure a long interval before pacing catches up.
            const pacedSampleFloor = rendererCap * FPS_WINDOW_MS / (FPS_WINDOW_MS + frameBudgetMs);
            if (minimum > pacedSampleFloor && now - belowMinimumSince < PACED_CUT_DELAY_MS) return false;
            if (!this.lower(ranges, load, true, now)) return false;
            if (now - this.lastRestore < RESTORE_FAILURE_WINDOW_MS) {
                this.retryDelay = Math.min(8000, this.retryDelay + 1500);
                this.lastRestore = -Infinity;
            }
            this.recovering = true;
            this.restoreAt = now + 1200 + this.retryDelay;
            return true;
        }

        if (fps + 0.01 < minimum + 1) {
            this.belowTargetSince = undefined;
            this.restoreAt = Math.max(this.restoreAt, now + 1200);
            return false;
        }

        if (this.recovering || atTarget) {
            this.belowTargetSince = undefined;
            if (now < this.restoreAt || !this.restore(ranges, load, now)) return false;
            this.lastRestore = now;
            this.restoreAt = now + (atTarget ? 1800 : 3200) + this.retryDelay;
            if (this.caps.distance === Infinity && this.caps.npcDistance === Infinity && this.densityCap === "full") {
                this.recovering = false;
                this.retryDelay = 0;
                this.nextNpcCut = "density";
            }
            return true;
        }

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
        return this.lowerDistance("distance", current, range, floor) || skippedInvisiblePreviews;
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
        // Expanding the terrain while its previous step is streaming can trigger another cut.
        if (!load.geometryAtBudget && load.terrainSettled !== false && this.raiseDistance("distance", ranges.distance, now)) return true;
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
