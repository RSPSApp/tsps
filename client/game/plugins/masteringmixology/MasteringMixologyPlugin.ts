import { GameState } from "@runelite/api/GameState";
import type { WorldPoint } from "@runelite/api/coords/WorldPoint";
import type { GameStateChanged } from "@runelite/api/events";
import { MM_OVERLAY } from "@runelite/api/gameval/InterfaceID";
import { INV } from "@runelite/api/gameval/InventoryID";
import * as Loc from "@runelite/api/gameval/ObjectID";
import * as Var from "@runelite/api/gameval/VarbitID";
import { MIXOLOGY_AGA_POINTS, MIXOLOGY_LYE_POINTS, MIXOLOGY_MOX_POINTS } from "@runelite/api/gameval/VarPlayerID";
import { VFX_MACHINERY_ALCHEMY01_AGITATOR01, VFX_MACHINERY_ALCHEMY01_ALEMBIC01 } from "@runelite/api/gameval/SpotanimID";
import { Notifier } from "@runelite/client/Notifier";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { Text } from "@runelite/client/util/Text";
import { ClientImpl } from "@runelite/impl/ClientImpl";
import { subscribeSpot } from "../../../network/serverConnection/subscriptions/audio";
import { getClientCycle } from "../../../network/serverConnection/timing";
import type { SpotAnimationPayload } from "../../../network/serverConnection/types";
import { SkillId } from "../../../rs/skill/skills";
import type { OsrsClient } from "../../OsrsClient";
import type { LocOutline, WidgetTextEvent } from "../ClientPluginManager";
import { AssistantPanelOverlay } from "../skillassistants/AssistantPanelOverlay";

export const MasteringMixologyConfig = ConfigGroup("masteringmixology", {
    showRecipes: ConfigItem({ name: "Show recipes and stations", default: true }),
    highlightLevers: ConfigItem({ name: "Highlight compatible ingredient levers", default: true }),
    highlightStations: ConfigItem({ name: "Highlight stations for unfinished orders", default: true }),
    highlightQuickActions: ConfigItem({ name: "Highlight quick-action cues", default: true }),
    highlightDigweed: ConfigItem({ name: "Highlight mature digweed", default: true }),
    notifyDigweed: ConfigItem({ name: "Notify when digweed matures", default: false }),
    showResin: ConfigItem({ name: "Show resin and hopper balances", default: false }),
});

const POTION_ENUM = 5542;
const LEVEL_ENUM = 5548;
const ORDER_CONTENT = (MM_OVERLAY << 16) | 2;
const RECIPES = ["", "MMM", "MMA", "MML", "AAA", "AAM", "AAL", "LLL", "LLM", "LLA", "MAL"];
const INGREDIENTS = ["M", "A", "L"];
const PASTE_PER_LETTER = 10;
const WINDOW_CYCLES = 30;

type Target = readonly [id: number, x: number, y: number];
const STATIONS = [
    { name: "Agitator", target: [Loc.MM_LAB_MACHINE_AGITATOR, 1393, 9329], potion: Var.MM_LAB_AGITATOR_POTION },
    { name: "Retort", target: [Loc.MM_LAB_MACHINE_RETORT, 1397, 9325], potion: Var.MM_LAB_RETORT_POTION },
    { name: "Alembic", target: [Loc.MM_LAB_MACHINE_ALEMBIC, 1391, 9325], potion: Var.MM_LAB_ALEMBIC_POTION },
] as const;

const LEVERS = [
    { target: [Loc.MM_LAB_SWITCH_MOX, 1395, 9324], color: 0x62b9ff, paste: Var.MM_AVAILABLE_MOX },
    { target: [Loc.MM_LAB_SWITCH_AGA, 1394, 9324], color: 0x80e655, paste: Var.MM_AVAILABLE_AGA },
    { target: [Loc.MM_LAB_SWITCH_LYE, 1393, 9324], color: 0xff727b, paste: Var.MM_AVAILABLE_LYE },
] as const;

const PATCHES = [
    { direction: "north-east", target: [Loc.MM_HERB_1, 1399, 9331] },
    { direction: "south-east", target: [Loc.MM_HERB_2, 1399, 9322] },
    { direction: "south-west", target: [Loc.MM_HERB_3, 1389, 9322] },
    { direction: "north-west", target: [Loc.MM_HERB_4, 1389, 9331] },
] as const;

const VESSEL: Target = [Loc.MM_LAB_VESSEL, 1394, 9326];
const DIGWEED_COLOR = 0x9eec5c;
const STATION_COLOR = 0xffcf72;
const QUICK_COLOR = 0x68e7ff;

const CUES = {
    [VFX_MACHINERY_ALCHEMY01_AGITATOR01]: { station: 0, x: 1394, y: 9329, ticks: 2 },
    [VFX_MACHINERY_ALCHEMY01_ALEMBIC01]: { station: 2, x: 1391, y: 9326, ticks: 1 },
} as const;

type Order = { recipe: string; name: string; item: number; station: number };
type Cue = { station: number; start: number; end: number; potion: number; position: WorldPoint };

export function neededLevers(recipe: string, mixed: string, paste: readonly number[]): string[] {
    if (recipe.length !== 3 || mixed.length >= recipe.length) return [];
    const remaining = [...recipe];
    for (const ingredient of mixed) {
        const at = remaining.indexOf(ingredient);
        if (at < 0) return [];
        remaining.splice(at, 1);
    }
    // The vessel consumes the paste for the whole recipe only when the potion is collected.
    if (!INGREDIENTS.every((letter, i) =>
        paste[i] >= [...recipe].filter((ingredient) => ingredient === letter).length * PASTE_PER_LETTER)) return [];
    return [...new Set(remaining)];
}

export class MasteringMixologyPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Mastering Mixology",
        description: "See potion recipes, follow station cues and find mature digweed in the lab.",
        tags: ["herblore", "minigame", "recipes", "overlay"],
        enabledByDefault: false,
        configKey: "masteringmixologyplugin",
    };

    static config = MasteringMixologyConfig;

    private readonly osrsClient = inject<OsrsClient>(CLIENT_TOKEN);
    private readonly client = new ClientImpl(this.osrsClient);
    private readonly config = inject(MasteringMixologyConfig);
    private readonly notifier = new Notifier(this.osrsClient);
    private unsubscribe?: () => void;
    private cue?: Cue;
    private digweed = -1;

    readonly widgetOverlay = new AssistantPanelOverlay("MasteringMixologyOverlay", "TOP_LEFT", "Mastering Mixology", () => this.rows());

    protected async startUp(): Promise<void> {
        this.digweed = this.inLab() ? this.readyPatch() : -1;
        this.unsubscribe = subscribeSpot((event) => this.onSpot(event));
    }

    protected async shutDown(): Promise<void> {
        this.unsubscribe?.();
        this.unsubscribe = undefined;
        this.reset();
    }

    onGameStateChanged(event: GameStateChanged): void {
        if (event.getGameState() !== GameState.LOGGED_IN) this.reset();
    }

    onGameTick(): void {
        if (!this.inLab()) {
            this.reset();
            return;
        }
        const patch = this.readyPatch();
        if (patch >= 0 && patch !== this.digweed && this.config.notifyDigweed()) {
            this.notifier.notify(`Digweed has matured in the ${PATCHES[patch].direction} corner.`);
        }
        this.digweed = patch;
    }

    widgetDisplayText(event: WidgetTextEvent): { text: string } | undefined {
        if (event.groupId !== MM_OVERLAY || event.parentUid !== ORDER_CONTENT || !this.config.showRecipes() || !this.inLab()) return;
        const original = Text.removeTags(event.text);
        const order = this.orders().find(({ name }) => name === original);
        if (!order) return;
        const text = `${event.text} [${order.recipe}]`;
        if (!event.font || event.font.measure(Text.removeTags(text)) > event.width) return;
        return { text };
    }

    locOutlines(): LocOutline[] {
        if (!this.inLab() || !this.osrsClient.sceneGeometry) return [];
        const targets: [Target, number][] = [];
        const orders = this.orders();
        if (this.config.highlightLevers()) {
            if (this.client.getVarbitValue(Var.MM_LAB_VESSEL_READY)) targets.push([VESSEL, STATION_COLOR]);
            else {
                const mixed = this.mixed();
                const paste = this.paste();
                const firstMatch = orders.map((order) => neededLevers(order.recipe, mixed, paste)).find((needed) => needed.length);
                for (const ingredient of firstMatch ?? []) {
                    const lever = LEVERS[INGREDIENTS.indexOf(ingredient)];
                    targets.push([lever.target, lever.color]);
                }
            }
        }
        const quickStation = this.quickStation();
        const highlightStations = this.config.highlightStations();
        const inventory = highlightStations ? this.client.getItemContainer(INV) : null;
        for (const [i, station] of STATIONS.entries()) {
            if (quickStation === i) targets.push([station.target, QUICK_COLOR]);
            else if (highlightStations && (this.client.getVarbitValue(station.potion) > 0 || orders.some(
                (order) => order.station === i && inventory?.contains(order.item)))) {
                targets.push([station.target, STATION_COLOR]);
            }
        }
        const patch = this.readyPatch();
        if (this.config.highlightDigweed() && patch >= 0) targets.push([PATCHES[patch].target, DIGWEED_COLOR]);
        return targets.flatMap(([[id, x, y], color]) =>
            (this.osrsClient.sceneGeometry?.locsAtTile(x, y, 0) ?? [])
                .filter((loc) => loc.id === id).map((loc) => ({ loc, color, alpha: 1, width: 2 })));
    }

    private inLab(): boolean {
        if (!this.isStarted() || !this.osrsClient.isLoggedIn()) return false;
        const p = this.client.getLocalPlayer()?.getWorldLocation();
        if (p?.getPlane() !== 0) return false;
        const x = p.getX(), y = p.getY();
        return x >= 1384 && x <= 1403 && y >= 9319 && y <= 9335;
    }

    private orders(): Order[] {
        const potions = this.client.getEnum(POTION_ENUM);
        const levels = this.client.getEnum(LEVEL_ENUM);
        if (!potions || !levels) return [];
        const level = this.client.getBoostedSkillLevel(SkillId.Herblore);
        return [0, 1, 2].flatMap((index) => {
            const type = this.client.getVarbitValue(Var.MM_LAB_ORDER_1_TYPE + index * 2);
            const station = this.client.getVarbitValue(Var.MM_LAB_ORDER_1_MODIFIER + index * 2) - 1;
            const recipe = RECIPES[type];
            if (!recipe || !STATIONS[station]) return [];
            const item = potions.getIntValue(type);
            const name = this.client.getItemDefinition(item)?.getName();
            return name && levels.getIntValue(item) <= level ? [{ recipe, name, item, station }] : [];
        });
    }

    private mixed(): string {
        return [Var.MM_LAB_MIXER_SLOT_0, Var.MM_LAB_MIXER_SLOT_1, Var.MM_LAB_MIXER_SLOT_2]
            .map((id) => INGREDIENTS[this.client.getVarbitValue(id) - 1] ?? "").join("");
    }

    private paste(): number[] {
        return LEVERS.map(({ paste }) => this.client.getVarbitValue(paste));
    }

    private readyPatch(): number {
        return PATCHES.findIndex((_, index) => this.client.getVarbitValue(Var.MM_HERB_READY_1 + index) === 1);
    }

    private onSpot(event: SpotAnimationPayload): void {
        const spec = CUES[event.spotId as keyof typeof CUES];
        if (!spec || event.tile?.x !== spec.x || event.tile.y !== spec.y || !this.inLab()) return;
        const potion = this.client.getVarbitValue(STATIONS[spec.station].potion);
        const position = this.client.getLocalPlayer()?.getWorldLocation();
        if (!potion || !position) return;
        const start = getClientCycle() + Math.max(0, event.delay ?? 0);
        this.cue = { station: spec.station, potion, position, start, end: start + spec.ticks * WINDOW_CYCLES };
    }

    private quickStation(): number | undefined {
        const cue = this.cue;
        if (!cue || !this.config.highlightQuickActions()) return;
        const now = getClientCycle();
        if (now < cue.start || now >= cue.end) return;
        if (!cue.position.equals(this.client.getLocalPlayer()?.getWorldLocation())) return;
        if (this.client.getVarbitValue(STATIONS[cue.station].potion) !== cue.potion) return;
        if (cue.station === 2 && this.client.getVarbitValue(Var.MM_LAB_HIT_SKILLSHOT_ALEMBIC)) return;
        return cue.station;
    }

    private rows(): string[] {
        if (!this.inLab()) return [];
        const rows: string[] = [];
        if (this.config.showRecipes()) {
            for (const order of this.orders()) rows.push(`${order.name} · ${order.recipe} · ${STATIONS[order.station].name}`);
            if (this.client.getVarbitValue(Var.MM_LAB_VESSEL_READY)) rows.push("Take the mixed potion from the vessel");
        }
        const quickStation = this.quickStation();
        if (quickStation !== undefined) rows.push(`Quick action · ${STATIONS[quickStation].name}`);
        const patch = this.readyPatch();
        if (this.config.highlightDigweed() && patch >= 0) rows.push(`Digweed · ${PATCHES[patch].direction} corner`);
        if (this.config.showResin()) {
            const [mox, aga, lye] = [MIXOLOGY_MOX_POINTS, MIXOLOGY_AGA_POINTS, MIXOLOGY_LYE_POINTS]
                .map((id) => this.client.getVarpValue(id));
            const [m, a, l] = this.paste();
            rows.push(`Resin · Mox ${mox} · Aga ${aga} · Lye ${lye}`, `Hopper · Mox ${m} · Aga ${a} · Lye ${l}`);
        }
        return rows;
    }

    private reset(): void {
        this.cue = undefined;
        this.digweed = -1;
    }
}
