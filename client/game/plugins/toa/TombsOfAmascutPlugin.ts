import type { Graphics2D } from "@runelite/awt/Graphics2D";
import { ChatMessageType } from "@runelite/api/ChatMessageType";
import { GameState } from "@runelite/api/GameState";
import type { ChatMessage, GameStateChanged, NpcDespawned } from "@runelite/api/events";
import { NPC_KEPHRI_STUNNED, NPC_SWARM01_SCARAB01_INTEGRATE01 } from "@runelite/api/gameval/AnimationID";
import { TOA_HUD } from "@runelite/api/gameval/InterfaceID";
import * as NpcID from "@runelite/api/gameval/NpcID";
import { TOA_CLIENT_CURRENT_PATH, TOA_CLIENT_RAID_LEVEL, TOA_MIDRAIDLOOT_STATS_TIMER } from "@runelite/api/gameval/VarbitID";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { overlayFont } from "@runelite/client/ui/overlay/OverlayFonts";
import { OverlayPanel } from "@runelite/client/ui/overlay/OverlayPanel";
import { drawSceneText, sceneFont, sceneScale, type SceneRect } from "@runelite/client/ui/overlay/SceneOverlayText";
import { LineComponent } from "@runelite/client/ui/overlay/components/LineComponent";
import { TitleComponent } from "@runelite/client/ui/overlay/components/TitleComponent";
import { baseNpcTypeId } from "../../../custom/npcs/NpcModelOverrideRegistry";
import { getCurrentTick } from "../../../network/serverConnection/timing";
import { ConfigType } from "../../../rs/cache/ConfigType";
import { ArchiveHealthBarDefinitionLoader } from "../../../rs/config/healthbar/HealthBarDefinitionLoader";
import { IndexType } from "../../../rs/cache/IndexType";
import type { SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
import type { MenuTransformContext } from "../../../ui/menu/menuTransforms";
import type { OsrsClient } from "../../OsrsClient";
import type { SceneGeometry } from "../../scene/SceneGeometry";
import type { HealthBarEvent, NpcOutline, WidgetOverlay, WidgetOverlayDrawContext } from "../ClientPluginManager";
import { APMEKEN, CRONDIS, KephriWaves, apmekenWarning, prioritizeQuickProceed } from "./ToaEncounter";

const BABOONS = new Map<number, number>([
    [NpcID.TOA_PATH_APMEKEN_BABOON_MELEE_1, 0xff6363], [NpcID.TOA_PATH_APMEKEN_BABOON_MELEE_2, 0xff6363],
    [NpcID.TOA_PATH_APMEKEN_BABOON_RANGED_1, 0x95e175], [NpcID.TOA_PATH_APMEKEN_BABOON_RANGED_2, 0x95e175],
    [NpcID.TOA_PATH_APMEKEN_BABOON_MAGIC_1, 0x73b3ff], [NpcID.TOA_PATH_APMEKEN_BABOON_MAGIC_2, 0x73b3ff],
    [NpcID.TOA_PATH_APMEKEN_BABOON_SHAMAN, 0xcc89ff], [NpcID.TOA_PATH_APMEKEN_BABOON_ZOMBIE, 0xffa953],
    [NpcID.TOA_PATH_APMEKEN_BABOON_CURSED, 0xd8ba75],
]);
const SHADOW = NpcID.AKKHA_SHADOW;
const SWARM = NpcID.TOA_KEPHRI_SHIELD_SCARAB;
const SHIELD = NpcID.TOA_KEPHRI_BOSS_WEAK;
const ACTIVE_KEPHRI = NpcID.TOA_KEPHRI_BOSS_SHIELDED;
const VOLATILE = NpcID.TOA_PATH_APMEKEN_BABOON_ZOMBIE;
const PATHS = ["", "Scabaras", "Het", "Apmeken", "Crondis", "Wardens"] as const;
const QUICK_PROCEED = { NONE: "NONE", ALL: "ALL", NOT_CRONDIS: "NOT_CRONDIS" } as const;

export const TombsOfAmascutConfig = ConfigGroup("tombsofamascut", {
    quickProceed: ConfigItem({
        name: "Quick Proceed", description: "Prioritise existing Quick options on raid doors and NPCs.",
        enum: QUICK_PROCEED, default: "NONE",
    }),
    baboonOutlines: ConfigItem({ name: "Baboon outlines", description: "Outline Apmeken’s baboons by type.", default: true }),
    volatileRadius: ConfigItem({ name: "Volatile radius", description: "Mark the tiles a Volatile Baboon’s blast can reach.", default: true }),
    apmekenWarnings: ConfigItem({ name: "Apmeken warnings", description: "Show the current room issue from game messages.", default: true }),
    swarmerLabels: ConfigItem({ name: "Kephri swarms", description: "Number visible swarms by spawn wave during the shield phase.", default: true }),
    shadowHealth: ConfigItem({ name: "Akkha shadows", description: "Show the last observed health percentage or immunity over Akkha’s shadows.", default: true }),
    raidPanel: ConfigItem({ name: "Raid details", description: "Show raid and path levels, path splits and the remaining smelling salts boost.", default: false }),
});

type SceneMark = { point: readonly [number, number]; label: string; color: number } | { corners: [number, number][] };
type EncounterNpc = { ecsId: number; serverId: number; type: number };

export class TombsOfAmascutPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Tombs of Amascut",
        description: "Raid tools for Apmeken, Akkha and Kephri, plus quick room transitions.",
        configKey: "tombsofamascutplugin",
    };
    static config = TombsOfAmascutConfig;

    private readonly config = inject(ConfigManager).getConfig(TombsOfAmascutConfig);
    private readonly panel = new RaidPanel(() => this.panelRows());
    private readonly sceneOverlay = new RaidSceneOverlay(() => this.sceneMarks());
    private readonly health = new Map<number, number>();
    private readonly waves = new KephriWaves();
    private currentNpcs: EncounterNpc[] = [];
    private previousKephri?: number;
    private warning?: string;
    private healthBarLoader?: ArchiveHealthBarDefinitionLoader;
    private healthBarCache?: OsrsClient["cacheSystem"];
    private path = 0;
    private pathStart?: number;
    private readonly splits = new Map<number, number>();

    constructor(private readonly client = inject<OsrsClient>(CLIENT_TOKEN)) {
        super();
    }

    private inRaid(): boolean {
        return this.client.widgetManager?.getInterfaceParentContainerUid(TOA_HUD) !== undefined;
    }

    widgetOverlays(): WidgetOverlay[] {
        return this.isStarted() ? [this.sceneOverlay, this.panel] : [];
    }

    protected async startUp(): Promise<void> {
        this.onGameTick();
    }

    protected async shutDown(): Promise<void> {
        this.reset();
        this.healthBarLoader = undefined;
        this.healthBarCache = undefined;
    }

    onGameStateChanged(event: GameStateChanged): void {
        if (event.getGameState() !== GameState.LOGGED_IN && event.getGameState() !== GameState.LOADING) this.reset();
    }

    transformMenuEntries(entries: SimpleMenuEntry[], context: MenuTransformContext): SimpleMenuEntry[] {
        const quick = this.config.quickProceed();
        if (!this.isStarted() || context.surface !== "world" || quick === "NONE" || !this.inRaid()) return entries;
        const path = this.client.varManager.getVarbit(TOA_CLIENT_CURRENT_PATH);
        return prioritizeQuickProceed(entries, quick === "NOT_CRONDIS" && (path === 0 || path === CRONDIS));
    }

    onChatMessage(event: ChatMessage): void {
        if (!this.inRaid() || event.getType() !== ChatMessageType.GAMEMESSAGE ||
            this.client.varManager.getVarbit(TOA_CLIENT_CURRENT_PATH) !== APMEKEN) return;
        const warning = apmekenWarning(event.getMessage());
        if (warning) this.warning = warning;
        else if (/Apmeken's Sight guides |overwhelmed by Amascut's corruption|You no longer have Apmeken's Sight|has been granted Apmeken's Sight|You have been granted Apmeken's Sight/.test(event.getMessage())) {
            this.warning = undefined;
        }
    }

    onNpcDespawned(event: NpcDespawned): void {
        this.health.delete(event.getNpc().index);
    }

    onHealthBar(event: HealthBarEvent): void {
        if (event.type !== "npc" || !this.inRaid()) return;
        const npcs = this.client.npcEcs;
        const ecsId = npcs.getEcsIdForServer(event.serverId);
        if (ecsId === undefined || baseNpcTypeId(npcs.getNpcTypeId(ecsId)) !== SHADOW) return;
        if (event.bar.removed) {
            this.health.delete(event.serverId);
            return;
        }
        const width = this.healthBarWidth(event.bar.id);
        if (width) this.health.set(event.serverId, Math.min(100, Math.round(100 * event.bar.health2 / width)));
    }

    private healthBarWidth(id: number): number | undefined {
        const { cacheSystem, loadedCache } = this.client;
        if (!cacheSystem || !loadedCache) return;
        try {
            if (cacheSystem !== this.healthBarCache || !this.healthBarLoader) {
                const archive = cacheSystem.getIndex(IndexType.DAT2.configs).getArchive(ConfigType.OSRS.healthBar);
                this.healthBarLoader = new ArchiveHealthBarDefinitionLoader(loadedCache.info, archive);
                this.healthBarCache = cacheSystem;
            }
            return this.healthBarLoader.load(id).width;
        } catch {
            return undefined;
        }
    }

    onGameTick(): void {
        if (!this.inRaid()) {
            this.reset();
            return;
        }

        const path = this.client.varManager.getVarbit(TOA_CLIENT_CURRENT_PATH);
        const tick = getCurrentTick();
        if (this.path !== path) {
            if (this.path && this.pathStart !== undefined) this.splits.set(this.path, tick - this.pathStart);
            this.path = path;
            this.pathStart = path ? tick : undefined;
            this.warning = undefined;
        }

        const npcs = this.client.npcEcs;
        this.currentNpcs = [];
        let kephri: { type: number; animation: number } | undefined;
        const liveSwarms: number[] = [];
        for (const ecsId of npcs.getServerLinkedEcsIds()) {
            const type = baseNpcTypeId(npcs.getNpcTypeId(ecsId));
            const serverId = npcs.getServerId(ecsId);
            const animation = npcs.getSeqId(ecsId);
            if (BABOONS.has(type) || type === SHADOW || type === SWARM) this.currentNpcs.push({ ecsId, serverId, type });
            if (type === SHIELD || type === ACTIVE_KEPHRI) kephri = { type, animation };
            if (type === SWARM && animation !== NPC_SWARM01_SCARAB01_INTEGRATE01) liveSwarms.push(serverId);
        }
        this.waves.update(kephri?.type === SHIELD,
            this.previousKephri === ACTIVE_KEPHRI || kephri?.animation === NPC_KEPHRI_STUNNED, liveSwarms);
        this.previousKephri = kephri?.type;
    }

    npcOutlines(): NpcOutline[] {
        if (!this.inRaid() || !this.config.baboonOutlines()) return [];
        return this.currentNpcs.flatMap(({ type, ecsId, serverId }) => {
            const color = BABOONS.get(type);
            return color === undefined ? [] : [{ ecsId, serverId, color, alpha: 1, width: 2 }];
        });
    }

    private reset(): void {
        this.health.clear();
        this.currentNpcs = [];
        this.waves.update(false, false, []);
        this.previousKephri = undefined;
        this.warning = undefined;
        this.pathStart = undefined;
        this.path = 0;
        this.splits.clear();
    }

    private panelRows(): [string, string][] {
        if (!this.inRaid()) return [];
        const entries: [string, string][] = [];
        if (this.config.apmekenWarnings() && this.warning) entries.push([this.warning, ""]);
        if (!this.config.raidPanel()) return entries;
        const vars = this.client.varManager;
        entries.push(["Raid level", String(vars.getVarbit(TOA_CLIENT_RAID_LEVEL))]);
        if (PATHS[this.path]) entries.push(["Current path", PATHS[this.path]]);
        const salts = vars.getVarbit(TOA_MIDRAIDLOOT_STATS_TIMER);
        if (salts > 0) entries.push(["Salts remaining", `~${timeString(salts * 25)}`]);
        for (const [path, duration] of this.splits) {
            if (PATHS[path]) entries.push([PATHS[path], timeString(duration)]);
        }
        return entries;
    }

    private sceneMarks(): SceneMark[] {
        const scene = this.client.sceneGeometry;
        if (!scene || !this.inRaid()) return [];
        const players = this.client.playerEcs;
        const player = players.getIndexForServerId(this.client.controlledPlayerServerId);
        if (player === undefined) return [];
        const plane = players.getLevel(player);
        const npcs = this.client.npcEcs;
        const marks: SceneMark[] = [];
        for (const { type, ecsId, serverId } of this.currentNpcs) {
            if (npcs.getServerId(ecsId) !== serverId || npcs.getLevel(ecsId) !== plane) continue;
            const x = npcs.getWorldX(ecsId) / 128;
            const y = npcs.getWorldY(ecsId) / 128;
            if (type === VOLATILE && this.config.volatileRadius()) {
                const corners = blastOutline(scene, x, y, plane);
                if (corners) marks.push({ corners });
            }

            let label: string | undefined;
            let color = 0xffffff;
            if (type === SHADOW && this.config.shadowHealth()) {
                const tint = npcs.getColorOverride(ecsId);
                const percent = this.health.get(serverId);
                if (tint.hue === 0 && tint.sat === 0 && tint.lum === 106 && tint.amount === 40) label = "Shielded";
                else if (percent !== undefined && percent > 0) label = `${percent}%`;
            } else if (type === SWARM && this.config.swarmerLabels()) {
                const wave = this.waves.visible.get(serverId);
                if (wave !== undefined) {
                    label = String(wave);
                    color = 0xffd067;
                }
            }
            if (!label) continue;
            const height = scene.tileHeight(x, y, plane) - (scene.npcHeight(type) + 40) / 128;
            const point = scene.worldToScreen(x, height, y);
            if (point) marks.push({ point, label, color });
        }
        return marks;
    }
}

function timeString(ticks: number): string {
    const seconds = Math.floor(Math.max(0, ticks) * 0.6);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function blastOutline(scene: SceneGeometry, x: number, y: number, plane: number): [number, number][] | undefined {
    const [left, bottom] = [Math.floor(x) - 1, Math.floor(y) - 1];
    const corners: [number, number][] = [];
    for (const [cx, cy] of [[left, bottom], [left + 3, bottom], [left + 3, bottom + 3], [left, bottom + 3]]) {
        const point = scene.worldToScreen(cx, scene.tileHeight(cx, cy, plane, x, y), cy);
        if (!point) return;
        corners.push([point[0], point[1]]);
    }
    return corners;
}

class RaidSceneOverlay implements WidgetOverlay {
    readonly drawBelowWidgets = true;
    constructor(private readonly marks: () => SceneMark[]) {}

    signature(): string {
        const marks = this.marks();
        return marks.length ? JSON.stringify(marks) : "";
    }

    draw(context: WidgetOverlayDrawContext): SceneRect[] {
        const font = sceneFont(overlayFont("dynamic"), sceneScale(context));
        return this.marks().map((mark) => {
            if ("label" in mark) {
                return drawSceneText(context, font, mark.label, mark.point[0], mark.point[1], mark.color, { center: true });
            }
            const { corners } = mark;
            context.renderer.drawPolyline(corners, 2, [1, 0.32, 0.2, 1], true);
            const xs = corners.map(([x]) => x);
            const ys = corners.map(([, y]) => y);
            return { x: Math.min(...xs) - 2, y: Math.min(...ys) - 2, w: Math.max(...xs) - Math.min(...xs) + 4, h: Math.max(...ys) - Math.min(...ys) + 4 };
        });
    }
}

class RaidPanel extends OverlayPanel {
    constructor(private readonly rows: () => [string, string][]) {
        super("TombsOfAmascutRaidOverlay");
        this.setPreferredSize({ width: 173, height: 0 });
    }

    render(graphics: Graphics2D) {
        const rows = this.rows();
        if (!rows.length) return null;
        const children = this.panelComponent.getChildren();
        children.push(TitleComponent.builder().text("Tombs of Amascut").build());
        for (const [label, value] of rows) children.push(LineComponent.builder().left(label).right(value).build());
        return super.render(graphics);
    }
}
