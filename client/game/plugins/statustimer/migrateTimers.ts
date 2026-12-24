import type { ConfigManager } from "@runelite/client/config/ConfigManager";

const LEGACY_EFFECT_KEYS = [
    "poisontimerplugin",
    "freezetimerplugin",
    "antifiretimerplugin",
    "teleblocktimerplugin",
    "staminatimerplugin",
    "vengeancetimerplugin",
];

/** Preserve an entirely disabled timer setup without overriding the new plugin's saved switch. */
export function migrateTimersConfig(config: ConfigManager): void {
    if (config.getConfiguration("runelite", "timersplugin") !== undefined) return;
    if (
        LEGACY_EFFECT_KEYS.every((key) => config.getConfiguration("runelite", key) === "false") &&
        config.getConfiguration("runelite", "attacktimerplugin") !== "true"
    ) {
        config.setConfiguration("runelite", "timersplugin", "false");
    }
}
