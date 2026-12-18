import { ChatMessageType } from "@runelite/api/ChatMessageType";
import type { ChatMessage } from "@runelite/api/events";
import {
    SAILING_BT_IN_TRIAL, SAILING_CHARTING_GENERIC_BOARD_PORT_SARIM_COMPLETE,
    SAILING_SIDEPANEL_BOAT_HP, SAILING_SIDEPANEL_BOAT_HP_MAX, SAILING_SIDEPANEL_PLAYER_AT_HELM,
} from "@runelite/api/gameval/VarbitID";
import { Notifier } from "@runelite/client/Notifier";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { OverlayPosition } from "@runelite/client/ui/overlay/OverlayPosition";
import { Text } from "@runelite/client/util/Text";
import type { SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
import type { MenuTransformContext } from "../../../ui/menu/menuTransforms";
import { AssistantPanelOverlay } from "../skillassistants/AssistantPanelOverlay";
import type { OsrsClient } from "../../OsrsClient";
import type { LocOutline, WidgetOverlay, WorldMapOverlayContext } from "../ClientPluginManager";
import { chartSpots } from "./ChartSpots";

const config = ConfigGroup("sailing", {
    navigation: ConfigItem({ name: "Show heading, speed and hull health", default: true }),
    trim: ConfigItem({ name: "Show trim prompt", default: true }),
    notifyLowHp: ConfigItem({ name: "Notify below hull HP (0 disables)", default: 0, range: { min: 0, max: 500 } }),
    rapids: ConfigItem({ name: "Highlight nearby rapids", default: true }),
    charts: ConfigItem({ name: "Sea charts on map and minimap", default: "new", enum: { None: "off", Uncharted: "new", Charted: "done", All: "all" } }),
    cargo: ConfigItem({ name: "Prioritize cargo hold", default: false }),
    sails: ConfigItem({ name: "Deprioritize sails away from helm", default: false }),
    trials: ConfigItem({ name: "Deprioritize leaving Barracuda Trials", default: false }),
    mute: ConfigItem({ name: "Mute crew overhead chat", default: "none", enum: { None: "none", "Other boats": "other", All: "all" } }),
});
const compass = ["S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW", "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE"];

export class SailingPlugin extends Plugin {
    static descriptor = {
        name: "Sailing", configKey: "sailingplugin", enabledByDefault: false,
        description: "Track navigation, sail trims, rapids and sea chart progress.",
    };
    static config = config;
    private readonly options = inject(config);
    private readonly client = inject<OsrsClient>(CLIENT_TOKEN);
    private readonly notifier = new Notifier(this.client);
    private previous?: { id: number; x: number; z: number; hp: number };
    private gust = 0;
    private rows: string[] = [];
    private rapids: LocOutline[] = [];

    private boatId(): number {
        const players = this.client.playerEcs;
        const i = players.getIndexForServerId(this.client.controlledPlayerServerId);
        return i === undefined ? -1 : players.getWorldViewId(i);
    }

    private clear(): void {
        this.previous = undefined;
        this.gust = 0;
        this.rows = [];
        this.rapids = [];
    }

    onGameStateChanged(): void { this.clear(); }
    protected override async shutDown(): Promise<void> { this.clear(); }

    onChatMessage(event: ChatMessage): void {
        if (event.getType() !== ChatMessageType.SPAM && event.getType() !== ChatMessageType.GAMEMESSAGE) return;
        if (this.boatId() < 0) return;
        const text = Text.removeTags(event.getMessage());
        if (text === "You feel a gust of wind.") this.gust = 14;
        if (text.startsWith("You trim the sails") || text.startsWith("The wind dies down")) this.gust = 0;
    }

    onGameTick(): void {
        const id = this.boatId();
        const boat = id < 0 ? undefined : this.client.worldViewManager.getWorldEntity(id);
        if (!boat?.hasPosition) return this.clear();
        if (this.previous && this.previous.id !== id) this.clear();
        const { x, z, orientation } = boat.pathSteps[0].position;
        const { varManager, sceneGeometry } = this.client;
        const hp = varManager.getVarbit(SAILING_SIDEPANEL_BOAT_HP);
        const max = varManager.getVarbit(SAILING_SIDEPANEL_BOAT_HP_MAX);
        const threshold = this.options.notifyLowHp();
        if (threshold && max && this.previous && this.previous.hp >= threshold && hp < threshold) {
            this.notifier.notify("Boat health low (" + hp + " HP)");
        }
        const parts: string[] = [];
        if (this.options.navigation()) {
            parts.push(compass[Math.round(orientation / 128) & 15]);
            if (this.previous) parts.push((Math.hypot(x - this.previous.x, z - this.previous.z) / 128).toFixed(1) + " tiles/tick");
            if (max) parts.push(hp + "/" + max + " HP");
        }
        if (this.gust && this.options.trim()) parts.push("Trim sails!");
        if (this.gust) this.gust--;
        this.rows = parts.length ? [parts.join("   ")] : [];
        this.previous = { id, x, z, hp };
        this.rapids = [];
        if (!sceneGeometry || !this.options.rapids()) return;
        for (let dx = -12; dx <= 12; dx++) {
            for (let dy = -12; dy <= 12; dy++) {
                for (const loc of sceneGeometry.locsAtTile((x >> 7) + dx, (z >> 7) + dy, 0)) {
                    if (loc.id >= 60352 && loc.id <= 60355) this.rapids.push({ loc, color: 0x55ffff, width: 2, alpha: 1 });
                }
            }
        }
    }

    locOutlines(): LocOutline[] { return this.rapids; }

    readonly widgetOverlay = new AssistantPanelOverlay("SailingNavigation", OverlayPosition.TOP_LEFT, "Sailing", () => this.rows);

    private chartColor(uid: number): [number, number, number, number] | undefined {
        const mode = this.options.charts();
        const done = this.client.varManager.getVarbit(SAILING_CHARTING_GENERIC_BOARD_PORT_SARIM_COMPLETE + uid) !== 0;
        if (mode === "all" || mode === (done ? "done" : "new")) return done ? [1, 0.9, 0, 1] : [0, 1, 0.5, 1];
    }

    private nearbyCharts() {
        const map = this.client.minimapGeometry;
        const boat = this.previous;
        if (!boat || !map || map.plane !== 0 || performance.now() - map.drawnAt > 500 || this.options.charts() === "off") return [];
        return chartSpots.flatMap(([x, y], uid) => {
            if (Math.abs(x - boat.x / 128) > 40 || Math.abs(y - boat.z / 128) > 40) return [];
            const point = map.worldToMinimap(x + 0.5, y + 0.5);
            const color = point && this.chartColor(uid);
            return point && color ? [{ x: Math.round(point[0]) - 2, y: Math.round(point[1]) - 2, color }] : [];
        });
    }

    private readonly minimap: WidgetOverlay = {
        signature: () => JSON.stringify(this.nearbyCharts()),
        draw: ({ renderer }) => this.nearbyCharts().map(({ x, y, color }) => {
            renderer.drawRect(x, y, 4, 4, color);
            return { x, y, w: 4, h: 4 };
        }),
    };
    widgetOverlays(): WidgetOverlay[] { return [this.minimap]; }

    drawWorldMap({ renderer, worldToScreen, bounds }: WorldMapOverlayContext): void {
        const mode = this.options.charts();
        if (mode === "off") return;
        chartSpots.forEach(([x, y], uid) => {
            const p = worldToScreen(x, y, 0);
            if (!p || p.x < bounds.x + 2 || p.y < bounds.y + 2 ||
                p.x > bounds.x + bounds.w - 2 || p.y > bounds.y + bounds.h - 2) return;
            const color = this.chartColor(uid);
            if (color) renderer.drawRect(p.x - 2, p.y - 2, 4, 4, color);
        });
    }

    npcOverheadText({ npcIndex }: { npcIndex: number; text: string }): string | undefined {
        const mode = this.options.mute();
        if (mode === "none") return;
        const npcs = this.client.npcEcs;
        const i = npcs.getEcsIdForServer(npcIndex);
        if (i === undefined) return;
        const view = npcs.getWorldViewId(i);
        if (view >= 0 && (mode === "all" || view !== this.boatId())) return "";
    }

    transformMenuEntries(entries: SimpleMenuEntry[], context: MenuTransformContext): SimpleMenuEntry[] {
        if (context.surface !== "world" || this.boatId() < 0 || entries.length < 2) return entries;
        const trial = this.client.varManager.getVarbit(SAILING_BT_IN_TRIAL) !== 0;
        const cargo = this.options.cargo() && !trial;
        const sails = this.options.sails() && !this.client.varManager.getVarbit(SAILING_SIDEPANEL_PLAYER_AT_HELM);
        const leave = trial && this.options.trials();
        if (!(cargo || sails || leave) || /^(use|cast)\b/i.test(entries[0].option)) return entries;
        const rank = (entry: SimpleMenuEntry) => {
            const name = Text.standardize(entry.target ?? "");
            if (/^(examine|cancel)$/i.test(entry.option)) return 2;
            if (cargo && /\bcargo hold$/.test(name)) return -1;
            if (sails && /\bsails?$/.test(name)) return 1;
            if (leave && /^(stop-navigating|escape)$/i.test(entry.option)) return 1;
            return 0;
        };
        return entries.slice().sort((a, b) => rank(a) - rank(b));
    }
}
