import type { ConfigManager } from "@runelite/client/config/ConfigManager";

import { PerformanceConfig } from "./PerformanceConfig";

/**
 * The frame-rate readout at the top right of the game. As in the native client it is off until
 * asked for: the `::displayfps` command flips it, and it is kept with the settings ("Display FPS"
 * under Performance). RuneLite's FPS plugin, which draws the same number, is off by default too.
 */
export function isDisplayFpsOn(configManager: ConfigManager): boolean {
    return configManager.getConfig(PerformanceConfig).displayFps() === true;
}

export function toggleDisplayFps(configManager: ConfigManager): boolean {
    const on = !isDisplayFpsOn(configManager);
    configManager.setConfiguration(PerformanceConfig.group, "displayFps", on);
    return on;
}
