import { ChatMessageType } from "@runelite/api/ChatMessageType";
import { GameState } from "@runelite/api/GameState";
import type { ChatMessage, GameStateChanged } from "@runelite/api/events";
import { INV } from "@runelite/api/gameval/InventoryID";
import { WOODPLANK, PLANK_OAK, PLANK_TEAK, PLANK_MAHOGANY, STEEL_BAR } from "@runelite/api/gameval/ItemID";
import { CON_CONTRACT_HOTSPOT_1_DISPLAY } from "@runelite/api/gameval/VarbitID";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { Text } from "@runelite/client/util/Text";
import { ClientImpl } from "@runelite/impl/ClientImpl";
import type { OsrsClient } from "../../OsrsClient";
import type { LocOutline, NpcOutline } from "../ClientPluginManager";
import { AssistantPanelOverlay } from "../skillassistants/AssistantPanelOverlay";
import { HOMES } from "./MahoganyHomesData";

export const MahoganyHomesConfig = ConfigGroup("mahoganyhomes", {
    showContract: ConfigItem({ name: "Show contract and materials", default: true }),
    highlightFurniture: ConfigItem({ name: "Highlight unfinished furniture", default: true }),
    highlightClient: ConfigItem({ name: "Highlight the client", default: true }),
});

const PLANKS = {
    Beginner: [WOODPLANK, "Planks"],
    Novice: [PLANK_OAK, "Oak planks"],
    Adept: [PLANK_TEAK, "Teak planks"],
    Expert: [PLANK_MAHOGANY, "Mahogany planks"],
} as const;

type Tier = keyof typeof PLANKS;
type Contract = { tier: Tier; client: string; location: string };
const TIER_PATTERN = "(Beginner|Novice|Adept|Expert)";
const ASSIGNMENT = new RegExp(`^${TIER_PATTERN} Contract: Go see (\\w+)(.+)\\.$`);
const REMINDER = new RegExp(`^You're currently on an? ${TIER_PATTERN} Contract\\. Go see (\\w+)(.+?)\\.`);
const COMPLETED = /^You have completed ([\d,]+) contracts? with a total of ([\d,]+) points?\.$/;
const HAND_IN = /^(\w+) seems happy with your work\. Talk to (?:him|her|them) for your reward\.$/;
const CONTRACTORS = new Set(["Amy", "Marlo", "Ellie", "Angelo"]);
const REPAIR = 1, REMOVE = 3, BUILD = 4;
const ACTION_COLORS: Record<number, number> = { [REPAIR]: 0xffc659, [REMOVE]: 0xff775d, [BUILD]: 0x73e59a };

export function readContract(value: string, reminder = false): Contract | undefined {
    const match = (reminder ? REMINDER : ASSIGNMENT).exec(Text.sanitizeMultilineText(value).trim());
    if (!match || !Object.hasOwn(HOMES, match[2])) return undefined;
    return { tier: match[1] as Tier, client: match[2], location: match[3].replace(/^[, ]+/, "") };
}

export function remainingWork(client: string, read: (index: number) => number) {
    const work = [];
    const hotspots = HOMES[client]?.hotspots ?? [];
    for (const [index, [id, buildPlanks, steelRepair]] of hotspots.entries()) {
        const action = read(index);
        if (action === REPAIR) work.push({ id, action, planks: steelRepair ? 0 : 1, steel: steelRepair ? 1 : 0 });
        if ((action === REMOVE || action === BUILD) && buildPlanks > 0) work.push({ id, action, planks: buildPlanks, steel: 0 });
    }
    return work;
}

export class MahoganyHomesPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Mahogany Homes",
        description: "Track your contract, see remaining materials, and highlight furniture and clients.",
        tags: ["construction", "contracts", "overlay"],
        enabledByDefault: false,
        configKey: "mahoganyhomesplugin",
    };

    static config = MahoganyHomesConfig;

    private readonly config = inject(MahoganyHomesConfig);
    private readonly osrsClient = inject<OsrsClient>(CLIENT_TOKEN);
    private readonly client = new ClientImpl(this.osrsClient);
    private contract?: Contract;
    private handIn = false;
    private completed?: string;
    private points?: string;
    private furniture: LocOutline[] = [];

    readonly widgetOverlay = new AssistantPanelOverlay("MahoganyHomesOverlay", "TOP_LEFT", "Mahogany Homes", () => this.rows());

    protected async shutDown(): Promise<void> {
        this.reset();
    }

    onGameStateChanged(event: GameStateChanged): void {
        const state = event.getGameState();
        if (state === GameState.LOGIN_SCREEN || state === GameState.LOGGING_IN || state === GameState.HOPPING) this.reset();
    }

    onChatMessage(event: ChatMessage): void {
        const message = Text.sanitizeMultilineText(event.getMessage()).trim();
        if (event.getType() === ChatMessageType.DIALOG) {
            const separator = message.indexOf("|");
            const speaker = separator >= 0 ? message.slice(0, separator) : event.getName();
            if (!CONTRACTORS.has(speaker)) return;
            const reminder = readContract(separator >= 0 ? message.slice(separator + 1) : message, true);
            if (reminder && this.contract?.client !== reminder.client) this.setContract(reminder);
            return;
        }
        if (event.getType() !== ChatMessageType.GAMEMESSAGE) return;
        const completion = COMPLETED.exec(message);
        if (completion) {
            this.completed = completion[1];
            this.points = completion[2];
            this.setContract(undefined);
            return;
        }
        const assignment = readContract(message);
        if (assignment) this.setContract(assignment);
        if (this.contract && HAND_IN.exec(message)?.[1] === this.contract.client) this.handIn = true;
    }

    onGameTick(): void {
        this.furniture = [];
        if (!this.config.highlightFurniture() || !this.contract) return;
        const position = this.client.getLocalPlayer()?.getWorldLocation();
        const home = HOMES[this.contract.client];
        if (!position || !this.inHome(position.getX(), position.getY())) return;
        const work = new Map(this.work().map((entry) => [entry.id, entry.action]));
        const geometry = this.osrsClient.sceneGeometry;
        if (!geometry || work.size === 0) return;

        const [x, y, width, height] = home.bounds;
        for (let tx = x; tx < x + width; tx++) {
            for (let ty = y; ty < y + height; ty++) {
                for (const loc of geometry.locsAtTile(tx, ty, position.getPlane())) {
                    const action = work.get(loc.id);
                    if (action !== undefined) this.furniture.push({ loc, color: ACTION_COLORS[action], alpha: 1, width: 2 });
                }
            }
        }
    }

    locOutlines(): LocOutline[] {
        return this.osrsClient.isLoggedIn() && this.config.highlightFurniture() ? this.furniture : [];
    }

    npcOutlines(): NpcOutline[] {
        if (!this.osrsClient.isLoggedIn() || !this.config.highlightClient() || !this.contract) return [];
        const target = HOMES[this.contract.client].npc;
        return this.client.getNpcs().flatMap((npc) => {
            if (npc.getId() !== target || npc.getWorldLocation().getPlane() !== this.client.getPlane()) return [];
            const serverId = npc.getIndex();
            const ecsId = this.osrsClient.npcEcs?.getEcsIdForServer(serverId);
            return ecsId === undefined ? [] : [{ ecsId, serverId, color: this.handIn ? 0x73e59a : 0xffc659, alpha: 1, width: 2 }];
        });
    }

    private rows(): string[] {
        if (!this.isStarted() || !this.osrsClient.isLoggedIn() || !this.config.showContract()) return [];
        const rows: string[] = [];
        if (this.contract) {
            rows.push(`${this.contract.tier} contract · ${this.contract.client}`, this.contract.location);
            const position = this.client.getLocalPlayer()?.getWorldLocation();
            if (this.handIn) rows.push(`Talk to ${this.contract.client} for your reward`);
            else if (position && this.inHome(position.getX(), position.getY())) {
                const work = this.work();
                if (work.length) {
                    rows.push(`${work.length} furniture pieces remaining`);
                    const inventory = this.client.getItemContainer(INV);
                    const [plankId, planksName] = PLANKS[this.contract.tier];
                    const planks = work.reduce((sum, entry) => sum + entry.planks, 0);
                    const steel = work.reduce((sum, entry) => sum + entry.steel, 0);
                    if (planks) rows.push(`${planksName} needed ${planks} · Backpack ${inventory?.count(plankId) ?? 0}`);
                    if (steel) rows.push(`Steel bars needed ${steel} · Backpack ${inventory?.count(STEEL_BAR) ?? 0}`);
                } else {
                    const displays = HOMES[this.contract.client].hotspots.map((_, index) =>
                        this.client.getVarbitValue(CON_CONTRACT_HOTSPOT_1_DISPLAY + index));
                    if (displays.some((state) => state === 2 || state >= 5)) rows.push(`Talk to ${this.contract.client} for your reward`);
                }
            } else {
                rows.push("Material counts appear at the house");
            }
        }
        if (this.completed !== undefined) rows.push(`Completed ${this.completed} · Points at hand-in ${this.points}`);
        return rows;
    }

    private work() {
        return remainingWork(this.contract!.client, (index) => this.client.getVarbitValue(CON_CONTRACT_HOTSPOT_1_DISPLAY + index));
    }

    private inHome(x: number, y: number): boolean {
        const [left, bottom, width, height] = HOMES[this.contract!.client].bounds;
        return x >= left && x < left + width && y >= bottom && y < bottom + height;
    }

    private setContract(contract?: Contract): void {
        this.contract = contract;
        this.handIn = false;
        this.furniture = [];
    }

    private reset(): void {
        this.setContract(undefined);
        this.completed = undefined;
        this.points = undefined;
    }
}
