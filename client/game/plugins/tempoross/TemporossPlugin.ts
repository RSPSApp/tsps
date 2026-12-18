import { ChatMessageType } from "@runelite/api/ChatMessageType";
import { GameState } from "@runelite/api/GameState";
import type { ChatMessage, GameStateChanged, NpcChanged, NpcDespawned, NpcSpawned } from "@runelite/api/events";
import { TEMPOROSS_HUD } from "@runelite/api/gameval/InterfaceID";
import * as ItemID from "@runelite/api/gameval/ItemID";
import * as NpcID from "@runelite/api/gameval/NpcID";
import * as ObjectID from "@runelite/api/gameval/ObjectID";
import { TEMPOROSS_REWARDPERMITS, TEMPOROSS_TETHERED } from "@runelite/api/gameval/VarbitID";
import { Notifier } from "@runelite/client/Notifier";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { OverlayPosition } from "@runelite/client/ui/overlay/OverlayPosition";
import { overlayFont } from "@runelite/client/ui/overlay/OverlayFonts";
import { drawSceneText, sceneFont, sceneScale } from "@runelite/client/ui/overlay/SceneOverlayText";
import { ClientImpl } from "../../../runelite/impl/ClientImpl";
import type { OsrsClient } from "../../OsrsClient";
import type { LocOutline, NpcOutline, WidgetOverlay } from "../ClientPluginManager";
import { toInstanceWorldPoints } from "../shortestpath/InstanceWorldPoint";
import { AssistantPanelOverlay } from "../skillassistants/AssistantPanelOverlay";

const HUD_UPDATE = 4074;
const WAVE_HIDE = 4069;
const WAVE_TICKS = 13;
const CLOUD_TICKS = 16;
const DOUBLE_SPOT_TICKS = 44;
const FIRST_SPREAD_TICKS = 40;
const STORM_MAX = 350;
const FISH_DAMAGE = { raw: 10, cooked: 15, crystal: 10 }; // One displayed unit is ten HUD units.
const DOUBLE_COLOR = 0x6fe8ff;
const CLOUD_COLOR = 0xffdd70;
const FIRE_COLOR = 0xff7750;
const TETHERED_COLOR = 0x83ee83;

// Template tile origins and multiloc ids, in script 4074's site order.
const TETHER_SITES = [
    [3044, 2867, ObjectID.TEMPOROSS_TOTEM_NORTH, ObjectID.TEMPOROSS_TOTEM_NORTH_BROKEN],
    [3036, 2849, ObjectID.TEMPOROSS_MAST_BOTTOM_WEST, ObjectID.TEMPOROSS_MAST_BOTTOM_WEST_BROKEN],
    [3058, 2849, ObjectID.TEMPOROSS_MAST_BOTTOM_EAST, ObjectID.TEMPOROSS_MAST_BOTTOM_EAST_BROKEN],
    [3043, 2833, ObjectID.TEMPOROSS_TOTEM_SOUTH, ObjectID.TEMPOROSS_TOTEM_SOUTH_BROKEN],
] as const;
const FIRE_AREAS = ["north island", "west ship", "east ship", "south island"];
const UNKAH_REGIONS = new Set([12332, 12588]);

const TemporossConfig = ConfigGroup("tempoross", {
    showPanel: ConfigItem({ name: "Show fight panel", position: 1, default: true }),
    showPermits: ConfigItem({ name: "Show reward permits at Unkah", position: 2, default: true }),
    highlightDouble: ConfigItem({ name: "Highlight double fishing spots", position: 3, default: true }),
    highlightFire: ConfigItem({ name: "Highlight fires and lightning clouds", position: 4, default: true }),
    highlightTethers: ConfigItem({ name: "Highlight tether sites during waves", position: 5, default: true }),
    timerUnit: ConfigItem({ name: "Timer units", position: 6, enum: { SECONDS: "SECONDS", TICKS: "TICKS" },
        enumLabels: { SECONDS: "Seconds", TICKS: "Game ticks" }, default: "SECONDS" }),
    notifyDouble: ConfigItem({ name: "Notify on a double fishing spot", position: 7, default: false }),
    notifyWave: ConfigItem({ name: "Notify on an incoming wave", position: 8, default: false }),
    notifyFire: ConfigItem({ name: "Notify on lightning clouds", position: 9, default: false }),
    notifyVulnerable: ConfigItem({ name: "Notify when Tempoross is vulnerable", position: 10, default: false }),
    notifyStorm: ConfigItem({ name: "Notify at high storm intensity", position: 11, default: false }),
    stormThreshold: ConfigItem({ name: "Storm notification threshold", position: 12, units: "%", range: { min: 1, max: 100 }, default: 90 }),
});

type Hud = {
    intro: boolean; points: number; energy: number; essence: number; maxEnergy: number; maxEssence: number;
    storm: number; tethers: readonly number[]; fires: readonly number[];
};
type Label = { text: string; x: number; y: number; color: number };

// The cove clears storm intensity while submerged, even as energy regenerates.
const isSubmerged = (hud: Hud) => !hud.intro && hud.storm === 0 && hud.energy < hud.maxEnergy;

export class TemporossPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Tempoross",
        description: "Highlights Tempoross hazards and fishing spots, tracks timers and shows permit counts.",
        configKey: "temporossplugin",
        enabledByDefault: false,
    };
    static config = TemporossConfig;

    private readonly config = inject(TemporossConfig);
    private readonly client: ClientImpl;
    private readonly notifier: Notifier;
    private readonly panel = new AssistantPanelOverlay("TemporossPanel", OverlayPosition.TOP_LEFT, "Tempoross", () => this.rows());
    private readonly sceneLabels: WidgetOverlay = {
        drawBelowWidgets: true,
        signature: () => {
            const labels = this.labels();
            return labels.length ? JSON.stringify(labels.map(({ text, x, y, color }) => [text, Math.round(x), Math.round(y), color])) : "";
        },
        draw: (context) => {
            const font = sceneFont(overlayFont("dynamic"), sceneScale(context));
            return this.labels().map(({ text, x, y, color }) => drawSceneText(context, font, text, x, y, color, { center: true }));
        },
    };
    private readonly seenStarts = new Map<number, number>();
    private hud?: Hud;
    private waveAt?: number;
    private cloudsAt?: number;
    private round?: number;
    private stormAlerted = false;

    constructor(private readonly osrs = inject<OsrsClient>(CLIENT_TOKEN)) {
        super();
        this.client = new ClientImpl(osrs);
        this.notifier = new Notifier(osrs);
    }

    widgetOverlays(): WidgetOverlay[] {
        return this.isStarted() ? [this.panel, this.sceneLabels] : [];
    }

    private inFight(): boolean {
        return this.client.getGameState() === GameState.LOGGED_IN &&
            this.osrs.widgetManager?.getInterfaceParentContainerUid(TEMPOROSS_HUD) !== undefined;
    }

    onScriptPreFired(scriptId: number, _vm?: unknown, args?: readonly number[]): void {
        if (scriptId === WAVE_HIDE) {
            this.waveAt = undefined;
            return;
        }
        if (scriptId !== HUD_UPDATE || !args || args.length !== 15) return;
        const [introFlag, points, energy, essence, maxEnergy, maxEssence, storm] = args;
        const intro = introFlag === 1;
        const previous = this.hud;
        this.hud = { intro, points, energy, essence, maxEnergy, maxEssence, storm,
            tethers: args.slice(7, 11), fires: args.slice(11, 15) };
        if (intro) {
            this.round = 1;
            this.stormAlerted = false;
            return;
        }
        if (this.round !== undefined && previous && isSubmerged(previous) && essence > 0 && energy >= maxEnergy) {
            this.round++;
        }
        const highStorm = storm * 100 >= STORM_MAX * Number(this.config.stormThreshold());
        if (highStorm && !this.stormAlerted && this.config.notifyStorm() && this.inFight()) {
            this.notifier.notify(`Tempoross storm intensity has reached ${this.percent(storm, STORM_MAX)}%.`);
        }
        this.stormAlerted = highStorm;
    }

    onChatMessage(event: ChatMessage): void {
        if (event.getType() !== ChatMessageType.GAMEMESSAGE || !this.inFight()) return;
        const message = event.getMessage().replace(/<[^>]*>/g, "");
        const now = this.client.getTickCount();
        switch (message) {
            case "A colossal wave closes in...":
                this.waveAt = now + WAVE_TICKS;
                if (this.config.notifyWave()) this.notifier.notify("Tempoross wave incoming. Tether to a mast or totem.");
                break;
            case "A strong wind blows as clouds roll in...":
                this.cloudsAt = now + CLOUD_TICKS;
                if (this.config.notifyFire()) this.notifier.notify("Tempoross lightning clouds are gathering.");
                break;
            case "Tempoross is vulnerable!":
                if (this.config.notifyVulnerable()) this.notifier.notify("Fish at the spirit pool to damage Tempoross.");
                break;
        }
    }

    onNpcSpawned(event: NpcSpawned): void {
        const { ecsId, id } = event.getNpc();
        this.trackNpc(ecsId, id);
    }

    onNpcChanged(event: NpcChanged): void {
        const { ecsId, id } = event.getNpc();
        this.seenStarts.delete(ecsId);
        this.trackNpc(ecsId, id);
    }

    onNpcDespawned(event: NpcDespawned): void {
        this.seenStarts.delete(event.getNpc().ecsId);
    }

    private trackNpc(ecsId: number, id: number): void {
        if (id !== NpcID.TEMPOROSS_HARPOONFISH_FISHINGSPOT_SPECIAL && id !== NpcID.TEMPOROSS_FIRE_HITBOX) return;
        this.seenStarts.set(ecsId, this.client.getTickCount());
        if (id === NpcID.TEMPOROSS_HARPOONFISH_FISHINGSPOT_SPECIAL && this.inFight() && this.config.notifyDouble()) {
            this.notifier.notify("A double harpoonfish spot is in view.");
        }
    }

    onGameTick(): void {
        if (!this.inFight() && this.client.getGameState() !== GameState.LOADING) this.reset();
    }

    onGameStateChanged(event: GameStateChanged): void {
        const state = event.getGameState();
        if (state !== GameState.LOGGED_IN && state !== GameState.LOADING) this.reset();
    }

    protected async shutDown(): Promise<void> {
        this.reset();
    }

    private reset(): void {
        this.hud = undefined;
        this.waveAt = undefined;
        this.cloudsAt = undefined;
        this.round = undefined;
        this.stormAlerted = false;
        this.seenStarts.clear();
    }

    private rows(): string[] {
        if (this.client.getGameState() !== GameState.LOGGED_IN) return [];
        if (!this.inFight()) {
            const tile = this.client.getLocalPlayer()?.getWorldLocation();
            if (this.config.showPermits() && tile && UNKAH_REGIONS.has(tile.getRegionID())) {
                return [`Reward permits  ${this.client.getVarbitValue(TEMPOROSS_REWARDPERMITS)}`];
            }
            return [];
        }
        if (!this.config.showPanel() || !this.hud) return [];
        const { hud } = this;
        if (hud.intro) return ["Tempoross is approaching…"];
        const round = this.round === undefined ? "" : `Round ${this.round} · `;
        const phase = hud.essence === 0 ? "Encounter finished"
            : hud.storm >= STORM_MAX ? "Storm overwhelmed the crew"
            : isSubmerged(hud) ? "Submerged" : "Surfaced";
        const rows = [`${round}${phase} · ${hud.points.toLocaleString("en-US")} points`,
            `Energy ${this.percent(hud.energy, hud.maxEnergy)}% · Essence ${this.percent(hud.essence, hud.maxEssence)}% · Storm ${this.percent(hud.storm, STORM_MAX)}%`];
        const inventory = this.osrs.inventory;
        const raw = inventory?.count(ItemID.TEMPOROSS_RAW_HARPOONFISH) ?? 0;
        const cooked = inventory?.count(ItemID.TEMPOROSS_HARPOONFISH) ?? 0;
        const crystal = inventory?.count(ItemID.TEMPOROSS_CRYSTALLISED_HARPOONFISH) ?? 0;
        const damage = raw * FISH_DAMAGE.raw + cooked * FISH_DAMAGE.cooked + crystal * FISH_DAMAGE.crystal;
        if (damage > 0) {
            rows.push(`Fish  ${raw} raw · ${cooked} cooked · ${crystal} crystal`);
            rows.push(`Potential cannon damage  ${damage}`);
        }
        const now = this.client.getTickCount();
        const tethered = this.client.getVarbitValue(TEMPOROSS_TETHERED) > 0;
        if (this.waveAt !== undefined && this.waveAt > now) {
            rows.push(`Wave in ${this.time(this.waveAt - now)} · ${tethered ? "Tethered" : "Untethered"}`);
        }
        if (this.cloudsAt !== undefined && this.cloudsAt > now) rows.push(`Lightning fires in ${this.time(this.cloudsAt - now)}`);
        const fires = FIRE_AREAS.filter((_, index) => hud.fires[index] === 1);
        if (fires.length) rows.push(`Fires  ${fires.join(", ")}`);
        return rows;
    }

    npcOutlines(): NpcOutline[] {
        if (!this.isStarted() || !this.inFight()) return [];
        const npcs = this.osrs.npcEcs;
        const outlines: NpcOutline[] = [];
        for (const ecsId of this.hazardNpcs()) {
            const id = npcs.getNpcTypeId(ecsId);
            if (id === NpcID.TEMPOROSS_FIRE_HITBOX) continue;
            outlines.push({ ecsId, serverId: npcs.getServerId(ecsId),
                color: id === NpcID.TEMPOROSS_HARPOONFISH_FISHINGSPOT_SPECIAL ? DOUBLE_COLOR : CLOUD_COLOR,
                width: 2, alpha: 1 });
        }
        return outlines;
    }

    locOutlines(): LocOutline[] {
        const scene = this.osrs.sceneGeometry;
        if (!scene || !this.isStarted() || !this.inFight()) return [];
        const outlines: LocOutline[] = [];
        const npcs = this.osrs.npcEcs;
        if (this.config.highlightFire()) {
            for (const ecsId of this.hazardNpcs()) {
                if (npcs.getNpcTypeId(ecsId) !== NpcID.TEMPOROSS_FIRE_HITBOX) continue;
                const offset = Math.max(1, npcs.getSize(ecsId)) * 64;
                const x = (npcs.getWorldX(ecsId) - offset) >> 7, y = (npcs.getWorldY(ecsId) - offset) >> 7;
                const loc = scene.locsAtTile(x, y, npcs.getLevel(ecsId)).find((candidate) => candidate.id === ObjectID.TEMPOROSS_FIRE_VISUALS);
                if (loc) outlines.push({ loc, color: FIRE_COLOR, width: 2, alpha: 1 });
            }
        }
        const wave = this.waveAt !== undefined && this.waveAt > this.client.getTickCount();
        if (!this.config.highlightTethers() || !this.hud) return outlines;
        const tethered = this.client.getVarbitValue(TEMPOROSS_TETHERED);
        const plane = this.client.getLocalPlayer()?.getWorldLocation().plane;
        TETHER_SITES.forEach(([x, y, id, brokenId], index) => {
            const broken = this.hud?.tethers[index] === 0;
            const tied = tethered === index + 1;
            if (!wave && !tied && !broken) return;
            for (const tile of toInstanceWorldPoints(undefined, { x, y, plane: 0 })) {
                if (tile.plane !== plane) continue;
                const loc = scene.locsAtTile(tile.x, tile.y, tile.plane).find((entry) => entry.id === id || entry.id === brokenId);
                if (loc) outlines.push({ loc, color: broken ? FIRE_COLOR : tied ? TETHERED_COLOR : CLOUD_COLOR, width: 2, alpha: 1 });
            }
        });
        return outlines;
    }

    private hazardNpcs(): number[] {
        const npcs = this.osrs.npcEcs;
        const plane = this.client.getLocalPlayer()?.getWorldLocation().plane;
        const double = this.config.highlightDouble(), fires = this.config.highlightFire();
        const result: number[] = [];
        for (const ecsId of npcs.getAllActiveIds()) {
            if (!npcs.isLinked(ecsId) || npcs.getLevel(ecsId) !== plane) continue;
            const id = npcs.getNpcTypeId(ecsId);
            if ((double && id === NpcID.TEMPOROSS_HARPOONFISH_FISHINGSPOT_SPECIAL)
                || (fires && (id === NpcID.TEMPOROSS_FIRE_HITBOX || id === NpcID.TEMPOROSS_LIGHTNING_CLOUD))) result.push(ecsId);
        }
        return result;
    }

    private labels(): Label[] {
        const scene = this.osrs.sceneGeometry;
        if (!scene || !this.inFight()) return [];
        const npcs = this.osrs.npcEcs;
        const now = this.client.getTickCount();
        const labels: Label[] = [];
        for (const ecsId of this.hazardNpcs()) {
            const id = npcs.getNpcTypeId(ecsId);
            const isSpot = id === NpcID.TEMPOROSS_HARPOONFISH_FISHINGSPOT_SPECIAL;
            const isCloud = id === NpcID.TEMPOROSS_LIGHTNING_CLOUD;
            const start = this.seenStarts.get(ecsId);
            const until = isCloud ? this.cloudsAt : start === undefined ? undefined : start + (isSpot ? DOUBLE_SPOT_TICKS : FIRST_SPREAD_TICKS);
            const timer = until !== undefined && until > now ? this.time(until - now) : undefined;
            if (isCloud && this.cloudsAt !== undefined && !timer) continue;
            const x = npcs.getWorldX(ecsId) / 128, y = npcs.getWorldY(ecsId) / 128;
            const height = scene.tileHeight(x, y, npcs.getLevel(ecsId)) - (isSpot ? 0.65 : 0.4);
            const point = scene.worldToScreen(x, height, y);
            if (!point) continue;
            const label = isSpot ? "Double spot" : isCloud ? "Lightning" : "Fire";
            const suffix = timer ? (isCloud ? ` · ${timer}` : isSpot ? ` · ~${timer}` : ` · spread in ~${timer}`) : "";
            labels.push({ text: label + suffix, x: point[0], y: point[1], color: isSpot ? DOUBLE_COLOR : isCloud ? CLOUD_COLOR : FIRE_COLOR });
        }
        return labels;
    }

    private time(ticks: number): string {
        return this.config.timerUnit() === "TICKS" ? `${ticks} ticks` : `${Math.ceil(ticks * 0.6)}s`;
    }

    private percent(value: number, maximum: number): number {
        return maximum > 0 ? Math.max(0, Math.min(100, Math.floor(value * 100 / maximum))) : 0;
    }
}
