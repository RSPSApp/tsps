import type { ConfigManager } from "@runelite/client/config/ConfigManager";

const MIGRATION = "menuswapper.default-off";
const LEGACY_KEY = "osrs.plugin.menu_swapper.v1";
const ENABLED_KEY = "menuentryswapper";

/**
 * Once: the plugin used to be on by default and is now off, as in RuneLite. A player who set up
 * swaps or presets while it was on by default never had the choice stored, so it is stored for
 * them here and their swaps keep working. A stored on/off choice is left alone.
 */
export function keepMenuSwapperForSavedSwaps(configManager: ConfigManager): void {
    if (configManager.isMigrated(MIGRATION)) return;
    configManager.markMigrated(MIGRATION);
    if (configManager.getConfiguration("runelite", ENABLED_KEY) !== undefined) return;
    if (hasSavedSwaps(configManager.readStorageItem(LEGACY_KEY))) {
        configManager.setConfiguration("runelite", ENABLED_KEY, "true");
    }
}

function hasSavedSwaps(raw: string | null): boolean {
    if (!raw) return false;
    try {
        const saved = JSON.parse(raw);
        if (!saved || typeof saved !== "object") return false;
        const some = (record: unknown) => !!record && typeof record === "object" && Object.keys(record).length > 0;
        const presets = saved.presets && typeof saved.presets === "object" ? Object.values(saved.presets) : [];
        return some(saved.swaps) || some(saved.shiftSwaps) || presets.some((on) => on === true);
    } catch {
        return false;
    }
}
