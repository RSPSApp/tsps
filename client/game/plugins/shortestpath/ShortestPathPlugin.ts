import { ChatMessageType } from "@runelite/api/ChatMessageType";
import { GameState } from "@runelite/api/GameState";
import type { ChatMessage, ConfigChanged, GameStateChanged, ItemContainerChanged, PluginMessage, WidgetLoaded } from "@runelite/api/events";
import * as InterfaceID from "@runelite/api/gameval/InterfaceID";
import * as InventoryID from "@runelite/api/gameval/InventoryID";
import * as VarbitID from "@runelite/api/gameval/VarbitID";
import type { ConfigOf } from "@runelite/client/config/ConfigItem";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { MenuTargetType } from "../../../rs/MenuEntry";
import { toRuneLiteGameState } from "../../../runelite/impl/GameStateMapping";
import type { SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
import type { MenuTransformContext } from "../../../ui/menu/menuTransforms";
import { ClientState } from "../../ClientState";
import type { OsrsClient } from "../../OsrsClient";
import { fromLocalInstance, toLocalInstance, type InstanceScene, type WorldPoint } from "../../scene/worldPoint";
import type { WidgetOverlay, WorldMapOverlayContext } from "../ClientPluginManager";
import { ORBS_NOMAP_WORLDMAP, ORBS_WORLDMAP } from "../groundmarkers/GroundMarkerSharingManager";
import { BankPickupProjection, type BankPickupResult } from "./pathfinder/BankPickupAnalysis";
import type { CollisionMap } from "./pathfinder/CollisionMap";
import type { PathStep } from "./pathfinder/NodeGraph";
import type { PathfinderResult } from "./pathfinder/Pathfinder";
import { type PathTransport } from "./pathfinder/PathfinderConfig";
import type { PathSearchBackend, PathSearchRequest } from "./pathfinder/PathSearch";
import { capturePlayer } from "./playerState";
import { Requirements, type PlayerSnapshot, type RoutingSettings } from "./requirement/Requirements";
import { RespawnService } from "./requirement/RespawnService";
import { loadBankDestinations, loadTransports, RESOURCE_DIR, type BankDestination } from "./resources";
import { drawWorldMapPath, PathMinimapOverlay, PathTileOverlay, type BankPickupHint } from "./ShortestPathOverlays";
import { BankItemHighlightOverlay } from "./overlay/BankItemHighlightOverlay";
import { TeleportHighlightOverlay } from "./overlay/TeleportHighlightOverlay";
import { toRealPackedPoint } from "./InstanceWorldPoint";
import { CONFIG_GROUP, RESPAWN_POINT, ShortestPathConfig, type TeleportationItem } from "./ShortestPathConfig";
import type { Transport } from "./transport/Transport";
import { type Unlock } from "./transport/TransportItems";
import { distanceBetween, packWorldPoint, UNDEFINED, unpackWorldPlane, unpackWorldX, unpackWorldY } from "./WorldPointUtil";

/** JagexColors.MENU_TARGET. */
const MENU_TARGET = "ff9040";
/**
 * RefreshCoordinator.ITEM_PANELS: while one is open, any item change re-plans the route on the
 * next tick; opening one re-plans too, since that is when its contents become known.
 */
const ITEM_PANELS = new Set<number>([InterfaceID.BANKMAIN, InterfaceID.BANK_DEPOSITBOX, InterfaceID.SHARED_BANK,
    InterfaceID.SHOPMAIN, InterfaceID.GE_OFFERS, InterfaceID.GE_COLLECT]);
/** ItemStateService.onVarbitChanged: the rune pouch and Lumbridge Elite diary change items without a container event. */
const ITEM_VARBITS = [VarbitID.LUMBRIDGE_DIARY_ELITE_COMPLETE,
    VarbitID.RUNE_POUCH_TYPE_1, VarbitID.RUNE_POUCH_TYPE_2, VarbitID.RUNE_POUCH_TYPE_3,
    VarbitID.RUNE_POUCH_TYPE_4, VarbitID.RUNE_POUCH_TYPE_5, VarbitID.RUNE_POUCH_TYPE_6,
    VarbitID.RUNE_POUCH_QUANTITY_1, VarbitID.RUNE_POUCH_QUANTITY_2, VarbitID.RUNE_POUCH_QUANTITY_3,
    VarbitID.RUNE_POUCH_QUANTITY_4, VarbitID.RUNE_POUCH_QUANTITY_5, VarbitID.RUNE_POUCH_QUANTITY_6];
const colour = (text: string) => `<col=${MENU_TARGET}>${text}</col>`;
const SET = "Set";
const CLEAR = "Clear";
const TARGET = colour("Target");
const START = colour("Start");
const PATH = colour("Path");

const EMPTY_ITEM_IDS: ReadonlySet<number> = new Set();

/** Settings that only change how the path is drawn; any other key recalculates the path. */
const DISPLAY_KEYS = new Set([
    "cancelInstead", "recalculateDistance", "finishDistance", "showUnreachableText", "showTileCounter", "tileCounterStep",
    "showTransportInfo", "drawMap", "drawMinimap", "drawTiles", "pathStyle", "colourPath", "colourPathCalculating",
    "colourPathUnreachable", "colourTransports", "colourCollisionMap", "colourText", "drawTransports", "drawCollisionMap",
    "unreachableText", "showTeleportPulse", "showBankPickupInfo", "highlightSpellbookSpells", "highlightInventoryItems",
    "highlightBankPickupItems", "colourTeleportPulse", "colourBankPickupHighlight",
]);

/** A respawn point setting (its value, or its name from a plugin message) as the name its rows end with. */
function respawnPointName(value: unknown): string | undefined {
    for (const [name, point] of Object.entries(RESPAWN_POINT)) {
        if (value === point || value === name) return name;
    }
    return undefined;
}

/** The search being shown: upstream's ActiveSearch, as the worker reports it. */
export type ActiveSearch = {
    readonly start: number;
    readonly targets: readonly number[];
    path: PathStep[];
    result: PathfinderResult | null;
    cancel: () => void;
};

export type ShortestPathDeps = {
    configManager?: ConfigManager;
    /** The search thread; defaults to a Web Worker. */
    backend?: PathSearchBackend;
    /** Reads a file under client/public; defaults to fetch. */
    readText?: (path: string) => Promise<string>;
    /** The player snapshot the requirement gates read; defaults to the client's own state. */
    player?: () => PlayerSnapshot;
};

const publicUrl = (path: string) => `${(process.env.PUBLIC_URL ?? "").replace(/\/$/, "")}/${path}`;

async function fetchText(path: string): Promise<string> {
    const response = await fetch(publicUrl(path));
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return response.text();
}

async function createWorkerBackend(): Promise<PathSearchBackend> {
    const collisionMapUrl = new URL(publicUrl(`${RESOURCE_DIR}/collision-map.zip`), globalThis.location?.href).href;
    if (typeof Worker === "undefined") {
        const [{ InProcessSearchBackend }, { loadCollisionMap }] = await Promise.all([
            import("./pathfinder/PathSearch"), import("./pathfinder/loadCollisionMap"),
        ]);
        return new InProcessSearchBackend(async () => loadCollisionMap(await (await fetch(collisionMapUrl)).arrayBuffer()));
    }
    const { WorkerSearchBackend } = await import("./pathfinder/WorkerSearchBackend");
    return new WorkerSearchBackend(collisionMapUrl);
}

/** A target or start from a plugin message: a WorldPoint, a packed point, or {point}. */
function decodePoint(value: unknown): number {
    if (typeof value === "number" && Number.isInteger(value)) return value | 0;
    if (value && typeof value === "object") {
        const point = (value as { point?: unknown }).point;
        if (point !== undefined) return decodePoint(point);
        const { x, y, plane } = value as { x?: unknown; y?: unknown; plane?: unknown };
        if (typeof x === "number" && typeof y === "number") return packWorldPoint(x, y, typeof plane === "number" ? plane : 0);
    }
    return UNDEFINED;
}

/**
 * Skretzo's Shortest Path 1.23.1: Shift + right-click a tile's "Walk here", or right-click the
 * world map, to set a target; the shortest route, with the transports the account can use, is
 * drawn on the tiles, the minimap and the world map, and recalculated when the player strays.
 * Other plugins drive it with PluginMessage("shortestpath", "path" | "clear", ...).
 */
export class ShortestPathPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Shortest Path",
        description: "Draws the shortest path to a chosen destination on the map. Right click on the world map or shift right click a tile to use",
        tags: ["pathfinder", "map", "waypoint", "navigation"],
        enabledByDefault: false,
        configKey: "shortestpathplugin",
    };

    static config = ShortestPathConfig;

    readonly config: ConfigOf<typeof ShortestPathConfig>;
    private readonly configManager: ConfigManager;
    private readonly osrsClient: OsrsClient;
    private readonly deps: ShortestPathDeps;
    private readonly overlays: WidgetOverlay[];
    private backend: PathSearchBackend | undefined;
    private backendLoading: Promise<PathSearchBackend> | undefined;
    /** Bumped on every start and stop, so a backend that finishes loading after either is discarded. */
    private lifecycle = 0;
    /** Every loaded transport; a PathTransport's index points into this. */
    transports: Transport[] = [];
    /** Every loaded bank destination tile (upstream destinations/game_features/bank.tsv). */
    bankDestinations: BankDestination[] = [];
    private transportsLoading: Promise<void> | undefined;
    private bankDestinationsLoading: Promise<void> | undefined;
    private respawnLoading: Promise<void> | undefined;
    /** Requirements snapshot from the most recent search, used for bank-pickup analysis. */
    private lastRequirements: Requirements | undefined;
    private readonly bankPickupProjection = new BankPickupProjection();
    /** Keeps the Respawn Point setting in step with the game (upstream RespawnService). */
    respawn: RespawnService | undefined;
    /** The account the respawn point was last loaded for (RuneLite's RS profile). */
    private respawnAccount: string | null | undefined;
    /** The transports the last refresh found usable, by origin (debug drawing). */
    usableTransports = new Set<number>();
    /** The search on screen (upstream's PathScheduler.pathfinder). */
    activeSearch: ActiveSearch | null = null;
    private startPointSet = false;
    private lastLocation = UNDEFINED;
    private generation = 0;
    /** Setting overrides from a plugin message, until "clear". */
    private overrides = new Map<string, unknown>();
    private bankSeen = false;
    /** RefreshCoordinator.openItemPanels and itemReplanPending. */
    private readonly openItemPanels = new Set<number>();
    private itemReplanPending = false;
    /** The varbits watched for RuneLite's VarbitChanged, by id, with the value last seen. */
    private readonly varbitValues = new Map<number, number>();
    /** The client sources bound for those events, and how to unbind each. */
    private readonly bound = new Map<"widgets" | "vars" | "bank", { source: unknown; unbind: () => void }>();
    /** A main-thread copy of the collision map, loaded only for the collision map debug view. */
    debugMap: CollisionMap | undefined;
    private debugMapLoading = false;

    constructor(osrsClient?: OsrsClient, deps: ShortestPathDeps = {}) {
        super();
        this.osrsClient = osrsClient ?? inject<OsrsClient>(CLIENT_TOKEN);
        this.configManager = deps.configManager ?? inject(ConfigManager);
        this.deps = deps;
        this.config = this.configManager.getConfig(ShortestPathConfig);
        this.overlays = [
            new PathTileOverlay(this),
            new PathMinimapOverlay(this),
            new TeleportHighlightOverlay({
                getClient: () => this.osrsClient,
                getPath: () => this.activeSearch?.path ?? [],
                getTransports: () => this.transports,
                getPlayerPacked: () => this.playerLocation(),
                getEquippedItemIds: () => {
                    const ids = new Set<number>();
                    const slots = (this.osrsClient as any)?.equipment?.getSlots?.() ?? [];
                    for (const slot of slots) {
                        if (slot && typeof slot.itemId === "number" && slot.itemId >= 0) ids.add(slot.itemId);
                    }
                    return ids;
                },
                getRecalculateDistance: () => {
                    const raw = Number(this.setting("recalculateDistance"));
                    return Number.isFinite(raw) ? raw : 10;
                },
                getOptions: () => {
                    const highlightInventory = !!this.setting("highlightInventoryItems");
                    const highlightSpellbook = !!this.setting("highlightSpellbookSpells");
                    return {
                        enabled: highlightInventory || highlightSpellbook,
                        color: Number(this.setting("colourBankPickupHighlight")) >>> 0,
                        highlightInventory,
                        highlightEquipment: highlightInventory,
                        highlightSpellbook,
                    };
                },
            }),
            new BankItemHighlightOverlay({
                getClient: () => this.osrsClient,
                getBankPickupItemIds: () => this.getBankPickup()?.bankItemIds ?? EMPTY_ITEM_IDS,
                getOptions: () => ({
                    enabled: !!this.setting("highlightBankPickupItems"),
                    color: Number(this.setting("colourBankPickupHighlight")) >>> 0,
                }),
            }),
        ];
    }

    widgetOverlays(): WidgetOverlay[] {
        return this.isStarted() ? this.overlays : [];
    }

    protected async startUp(): Promise<void> {
        this.lifecycle++;
        // RuneLite reloads the RS profile's point on every start: the next logged-in tick does.
        this.respawnAccount = undefined;
        this.ensureLoaded();
        this.bindClientEvents();
    }

    protected async shutDown(): Promise<void> {
        this.lifecycle++;
        for (const { unbind } of this.bound.values()) unbind();
        this.bound.clear();
        this.openItemPanels.clear();
        this.itemReplanPending = false;
        this.setTarget(UNDEFINED);
        this.overrides.clear();
        this.backend?.dispose();
        this.backend = undefined;
        this.backendLoading = undefined;
    }

    /** Loads the transports and starts the search thread, once. */
    ensureLoaded(): Promise<void> {
        this.transportsLoading ??= loadTransports(this.deps.readText ?? fetchText).then((transports) => {
            this.transports = transports;
        }).catch((error) => {
            console.warn("[shortest-path] transports failed to load", error);
        });
        this.bankDestinationsLoading ??= loadBankDestinations(this.deps.readText ?? fetchText).then((banks) => {
            this.bankDestinations = banks;
        }).catch((error) => {
            console.warn("[shortest-path] bank destinations failed to load", error);
        });
        this.respawnLoading ??= (this.deps.readText ?? fetchText)(`${RESOURCE_DIR}/respawn-signals.tsv`).then((signals) => {
            this.respawn = new RespawnService(signals, this.configManager, () => this.account());
            this.respawnAccount = this.account();
            this.respawn.loadFromProfile();
        }).catch((error) => {
            console.warn("[shortest-path] respawn signals failed to load", error);
        });
        if (!this.backendLoading) {
            const lifecycle = this.lifecycle;
            const loading = (this.deps.backend ? Promise.resolve(this.deps.backend) : createWorkerBackend()).then((backend) => {
                // Stopped or restarted while the import was in flight: this backend belongs to no one.
                if (lifecycle !== this.lifecycle || !this.isStarted() || this.backendLoading !== loading) {
                    backend.dispose();
                    return backend;
                }
                if (this.backend !== backend) this.backend?.dispose();
                this.backend = backend;
                return backend;
            });
            this.backendLoading = loading;
        }
        return Promise.all([
            this.transportsLoading,
            this.bankDestinationsLoading,
            this.respawnLoading,
            this.backendLoading.then((b) => b.ready),
        ]).then(() => {});
    }

    // ------------------------------------------------------------------ settings

    /** A setting, with any plugin-message override (upstream's Settings.applyOverrides). */
    setting<T>(key: keyof typeof ShortestPathConfig.items): T {
        if (this.overrides.has(key)) return this.overrides.get(key) as T;
        return (this.config as any)[key]() as T;
    }

    private routingSettings(): RoutingSettings {
        const unlocks = new Set<Unlock>();
        if (this.setting("unlockCanoeAxe")) unlocks.add("CANOE_AXE");
        if (this.setting("unlockXericsHonour")) unlocks.add("XERICS_HONOUR");
        if (this.setting("unlockDragontoothPassage")) unlocks.add("DRAGONTOOTH");
        if (this.setting("unlockBalloonLogBasket")) unlocks.add("BALLOON_LOG_BASKET");
        return {
            enabled: (key) => this.setting<boolean>(key as any) !== false,
            cost: (key) => Number(this.setting(key as any)) || 0,
            teleportationItem: this.setting<TeleportationItem>("useTeleportationItems"),
            currencyThreshold: Number(this.setting("currencyThreshold")) || 0,
            // A plugin message's point, if it names one (upstream ignores any other value), else this tab's.
            respawnPoint: respawnPointName(this.overrides.get("respawnPoint"))
                ?? respawnPointName(this.respawn?.current() ?? this.config.respawnPoint())
                ?? "Lumbridge",
            declaredUnlocks: unlocks,
        };
    }

    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() !== CONFIG_GROUP || !(event.getKey() in ShortestPathConfig.items)) return;
        if (event.getKey() === "respawnPoint") {
            // Another tab's respawn point belongs to the account logged in there.
            if (this.configManager.isFromOtherTab(event)) return;
            this.respawn?.adopt();
        }
        if (DISPLAY_KEYS.has(event.getKey())) return;
        const search = this.activeSearch;
        if (search) this.restart(search.start, search.targets);
    }

    // ------------------------------------------------------------------ player

    isLoggedIn(): boolean {
        return toRuneLiteGameState((this.osrsClient as any)?.gameState) === GameState.LOGGED_IN;
    }

    getClient(): OsrsClient {
        return this.osrsClient;
    }

    instanceScene(): InstanceScene {
        return {
            templates: ClientState.inInstance ? ClientState.instanceTemplateChunks : null,
            baseX: ClientState.baseX,
            baseY: ClientState.baseY,
        };
    }

    /** The local player's scene tile. */
    playerTile(): WorldPoint | undefined {
        const client: any = this.osrsClient;
        const index = client.playerEcs?.getIndexForServerId?.(client.controlledPlayerServerId);
        if (index === undefined) return undefined;
        const players = client.playerEcs;
        return { x: players.getX(index) >> 7, y: players.getY(index) >> 7, plane: players.getLevel(index) | 0 };
    }

    /** WorldPointUtil.fromLocalInstance(client, localPlayer), packed. */
    playerLocation(): number {
        const tile = this.playerTile();
        if (!tile) return UNDEFINED;
        return this.toWorld(tile.x, tile.y, tile.plane);
    }

    /** A scene tile's world point, packed. */
    toWorld(x: number, y: number, plane: number): number {
        const point = fromLocalInstance(this.instanceScene(), { x, y, plane });
        return packWorldPoint(point.x, point.y, point.plane);
    }

    /** The scene tiles showing a world point (several in an instance). */
    toLocalInstance(packed: number): WorldPoint[] {
        return toLocalInstance(this.instanceScene(), { x: unpackWorldX(packed), y: unpackWorldY(packed), plane: unpackWorldPlane(packed) });
    }

    private player(): PlayerSnapshot {
        if (this.deps.player) return this.deps.player();
        if ((this.osrsClient.lastKnownBank?.getSlots?.() ?? []).some((slot) => slot.itemId >= 0)) this.bankSeen = true;
        return capturePlayer(this.osrsClient, this.bankSeen);
    }

    // ------------------------------------------------------------------ searching (PathScheduler)

    /** PathfinderConfig.refresh: the transports this account can use now, priced. */
    buildRequest(start: number, targets: readonly number[]): PathSearchRequest {
        const requirements = new Requirements(this.player(), this.routingSettings());
        this.lastRequirements = requirements;
        const transports: PathTransport[] = [];
        const bankedTransports: PathTransport[] = [];
        const destinations = new Set<number>();
        this.usableTransports = new Set();
        this.transports.forEach((transport, index) => {
            destinations.add(transport.destination);
            const usability = requirements.usableWithBankVisit(transport);
            if (usability === "NONE") return;
            this.usableTransports.add(index);
            const entry: PathTransport = {
                index,
                origin: transport.origin,
                destination: transport.destination,
                duration: transport.duration,
                additionalCost: requirements.additionalCost(transport),
                delayedVisit: transport.type.sharesDestinationsWith !== null,
                differentialCost: requirements.differentialCost(transport),
                isTeleport: transport.type.isTeleport,
                maxWildernessLevel: transport.maxWildernessLevel,
            };
            if (usability === "CARRIED") transports.push(entry);
            else bankedTransports.push(entry);
        });
        const bankLocations: number[] = [];
        if (bankedTransports.length > 0 && this.bankDestinations.length > 0) {
            const seenBanks = new Set<number>();
            for (const bank of this.bankDestinations) {
                if (seenBanks.has(bank.packed) || !requirements.bankDestinationUsable(bank)) continue;
                seenBanks.add(bank.packed);
                bankLocations.push(bank.packed);
            }
        }
        return {
            start,
            targets,
            transports,
            bankedTransports,
            bankLocations,
            bankVisitCost: Math.max(0, Number(this.setting("costBankVisit")) || 0),
            transportDestinations: [...destinations],
            avoidWilderness: !!this.setting("avoidWilderness"),
            unreachableTargetDistance: Number(this.setting("unreachableTargetDistanceThreshold")) || 0,
            collisionAwareBlockedTargets: !!this.setting("collisionAwareBlockedTargets"),
            calculationCutoffMillis: (Number(this.setting("calculationCutoff")) || 0) * 600,
        };
    }

    private itemName(itemId: number): string {
        const name = (this.osrsClient as any)?.objTypeLoader?.load?.(itemId)?.name;
        return typeof name === "string" && name.length > 0 ? name : `Item ${itemId}`;
    }

    /** Bank-pickup analysis for the active route (items to withdraw & world label), or null. */
    getBankPickup(): BankPickupResult | null {
        const search = this.activeSearch;
        if (!search || search.path.length === 0 || !this.lastRequirements) return null;
        return this.bankPickupProjection.get(
            search.path,
            this.transports,
            this.lastRequirements,
            (id) => this.itemName(id),
        );
    }

    /** The once-per-bank-visit world label drawn by `PathTileOverlay`, or null. */
    getBankPickupHint(): BankPickupHint | null {
        const pickup = this.getBankPickup();
        if (!pickup?.label) return null;
        return { tile: pickup.bankTile, label: pickup.label };
    }

    /** PathScheduler.restart: replaces the search on screen with one from start to targets. */
    restart(start: number, targets: readonly number[]): void {
        this.activeSearch?.cancel();
        const generation = ++this.generation;
        const search: ActiveSearch = { start, targets: [...targets], path: [], result: null, cancel: () => {} };
        this.activeSearch = search;
        void this.ensureLoaded().then(() => {
            if (generation !== this.generation || !this.backend) return;
            search.cancel = this.backend.search(this.buildRequest(start, targets), {
                progress: (path) => {
                    if (generation === this.generation) search.path = path;
                },
                done: (result) => {
                    if (generation !== this.generation) return;
                    search.path = result.path;
                    search.result = result;
                },
            });
        }).catch((error) => console.warn("[shortest-path] search failed to start", error));
    }

    /** PathScheduler.setTarget: UNDEFINED clears the path; append adds a target. */
    setTarget(target: number, append = false): void {
        this.setTargets(target === UNDEFINED ? [] : [target], append);
    }

    setTargets(targets: readonly number[], append = false): void {
        if (targets.length === 0) {
            this.activeSearch?.cancel();
            this.activeSearch = null;
            this.generation++;
            this.startPointSet = false;
            return;
        }
        let start = this.playerLocation();
        if (start === UNDEFINED && !(this.startPointSet && this.activeSearch)) return;
        if (start !== UNDEFINED) this.lastLocation = start;
        if (this.startPointSet && this.activeSearch) start = this.activeSearch.start;
        const all = append && this.activeSearch ? [...new Set([...this.activeSearch.targets, ...targets])] : targets;
        this.restart(start, all);
    }

    /** PathScheduler.setStart. */
    setStart(start: number): void {
        if (!this.activeSearch) return;
        this.startPointSet = true;
        this.restart(start, this.activeSearch.targets);
    }

    isDone(): boolean {
        return !!this.activeSearch?.result;
    }

    /** PathRenderState.isPathUnreachable: the finished path ends too far from every target. */
    isPathUnreachable(): boolean {
        const search = this.activeSearch;
        if (!search?.result || search.targets.length === 0) return false;
        const end = search.path.length === 0 ? search.start : search.path[search.path.length - 1].packed;
        const closest = Math.min(...search.targets.map((target) => distanceBetween(target, end)));
        return closest > (Number(this.setting("unreachableTargetDistanceThreshold")) || 0);
    }

    /** PathRenderState.getPathColor: calculating, unreachable or the path colour, as ARGB. */
    pathColor(): number {
        if (!this.isDone()) return Number(this.setting("colourPathCalculating")) >>> 0;
        if (this.isPathUnreachable()) return Number(this.setting("colourPathUnreachable")) >>> 0;
        return Number(this.setting("colourPath")) >>> 0;
    }

    /** The logged-in account, standing in for RuneLite's RS profile key; null when logged out. */
    private account(): string | null {
        if (!this.isLoggedIn()) return null;
        const name = String((this.osrsClient as any)?.localPlayerName ?? "").trim().toLowerCase();
        return name || null;
    }

    /** RespawnService.onGameTick, after loadFromProfile when the account changed (onRuneScapeProfileChanged). */
    private respawnTick(): void {
        const respawn = this.respawn;
        if (!respawn || !this.isLoggedIn()) return;
        const account = this.account();
        if (account !== this.respawnAccount) {
            this.respawnAccount = account;
            respawn.loadFromProfile();
        }
        const vars = (this.osrsClient as any)?.varManager;
        respawn.onGameTick((id) => vars?.getVarbit(id) ?? 0);
    }

    /** NPC confirmations set the respawn points that have no varbit. */
    onChatMessage(event: ChatMessage): void {
        if (this.isStarted() && event.getType() === ChatMessageType.DIALOG) this.respawn?.onDialogue(event.getMessage());
    }

    /**
     * The shell's onGameTick and RefreshCoordinator.offRouteTick: finish near a target, run the item
     * re-plan queued since the last tick, and recalculate (or cancel) off the path unless the player
     * is animating or busy (a shortcut moves the player through tiles the route omits).
     */
    onGameTick(): void {
        if (!this.isStarted()) return;
        this.bindClientEvents();
        this.respawnTick();
        if (this.setting("drawCollisionMap") && !this.debugMap) this.loadDebugMap();
        const search = this.activeSearch;
        if (!search || !this.isLoggedIn()) return;
        const location = this.playerLocation();
        if (location === UNDEFINED) return;
        const itemReplan = this.itemReplanPending;
        this.itemReplanPending = false;
        const finishDistance = Number(this.setting("finishDistance"));
        for (const target of search.targets) {
            if (distanceBetween(location, target) < finishDistance) {
                this.setTarget(UNDEFINED);
                return;
            }
        }
        if (itemReplan) {
            // From where the player stands, like an off-route restart: they walked to the panel after the route was planned.
            this.restart(this.startPointSet ? search.start : location, search.targets);
            return;
        }
        if (!this.isInAction() && !this.startPointSet && !this.isNearPath(location)) {
            if (this.setting("cancelInstead")) {
                this.setTarget(UNDEFINED);
                return;
            }
            this.restart(location, search.targets);
        }
    }

    /** localPlayer.getAnimation() != -1 || client.getVarbitValue(VarbitID.BUSY) != 0. */
    private isInAction(): boolean {
        const client: any = this.osrsClient;
        const index = client.playerEcs?.getIndexForServerId?.(client.controlledPlayerServerId);
        const seq = index === undefined ? -1 : (client.playerEcs.getAnimActionSeqId?.(index) ?? -1) | 0;
        return seq >= 0 || (client.varManager?.getVarbit?.(VarbitID.BUSY) ?? 0) !== 0;
    }

    // ------------------------------------------------------------------ refresh (RefreshCoordinator)

    /** RefreshCoordinator.itemsChanged: an item change while an item panel is open re-plans next tick. */
    itemsChanged(): void {
        if (this.openItemPanels.size > 0 && this.activeSearch) this.itemReplanPending = true;
    }

    /** RefreshCoordinator.widgetLoaded. */
    onWidgetLoaded(event: WidgetLoaded): void {
        if (!this.isStarted() || !ITEM_PANELS.has(event.getGroupId())) return;
        this.openItemPanels.add(event.getGroupId());
        this.itemReplanPending ||= this.activeSearch !== null;
    }

    /** RefreshCoordinator.widgetClosed: a re-plan already queued for the next tick still runs. */
    widgetClosed(groupId: number): void {
        this.openItemPanels.delete(groupId);
    }

    /** The shell's onItemContainerChanged: the bank, inventory and worn equipment are item state. */
    onItemContainerChanged(event: ItemContainerChanged): void {
        const id = event.getContainerId();
        if (this.isStarted() && (id === InventoryID.INV || id === InventoryID.WORN)) this.itemsChanged();
    }

    /** The shell's onVarbitChanged: item varbits, and the spellbook (which spells the route may cast). */
    varbitChanged(varbitId: number): void {
        if (varbitId === VarbitID.SPELLBOOK) this.spellbookChanged(this.playerLocation());
        else if (ITEM_VARBITS.includes(varbitId)) this.itemsChanged();
    }

    /** RefreshCoordinator.spellbookChanged: restart from where the player stands, unless they set the start. */
    spellbookChanged(playerLocation: number): void {
        const search = this.activeSearch;
        if (!search) return;
        const start = this.startPointSet || playerLocation === UNDEFINED ? search.start : playerLocation;
        this.restart(start, search.targets);
    }

    /** RefreshCoordinator.gameStateChanged: panels can close without a closed event on logout or a hop. */
    onGameStateChanged(event: GameStateChanged): void {
        const state = event.getGameState();
        if (state === GameState.LOGIN_SCREEN || state === GameState.HOPPING || state === GameState.CONNECTION_LOST) {
            this.openItemPanels.clear();
            this.itemReplanPending = false;
            // Logging out zeroes every varp without a change event, and the next login only sends the non-zero ones.
            for (const id of this.varbitValues.keys()) this.varbitValues.set(id, 0);
        }
    }

    /**
     * The client has no WidgetClosed or VarbitChanged events and posts no bank ItemContainerChanged,
     * so the plugin listens to the widget manager, the var manager and the bank store directly. They
     * are created after the plugins start, and replaced on a cache load, so every tick (and start)
     * binds whichever are new.
     */
    private bindClientEvents(): void {
        const client: any = this.osrsClient;
        const bind = (key: "widgets" | "vars" | "bank", source: any, attach: () => () => void) => {
            const current = this.bound.get(key);
            if (current?.source === source) return;
            current?.unbind();
            this.bound.delete(key);
            if (source) this.bound.set(key, { source, unbind: attach() });
        };
        const widgets = client?.widgetManager;
        bind("widgets", widgets?.interfaceClosedListeners, () => {
            const listener = (groupId: number) => this.widgetClosed(groupId);
            widgets.interfaceClosedListeners.add(listener);
            return () => widgets.interfaceClosedListeners.delete(listener);
        });
        const vars = client?.varManager;
        bind("vars", vars?.varpChangeListeners ? vars : undefined, () => {
            for (const id of [VarbitID.SPELLBOOK, ...ITEM_VARBITS]) this.varbitValues.set(id, vars.getVarbit(id) | 0);
            const listener = () => {
                for (const [id, last] of this.varbitValues) {
                    const value = vars.getVarbit(id) | 0;
                    if (value === last) continue;
                    this.varbitValues.set(id, value);
                    this.varbitChanged(id);
                }
            };
            vars.varpChangeListeners.add(listener);
            return () => vars.varpChangeListeners.delete(listener);
        });
        const bank = client?.bankInventory;
        bind("bank", bank?.subscribe ? bank : undefined, () => bank.subscribe((event: { type: string }) => {
            if (event.type !== "select") this.itemsChanged();
        }));
    }

    /** PathScheduler.isNearPath. */
    private isNearPath(location: number): boolean {
        const sameLocation = this.lastLocation === location;
        this.lastLocation = location;
        const path = this.activeSearch?.path;
        const recalculateDistance = Number(this.setting("recalculateDistance"));
        if (!path || path.length === 0 || recalculateDistance < 0 || sameLocation || !this.isDone()) return true;
        return path.some((step) => distanceBetween(location, step.packed) < recalculateDistance);
    }

    private loadDebugMap(): void {
        if (this.debugMapLoading) return;
        this.debugMapLoading = true;
        const local = this.backend?.map();
        if (local) {
            this.debugMap = local;
            return;
        }
        void import("./pathfinder/loadCollisionMap").then(async ({ loadCollisionMap }) => {
            const response = await fetch(publicUrl(`${RESOURCE_DIR}/collision-map.zip`));
            this.debugMap = await loadCollisionMap(await response.arrayBuffer());
        }).catch((error) => console.warn("[shortest-path] collision map failed to load", error));
    }

    // ------------------------------------------------------------------ plugin messages (PluginMessageHandler)

    onPluginMessage(event: PluginMessage): void {
        if (!this.isStarted() || event.namespace !== CONFIG_GROUP) return;
        const data = event.data ?? {};
        if (event.name === "path") {
            const overrides = data.config;
            if (overrides && typeof overrides === "object" && !Array.isArray(overrides)) {
                for (const [key, value] of Object.entries(overrides)) {
                    if (key in ShortestPathConfig.items) this.overrides.set(key, value);
                }
                // respawnPoint replaced the respawnPrifddinas toggle
                if ((overrides as Record<string, unknown>).respawnPrifddinas === true && !("respawnPoint" in overrides)) {
                    this.overrides.set("respawnPoint", "Prifddinas");
                }
            }
            if (data.start === undefined && data.target === undefined) return;
            let start = decodePoint(data.start);
            if (start !== UNDEFINED) start = toRealPackedPoint(this.osrsClient as any, start);
            if (start === UNDEFINED) start = this.playerLocation();
            const targets = this.decodeTargets(data.target);
            if (start === UNDEFINED || targets === null) return;
            // No target while a path is shown: recalculate from start to the same targets.
            const useOld = targets.length === 0 && this.activeSearch;
            this.restart(start, useOld ? this.activeSearch!.targets : targets);
        } else if (event.name === "clear") {
            this.overrides.clear();
            this.setTarget(UNDEFINED);
        }
    }

    /** PluginMessageTargets.decode: one target or a collection; null when malformed. */
    private decodeTargets(value: unknown): number[] | null {
        if (value === undefined || value === null) return [];
        const items = value instanceof Set ? [...value] : Array.isArray(value) ? value : [value];
        const targets: number[] = [];
        for (const item of items) {
            const rawPoint = decodePoint(item);
            if (rawPoint === UNDEFINED) {
                console.warn("[shortest-path] ignoring plugin message with invalid target", item);
                return null;
            }
            const point = toRealPackedPoint(this.osrsClient as any, rawPoint);
            if (!targets.includes(point)) targets.push(point);
        }
        return targets;
    }

    // ------------------------------------------------------------------ menus (MenuVerbs)

    private entry(option: string, target: string, onClick: () => void): SimpleMenuEntry {
        return { option, target, targetType: MenuTargetType.NONE, onClick };
    }

    /** The Set/Clear verbs, in the order upstream adds them. */
    private verbs(point: number, onPath: boolean): SimpleMenuEntry[] {
        const entries = [this.entry(SET, TARGET, () => this.setTarget(point))];
        const search = this.activeSearch;
        if (search && search.targets.length > 0) {
            entries.push(this.entry(SET, `${TARGET}${colour(` ${search.targets.length + 1}`)}`, () => this.setTarget(point, true)));
            entries.push(this.entry(SET, START, () => this.setStart(point)));
            if (onPath) entries.push(this.entry(CLEAR, PATH, () => this.setTarget(UNDEFINED)));
        }
        return entries;
    }

    /** MenuVerbs.onMenuEntryAdded: Shift on "Walk here" adds Set Target, Set Start and Clear Path under it. */
    transformMenuEntries(entries: SimpleMenuEntry[], context: MenuTransformContext): SimpleMenuEntry[] {
        if (!this.isStarted()) return entries;
        if (context.surface === "widget" && (context.widgetId === ORBS_WORLDMAP || context.widgetId === ORBS_NOMAP_WORLDMAP)) {
            if (!this.activeSearch || entries.some((e) => e.option === CLEAR && e.target === PATH)) return entries;
            const cancel = entries.findIndex((e) => e.option === "Cancel");
            const clear = this.entry(CLEAR, PATH, () => this.setTarget(UNDEFINED));
            return cancel < 0 ? [...entries, clear] : [...entries.slice(0, cancel), clear, ...entries.slice(cancel)];
        }
        // Ctrl + Shift is the dev teleport on "Walk here"; leave that menu alone.
        if (context.surface !== "world" || !ClientState.isShiftPressed() || ClientState.isCtrlPressed()) return entries;
        const walkIndex = entries.findIndex((e) => e.option === "Walk here");
        if (walkIndex < 0) return entries;
        const walk = entries[walkIndex];
        if (walk.mapX === undefined || walk.mapY === undefined) return entries;
        const tile = { x: ClientState.baseX + walk.mapX, y: ClientState.baseY + walk.mapY, plane: this.playerTile()?.plane ?? (ClientState.plane | 0) };
        const world = fromLocalInstance(this.instanceScene(), tile);
        const point = packWorldPoint(world.x, world.y, world.plane);
        const onPath = !!this.activeSearch?.path.some((step) => step.packed === point);
        return [...entries.slice(0, walkIndex + 1), ...this.verbs(point, onPath), ...entries.slice(walkIndex + 1)];
    }

    /** MenuVerbs on the world map: Set Target anywhere, and Set Start and Clear Path once a path is shown. */
    worldMapMenuEntries(point: { x: number; y: number; plane: number }): SimpleMenuEntry[] {
        if (!this.isStarted()) return [];
        return this.verbs(packWorldPoint(point.x, point.y, point.plane), true);
    }

    drawWorldMap(context: WorldMapOverlayContext): void {
        if (this.isStarted() && this.setting("drawMap")) drawWorldMapPath(this, context);
    }
}
