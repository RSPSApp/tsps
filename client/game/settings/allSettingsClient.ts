import { setHapticGameOption } from "../input/Haptics";
import type { ConfigManager } from "../../runelite/client/config/ConfigManager";
import { PerformanceConfig } from "../performance/PerformanceConfig";
import { refreshPerformancePolicy } from "../performance/PerformancePolicy";

/**
 * All Settings rows whose cache scripts already store a value the client was not applying.
 *
 * Long-press: script 4618 copies varbit 13835 into game option 6. The row's "0 ms" is an empty
 * value; a new account stays on the 600 ms hold (MinimenuLongPressTime in the mobile client; ours was 450).
 * Framerate: script 2791 writes device option 5 (foreground) or 26 (background) from enum 5926.
 * 999 is Unlimited. Script 3646 uses the same options for the mobile row, including 20. The login
 * mobile_setfps opcode stays a no-op. The login script (876) runs 6554, which fills in 120 / 30
 * (60 / 60 on mobile) while option 5 reads 0, so an unset option reads as this client's own
 * defaults instead: Unlimited in the foreground, 30 in the background.
 * View distance: script 5193 writes device option 14, clamped to 25-90 tiles. It also runs at
 * login, around cutscenes (90 while varbit 18141 is 1) and when a settings page draws its slider
 * (3939), always from the slider's own varc 1292. Only a click on the slider is a choice; it is
 * kept as the Performance draw distance.
 * AFK logout: script 7881 writes device option 23 as 5, 10, 15, 20, 25 or 30 minutes. 0 is the
 * 5 minute default.
 * Camera zoom needs nothing here: the cache sets the range itself, and varbit 4606 (fov_clamp) is
 * the cutscenes' zoom lock. Scripts 39 (wheel) and 42 (slider) do nothing unless it is 0.
 */

export const GAME_OPTION_LONG_PRESS = 6;
export const DEFAULT_LONG_PRESS_MS = 600;
export const MAX_LONG_PRESS_MS = 1023;

export const DEVICE_OPTION_FOREGROUND_FPS = 5;
export const DEVICE_OPTION_VIEW_DISTANCE = 14;
/** Script 6716 reads Full screen (setting 241) from device option 17. Script 6073 flips it. */
export const DEVICE_OPTION_FULLSCREEN = 17;
export const DEVICE_OPTION_AFK_MINUTES = 23;
export const DEVICE_OPTION_BACKGROUND_FPS = 26;

export const VIEW_DISTANCE_MIN = 25;
export const VIEW_DISTANCE_MAX = 90;

export const AFK_LOGOUT_MINUTES = [5, 10, 15, 20, 25, 30] as const;
export const DEFAULT_AFK_LOGOUT_MINUTES = 5;

/** Enum 5926, plus 20 from the mobile Limit framerate row. 999 is Unlimited. */
const FOREGROUND_FPS_VALUES = new Set([15, 20, 30, 60, 120, 144, 165, 180, 240, 999]);

export const DEFAULT_FOREGROUND_FPS = 999;
export const DEFAULT_BACKGROUND_FPS = 30;

/** The slider's click handlers: the settings side panel's (439) and All Settings' (3861). */
const VIEW_DISTANCE_CLICK_SCRIPTS = new Set([439, 3861]);

const STORAGE_KEYS = {
    foregroundFps: "osrs.maxForegroundFps",
    backgroundFps: "osrs.maxBackgroundFps",
    afkMinutes: "osrs.afkMinutes",
    fullscreen: "osrs.fullscreen",
} as const;

/**
 * An earlier version saved the login scripts' defaults under these keys as if the player had chosen
 * them, and wrote the view distance's 25 over the Performance and GPU draw distances.
 */
const LOGIN_DEFAULT_KEYS = ["osrs.foregroundFps", "osrs.backgroundFps", "osrs.viewDistance"];
const DRAW_DISTANCE_CONFIG_KEYS = ["rl.config.performance.drawDistance", "rl.config.gpu.drawDistance"];

/** Once per browser: forgets those values. Runs before the plugin config is read. */
export function forgetSavedLoginDefaults(): void {
    try {
        if (typeof localStorage === "undefined") return;
        if (localStorage.getItem("osrs.viewDistance") === String(VIEW_DISTANCE_MIN)) {
            for (const key of DRAW_DISTANCE_CONFIG_KEYS) {
                if (localStorage.getItem(key) === String(VIEW_DISTANCE_MIN)) localStorage.removeItem(key);
            }
        }
        for (const key of LOGIN_DEFAULT_KEYS) localStorage.removeItem(key);
    } catch {
        // Blocked storage: nothing was saved.
    }
}

function readStored(key: string): number {
    try {
        const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(key);
        const value = raw == null ? 0 : Number(raw);
        return Number.isFinite(value) ? value : 0;
    } catch {
        return 0;
    }
}

function writeStored(key: string, value: number): void {
    try {
        if (typeof localStorage !== "undefined") localStorage.setItem(key, String(value));
    } catch {
        // Private mode: the choice lasts for this session.
    }
}

/**
 * gameoption_set for the options the touch input owns: 2-5 are the haptic switches, 6 the
 * minimenu long-press time (script 4618 writes all five).
 */
export function applyTouchGameOption(
    input: { setMinimenuLongPressMs(ms: number): void },
    optionId: number,
    value: number,
): void {
    if (optionId === GAME_OPTION_LONG_PRESS) input.setMinimenuLongPressMs(value);
    setHapticGameOption(optionId, value);
}

/** Milliseconds a still finger waits. 0 and anything unusable stay on the 600 ms default. */
export function minimenuLongPressMs(value: number): number {
    const ms = value | 0;
    if (ms <= 0) return DEFAULT_LONG_PRESS_MS;
    return Math.min(ms, MAX_LONG_PRESS_MS);
}

/**
 * The renderer cap for a stored framerate. null means the option was never set.
 * 0 means Unlimited (no cap on top of the performance preset).
 */
export function foregroundFpsCap(value: number): number | null {
    const fps = value | 0;
    if (!FOREGROUND_FPS_VALUES.has(fps)) return null;
    return fps === 999 ? 0 : fps;
}

/** Tiles for device option 14. null means the slider has not been moved. */
export function viewDistanceTiles(value: number): number | null {
    const tiles = value | 0;
    if (tiles <= 0) return null;
    return Math.max(VIEW_DISTANCE_MIN, Math.min(VIEW_DISTANCE_MAX, tiles));
}

/** What the browser window should do for device option 17. */
export function fullscreenChange(value: number, active: boolean): "enter" | "exit" | "stay" {
    const on = (value | 0) === 1;
    if (on && !active) return "enter";
    if (!on && active) return "exit";
    return "stay";
}

/** Idle minutes. Anything outside the row's six choices is the 5 minute default. */
export function afkLogoutMinutes(value: number): number {
    const minutes = value | 0;
    return (AFK_LOGOUT_MINUTES as readonly number[]).includes(minutes) ? minutes : DEFAULT_AFK_LOGOUT_MINUTES;
}

/** Whether a click on the view distance slider is among the running scripts (outermost first). */
export function viewDistanceChosen(runningScripts: readonly number[]): boolean {
    return runningScripts.some((id) => VIEW_DISTANCE_CLICK_SCRIPTS.has(id));
}

/** Keeps a slider choice as the Performance draw distance, which wins over the GPU and HD ones. */
export function chooseViewDistance(configManager: ConfigManager, value: number): void {
    const tiles = viewDistanceTiles(value);
    if (tiles === null) return;
    configManager.setConfigValue(PerformanceConfig, "drawDistance", tiles);
    refreshPerformancePolicy();
}

export function loadSavedForegroundFps(): number {
    return readStored(STORAGE_KEYS.foregroundFps);
}

export function loadSavedBackgroundFps(): number {
    return readStored(STORAGE_KEYS.backgroundFps);
}

export function loadSavedAfkMinutes(): number {
    return readStored(STORAGE_KEYS.afkMinutes);
}

export function loadSavedFullscreen(): number {
    return readStored(STORAGE_KEYS.fullscreen) === 1 ? 1 : 0;
}

export function saveForegroundFps(value: number): void {
    writeStored(STORAGE_KEYS.foregroundFps, value | 0);
}

export function saveBackgroundFps(value: number): void {
    writeStored(STORAGE_KEYS.backgroundFps, value | 0);
}

export function saveAfkMinutes(value: number): void {
    writeStored(STORAGE_KEYS.afkMinutes, value | 0);
}

export function saveFullscreen(value: number): void {
    writeStored(STORAGE_KEYS.fullscreen, (value | 0) === 1 ? 1 : 0);
}
