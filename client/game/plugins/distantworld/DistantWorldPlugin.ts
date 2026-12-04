import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { ClientToolbar } from "@runelite/client/ui/ClientToolbar";
import type { NavigationButton } from "@runelite/client/ui/NavigationButton";
import { GameState } from "@runelite/api/GameState";
import type { ConfigChanged, GameStateChanged, PluginMessage } from "@runelite/api/events";
import { ClientState } from "../../ClientState";
import { getMousePos } from "../../InputManager";
import type { OsrsClient } from "../../OsrsClient";
import type { WebGLOsrsRenderer } from "../../../render/WebGLOsrsRenderer";
import { send } from "../../../network/serverConnection/connection/send";
import { MenuTargetType } from "../../../rs/MenuEntry";
import type { SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
import type { MenuTransformContext } from "../../../ui/menu/menuTransforms";
import { menuAction, MENU_ACTION_DEPRIORITIZE_OFFSET } from "../../../ui/menu/MenuAction";
import type { MenuActionData } from "../../../ui/menu/menuEvents";
import { MenuOpcode } from "../../../ui/menu/MenuState";
import { osrsTargetLabel } from "../../../ui/menu/MenuBridge";
import { MINIMENU_BLOCK_ENTITY, MINIMENU_BLOCK_EXAMINE } from "../../../ui/menu/minimenuFilters";
import { getNpcMenuOptions } from "../../menu/WorldMenuBuilder";
import type { CosmeticNpc, SceneryFog, ScenerySettings } from "../ScenePresentation";
import type { WidgetOverlay, WidgetOverlayDrawContext } from "../ClientPluginManager";
import { WorkerSearchBackend } from "../shortestpath/pathfinder/WorkerSearchBackend";
import { getEffectiveNpcType } from "../../../render/webgpu/actors/actorPacking";
import { getNpcRenderMovementSeqSet } from "../../../rs/config/npctype/NpcType";
import { clampDistantWorldNumber, DistantWorldConfig, MAX_RENDER_DISTANCE, scalingOptions,
    type DistantWorldConfigKey, type DistantWorldNumberKey } from "./DistantWorldConfig";
import { DistantWorldState, MAX_DISTANT_SPAWNS, cosmeticActor, distanceTo, idleFrame, selectDistantSpawns,
    type DistantSpawn, type Tile } from "./DistantWorldState";
import { DistantApproach, type ApproachIntent } from "./DistantApproach";
import { createDistantWorldNavigationButton } from "./DistantWorldPanel";
import { DistantNpcMotion } from "./DistantNpcMotion";
import { DistantWorldPerformance, type ScalingRanges } from "./DistantWorldPerformance";
import { FOG_DISTANCE_PRESETS, FOG_RATE_PRESETS, NPC_DENSITIES, type NpcDensity } from "./DistantWorldPresets";

const CHANNEL = "distant-world";
const MAX_POSE_UPDATES = 64;
const POSE_INTERVAL_MS = 100;
const REDUCED_SCENERY_RETENTION_MS = 5000;
const OFFSCREEN_TRIM_RECOVERY_RATIO = 0.75;
const OFFSCREEN_TRIM_RECOVERY_MS = 5000;
const fogDistances: readonly number[] = Object.values(FOG_DISTANCE_PRESETS);
const fogRates: readonly number[] = Object.values(FOG_RATE_PRESETS);
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
type ClickFeedbackHost = Pick<WebGLOsrsRenderer, "spawnClickCross" | "toGLClickXY">;

/** Optional scenery and spawn previews. Server NPCs remain the sole interaction targets. */
export class DistantWorldPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Distant World", description: "Set terrain distance and fog, and see animated previews of distant NPCs",
        tags: ["draw distance", "scenery", "fog", "npc", "lod"], enabledByDefault: false, configKey: "distantworldplugin",
    };
    static config = DistantWorldConfig;
    readonly client = inject<OsrsClient>(CLIENT_TOKEN);
    private readonly manager = inject(ConfigManager);
    readonly config = this.manager.getConfig(DistantWorldConfig);
    private readonly toolbar = inject(ClientToolbar);
    private navigation?: NavigationButton;
    private unsubscribeConfig?: () => void;
    private inputCanvas?: HTMLCanvasElement;
    readonly world = new DistantWorldState();
    private backend?: WorkerSearchBackend;
    private nonce = 0;
    private catalogRequest = -1;
    private pendingResolve?: { request: number; intent: ApproachIntent };
    private nextCatalog = 0;
    private catalogAt = 0;
    private serverUnavailable = false;
    private nextTick = 0;
    private nextBudget = 0;
    private context = "";
    private actors: CosmeticNpc[] = [];
    private visibleDensity?: NpcDensity;
    private retainReducedSceneryUntil?: number;
    private trimOffscreenScenery = false;
    private trimBelowSince?: number;
    private performanceRenderer?: OsrsClient["renderer"];
    private readonly performance = new DistantWorldPerformance();
    private eligible = 0;
    private readonly poses = new Map<string, { seqId: number; frameId: number }>();
    private readonly motion = new DistantNpcMotion();
    private poseCursor = 0;
    private approachStatus?: string;
    private readonly listeners = new Set<() => void>();
    private dispatching = false;
    readonly approach = new DistantApproach({
        enabled: intent => this.config.npcs() && (!(intent.action || intent.examine) || this.config.deferredActions()),
        backend: () => this.backend ??= new WorkerSearchBackend(new URL(`${process.env.PUBLIC_URL || ""}/shortestpath/collision-map.zip`, window.location.href).href),
        position: () => this.player(),
        walk: (x, y) => this.client.routePlayerTo(x, y, this.client.runMode, true),
        stop: () => this.client.stopPlayerWalking(),
        resolve: intent => this.resolve(intent),
        status: text => { this.approachStatus = text; this.publish(); }, now: () => performance.now(),
    });
    private snapshot = this.readSnapshot();
    private readonly cancelInput = (event: Event) => {
        if (!this.approach.intent) return;
        if (event.type === "keydown") {
            if ((event.target as Element | null)?.closest?.("input, select, textarea, [contenteditable]")) return;
            if (!["Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes((event as KeyboardEvent).key)) return;
        } else {
            const pointer = event as PointerEvent;
            if ((pointer.button ?? 0) !== 0 || this.client.menuOpen || (this.inputCanvas as any)?.__ui?.menu?.open) return;
            // A pointer press precedes native widget dispatch. Let that dispatch
            // decide whether a UI operation replaces the approach, such as bank
            // access, or merely changes a setting such as the run toggle.
            const [x, y] = this.inputCanvas && Number.isFinite(pointer.clientX) && Number.isFinite(pointer.clientY)
                ? getMousePos(this.inputCanvas, pointer)
                : [this.client.inputManager.getInteractionMouseX(), this.client.inputManager.getInteractionMouseY()];
            if (this.client.isPointOverWidget(x, y)) return;
        }
        this.approach.cancel("Approach cancelled by input.", true);
    };
    readonly widgetOverlay: WidgetOverlay = new RangeOverlay(this);

    protected async startUp(): Promise<void> {
        this.performance.reset();
        this.trimOffscreenScenery = false;
        this.trimBelowSince = undefined;
        this.performanceRenderer = undefined;
        this.context = "";
        this.nextTick = this.nextBudget = this.nextCatalog = this.catalogAt = 0;
        this.serverUnavailable = false;
        this.poseCursor = 0;
        this.world.clear(); this.world.supported = true;
        this.unsubscribeConfig = this.manager.addListener(event => this.updateConfig(event));
        this.publish();
        this.navigation = createDistantWorldNavigationButton(this);
        this.toolbar.addNavigation(this.navigation);
        this.bindCanvas();
        window.addEventListener("keydown", this.cancelInput);
    }
    protected async shutDown(): Promise<void> {
        this.unsubscribeConfig?.();
        this.unsubscribeConfig = undefined;
        this.reset(); this.backend?.dispose(); this.backend = undefined;
        if (this.navigation) this.toolbar.removeNavigation(this.navigation);
        this.navigation = undefined;
        this.inputCanvas?.removeEventListener("pointerdown", this.cancelInput);
        this.inputCanvas = undefined;
        window.removeEventListener("keydown", this.cancelInput);
    }
    private bindCanvas(): void {
        const canvas = this.client.renderer?.canvas;
        if (canvas === this.inputCanvas) return;
        this.inputCanvas?.removeEventListener("pointerdown", this.cancelInput);
        this.inputCanvas = canvas;
        canvas?.addEventListener("pointerdown", this.cancelInput);
    }
    subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
    getState() { return this.snapshot; }
    setConfig<K extends DistantWorldConfigKey>(key: K, value: ReturnType<DistantWorldPlugin["config"][K]>): void {
        this.manager.setConfigValue(DistantWorldConfig, key, value);
    }
    getNumber(key: DistantWorldNumberKey): number {
        return clampDistantWorldNumber(key, this.config[key]());
    }
    private scalingFloor(key: keyof typeof scalingOptions): number | undefined {
        const mode = this.config.performanceMode();
        if (mode === "off") return;
        const option = scalingOptions[key];
        if (mode !== "custom") return option.minimum;
        return this.config[option.toggle]() ? this.getNumber(option.floor) : undefined;
    }
    private scaledDistance(key: "distance" | "npcDistance"): number {
        const maximum = this.getNumber(key);
        const floor = this.scalingFloor(key);
        return floor === undefined ? maximum : this.performance.limit(key, { maximum, floor });
    }
    requestedDensity() {
        const requested = this.config.npcDensity();
        return NPC_DENSITIES.includes(requested) ? requested : "full";
    }
    private npcDensity() {
        const requested = this.requestedDensity();
        return this.scalingFloor("npcLimit") === undefined ? requested : this.performance.density(requested);
    }
    private sceneryOwner(): string | undefined {
        if (this.client.editorRenderDistance !== undefined) return "Scene editor";
        return this.client.clientPlugins.scenerySettingsOwner();
    }
    private terrainDistance(owner = this.sceneryOwner()): number {
        if (!owner) return this.scaledDistance("distance");
        const renderer = this.client.renderer;
        return clamp(renderer?.resolveEffectiveRenderDistanceTiles?.(renderer.stats?.frameCount ?? 0)
            ?? this.client.editorRenderDistance ?? this.client.clientPlugins?.gpuSettings?.()?.drawDistance
            ?? this.client.renderDistance, 0, MAX_RENDER_DISTANCE);
    }
    private previewDistance(terrainDistance = this.terrainDistance()): number {
        return Math.min(terrainDistance, this.scaledDistance("npcDistance"));
    }
    private previewStatus(available: boolean, distance: number): string | undefined {
        if (!this.isStarted() || !this.client.isLoggedIn()) return "Log in to apply these settings.";
        if (!ClientState.scenePositionReady) return "Waiting for the scene to load.";
        if (!available) return "Distant World is inactive in this area.";
        if (distance === 0) return "Only live NPCs are shown at Vanilla distance.";
        if (this.serverUnavailable) return "This server has not loaded NPC previews.";
        if (this.world.request < 0) return "Waiting for NPC spawn data.";
        if (distance <= this.world.viewDistance + 3) return "The preview distance is too short to show distant NPCs.";
    }
    private readSnapshot() {
        const sceneryOwner = this.sceneryOwner();
        const sceneryActive = !!this.player() && this.world.supported;
        const distance = sceneryActive ? this.terrainDistance(sceneryOwner) : this.getNumber("distance");
        const npcDistance = this.previewDistance(distance);
        const stats = this.client.renderer?.stats;
        const fps = stats?.frameTimeFps;
        return {
            distance, sceneryActive, sceneryOwner, status: this.previewStatus(sceneryActive, npcDistance),
            npcDistance, npcDistanceTier: this.scaledDistance("npcDistance"), npcDensity: this.visibleDensity ?? this.npcDensity(),
            previews: this.actors.length, eligible: this.eligible, previewLimit: this.getNumber("npcLimit"),
            truncated: this.world.truncated, fps: fps && Number.isFinite(fps) ? Math.round(fps) : undefined,
            fpsCap: stats && stats.frameBudgetMs > 0 ? Math.round(1000 / stats.frameBudgetMs) : undefined,
            gpuMiB: Math.round((stats?.geometryGpuBytes ?? 0) / 1048576),
            approaching: !!this.approach.intent, approachStatus: this.approachStatus,
        };
    }
    private publish(): void {
        this.snapshot = this.readSnapshot();
        this.listeners.forEach(listener => listener());
    }
    player(): Tile | undefined {
        if (!this.isStarted() || !this.client.isLoggedIn() || !ClientState.scenePositionReady || ClientState.inInstance) return;
        const id = this.client.playerEcs.getIndexForServerId(this.client.controlledPlayerServerId);
        if (id === undefined || this.client.playerEcs.getWorldViewId(id) >= 0) return;
        return { x: Math.floor(this.client.playerEcs.getX(id) / 128), y: Math.floor(this.client.playerEcs.getY(id) / 128), plane: this.client.playerEcs.getLevel(id) };
    }
    getFog(): SceneryFog {
        const mode = this.config.fogMode();
        if (mode === "off") return { mode };
        if (mode === "custom") return { mode, start: this.getNumber("fogStart"), end: this.getNumber("fogEnd") };
        const distance = this.config.fogDistance();
        const rate = this.config.fogRate();
        return {
            mode: "relative",
            endFraction: fogDistances.includes(distance) ? distance : FOG_DISTANCE_PRESETS.Distant,
            fadeFraction: fogRates.includes(rate) ? rate : FOG_RATE_PRESETS.Sharp,
        };
    }
    scenerySettings(): ScenerySettings | undefined {
        if (!this.player() || !this.world.supported || this.sceneryOwner()) return;
        const hd = this.client.clientPlugins?.hdSettings?.();
        return {
            drawDistance: this.terrainDistance(), detailDistance: hd?.detailDistance ?? Math.max(40, this.world.viewDistance + 8),
            retainReducedSceneryUntil: this.retainReducedSceneryUntil,
            trimOffscreenScenery: this.trimOffscreenScenery,
            fog: this.getFog(),
            fogHeight: this.getNumber("fogHeight"),
        };
    }
    cosmeticNpcs(): readonly CosmeticNpc[] {
        if (!this.isStarted() || !this.player()) return [];
        const now = performance.now();
        for (const actor of this.actors) this.motion.apply(actor, now);
        return this.actors;
    }
    private reset(): void {
        this.approach.cancel(undefined, true); this.world.clear(); this.actors = []; this.eligible = 0; this.poses.clear(); this.motion.clear(); this.poseCursor = 0;
        this.visibleDensity = undefined;
        this.retainReducedSceneryUntil = undefined;
        this.trimOffscreenScenery = false;
        this.trimBelowSince = undefined;
        this.performanceRenderer = undefined;
        this.approachStatus = undefined;
        this.catalogRequest = -1; this.pendingResolve = undefined; this.nonce++;
    }
    onGameStateChanged(event: GameStateChanged): void {
        if (event.getGameState() === GameState.LOADING || event.getGameState() === GameState.LOGGED_IN) return;
        this.reset(); this.context = ""; this.nextCatalog = 0; this.catalogAt = 0; this.serverUnavailable = false; this.world.supported = true;
        this.performance.reset();
        this.publish();
    }
    private updateConfig(event: ConfigChanged): void {
        if (event.getGroup() !== DistantWorldConfig.group) return;
        const key = event.getKey();
        if (key === "deferredActions") this.cancelDisabledApproach();
        if (key === "distance" || key === "npcDistance" || key === "npcDensity" || key === "npcs" || key === "performanceMode"
            || Object.values(scalingOptions).some(({ toggle, floor }) => key === toggle || key === floor)) {
            this.performance.reset();
            this.retainReducedSceneryUntil = undefined;
            this.visibleDensity = undefined;
        }
        if (key === "distance" || key === "performanceMode" || key === "scaleTerrain" || key === "terrainFloor" || key === "memoryBudget") {
            this.trimOffscreenScenery = false;
            this.trimBelowSince = undefined;
        }
        if (key === "npcs" && !this.config.npcs()) this.approach.cancel(undefined, true);
        if (key === "distance" || key === "npcDistance" || key === "npcs") {
            this.nextCatalog = Math.min(this.nextCatalog, performance.now() + 750);
        }
        if (key === "distance" || key === "npcDistance" || key === "npcDensity" || key === "npcs" || key === "npcLimit") {
            this.actors = [];
            this.eligible = 0;
        }
        this.publish();
    }
    private cancelDisabledApproach(): void {
        if (this.config.deferredActions()) return;
        this.pendingResolve = undefined;
        const intent = this.approach.intent;
        if (intent?.action || intent?.examine) this.approach.cancel("Interaction on arrival disabled.", true);
    }
    onMenuOptionClicked(action: MenuActionData): boolean {
        const opcode = action.opcode >= MENU_ACTION_DEPRIORITIZE_OFFSET
            ? action.opcode - MENU_ACTION_DEPRIORITIZE_OFFSET : action.opcode;
        const widgetOperation = [MenuOpcode.WidgetType1, MenuOpcode.WidgetType4, MenuOpcode.WidgetType5,
            MenuOpcode.CC_OP, MenuOpcode.CC_OP_LowPriority].includes(opcode);
        const runToggle = widgetOperation && /^(?:toggle|enable|disable) run$/i.test(action.option.replace(/<[^>]*>/g, "").trim());
        if (!this.dispatching && !runToggle) this.approach.cancel(undefined, true);
        return false;
    }
    onClientTick(): void {
        if (!this.isStarted()) return;
        const now = performance.now();
        if (now < this.nextTick) return;
        this.nextTick = now + 100;
        this.bindCanvas();
        const player = this.player();
        const context = player ? `${player.plane}:${player.x >> 6}:${player.y >> 6}` : "unavailable";
        const contextChanged = context !== this.context;
        if (contextChanged) {
            const previous = this.context;
            this.context = context; this.nextCatalog = 0; this.actors = [];
            // Walking over a region boundary keeps its route. Planes and submaps cancel it.
            if (!player || previous.split(":")[0] !== context.split(":")[0]) this.reset();
        }
        if (!player) {
            this.performance.resetSample();
            this.trimBelowSince = undefined;
            if (contextChanged || now >= this.nextBudget) {
                this.nextBudget = now + 1000;
                this.publish();
            }
            return;
        }
        const budgetDue = now >= this.nextBudget;
        if (budgetDue) this.nextBudget = now + 1000;
        if (!this.world.supported) this.trimBelowSince = undefined;
        const performanceChanged = this.world.supported && this.updatePerformance(now);
        if (performanceChanged) this.nextCatalog = Math.min(this.nextCatalog, now + 750);
        if (now >= this.nextCatalog) {
            this.catalogRequest = ++this.nonce; this.nextCatalog = now + 3000;
            let radius = this.config.npcs() ? this.previewDistance() : 0;
            if (this.approach.intent) radius = Math.max(radius, this.world.viewDistance);
            const maps = radius > 0
                ? this.client.renderer?.mapManager.visibleMaps.slice(0, 1024).map(map => (map.mapX << 8) | map.mapY)
                : undefined;
            send({ type: "plugin_message", payload: { channel: CHANNEL, data: { type: "catalog", request: this.catalogRequest, revision: this.world.revision, radius, maps } } });
        }
        if (now - this.catalogAt > 8000) {
            if (this.world.request >= 0) this.world.expireCatalog();
            if (!this.serverUnavailable) this.approachStatus = undefined;
        }
        this.buildActors(player, now);
        this.approach.tick(this.world.viewDistance);
        if (budgetDue || contextChanged || performanceChanged) this.publish();
    }
    private updatePerformance(now: number): boolean {
        const renderer = this.client.renderer;
        if (this.performanceRenderer !== renderer) {
            this.performanceRenderer = renderer;
            this.performance.resetSample();
            this.trimOffscreenScenery = false;
            this.trimBelowSince = undefined;
        }
        if (!renderer || renderer.running === false || this.config.performanceMode() === "off"
            || renderer.shouldPauseAdaptiveQuality?.(now)
            || (typeof document !== "undefined" && document.hidden)) {
            this.performance.resetSample();
            this.trimBelowSince = undefined;
            return false;
        }
        const { stats } = renderer;
        const geometryMiB = stats.geometryGpuBytes / 1048576;
        const memoryBudget = this.getNumber("memoryBudget");
        const geometryAtBudget = geometryMiB >= memoryBudget;
        const owner = this.sceneryOwner();
        const terrainFloor = this.scalingFloor("distance");
        const canTrim = !owner && terrainFloor !== undefined;
        const wasTrimming = this.trimOffscreenScenery;
        if (canTrim && geometryAtBudget) this.trimOffscreenScenery = true;
        // Leave room for the warm ring to rebuild without immediately hitting the budget again.
        if (canTrim && this.trimOffscreenScenery && geometryMiB < memoryBudget * OFFSCREEN_TRIM_RECOVERY_RATIO) {
            this.trimBelowSince ??= now;
            if (now - this.trimBelowSince >= OFFSCREEN_TRIM_RECOVERY_MS) {
                this.trimOffscreenScenery = false;
                this.trimBelowSince = undefined;
            }
        } else this.trimBelowSince = undefined;
        const trimChanged = wasTrimming !== this.trimOffscreenScenery;
        if (geometryAtBudget) this.retainReducedSceneryUntil = undefined;
        const fps = this.performance.measureFps(now, stats.frameCount, stats.lastFrameTime);
        if (fps === undefined) return trimChanged;
        const distance = this.terrainDistance(owner);
        const ranges: ScalingRanges = {};
        const requestedDistance = this.getNumber("distance");
        if (!owner && terrainFloor !== undefined) ranges.distance = { maximum: requestedDistance, floor: terrainFloor };
        const showNpcs = this.config.npcs();
        if (showNpcs) {
            const npcDistanceFloor = this.scalingFloor("npcDistance");
            if (npcDistanceFloor !== undefined) ranges.npcDistance = {
                maximum: this.getNumber("npcDistance"), floor: npcDistanceFloor,
            };
            if (this.scalingFloor("npcLimit") !== undefined) ranges.density = this.requestedDensity();
        }
        const changed = this.performance.updateFps(now, fps, this.getNumber("targetFps"), this.getNumber("minimumFps"), stats.frameBudgetMs,
            ranges, {
                npcDistance: showNpcs ? this.previewDistance(distance) : 0,
                handoff: this.world.viewDistance + 3,
                geometryAtBudget,
                terrainSettled: !renderer.mapManager.hasPendingVisibleMapLoads(stats.frameCount),
                eligiblePreviews: showNpcs && this.world.request >= 0 && now - this.catalogAt <= 8000
                    ? this.eligible : undefined,
            });
        if (changed && !owner && !geometryAtBudget && !this.trimOffscreenScenery && this.terrainDistance() < distance) {
            // Keep ready geometry available for the retry, including its backoff.
            this.retainReducedSceneryUntil = Math.max(now, this.performance.nextRecoveryAt) + REDUCED_SCENERY_RETENTION_MS;
        }
        return changed || trimChanged;
    }
    private buildActors(player: Tile, now: number): void {
        const active = this.config.npcs() && this.world.supported && now - this.catalogAt <= 8000;
        const previewLimit = active ? this.getNumber("npcLimit") : 0;
        const distance = previewLimit > 0 ? this.previewDistance() : 0;
        if (distance <= this.world.viewDistance + 3) {
            this.actors = []; this.eligible = 0; this.visibleDensity = undefined; this.poses.clear(); this.motion.clear(); return;
        }
        const maps = this.client.renderer?.mapManager.visibleMaps;
        const loaded = maps ? new Set(maps.map(map => (map.mapX << 8) | map.mapY)) : undefined;
        const scene = this.client.sceneGeometry, canvas = this.client.renderer?.canvas;
        const allowed = (x: number, y: number) => {
            const tiles = Math.max(Math.abs(x - player.x), Math.abs(y - player.y));
            return tiles > this.world.viewDistance + 3 && tiles <= distance;
        };
        const sample = { x: 0, y: 0 };
        const priorityOf = (spawn: DistantSpawn) => {
            sample.x = spawn.x + .5; sample.y = spawn.y + .5;
            this.motion.position(spawn.key, now, sample);
            const { x, y } = sample;
            if (loaded && !loaded.has(((Math.floor(x) >> 6) << 8) | (Math.floor(y) >> 6))) return;
            if (!scene || !canvas?.width || !canvas.height) return 0;
            const h = scene.tileHeight(x, y, spawn.plane);
            const foot = scene.worldToScreen(x, h, y), head = scene.worldToScreen(x, h - 6, y);
            if (!foot || !head) return;
            const pad = 24;
            return Math.max(foot[0], head[0]) >= -pad && Math.min(foot[0], head[0]) <= canvas.width + pad
                && Math.max(foot[1], head[1]) >= -pad && Math.min(foot[1], head[1]) <= canvas.height + pad ? 0 : undefined;
        };
        const visible = this.world.visible(player, distance, MAX_DISTANT_SPAWNS, index => {
            const ecs = this.client.npcEcs.getEcsIdForServer(index);
            return ecs !== undefined && this.client.npcEcs.isActive(ecs) && this.client.npcEcs.isLinked(ecs);
        }, priorityOf);
        // A walking real NPC may enter range before the next catalog response links its index.
        // Suppression may hide a preview; it never selects an interaction target.
        const live: { typeId: number; x: number; y: number; plane: number }[] = [];
        const linked = new Set([...this.world.links.values()].map(index => this.client.npcEcs.getEcsIdForServer(index)));
        for (const id of this.client.npcEcs.getServerLinkedEcsIds()) {
            if (linked.has(id) || !this.client.npcEcs.isActive(id) || this.client.npcEcs.getWorldViewId(id) >= 0) continue;
            const typeId = getEffectiveNpcType(this.client, this.client.npcEcs.getNpcTypeId(id))?.id;
            if (typeId !== undefined) live.push({ typeId, x: this.client.npcEcs.getWorldX(id) / 128, y: this.client.npcEcs.getWorldY(id) / 128, plane: this.client.npcEcs.getLevel(id) });
        }
        // Reject unloaded/off-screen bodies before asking either renderer to build a model or pose.
        const eligible = visible.filter(spawn => {
            let nearest = -1, distance = Infinity;
            live.forEach((npc, index) => {
                const d = npc.typeId === spawn.typeId ? distanceTo(npc, spawn) : Infinity;
                if (d <= (spawn.radius ?? 0) + 4 && d < distance) { nearest = index; distance = d; }
            });
            if (nearest < 0) return true;
            live.splice(nearest, 1); // One real actor must not erase every nearby spawn of its type.
            return false;
        });
        this.eligible = eligible.length;
        const { selected, density } = selectDistantSpawns(eligible, previewLimit, this.npcDensity(), this.requestedDensity(),
            this.scalingFloor("npcLimit") ?? 0);
        this.visibleDensity = density;
        const poseTime = Math.floor(now / POSE_INTERVAL_MS) * POSE_INTERVAL_MS;
        const types = new Map<number, NonNullable<ReturnType<typeof getEffectiveNpcType>>>();
        for (const spawn of selected) {
            if (types.has(spawn.typeId)) continue;
            const type = getEffectiveNpcType(this.client, spawn.typeId);
            if (!type) continue;
            types.set(spawn.typeId, type);
        }
        const flags = (plane: number, x: number, y: number): number | undefined => {
            const map = this.client.renderer?.mapManager.mapSquares.get(((x >> 6) << 8) | (y >> 6));
            const collision = map as { collisionMaps?: readonly unknown[] } | undefined;
            if (!collision?.collisionMaps?.[plane]) return undefined;
            return this.client.renderer?.getCollisionFlagAt(plane, x, y);
        };
        const groups = new Map<string, { seqId: number }>();
        const actorPoses = new Map<string, string>();
        const sequences = new Map([...types].map(([id, type]) => {
            const { idle, walk } = getNpcRenderMovementSeqSet(type, undefined, this.client.basTypeLoader);
            return [id, { idle, walk }];
        }));
        for (const spawn of selected) {
            const type = types.get(spawn.typeId);
            if (!type) continue;
            const { idle, walk } = sequences.get(spawn.typeId)!;
            const movement = this.motion.advance(spawn, Math.max(1, type.size), walk >= 0 && walk !== idle, now, flags, allowed);
            const seqId = movement.moving && walk >= 0 ? walk : idle;
            const key = `${spawn.typeId}:${seqId}`;
            groups.set(key, { seqId }); actorPoses.set(spawn.key, key);
            if (!this.poses.has(key)) this.poses.set(key, { seqId, frameId: 0 });
        }
        for (const key of this.poses.keys()) if (!groups.has(key)) this.poses.delete(key);
        // Bound animation work, not which types exist. Walking and idle actors share separate poses.
        const ids = [...groups.keys()];
        const updates = Math.min(MAX_POSE_UPDATES, ids.length);
        for (let i = 0; i < updates; i++) {
            const id = ids[(this.poseCursor + i) % ids.length], { seqId } = groups.get(id)!;
            let frame = 0;
            try {
                const seq = seqId >= 0 ? this.client.seqTypeLoader.load(seqId) : undefined;
                frame = seq?.isSkeletalSeq() ? Math.floor(poseTime / 100) * 5 % Math.max(1, seq.getSkeletalDuration()) : idleFrame(seq?.frameLengths ?? [], poseTime);
            } catch {}
            this.poses.set(id, { seqId, frameId: frame });
        }
        this.poseCursor = ids.length ? (this.poseCursor + updates) % ids.length : 0;
        this.actors = selected.flatMap(spawn => {
            const type = types.get(spawn.typeId), key = actorPoses.get(spawn.key), pose = key ? this.poses.get(key) : undefined;
            if (!type || !pose) return [];
            const actor = cosmeticActor(spawn, Math.max(1, type.size), pose.seqId, pose.frameId);
            this.motion.apply(actor, now);
            return [actor];
        }).sort((a, b) => a.typeId - b.typeId || a.seqId - b.seqId || a.frameId - b.frameId);
    }
    onPluginMessage(event: PluginMessage): void {
        if (!this.isStarted() || event.channel !== CHANNEL || !this.player()) return;
        const data = event.data as Record<string, unknown> | null;
        if (!data || typeof data !== "object") return;
        if (data.type === "unavailable") {
            this.world.clear(); this.actors = []; this.eligible = 0; this.poses.clear(); this.motion.clear();
            this.approach.cancel(undefined, true); this.pendingResolve = undefined;
            this.serverUnavailable = true;
            this.publish(); return;
        }
        if (this.world.accept(data, this.catalogRequest)) {
            if (data.type === "catalog") this.motion.retain(this.world.spawns);
            this.serverUnavailable = false;
            this.catalogAt = performance.now();
            if (!this.world.supported) { this.actors = []; this.approach.cancel(undefined, true); }
            this.publish(); return;
        }
        const intent = this.approach.intent;
        if (data.type !== "resolved" || !intent || this.pendingResolve?.intent !== intent
            || data.request !== this.pendingResolve.request || data.key !== intent.spawn.key) return;
        if (!this.config.deferredActions()) {
            this.cancelDisabledApproach(); return;
        }
        const index = Number(data.index), typeId = Number(data.typeId);
        const ecsId = this.client.npcEcs.getEcsIdForServer(index);
        const player = this.player()!;
        if (!Number.isInteger(index) || index < 0 || ecsId === undefined || !this.client.npcEcs.isLinked(ecsId)
            || !this.client.npcEcs.isActive(ecsId) || getEffectiveNpcType(this.client, this.client.npcEcs.getNpcTypeId(ecsId))?.id !== typeId
            || this.client.npcEcs.getWorldViewId(ecsId) >= 0 || this.client.npcEcs.getLevel(ecsId) !== player.plane) return;
        const npcTile = { x: this.client.npcEcs.getWorldX(ecsId) / 128, y: this.client.npcEcs.getWorldY(ecsId) / 128, plane: player.plane };
        if (distanceTo(player, npcTile) > this.world.viewDistance) return;
        const type = getEffectiveNpcType(this.client, typeId);
        if (intent.action && (!type || !getNpcMenuOptions(type).some(option => option.actionIndex === intent.actionIndex && option.option === intent.action))) {
            this.approach.cancel("The real NPC no longer offers that action.", true); return;
        }
        this.approach.cancel(`Found ${intent.spawn.name}.`, true);
        if (!intent.examine && (!intent.action || intent.actionIndex === undefined)) return;
        this.dispatching = true;
        try { menuAction(0, 0, intent.examine ? MenuOpcode.ExamineNpc : MenuOpcode.NpcFirstOption + intent.actionIndex!,
            index, -1, intent.examine ? "Examine" : intent.action!, intent.spawn.name, 0, 0); }
        finally { this.dispatching = false; }
    }
    private resolve(intent: ApproachIntent): void {
        const request = ++this.nonce;
        this.pendingResolve = { request, intent };
        send({ type: "plugin_message", payload: { channel: CHANNEL, data: { type: "resolve", request, key: intent.spawn.key } } });
    }
    transformMenuEntries(entries: SimpleMenuEntry[], context: MenuTransformContext): SimpleMenuEntry[] {
        if (context.surface !== "world" || !this.config.npcs() || !this.player() || !this.actors.length
            || !entries.some(row => row.opcode !== MenuOpcode.Cancel && row.option !== "Cancel")) return entries;
        const mouseX = this.client.inputManager.getInteractionMouseX(), mouseY = this.client.inputManager.getInteractionMouseY();
        const scene = this.client.sceneGeometry;
        if (!scene) return entries;
        let closest: CosmeticNpc | undefined, best = Infinity;
        for (const actor of this.actors) {
            if (!this.client.renderer?.mapManager.visibleMaps.some(map => map.mapX === Math.floor(actor.x / 64) && map.mapY === Math.floor(actor.y / 64))) continue;
            const h = scene.tileHeight(actor.x, actor.y, actor.plane);
            const foot = scene.worldToScreen(actor.x, h, actor.y);
            const head = scene.worldToScreen(actor.x, h - scene.npcHeight(actor.typeId) / 128, actor.y);
            if (!foot || !head) continue;
            const radius = clamp(Math.abs(foot[1] - head[1]) * .4, 5, 24);
            const dx = Math.abs(foot[0] - mouseX), dy = Math.max(head[1] - mouseY, mouseY - foot[1], 0);
            const d = dx * dx + dy * dy;
            if (d < radius * radius && d < best) { closest = actor; best = d; }
        }
        const spawn = this.world.spawns.find(s => s.key === closest?.key);
        if (!spawn) return entries;
        const type = getEffectiveNpcType(this.client, spawn.typeId);
        if (!type) return entries;
        const normal: SimpleMenuEntry[] = [], low: SimpleMenuEntry[] = [], examine: SimpleMenuEntry[] = [];
        const showEntityOptions = this.client.minimenuBlockModes?.[MINIMENU_BLOCK_ENTITY] !== 0;
        const interactOnArrival = this.config.deferredActions();
        const makeRow = (option: string, intent: ApproachIntent): SimpleMenuEntry => ({
            option,
            target: `${osrsTargetLabel({ option, targetName: spawn.name, targetType: MenuTargetType.NPC,
                targetId: type.id, targetLevel: type.combatLevel }, {
                localPlayerCombatLevel: ClientState.localPlayerCombatLevel, includeExamineIds: this.client.debugId,
            })}</col> (distant preview)`,
            targetType: MenuTargetType.NPC, targetId: type.id, cosmeticNpcKey: spawn.key,
            opcode: MenuOpcode.Custom, deprioritized: true,
            onClick: (gx, gy, context) => {
                if (context?.source !== "menu" || !this.config.npcs() || !this.player()
                    || ((intent.action || intent.examine) && !this.config.deferredActions())) return;
                // Custom preview rows bypass the native world-entry handler. Reuse
                // its cached click sprites immediately, before asynchronous routing.
                const renderer = this.client.renderer as unknown as ClickFeedbackHost & { interactionHost?: ClickFeedbackHost };
                const host = renderer?.interactionHost ?? renderer;
                const xy = gx !== undefined && gy !== undefined ? { sx: gx, sy: gy } : host?.toGLClickXY?.();
                if (xy && closest) host?.spawnClickCross?.(
                    { tileX: Math.floor(closest.x), tileY: Math.floor(closest.y), plane: closest.plane },
                    xy, intent.action || intent.examine ? "red" : "yellow",
                );
                void this.approach.begin(intent);
            },
        });
        if (!interactOnArrival && showEntityOptions) {
            normal.push(makeRow("Walk to", { spawn }));
        } else if (showEntityOptions) {
            // Display order matches the world menu: Attack, then cache slots 0..4.
            const options = getNpcMenuOptions(type).sort((a, b) => Number(b.isAttack) - Number(a.isAttack) || a.actionIndex - b.actionIndex);
            for (const { option, actionIndex, isAttack } of options) {
                if (isAttack && ClientState.npcAttackOption === 3) continue;
                const deprioritized = isAttack
                    ? ClientState.npcAttackOption === 1 || ClientState.npcAttackOption === 0 && type.combatLevel > ClientState.localPlayerCombatLevel
                    : type.isFollower && ClientState.followerOpsLowPriority;
                const row = makeRow(option, { spawn, action: option, actionIndex });
                (deprioritized ? low : normal).push(row);
            }
        }
        if (interactOnArrival && this.client.minimenuBlockModes?.[MINIMENU_BLOCK_EXAMINE] !== 0) {
            examine.push(makeRow("Examine", { spawn, examine: true }));
        }
        const last = entries.at(-1);
        const split = last?.opcode === MenuOpcode.Cancel || last?.option === "Cancel" ? entries.length - 1 : entries.length;
        return [...entries.slice(0, split), ...normal, ...low, ...examine, ...entries.slice(split)];
    }
}

/** The server reports a square NPC update boundary. This is not a simulation boundary. */
class RangeOverlay implements WidgetOverlay {
    readonly drawBelowWidgets = true;
    private segments: [number, number][][] = [];
    constructor(private readonly plugin: DistantWorldPlugin) {}
    signature(): string {
        this.segments = [];
        const player = this.plugin.player();
        if (!player || !this.plugin.config.showRange() || !this.plugin.world.supported || this.plugin.world.request < 0) return "";
        const r = this.plugin.world.viewDistance, x = player.x, y = player.y, scene = this.plugin.client.sceneGeometry;
        if (!scene) return "";
        const corners = [[x - r, y - r], [x + r + 1, y - r], [x + r + 1, y + r + 1], [x - r, y + r + 1]];
        for (let edge = 0; edge < 4; edge++) {
            const a = corners[edge], b = corners[(edge + 1) % 4];
            let previous: [number, number] | undefined;
            for (let step = 0; step <= 2 * r + 1; step++) {
                const t = step / (2 * r + 1), cx = a[0] + (b[0] - a[0]) * t, cy = a[1] + (b[1] - a[1]) * t;
                const p = scene.worldToScreen(cx, scene.tileHeight(cx, cy, player.plane) - .02, cy);
                if (p && previous) this.segments.push([previous, [p[0], p[1]]]);
                previous = p ? [p[0], p[1]] : undefined;
            }
        }
        return JSON.stringify(this.segments.map(s => s.map(p => p.map(Math.round))));
    }
    draw(context: WidgetOverlayDrawContext) {
        for (const points of this.segments) context.renderer.drawPolyline(points, 1.5, [0.2, .85, 1, .65], false);
        return this.segments.map(points => ({ x: Math.min(points[0][0], points[1][0]) - 2, y: Math.min(points[0][1], points[1][1]) - 2,
            w: Math.abs(points[0][0] - points[1][0]) + 4, h: Math.abs(points[0][1] - points[1][1]) + 4 }));
    }
}
