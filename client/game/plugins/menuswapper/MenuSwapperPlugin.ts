import { mapVariation } from "@runelite/client/game/ItemVariationMapping";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import type { ConfigChanged } from "@runelite/api/events";
import { ClientImpl } from "../../../runelite/impl/ClientImpl";
import { ClientState } from "../../ClientState";
import type { OsrsClient } from "../../OsrsClient";
import { hintArrow } from "../../HintArrow";
import type { SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
import type { MenuTransformContext } from "../../../ui/menu/menuTransforms";
import { createBrowserMenuSwapperPluginPersistence } from "./BrowserMenuSwapperPersistence";
import { MenuEntrySwapperConfig } from "./MenuEntrySwapperConfig";
import { applyMenuSwaps, WALK_HERE } from "./menuSwaps";
import type {
    MenuSwapKind,
    MenuSwapperPluginConfig,
    MenuSwapperPluginPersistence,
    MenuSwapperPluginState,
    MenuSwapRules,
} from "./types";

const DEFAULT_CONFIG: MenuSwapperPluginConfig = Object.freeze({
    enabled: true,
    swaps: {},
    shiftSwaps: {},
});

function withDefaults(
    saved: Partial<MenuSwapperPluginConfig> | undefined,
): MenuSwapperPluginConfig {
    return {
        enabled: saved?.enabled ?? DEFAULT_CONFIG.enabled,
        swaps: byBaseItem(saved?.swaps),
        shiftSwaps: byBaseItem(saved?.shiftSwaps),
    };
}

/**
 * Item swaps are kept under the item's base variation, as RuneLite; older saves used the exact id.
 * Ground-item swaps (`obj:` keys) from the old Menu Swapper are dropped: RuneLite has none.
 */
function byBaseItem(swaps: MenuSwapperPluginConfig["swaps"] | undefined): MenuSwapperPluginConfig["swaps"] {
    const kept = Object.entries(swaps ?? {}).filter(([key]) => !key.startsWith("obj:"));
    const entries = kept.map(([key, swap]) => {
        const item = /^item:(\d+)$/.exec(key);
        return [item ? `item:${mapVariation(Number(item[1]))}` : key, swap, key] as const;
    });
    const out: MenuSwapperPluginConfig["swaps"] = {};
    // A swap saved under the base id wins over one converted to it.
    for (const [base, swap, key] of entries) if (base === key) out[base] = swap;
    for (const [base, swap] of entries) out[base] ??= swap;
    return out;
}

/**
 * RuneLite's Menu Entry Swapper: its built-in swaps, set in its settings, and Shift + right-click
 * on a target for "Swap left-click" / "Swap shift-click". Swaps are saved per NPC, object or item id.
 */
export class MenuSwapperPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Menu Entry Swapper",
        description: "Choose the left-click and shift-click options of things.",
        tags: ["menu"],
        configKey: "menuentryswapper",
        // Off until the player turns it on, as in RuneLite.
        enabledByDefault: false,
    };
    static config = MenuEntrySwapperConfig;

    private readonly settings = inject(MenuEntrySwapperConfig);
    /** The settings as one object, read again after any of them changes. */
    private rules?: MenuSwapRules;
    private readonly persistence?: MenuSwapperPluginPersistence;
    private config: MenuSwapperPluginConfig;
    private state: MenuSwapperPluginState;
    private version = 0;
    private readonly client?: OsrsClient;
    /** RuneLite's client facade, for object and NPC definitions. */
    private readonly definitions?: ClientImpl;

    constructor(persistence?: MenuSwapperPluginPersistence) {
        super();
        try {
            this.client = inject<OsrsClient>(CLIENT_TOKEN);
            this.definitions = new ClientImpl(this.client);
        } catch {
            // Built outside the plugin manager (tests): no chat or definitions.
        }
        this.persistence = persistence ?? createBrowserMenuSwapperPluginPersistence("osrs.plugin.menu_swapper.v1");
        this.config = withDefaults(this.persistence?.load());
        this.state = { config: this.config, version: this.version };
    }

    protected async startUp(): Promise<void> {
        // Settings changed while it was off were not heard.
        this.rules = undefined;
    }

    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() === MenuEntrySwapperConfig.group) this.rules = undefined;
    }

    private swapRules(): MenuSwapRules {
        if (this.rules) return this.rules;
        const rules: Record<string, unknown> = {};
        for (const [key, read] of Object.entries(this.settings)) rules[key] = (read as () => unknown)();
        return (this.rules = rules as unknown as MenuSwapRules);
    }

    getState(): MenuSwapperPluginState {
        return this.state;
    }

    setConfig(next: Partial<MenuSwapperPluginConfig>): void {
        if (next.enabled !== undefined) {
            void this.setPluginEnabled(next.enabled);
        }
        this.config = withDefaults({ ...this.config, ...next, enabled: this.isEnabled() });
        this.version++;
        this.state = { config: this.config, version: this.version };
        this.persistence?.save(this.config);
    }

    /** Saves a swap for a target key (with RuneLite's op index), or clears it when `option` is null. */
    setSwap(kind: MenuSwapKind, key: string, option: string | null, name: string, op?: number, legacyKey?: string): void {
        const field = kind === "left" ? "swaps" : "shiftSwaps";
        const swaps = { ...this.config[field] };
        // A multiloc's old base-id swap goes too, so a reset doesn't bring it back.
        if (legacyKey) delete swaps[legacyKey];
        if (option === null) delete swaps[key];
        else swaps[key] = op === undefined ? { option, name } : { option, name, op };
        this.setConfig({ [field]: swaps });
        this.client?.addGameMessage?.(swapMessage(kind, key, option, name));
    }

    /** As RuneLite, a multiloc's swaps are saved under its current form. */
    private locSwapId(id: number): number {
        try {
            const loc = this.definitions?.getObjectDefinition(id);
            return (loc?.getImpostorIds() ? loc.getImpostor()?.getId() : undefined) ?? id;
        } catch {
            return id;
        }
    }

    transformMenuEntries(
        entries: SimpleMenuEntry[],
        context: MenuTransformContext,
    ): SimpleMenuEntry[] {
        // Swaps are keyed per world target and inventory item; other interfaces' item menus
        // (worn equipment, bank side...) keep their own order.
        if (context.surface === "widget") return entries;
        // One definition lookup per object per menu.
        const locIds = new Map<number, number>();
        return applyMenuSwaps(
            entries,
            {
                ...context,
                isShiftHeld: ClientState.isShiftPressed(),
                hintArrowNpc: hintArrow.type === 1 ? hintArrow.npcId : undefined,
                locSwapId: (id) => {
                    let swapId = locIds.get(id);
                    if (swapId === undefined) locIds.set(id, (swapId = this.locSwapId(id)));
                    return swapId;
                },
                npcActions: (id) => this.definitions?.getNpcDefinition(id)?.getActions(),
            },
            { ...this.config, enabled: this.isEnabled() },
            (kind, key, option, name, op, legacyKey) => this.setSwap(kind, key, option, name, op, legacyKey),
            this.swapRules(),
        );
    }
}

/** RuneLite's chat confirmation of a swap; a held item's says "held", as RuneLite's. */
export function swapMessage(kind: MenuSwapKind, key: string, option: string | null, name: string): string {
    if (key.startsWith("item:")) {
        return option === null
            ? `The default held ${kind}-click option for '${name}' has been reset.`
            : `The default held ${kind} click option for '${name}' has been set to '${option}'.`;
    }
    const start = `The default ${kind} click option for '${name}' has been`;
    if (option === null) return `${start} reset.`;
    return option === WALK_HERE ? `${start} set to Walk here.` : `${start} set to '${option}'.`;
}
