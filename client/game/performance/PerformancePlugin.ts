import { ConfigChanged } from "@runelite/api/events";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import type { OsrsClient } from "../OsrsClient";
import { MapManager } from "../MapManager";
import { diagEnv, diagMark } from "../diagnostics/mobileDiagnostics";
import { setMapSquareCacheLimit } from "../worker/MapSquareCache";
import { setSceneChunkCacheLimits } from "../../render/loader/SceneChunkCache";
import { PerformanceConfig, PerformanceMode } from "./PerformanceConfig";
import {
    clearAutoProbeCache,
    getPerformancePolicy,
    initPerformancePolicy,
    refreshPerformancePolicy,
    subscribePerformancePolicy,
    type PerformancePolicy,
} from "./PerformancePolicy";

function recordPolicy(policy: PerformancePolicy, reason: string): void {
    diagEnv({
        performance: {
            mode: policy.mode,
            preset: policy.preset,
            tier: policy.tier,
            sceneResolution: policy.sceneResolution,
            drawDistanceCap: policy.drawDistanceCap,
            lodThresholdCap: policy.lodThresholdCap,
            fpsLimit: policy.fpsLimit,
            workerCount: policy.workerCount,
            mapSquareCacheLimit: policy.mapSquareCacheLimit,
            sceneChunkMaxSquares: policy.sceneChunkMaxSquares,
            cacheFullDat2: policy.cacheFullDat2,
            cacheRestore: policy.cacheRestore,
            cachePrefetch: policy.cachePrefetch,
            nearbyOnlyMaps: policy.nearbyOnlyMaps,
            oneMapSquarePerFrame: policy.oneMapSquarePerFrame,
            hudMaxHz: policy.hudMaxHz,
            reducedOverlayWork: policy.reducedOverlayWork,
            handheld: policy.facts.handheld,
            ios: policy.facts.ios,
            phone: policy.facts.phone,
            cores: policy.facts.cores,
            deviceMemoryGb: policy.facts.deviceMemoryGb,
        },
    });
    diagMark("performance-policy", reason, {
        mode: policy.mode,
        preset: policy.preset,
        tier: policy.tier,
        sceneResolution: policy.sceneResolution,
        fpsLimit: policy.fpsLimit,
        drawDistanceCap: policy.drawDistanceCap,
        workers: policy.workerCount,
    }, "info");
}

/** Applies the tier to the renderer/client state that can change without a reload. */
function applyPolicyToClient(client: OsrsClient | undefined, policy: PerformancePolicy): void {
    MapManager.lowEnd = policy.nearbyOnlyMaps;
    setMapSquareCacheLimit(policy.mapSquareCacheLimit);
    setSceneChunkCacheLimits(policy.sceneChunkMaxSquares, policy.sceneChunkMaxBytes);
    const renderer = client?.renderer as
        | (OsrsClient["renderer"] & { applyPerformancePolicy?: (policy: PerformancePolicy) => void })
        | undefined;
    renderer?.applyPerformancePolicy?.(policy);
}

/**
 * The single saved graphics preset. Replaces the old Low-end Device plugin (its explicit
 * setting is migrated to Low in PerformancePolicy) and feeds every performance gate.
 */
export class PerformancePlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Performance",
        description:
            "One graphics preset for low-end PCs: Auto, Low, Medium or High, with scene-resolution, " +
            "draw-distance and FPS overrides. Mobile memory limits still apply on High.",
        tags: ["graphics", "performance", "fps", "low detail", "mobile"],
        enabledByDefault: true,
        toggleable: false,
        configKey: "performanceplugin",
    };

    static config = PerformanceConfig;

    private readonly configManager = inject(ConfigManager);
    private readonly client = inject<OsrsClient>(CLIENT_TOKEN);
    private unsubscribe?: () => void;

    override async startUp(): Promise<void> {
        const policy = initPerformancePolicy(this.configManager);
        recordPolicy(policy, "initial");
        applyPolicyToClient(this.client, policy);
        this.unsubscribe = subscribePerformancePolicy((policy) => applyPolicyToClient(this.client, policy));
    }

    override async shutDown(): Promise<void> {
        this.unsubscribe?.();
        this.unsubscribe = undefined;
    }

    override setEnabledState(enabled: boolean): void {
        super.setEnabledState(enabled);
        if (enabled) {
            initPerformancePolicy(this.configManager);
            applyPolicyToClient(this.client, getPerformancePolicy());
        } else {
            refreshPerformancePolicy();
            applyPolicyToClient(this.client, getPerformancePolicy());
        }
    }

    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() !== PerformanceConfig.group) return;
        if (event.getKey() === "mode" && this.configManager.getConfig(PerformanceConfig).mode() === PerformanceMode.AUTO) {
            // Selecting Auto is the user's "re-detect" action: do not reuse an older probe tier.
            clearAutoProbeCache();
        }
        const policy = refreshPerformancePolicy();
        recordPolicy(policy, `config changed: ${event.getKey()}`);
        applyPolicyToClient(this.client, policy);
    }
}
