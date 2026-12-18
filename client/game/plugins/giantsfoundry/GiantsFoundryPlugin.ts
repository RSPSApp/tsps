import { GameState } from "@runelite/api/GameState";
import type { GameStateChanged } from "@runelite/api/events";
import { GIANTS_FOUNDRY_HUD, GIANTS_FOUNDRY_MOULD } from "@runelite/api/gameval/InterfaceID";
import { WORN } from "@runelite/api/gameval/InventoryID";
import { GIANTS_FOUNDRY_PREFORM } from "@runelite/api/gameval/ItemID";
import * as Loc from "@runelite/api/gameval/ObjectID";
import { GIANTS_FOUNDRY_KOVAC, GIANTS_FOUNDRY_KOVAC_MULTI } from "@runelite/api/gameval/NpcID";
import * as Var from "@runelite/api/gameval/VarbitID";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { ClientImpl } from "@runelite/impl/ClientImpl";
import type { OsrsClient } from "../../OsrsClient";
import { SkillId } from "../../../rs/skill/skills";
import type { LocOutline, NpcOutline } from "../ClientPluginManager";
import { AssistantPanelOverlay } from "../skillassistants/AssistantPanelOverlay";

export const GiantsFoundryConfig = ConfigGroup("easygiantsfoundry", {
    showProgress: ConfigItem({ name: "Show progress and heat guidance", default: true }),
    showCrucible: ConfigItem({ name: "Show crucible contents and alloy score", default: true }),
    showBestMoulds: ConfigItem({ name: "Recommend eligible moulds", default: true }),
    highlightTargets: ConfigItem({ name: "Highlight the next object or NPC", default: true }),
});

const READY_COLOR = 0x72e498;
const ADJUST_COLOR = 0xffc659;
const BONUS_COLOR = 0x62e7fd;
const SWEET_SPOT_SCRIPT = 6122;
const BAR_CAPACITY = 28;
const METALS = ["Bronze", "Iron", "Steel", "Mithril", "Adamant", "Rune"];

type Target = readonly [id: number, x: number, y: number];
const TOOLS = [
    { name: "Trip hammer", loc: [Loc.GIANTS_FOUNDRY_TRIP_HAMMER, 3363, 11496], heatCentre: 832, progress: 20, heatChange: -25 },
    { name: "Grindstone", loc: [Loc.GIANTS_FOUNDRY_GRINDSTONE, 3361, 11491], heatCentre: 499, progress: 10, heatChange: 15 },
    { name: "Polishing wheel", loc: [Loc.GIANTS_FOUNDRY_POLISHING_WHEEL, 3362, 11484], heatCentre: 166, progress: 10, heatChange: -17 },
] as const;
const LAVA: Target = [Loc.GIANTS_FOUNDRY_LAVA_POOL, 3372, 11497];
const WATERFALL: Target = [Loc.GIANTS_FOUNDRY_WATERFALL, 3357, 11488];
const CRUCIBLE: Target = [Loc.GIANTS_FOUNDRY_CRUCIBLE_MULTI, 3373, 11488];
const MOULD_JIG: Target = [Loc.GIANTS_FOUNDRY_MOULD_JIG, 3370, 11488];
const STORAGE: Target = [Loc.GIANTS_FOUNDRY_PREFORM_STORAGE, 3369, 11501];

// Cache mould enums, associated bought struct range, and first unlock bit.
const MOULDS = [
    { label: "Forte", enumId: 4373, firstLocked: 4297, unlock: Var.GIANTS_FOUNDRY_UNLOCKED_MOULD_RICASSO_7 },
    { label: "Blade", enumId: 4374, firstLocked: 4308, unlock: Var.GIANTS_FOUNDRY_UNLOCKED_MOULD_BLADE_7 },
    { label: "Tip", enumId: 4375, firstLocked: 4319, unlock: Var.GIANTS_FOUNDRY_UNLOCKED_MOULD_TIP_7 },
] as const;
const MOULD_NAME = 1621;
const MOULD_LEVEL = 1622;
const WORD_PARAM = [0, 1625, 1626, 1627, 1625, 1626, 1627];

export function mouldScore(params: ReadonlyMap<number, number | string>, words: readonly number[]): number {
    return words.reduce((total, word) => {
        const value = Number(params.get(WORD_PARAM[word])) || 0;
        return total + Math.max(0, word <= 3 ? -value : value);
    }, 0);
}

export function alloyScore(counts: readonly number[]): number {
    const [first = 0, second = 0] = counts.map((count, index) => ({ count, tier: index + 1 }))
        .sort((a, b) => b.count - a.count || b.tier - a.tier)
        .slice(0, 2).map(({ count, tier }) => 10 * tier * count / BAR_CAPACITY);
    return Math.floor((Math.floor(first * 10) + Math.floor(second * 10) + Math.floor(first * second)) / 10);
}

export function foundryStage(difficulty: number, completion: number, heat: number, seed: (stage: number) => number) {
    // The same boundaries as the foundry HUD cache scripts 6119–6121.
    const stages = 3 + [20, 60, 90, 120].filter((threshold) => difficulty >= threshold).length;
    const stage = Math.min(stages - 1, Math.floor(completion * stages / 1000));
    const tool = TOOLS[stage === 0 ? 0 : seed(stage)];
    if (!tool) return undefined;

    const range = 333 - Math.trunc(difficulty * 167 / 130);
    const min = tool.heatCentre - Math.trunc(range / 2);
    const max = min + range;
    const state = heat < min ? "cold" : heat > max ? "hot" : "ready";
    const nextStage = Math.ceil((stage + 1) * 1000 / stages);
    const stageActions = Math.ceil((nextStage - completion) / tool.progress);
    const heatActions = Math.floor((tool.heatChange < 0 ? heat - min : max - heat) / Math.abs(tool.heatChange)) + 1;
    return { stage, stages, tool, min, max, state, stageActions, heatActions };
}

export class GiantsFoundryPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Easy Giants' Foundry",
        description: "See mould recommendations, crucible contents and which tool or heat adjustment you need.",
        tags: ["smithing", "foundry", "minigame", "overlay"],
        enabledByDefault: false,
        configKey: "giantsfoundryplugin",
    };

    static config = GiantsFoundryConfig;

    private readonly osrsClient = inject<OsrsClient>(CLIENT_TOKEN);
    private readonly client = new ClientImpl(this.osrsClient);
    private readonly config = inject(GiantsFoundryConfig);
    private bonus = false;

    readonly widgetOverlay = new AssistantPanelOverlay("GiantsFoundryOverlay", "TOP_LEFT", "Giants' Foundry", () => this.rows());

    protected async shutDown(): Promise<void> {
        this.bonus = false;
    }

    onGameStateChanged(event: GameStateChanged): void {
        if (event.getGameState() !== GameState.LOGGED_IN) this.bonus = false;
    }

    onScriptPreFired(id: number, _vm?: unknown, args?: readonly number[]): void {
        if (id === SWEET_SPOT_SCRIPT && args?.length === 1) this.bonus = args[0] === 1;
    }

    private inFoundry(): boolean {
        if (!this.isStarted() || !this.osrsClient.isLoggedIn()) return false;
        const position = this.client.getLocalPlayer()?.getWorldLocation();
        return position?.getPlane() === 0 && position.getRegionID() === ((52 << 8) | 179);
    }

    private commission(): number[] {
        return [this.client.getVarbitValue(Var.GIANTS_FOUNDRY_COMMISSION_WORD_1),
            this.client.getVarbitValue(Var.GIANTS_FOUNDRY_COMMISSION_WORD_2)];
    }

    private metals(): number[] {
        return METALS.map((_, index) => this.client.getVarbitValue(Var.GIANTS_FOUNDRY_BRONZE_COUNT + index));
    }

    private wornPreform(): boolean {
        return this.client.getItemContainer(WORN)?.contains(GIANTS_FOUNDRY_PREFORM) === true;
    }

    private progress() {
        return {
            completion: this.client.getVarbitValue(Var.GIANTS_FOUNDRY_PREFORM_COMPLETION),
            difficulty: this.client.getVarbitValue(Var.GIANTS_FOUNDRY_PREFORM_DIFICULTY),
            quality: this.client.getVarbitValue(Var.GIANTS_FOUNDRY_PREFORM_QUALITY),
            heat: this.client.getVarbitValue(Var.GIANTS_FOUNDRY_PREFORM_TEMPERATURE),
        };
    }

    private stage(progress: ReturnType<GiantsFoundryPlugin["progress"]>) {
        return foundryStage(progress.difficulty, progress.completion, progress.heat,
            (stage) => this.client.getVarbitValue(Var.GIANTS_FOUNDRY_SEED_1 + stage - 1));
    }

    private nextTarget(): { target?: Target; kovac?: true; color: number; text: string } | undefined {
        const questStage = this.client.getVarbitValue(Var.SLEEPING_GIANTS);
        if (questStage < 25) return { kovac: true, color: READY_COLOR, text: "Speak to Kovac about Sleeping Giants" };
        if (this.wornPreform()) {
            const progress = this.progress();
            if (progress.completion >= 1000 || (progress.quality <= 0 && questStage === 30)) {
                return { kovac: true, color: READY_COLOR, text: "Hand the preform in to Kovac" };
            }
            const stage = this.stage(progress);
            if (!stage) return undefined;
            if (stage.state === "cold") return { target: LAVA, color: ADJUST_COLOR, text: "Heat the preform at the lava pool" };
            if (stage.state === "hot") return { target: WATERFALL, color: ADJUST_COLOR, text: "Cool the preform at the waterfall" };
            const bonus = this.bonus && this.osrsClient.widgetManager?.getContainerUidForGroup(GIANTS_FOUNDRY_HUD) !== undefined;
            return {
                target: stage.tool.loc, color: bonus ? BONUS_COLOR : READY_COLOR,
                text: bonus ? `Sweet spot! Click ${stage.tool.name} again` : `Use the ${stage.tool.name.toLowerCase()}`,
            };
        }
        if (this.client.getVarbitValue(Var.GIANTS_FOUNDRY_PREFORM_STORED)) {
            return { target: STORAGE, color: READY_COLOR, text: "Retrieve your stored preform" };
        }
        if (!this.commission()[0]) return { kovac: true, color: READY_COLOR, text: "Ask Kovac for a commission" };
        const jig = this.client.getVarbitValue(Var.GIANTS_FOUNDRY_MOULD_STATE);
        if (jig === 0) return { target: MOULD_JIG, color: READY_COLOR, text: "Set up the mould jig" };
        if (jig >= 2) return { target: MOULD_JIG, color: READY_COLOR, text: jig === 2 ? "Cool the mould" : "Collect the preform" };
        const full = this.client.getVarbitValue(Var.GIANTS_FOUNDRY_CRUCIBLE_STATE) === 2;
        return { target: CRUCIBLE, color: READY_COLOR, text: full ? "Pour the crucible into the mould" : "Add metal to the crucible" };
    }

    locOutlines(): LocOutline[] {
        if (!this.inFoundry() || !this.config.highlightTargets()) return [];
        const next = this.nextTarget();
        if (!next?.target) return [];
        const [id, x, y] = next.target;
        const locs = this.osrsClient.sceneGeometry?.locsAtTile(x, y, 0) ?? [];
        return locs.filter((loc) => loc.id === id).map((loc) => ({ loc, color: next.color, alpha: 1, width: 2 }));
    }

    npcOutlines(): NpcOutline[] {
        if (!this.inFoundry() || !this.config.highlightTargets() || !this.nextTarget()?.kovac) return [];
        return this.client.getNpcs().flatMap((npc) => {
            if (npc.getId() !== GIANTS_FOUNDRY_KOVAC && npc.getId() !== GIANTS_FOUNDRY_KOVAC_MULTI) return [];
            const serverId = npc.getIndex();
            const ecsId = this.osrsClient.npcEcs?.getEcsIdForServer(serverId);
            return ecsId === undefined ? [] : [{ ecsId, serverId, color: READY_COLOR, alpha: 1, width: 2 }];
        });
    }

    private bestMoulds(words: readonly number[]): string[] {
        const loader = this.osrsClient.loaderFactory?.getStructTypeLoader();
        if (!loader) return [];
        const level = this.client.getBoostedSkillLevel(SkillId.Smithing);
        return MOULDS.flatMap((tab) => {
            const choices = this.client.getEnum(tab.enumId)?.getIntVals() ?? [];
            const best = choices.reduce<{ name: string; score: number } | undefined>((selected, id) => {
                const params = loader.load(id)?.params;
                const name = params?.get(MOULD_NAME);
                if (!params || typeof name !== "string" || Number(params.get(MOULD_LEVEL) ?? 1) > level) return selected;
                const lock = id - tab.firstLocked;
                if (lock >= 0 && lock < 5 && !this.client.getVarbitValue(tab.unlock + lock)) return selected;
                const score = mouldScore(params, words);
                return selected && selected.score >= score ? selected : { name, score };
            }, undefined);
            return best ? [`${tab.label} · ${best.name} (+${best.score})`] : [];
        });
    }

    private rows(): string[] {
        if (!this.inFoundry()) return [];
        const rows: string[] = [];
        if (this.config.showProgress()) {
            const next = this.nextTarget();
            if (next) rows.push(next.text);
            if (this.wornPreform()) {
                const progress = this.progress();
                const stage = this.stage(progress);
                rows.push(`Progress ${progress.completion / 10}% · Heat ${progress.heat / 10}% · Quality ${progress.quality}`);
                if (stage && progress.completion < 1000 && progress.quality > 0) {
                    rows.push(`Stage ${stage.stage + 1}/${stage.stages} · Target heat ${stage.min / 10}–${stage.max / 10}%`);
                    if (stage.state === "ready") rows.push(`Actions to next stage ~${stage.stageActions} · In range ~${stage.heatActions}`);
                }
            }
        }
        if (this.config.showCrucible() && !this.wornPreform()) {
            const counts = this.metals();
            rows.push(`Crucible ${counts.reduce((sum, count) => sum + count, 0)}/${BAR_CAPACITY} bars · Alloy score ${alloyScore(counts)}`);
            const contents = METALS.flatMap((metal, i) => counts[i] ? [`${counts[i]} ${metal}`] : []);
            for (let i = 0; i < contents.length; i += 3) rows.push(contents.slice(i, i + 3).join(" · "));
        }
        const words = this.commission();
        if (this.config.showBestMoulds() && words.every(Boolean)
            && this.osrsClient.widgetManager?.getContainerUidForGroup(GIANTS_FOUNDRY_MOULD) !== undefined) {
            const wordNames = this.client.getEnum(4372);
            if (wordNames) rows.push(words.map((word) => wordNames.getStringValue(word)).join(" + "));
            rows.push(...this.bestMoulds(words));
        }
        return rows;
    }
}
