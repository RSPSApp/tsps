import type { BuiltInSwapSettings } from "./builtInSwaps";

/**
 * A saved swap: the option, the target's name as it was when saved, and RuneLite's op index (the
 * op 0-4, or -1 for Walk here / an item's Use). Swaps saved before op indexes match by name.
 */
export interface MenuSwap {
    option: string;
    name: string;
    op?: number;
}

export interface MenuSwapperPluginConfig {
    enabled: boolean;
    /** Left-click swaps by target key ("npc:3010", "loc:10355", "item:4151"). */
    swaps: Record<string, MenuSwap>;
    /** Shift-click swaps, by target key. */
    shiftSwaps: Record<string, MenuSwap>;
}

export interface MenuSwapperPluginState {
    config: MenuSwapperPluginConfig;
    version: number;
}

export interface MenuSwapperPluginPersistence {
    load(): Partial<MenuSwapperPluginConfig> | undefined;
    save(config: MenuSwapperPluginConfig): void;
}

export type MenuSwapKind = "left" | "shift";

/** The Menu Entry Swapper settings a menu is swapped with. */
export interface MenuSwapRules extends BuiltInSwapSettings {
    leftClickCustomization: boolean;
    shiftClickCustomization: boolean;
    npcCustomization: boolean;
    objectCustomization: boolean;
    npcShiftClickWalkHere: boolean;
    objectShiftClickWalkHere: boolean;
    groundItemShiftClickWalkHere: boolean;
}
