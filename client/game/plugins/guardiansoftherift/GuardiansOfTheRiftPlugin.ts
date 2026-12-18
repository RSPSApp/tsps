import { ChatMessageType } from "@runelite/api/ChatMessageType";
import { GameState } from "@runelite/api/GameState";
import type { ChatMessage, GameStateChanged } from "@runelite/api/events";
import { GOTR_HUD } from "@runelite/api/gameval/InterfaceID";
import * as ItemID from "@runelite/api/gameval/ItemID";
import { GOTR_GREAT_GUARDIAN } from "@runelite/api/gameval/NpcID";
import * as ObjectID from "@runelite/api/gameval/ObjectID";
import { GOTR_PLAYER_HAS_FINISHED_GAME } from "@runelite/api/gameval/VarbitID";
import { GOTR_GAME_ID_ON_PLAYER } from "@runelite/api/gameval/VarPlayerID";
import { Notifier } from "@runelite/client/Notifier";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { overlayFont } from "@runelite/client/ui/overlay/OverlayFonts";
import { OverlayPosition } from "@runelite/client/ui/overlay/OverlayPosition";
import { drawSceneText, sceneFont, sceneScale } from "@runelite/client/ui/overlay/SceneOverlayText";
import { ClientImpl } from "../../../runelite/impl/ClientImpl";
import type { OsrsClient } from "../../OsrsClient";
import type { LocOutline, NpcOutline, WidgetOverlay } from "../ClientPluginManager";
import { AssistantPanelOverlay } from "../skillassistants/AssistantPanelOverlay";

const HUD_UPDATE = 5980;
const TEMPLE_REGION = 14484;
const PORTAL_COLOR = 0xc070ff;
const ELEMENTAL_COLOR = 0x63d7ff;
const CATALYTIC_COLOR = 0xffb24d;
const SUPPLY_COLOR = 0x99ee77;

type Marker = readonly [name: string, id: number, x: number, y: number];
// Indexed by the altar enums sent to script 5980. Tile origins match the Temple scene.
const ELEMENTAL = [undefined,
    ["Air", ObjectID.GOTR_PORTAL_AIR, 3617, 9494],
    ["Water", ObjectID.GOTR_PORTAL_WATER, 3623, 9500],
    ["Earth", ObjectID.GOTR_PORTAL_EARTH, 3623, 9505],
    ["Fire", ObjectID.GOTR_PORTAL_FIRE, 3617, 9511],
] as const satisfies readonly (Marker | undefined)[];
const CATALYTIC = [undefined,
    ["Mind", ObjectID.GOTR_PORTAL_MIND, 3612, 9494],
    ["Body", ObjectID.GOTR_PORTAL_BODY, 3608, 9496],
    ["Cosmic", ObjectID.GOTR_PORTAL_COSMIC, 3621, 9496],
    ["Chaos", ObjectID.GOTR_PORTAL_CHAOS, 3606, 9500],
    ["Nature", ObjectID.GOTR_PORTAL_NATURE, 3621, 9509],
    ["Law", ObjectID.GOTR_PORTAL_LAW, 3608, 9509],
    ["Death", ObjectID.GOTR_PORTAL_DEATH, 3606, 9505],
    ["Blood", ObjectID.GOTR_PORTAL_BLOOD, 3612, 9511],
] as const satisfies readonly (Marker | undefined)[];
const PORTALS = [undefined,
    ["East", ObjectID.GOTR_AGILITY_PORTAL_TOP, 3627, 9503],
    ["Southeast", ObjectID.GOTR_AGILITY_PORTAL_TOP, 3627, 9493],
    ["Southwest", ObjectID.GOTR_AGILITY_PORTAL_TOP, 3603, 9493],
    ["South", ObjectID.GOTR_AGILITY_PORTAL_TOP, 3615, 9487],
] as const satisfies readonly (Marker | undefined)[];

const CELL_TABLE: Marker = ["Uncharged cells", ObjectID.GOTR_UNCHARGED_CELLS, 3618, 9488];
const ESSENCE_PILES: Marker[] = [
    ["Elemental essence pile", ObjectID.GOTR_GUARDIAN_SPAWN_EAST, 3618, 9490],
    ["Catalytic essence pile", ObjectID.GOTR_GUARDIAN_SPAWN_WEST, 3611, 9490],
];
const GUARDIAN_STONES = [
    ItemID.GOTR_GUARDIAN_STONE_ELEMENTAL, ItemID.GOTR_GUARDIAN_STONE_CATALYTIC,
    ItemID.GOTR_GUARDIAN_STONE_POLYELEMENTAL, ItemID.GOTR_GUARDIAN_STONE_POLYCATALYTIC,
];

const GuardiansOfTheRiftConfig = ConfigGroup("guardiansoftherift", {
    showPanel: ConfigItem({ name: "Show rift panel", position: 1, default: true }),
    highlightAltars: ConfigItem({ name: "Highlight active guardians", position: 2, default: true }),
    highlightPortal: ConfigItem({ name: "Highlight essence portal", position: 3, default: true }),
    highlightGuardian: ConfigItem({ name: "Highlight Great Guardian with stones", position: 4, default: true }),
    highlightCells: ConfigItem({ name: "Highlight cell table and eligible essence piles", position: 5, default: true }),
    notifyStart: ConfigItem({ name: "Notify at the 30-second start warning", position: 6, default: false }),
    notifyAltars: ConfigItem({ name: "Notify when the first altars open", position: 7, default: false }),
    notifyPortal: ConfigItem({ name: "Notify when an essence portal opens", position: 8, default: false }),
    notifyFragments: ConfigItem({
        name: "Fragment alert threshold", description: "Notify when your inventory reaches this many guardian fragments. Set to zero to turn it off.",
        position: 9, range: { min: 0, max: 1000 }, default: 0,
    }),
});

type Hud = {
    elementalEnergy: number; catalyticEnergy: number;
    portal: number; elemental: number; catalytic: number; guardians: number; guardianCap: number;
    phaseTicks: number; portalTicks: number;
};
type RewardEnergy = { elemental: number; catalytic: number };
type SceneMark = LocOutline & { label?: string };

export class GuardiansOfTheRiftPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Guardians of the Rift Helper",
        description: "Highlights active guardians and portals, tracks energy and shows rift timers.",
        configKey: "guardiansoftheriftplugin",
        enabledByDefault: false,
    };
    static config = GuardiansOfTheRiftConfig;

    private readonly config = inject(GuardiansOfTheRiftConfig);
    private readonly client = new ClientImpl(this.osrs);
    private readonly notifier = new Notifier(this.osrs);
    private readonly panel = new AssistantPanelOverlay("GuardiansOfTheRiftPanel", OverlayPosition.TOP_LEFT,
        "Guardians of the Rift", () => this.rows());
    private readonly sceneOverlay: WidgetOverlay = {
        drawBelowWidgets: true,
        signature: () => {
            const labels = this.sceneLabels();
            return labels.length ? JSON.stringify(labels.map(({ text, point, color }) =>
                [text, Math.round(point[0]), Math.round(point[1]), color])) : "";
        },
        draw: (context) => {
            const font = sceneFont(overlayFont("dynamic"), sceneScale(context));
            return this.sceneLabels().map(({ text, point, color }) =>
                drawSceneText(context, font, text, point[0], point[1], color, { center: true }));
        },
    };
    private hud?: Hud;
    private rewards?: RewardEnergy;
    private portalClosedAt?: number;
    private hadEnoughFragments = false;

    constructor(private readonly osrs = inject<OsrsClient>(CLIENT_TOKEN)) {
        super();
    }

    widgetOverlays(): WidgetOverlay[] {
        if (!this.isStarted()) return [];
        return this.config.showPanel() ? [this.panel, this.sceneOverlay] : [this.sceneOverlay];
    }

    private inTemple(): boolean {
        if (this.client.getGameState() !== GameState.LOGGED_IN) return false;
        const tile = this.client.getLocalPlayer()?.getWorldLocation();
        return tile?.getRegionID() === TEMPLE_REGION && tile.plane === 0;
    }

    private hasHud(): boolean {
        return this.osrs.widgetManager?.getInterfaceParentContainerUid(GOTR_HUD) !== undefined;
    }

    private rows(): string[] {
        if (!this.inTemple() && !this.hasHud()) return [];
        const rows: string[] = [];
        const hud = this.hasHud() ? this.hud : undefined;
        if (hud) {
            const elemental = ELEMENTAL[hud.elemental]?.[0];
            const catalytic = CATALYTIC[hud.catalytic]?.[0];
            if (elemental || catalytic) rows.push(`Active altars  ${elemental ?? "–"} / ${catalytic ?? "–"}`);
            if (hud.phaseTicks >= 0) {
                const preparing = this.client.getVarpValue(GOTR_GAME_ID_ON_PLAYER) > 0
                    && this.client.getVarbitValue(GOTR_PLAYER_HAS_FINISHED_GAME) === 0;
                const label = elemental || catalytic ? "Altars change in" : preparing ? "Attack starts in" : "Next game in";
                rows.push(`${label} ${seconds(hud.phaseTicks)}`);
            }
            const portal = PORTALS[hud.portal];
            if (portal && hud.portalTicks >= 0) rows.push(`Essence portal  ${portal[0]} · ${seconds(hud.portalTicks)} left`);
            else if (this.portalClosedAt !== undefined && (elemental || catalytic) && hud.portal >= 0) {
                rows.push(`Last portal closed ${seconds(this.client.getTickCount() - this.portalClosedAt)} ago`);
            }
            rows.push(`This game  ${hud.elementalEnergy} elemental · ${hud.catalyticEnergy} catalytic`);
        }
        if (this.rewards) {
            const { elemental, catalytic } = this.rewards;
            rows.push(`Last reported energy  ${elemental} elemental · ${catalytic} catalytic`);
        }
        return rows;
    }

    onScriptPreFired(scriptId: number, _vm?: unknown, args?: readonly number[]): void {
        if (scriptId !== HUD_UPDATE || !args || args.length !== 11) return;
        const [elementalEnergy, catalyticEnergy, , , portal, elemental, catalytic,
            guardians, guardianCap, phaseTicks, portalTicks] = args;
        const previous = this.hud;
        this.hud = { elementalEnergy, catalyticEnergy, portal, elemental, catalytic,
            guardians, guardianCap, phaseTicks, portalTicks };
        if (portal < 0 || this.client.getVarpValue(GOTR_GAME_ID_ON_PLAYER) === 0) this.portalClosedAt = undefined;
        else if (portal === 0 && previous && previous.portal > 0) this.portalClosedAt = this.client.getTickCount();
        if (!previous || !this.hasHud()) return;
        if (previous.elemental === 0 && elemental > 0 && this.config.notifyAltars()) {
            this.notifier.notify("The first rift altars are open.");
        }
        const openedPortal = PORTALS[portal];
        if (openedPortal && previous.portal !== portal && this.config.notifyPortal()) {
            this.notifier.notify(`Essence portal open in the ${openedPortal[0].toLowerCase()}.`);
        }
    }

    onChatMessage(event: ChatMessage): void {
        const type = event.getType();
        if (!this.inTemple() || (type !== ChatMessageType.GAMEMESSAGE && type !== ChatMessageType.MESBOX)) return;
        const message = event.getMessage().replace(/<[^>]*>/g, "");
        if (message === "The rift will become active in 30 seconds." && this.config.notifyStart()) {
            this.notifier.notify("The rift will open in 30 seconds.");
        }
        const total = /Total elemental energy:\s*([\d,]+)\. Total catalytic energy:\s*([\d,]+)\./.exec(message);
        const checked = /You have ([\d,]+) catalytic energy and ([\d,]+) elemental energy\./.exec(message);
        if (total) this.rewards = { elemental: amount(total[1]), catalytic: amount(total[2]) };
        if (checked) this.rewards = { elemental: amount(checked[2]), catalytic: amount(checked[1]) };
    }

    onGameTick(): void {
        if (!this.hasHud()) this.hud = undefined;
        const fragments = this.osrs.inventory?.count(ItemID.GOTR_GUARDIAN_FRAGMENT) ?? 0;
        const threshold = Number(this.config.notifyFragments());
        const enough = this.inTemple() && this.hasHud() && threshold > 0 && fragments >= threshold;
        if (enough && !this.hadEnoughFragments) this.notifier.notify(`You have ${fragments} guardian fragments.`);
        this.hadEnoughFragments = enough;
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
        this.rewards = undefined;
        this.portalClosedAt = undefined;
        this.hadEnoughFragments = false;
    }

    locOutlines(): LocOutline[] {
        return this.sceneMarkers();
    }

    private sceneMarkers(): SceneMark[] {
        const scene = this.osrs.sceneGeometry;
        if (!this.isStarted() || !scene || !this.inTemple() || !this.hasHud() || !this.hud) return [];
        const { hud } = this;
        const outlines: SceneMark[] = [];
        const add = (marker: Marker | undefined, color: number, timer?: number) => {
            if (!marker) return;
            const [name, id, x, y] = marker;
            const loc = scene.locsAtTile(x, y, 0).find((entry) => entry.id === id);
            if (loc) outlines.push({ loc, color, width: 2, alpha: 1,
                label: timer === undefined ? undefined : timer < 0 ? name : `${name} · ${seconds(timer)}` });
        };
        if (this.config.highlightAltars()) {
            add(ELEMENTAL[hud.elemental], ELEMENTAL_COLOR, hud.phaseTicks);
            add(CATALYTIC[hud.catalytic], CATALYTIC_COLOR, hud.phaseTicks);
        }
        if (this.config.highlightPortal()) add(PORTALS[hud.portal], PORTAL_COLOR, hud.portalTicks);
        const inventory = this.osrs.inventory;
        if (inventory && this.config.highlightCells()) {
            if (inventory.count(ItemID.GOTR_CELL_UNCHARGED) === 0) add(CELL_TABLE, SUPPLY_COLOR);
            if (hud.portal >= 0 && hud.guardians < hud.guardianCap
                && inventory.count(ItemID.CHISEL) > 0 && inventory.count(ItemID.GOTR_CELL_TIER4) > 0) {
                for (const pile of ESSENCE_PILES) add(pile, SUPPLY_COLOR);
            }
        }
        return outlines;
    }

    private sceneLabels(): { text: string; point: readonly [number, number]; color: number }[] {
        const scene = this.osrs.sceneGeometry;
        if (!scene) return [];
        const labels = [];
        for (const { loc, color, label } of this.sceneMarkers()) {
            if (!label) continue;
            const x = loc.tileX + 0.5, y = loc.tileY + 0.5;
            const point = scene.worldToScreen(x, scene.tileHeight(x, y, loc.plane) - 1.25, y);
            if (point) labels.push({ text: label, point, color });
        }
        return labels;
    }

    npcOutlines(): NpcOutline[] {
        if (!this.isStarted() || !this.inTemple() || !this.hasHud() || !this.config.highlightGuardian()) return [];
        if (!GUARDIAN_STONES.some((item) => (this.osrs.inventory?.count(item) ?? 0) > 0)) return [];
        const npcs = this.osrs.npcEcs;
        const outlines: NpcOutline[] = [];
        for (const ecsId of npcs.getAllActiveIds()) {
            if (npcs.isLinked(ecsId) && npcs.getNpcTypeId(ecsId) === GOTR_GREAT_GUARDIAN && npcs.getLevel(ecsId) === 0) {
                outlines.push({ ecsId, serverId: npcs.getServerId(ecsId), color: SUPPLY_COLOR, alpha: 1, width: 2 });
            }
        }
        return outlines;
    }
}

function seconds(ticks: number): string {
    return `${Math.ceil(Math.max(0, ticks) * 0.6)}s`;
}

function amount(text: string): number {
    return Number(text.replace(/,/g, ""));
}
