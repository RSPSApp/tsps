import { clamp } from "../../common/utils/MathUtil";
import type { PerformancePolicy, PerformanceTier } from "./PerformancePolicy";

/**
 * One frame's effective quality knobs. This is deliberately immutable: the policy layer
 * decides what the device may do, the governor may lower a value for the current session, and
 * the renderers consume the result. A renderer must not re-derive caps from the preset itself.
 */
export interface FramePlan {
    qualityLevel: PerformanceTier;
    sceneScale: number;
    sceneResolutionMin: number;
    sceneResolutionMax: number;
    scenePixelCeiling: number;
    msaaSamples: number;
    msaaMaxSamples: number;
    drawDistance: number;
    lodDistance: number;
    actorDistance: number;
    maxAnimatedActors: number;
    hudMaxHz: number;
    textureLayerLimit: number;
    fpsLimit: number;
    reason: string;
}

export interface FramePlanInput {
    policy: Pick<
        PerformancePolicy,
        | "tier"
        | "sceneResolution"
        | "sceneResolutionMin"
        | "sceneResolutionMax"
        | "scenePixelCeiling"
        | "sceneMsaaSamples"
        | "sceneMsaaMaxSamples"
        | "drawDistanceCap"
        | "lodThresholdCap"
        | "actorDistance"
        | "maxAnimatedActors"
        | "hudMaxHz"
        | "textureLayerLimit"
        | "fpsLimit"
        | "explicitDrawDistance"
        | "explicitFpsLimit"
    >;
    /** Estimated display refresh rate; 0 means unknown, so the preset cap is left alone. */
    refreshHz?: number;
    /** Explicit scene-resolution override, 0..1; 0/undefined follows the preset. */
    sceneScale?: number;
    /** Explicit draw-distance override in tiles; 0/undefined follows the preset. */
    drawDistance?: number;
    /** Explicit FPS override; 0 means uncapped, undefined follows the preset. */
    fpsLimit?: number;
}

/**
 * Frame caps should divide the display refresh rate. Otherwise a 60 Hz panel paced at 45 FPS
 * alternates 16/33 ms frames, which looks worse than a steady 30 or 60.
 */
export function frameCapForRefresh(refreshHz: number, target: number): number {
    if (!Number.isFinite(refreshHz) || refreshHz <= 0) return Math.max(0, target | 0);
    if (!Number.isFinite(target) || target <= 0) return 0;
    const roundedRefresh = Math.max(1, Math.round(refreshHz));
    const maximum = Math.min(roundedRefresh, Math.max(1, target | 0));
    for (let cap = maximum; cap >= 1; cap--) {
        if (roundedRefresh % cap === 0) return cap;
    }
    return maximum;
}

export function resolveFramePlan(input: FramePlanInput): FramePlan {
    const { policy } = input;
    const candidateScale = input.sceneScale && input.sceneScale > 0
        ? input.sceneScale
        : policy.sceneResolution;
    const sceneScale = clamp(candidateScale, policy.sceneResolutionMin, policy.sceneResolutionMax);
    const drawDistance = input.drawDistance && input.drawDistance > 0
        ? input.drawDistance
        : policy.explicitDrawDistance ?? policy.drawDistanceCap;
    const lodDistance = Math.max(0, Math.min(
        policy.lodThresholdCap,
        drawDistance,
        policy.explicitDrawDistance !== null
            ? Math.max(0, policy.explicitDrawDistance - 2)
            : drawDistance,
    ));
    const fpsLimit = input.fpsLimit !== undefined
        ? Math.max(0, input.fpsLimit | 0)
        : frameCapForRefresh(input.refreshHz ?? 0, policy.fpsLimit ?? 0);
    return {
        qualityLevel: policy.tier,
        sceneScale,
        sceneResolutionMin: policy.sceneResolutionMin,
        sceneResolutionMax: policy.sceneResolutionMax,
        scenePixelCeiling: policy.scenePixelCeiling,
        msaaSamples: policy.sceneMsaaSamples,
        msaaMaxSamples: policy.sceneMsaaMaxSamples,
        drawDistance,
        lodDistance,
        actorDistance: policy.actorDistance,
        maxAnimatedActors: policy.maxAnimatedActors,
        hudMaxHz: policy.hudMaxHz,
        textureLayerLimit: policy.textureLayerLimit,
        fpsLimit,
        reason: "preset",
    };
}

export interface SceneDistanceInput {
    policy: Pick<
        PerformancePolicy,
        | "drawDistanceCap"
        | "lodThresholdCap"
        | "hdDrawDistanceCap"
        | "hdLodThresholdCap"
        | "explicitDrawDistance"
    >;
    baseDrawDistance: number;
    baseLodDistance: number;
    /** Hard maximum for an explicit draw-distance override (HD's own ceiling, else 90). */
    maxDrawDistance: number;
    /** True when 117 HD is active, so its own caps apply. */
    hd: boolean;
    /** False when the GPU plugin owns the device caps and the preset must not lower them. */
    capToProfile: boolean;
    /** The HD plugin's detail-distance cap, when it has one. */
    hdLodCap?: number;
}

export interface SceneDistances {
    drawDistance: number;
    lodDistance: number;
}

/**
 * The shared draw/LOD resolution used by both renderers. It deliberately keeps the existing
 * semantics: an explicit draw distance may raise the value, while the preset caps only lower a
 * plugin/client choice. The backend-specific viewport and LOD data stay in each renderer.
 */
export function resolveSceneDistances(input: SceneDistanceInput): SceneDistances {
    const { policy } = input;
    if (policy.explicitDrawDistance !== null) {
        const drawDistance = clamp(policy.explicitDrawDistance, 25, input.maxDrawDistance);
        const hdCap = input.hdLodCap ?? drawDistance;
        return {
            drawDistance,
            lodDistance: Math.max(0, Math.min(drawDistance, hdCap, policy.explicitDrawDistance - 2)),
        };
    }

    if (!input.capToProfile) {
        return {
            drawDistance: Math.max(0, input.baseDrawDistance | 0),
            lodDistance: Math.max(0, input.baseLodDistance | 0),
        };
    }

    const drawCap = input.hd
        ? policy.hdDrawDistanceCap ?? policy.drawDistanceCap
        : policy.drawDistanceCap;
    const lodCap = input.hd
        ? policy.hdLodThresholdCap ?? policy.lodThresholdCap
        : policy.lodThresholdCap;
    const drawDistance = Math.max(0, Math.min(input.baseDrawDistance | 0, drawCap));
    const lodDistance = Math.max(0, Math.min(input.baseLodDistance | 0, drawCap, lodCap));
    return { drawDistance, lodDistance };
}
