import type { Graphics2D } from "@runelite/awt/Graphics2D";
import { GameState } from "@runelite/api/GameState";
import type { GameStateChanged } from "@runelite/api/events";
import * as ItemID from "@runelite/api/gameval/ItemID";
import * as NpcID from "@runelite/api/gameval/NpcID";
import * as ObjectID from "@runelite/api/gameval/ObjectID";
import { GAUNTLET_BOSS_STARTED, GAUNTLET_CORRUPTED, PLAYER_IN_GAUNTLET } from "@runelite/api/gameval/VarbitID";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { OverlayPanel } from "@runelite/client/ui/overlay/OverlayPanel";
import { LineComponent } from "@runelite/client/ui/overlay/components/LineComponent";
import { TitleComponent } from "@runelite/client/ui/overlay/components/TitleComponent";
import { baseNpcTypeId } from "../../../custom/npcs/NpcModelOverrideRegistry";
import { getCurrentTick } from "../../../network/serverConnection/timing";
import type { OsrsClient } from "../../OsrsClient";
import type { LocOutline, NpcOutline, WidgetOverlay, WidgetOverlayDrawContext } from "../ClientPluginManager";

const PREPARATION_TIMER = 2914;
const RESOURCE_RADIUS = 13;
const PREP_TICKS = [1000, 750] as const;
type Resource = { name: string; color: number; objects: readonly number[]; items: readonly number[] };
const RESOURCES: Resource[] = [
    { name: "Shards", color: 0xa2ecf7, objects: [], items: [ItemID.GAUNTLET_CRYSTAL_SHARD, ItemID.GAUNTLET_CRYSTAL_SHARD_HM] },
    { name: "Ore", color: 0x8fc9ff, objects: [ObjectID.GAUNTLET_ROCK, ObjectID.GAUNTLET_ROCK_HM],
        items: [ItemID.GAUNTLET_ORE, ItemID.GAUNTLET_ORE_HM] },
    { name: "Bark", color: 0xffbd7b, objects: [ObjectID.GAUNTLET_TREE, ObjectID.GAUNTLET_TREE_HM],
        items: [ItemID.GAUNTLET_BARK, ItemID.GAUNTLET_BARK_HM] },
    { name: "Fibre", color: 0xd89dff, objects: [ObjectID.GAUNTLET_FIBRE, ObjectID.GAUNTLET_FIBRE_HM],
        items: [ItemID.GAUNTLET_FIBRE, ItemID.GAUNTLET_FIBRE_HM] },
    { name: "Grym leaf", color: 0x9be78d, objects: [ObjectID.GAUNTLET_HERB, ObjectID.GAUNTLET_HERB_HM],
        items: [ItemID.GAUNTLET_HERB, ItemID.GAUNTLET_HERB_HM] },
    { name: "Paddlefish", color: 0x62e5d3, objects: [ObjectID.GAUNTLET_POND, ObjectID.GAUNTLET_POND_HM],
        items: [ItemID.GAUNTLET_RAW_FOOD, ItemID.GAUNTLET_FOOD] },
    { name: "Weapon frame", color: 0xffdb61, objects: [],
        items: [ItemID.GAUNTLET_GENERIC_COMPONENT, ItemID.GAUNTLET_GENERIC_COMPONENT_HM] },
];
const RESOURCE_OBJECTS = new Map(RESOURCES.flatMap((resource) => resource.objects.map((id) => [id, resource] as const)));
const DEMIBOSS = new Map<number, number>([
    [NpcID.CRYSTAL_BEAR, 0xffbd7b], [NpcID.CRYSTAL_BEAR_HM, 0xffbd7b],
    [NpcID.CRYSTAL_DRAGON, 0x8fc9ff], [NpcID.CRYSTAL_DRAGON_HM, 0x8fc9ff],
    [NpcID.CRYSTAL_DARK_BEAST, 0xffdb61], [NpcID.CRYSTAL_DARK_BEAST_HM, 0xffdb61],
]);
const TORNADO = new Set([NpcID.CRYSTAL_HUNLLEF_CRYSTALS, NpcID.CRYSTAL_HUNLLEF_CRYSTALS_HM, NpcID.CRYSTAL_HUNLLEF_CRYSTALS_ECHO_CRYSTALS]);
const HUNLLEF = new Map<number, string>([
    [NpcID.CRYSTAL_HUNLLEF_MELEE, "Melee"], [NpcID.CRYSTAL_HUNLLEF_MELEE_HM, "Melee"],
    [NpcID.CRYSTAL_HUNLLEF_RANGED, "Ranged"], [NpcID.CRYSTAL_HUNLLEF_RANGED_HM, "Ranged"],
    [NpcID.CRYSTAL_HUNLLEF_MAGIC, "Magic"], [NpcID.CRYSTAL_HUNLLEF_MAGIC_HM, "Magic"],
]);

export const GauntletConfig = ConfigGroup("thegauntlet", {
    showTimer: ConfigItem({ name: "Run timer", description: "Show preparation time remaining and total time elapsed.", default: true }),
    showInventory: ConfigItem({ name: "Resource counts", description: "Show supplies currently in the inventory during preparation.", default: true }),
    showResources: ConfigItem({ name: "Resource outlines", description: "Outline nearby gatherable resources.", default: true }),
    minimapResources: ConfigItem({ name: "Minimap resources", description: "Mark nearby gatherable resources on the minimap.", default: true }),
    showDemibosses: ConfigItem({ name: "Demiboss outlines", description: "Highlight bears, dragons and dark beasts during preparation.", default: true }),
    showHunllef: ConfigItem({ name: "Hunllef assistance", description: "Show Hunllef’s protection style and outline visible tornadoes.", default: true }),
});

export function gauntletTime(ticks: number, countdown = false): string {
    const seconds = Math[countdown ? "ceil" : "floor"](Math.max(0, ticks) * 0.6);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function gauntletInventory(slots: readonly { itemId: number; quantity: number }[]): [string, string][] {
    const quantities = new Map<number, number>();
    for (const { itemId, quantity } of slots) {
        quantities.set(itemId, (quantities.get(itemId) ?? 0) + quantity);
    }
    return RESOURCES.map(({ name, items }) => [
        name, String(items.reduce((count, id) => count + (quantities.get(id) ?? 0), 0)),
    ]);
}

export class GauntletPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "The Gauntlet",
        description: "Track preparation time and supplies, highlight resources and bosses.",
        configKey: "gauntletplugin",
    };
    static config = GauntletConfig;

    private readonly config = inject(ConfigManager).getConfig(GauntletConfig);
    private readonly panel = new GauntletPanel(() => this.rows());
    private readonly minimap = new ResourceMinimap(() => this.minimapDots());
    private nodes: LocOutline[] = [];
    private startTick?: number;
    private preparationTicks?: number;

    constructor(private readonly client = inject<OsrsClient>(CLIENT_TOKEN)) {
        super();
    }

    private inRun(): boolean {
        return this.client.varManager.getVarbit(PLAYER_IN_GAUNTLET) === 1;
    }

    private inBoss(): boolean {
        return this.client.varManager.getVarbit(GAUNTLET_BOSS_STARTED) === 1;
    }

    widgetOverlays(): WidgetOverlay[] {
        return this.isStarted() ? [this.panel, this.minimap] : [];
    }

    protected async startUp(): Promise<void> {
        this.onGameTick();
    }

    protected async shutDown(): Promise<void> {
        this.reset();
    }

    onGameStateChanged(event: GameStateChanged): void {
        if (event.getGameState() !== GameState.LOGGED_IN && event.getGameState() !== GameState.LOADING) this.reset();
    }

    onScriptPreFired(script: number, _vm?: unknown, args?: readonly number[]): void {
        if (script !== PREPARATION_TIMER || !this.inRun()) return;
        this.startTick = getCurrentTick();
        this.preparationTicks = args?.[0];
    }

    onGameTick(): void {
        this.nodes = [];
        if (!this.inRun()) {
            this.startTick = undefined;
            this.preparationTicks = undefined;
            return;
        }
        const scene = this.client.sceneGeometry;
        if (!scene || this.inBoss() || (!this.config.showResources() && !this.config.minimapResources())) return;

        const players = this.client.playerEcs;
        const player = players.getIndexForServerId(this.client.controlledPlayerServerId);
        if (player === undefined) return;
        const x = players.getX(player) >> 7;
        const y = players.getY(player) >> 7;
        const plane = players.getLevel(player);
        for (let dx = -RESOURCE_RADIUS; dx <= RESOURCE_RADIUS; dx++) {
            for (let dy = -RESOURCE_RADIUS; dy <= RESOURCE_RADIUS; dy++) {
                for (const loc of scene.locsAtTile(x + dx, y + dy, plane)) {
                    const resource = RESOURCE_OBJECTS.get(loc.id);
                    if (resource) this.nodes.push({ loc, color: resource.color, alpha: 1, width: 2 });
                }
            }
        }
    }

    locOutlines(): LocOutline[] {
        return this.inRun() && !this.inBoss() && this.config.showResources() ? this.nodes : [];
    }

    npcOutlines(): NpcOutline[] {
        if (!this.inRun()) return [];
        const boss = this.inBoss();
        if (!(boss ? this.config.showHunllef() : this.config.showDemibosses())) return [];
        const npcs = this.client.npcEcs;
        const outlines: NpcOutline[] = [];
        for (const ecsId of npcs.getServerLinkedEcsIds()) {
            const type = baseNpcTypeId(npcs.getNpcTypeId(ecsId));
            const color = boss ? (TORNADO.has(type) ? 0xff6666 : undefined) : DEMIBOSS.get(type);
            if (color !== undefined) outlines.push({ ecsId, serverId: npcs.getServerId(ecsId), color, alpha: 1, width: 2 });
        }
        return outlines;
    }

    private reset(): void {
        this.startTick = undefined;
        this.preparationTicks = undefined;
        this.nodes = [];
    }

    private minimapDots(): MinimapDot[] {
        if (!this.inRun() || this.inBoss() || !this.config.minimapResources()) return [];
        const map = this.client.minimapGeometry;
        if (!map || performance.now() - map.drawnAt > 500) return [];
        const dots: MinimapDot[] = [];
        for (const { loc, color } of this.nodes) {
            if (loc.plane !== map.plane) continue;
            const point = map.worldToMinimap(loc.tileX + 0.5, loc.tileY + 0.5);
            if (point) dots.push({ x: point[0], y: point[1], size: Math.max(2, 3 * map.scale), color });
        }
        return dots;
    }

    private rows(): { title: string; entries: [string, string][] } | undefined {
        if (!this.inRun()) return;
        const corrupted = Number(this.client.varManager.getVarbit(GAUNTLET_CORRUPTED) === 1) as 0 | 1;
        const boss = this.inBoss();
        const entries: [string, string][] = [];
        if (this.config.showTimer() && this.startTick !== undefined) {
            const elapsed = Math.max(0, getCurrentTick() - this.startTick);
            if (!boss) entries.push(["Preparation left", gauntletTime((this.preparationTicks ?? PREP_TICKS[corrupted]) - elapsed, true)]);
            entries.push(["Elapsed", gauntletTime(elapsed)]);
        }
        if (!boss && this.config.showInventory()) entries.push(...gauntletInventory(this.client.inventory.getSlots()));
        if (boss && this.config.showHunllef()) {
            const npcs = this.client.npcEcs;
            for (const ecsId of npcs.getServerLinkedEcsIds()) {
                const protection = HUNLLEF.get(baseNpcTypeId(npcs.getNpcTypeId(ecsId)));
                if (!protection) continue;
                entries.push(["Hunllef protects", protection]);
                break;
            }
        }
        if (entries.length) return { title: corrupted ? "Corrupted Gauntlet" : "The Gauntlet", entries };
    }
}

class GauntletPanel extends OverlayPanel {
    constructor(private readonly rows: () => { title: string; entries: [string, string][] } | undefined) {
        super("GauntletRunOverlay");
        this.setPreferredSize({ width: 143, height: 0 });
    }

    render(graphics: Graphics2D) {
        const data = this.rows();
        if (!data) return null;
        const children = this.panelComponent.getChildren();
        children.push(TitleComponent.builder().text(data.title).build());
        for (const [label, value] of data.entries) children.push(LineComponent.builder().left(label).right(value).build());
        return super.render(graphics);
    }
}

type MinimapDot = { x: number; y: number; size: number; color: number };

class ResourceMinimap implements WidgetOverlay {
    constructor(private readonly dots: () => MinimapDot[]) {}

    signature(): string {
        const dots = this.dots();
        return dots.length ? JSON.stringify(dots) : "";
    }

    draw(context: WidgetOverlayDrawContext) {
        return this.dots().map(({ x, y, size, color }) => {
            const rect = { x: x - size / 2, y: y - size / 2, w: size, h: size };
            context.renderer.drawRect(rect.x, rect.y, size, size, [(color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255, 1]);
            return rect;
        });
    }
}
