/**
 * All Settings rows whose cache scripts already store a value the client was not applying.
 *
 * Long-press: script 4618 copies varbit 13835 into game option 6. The row's "0 ms" is an empty
 * value; a new account stays on the 450 ms hold.
 * Framerate: script 2791 writes device option 5 (foreground) or 26 (background) from enum 5926.
 * 999 is Unlimited. Script 3646 uses the same options for the mobile row, including 20. The login
 * mobile_setfps opcode stays a no-op.
 * View distance: script 5193 writes device option 14, clamped to 25-90 tiles.
 * AFK logout: script 7881 writes device option 23 as 5, 10, 15, 20, 25 or 30 minutes. 0 is the
 * 5 minute default.
 * Camera zoom: script 626 stores the slider range in varcs 1338-1341 (128 to 896). Script 42
 * applies the slider only while varbit 4606 is not 0. 2 is resizable mode.
 */

export const GAME_OPTION_LONG_PRESS = 6;
export const DEFAULT_LONG_PRESS_MS = 450;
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

export const CAMERA_ZOOM_DISPLAY_VARBIT = 4606;
export const RESIZABLE_ZOOM_DISPLAY_MODE = 2;
export const CAMERA_ZOOM_RANGE_VARCS = [1338, 1339, 1340, 1341] as const;
export const CAMERA_ZOOM_FOV_MIN = 128;
export const CAMERA_ZOOM_FOV_MAX = 896;
const RESIZABLE_ROOTS = new Set([161, 164, 165]);

const STORAGE_KEYS = {
    foregroundFps: "osrs.foregroundFps",
    backgroundFps: "osrs.backgroundFps",
    viewDistance: "osrs.viewDistance",
    afkMinutes: "osrs.afkMinutes",
    fullscreen: "osrs.fullscreen",
} as const;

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

/** Milliseconds a still finger waits. 0 and anything unusable stay on the 450 ms default. */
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

/** 2 while a resizable gameframe is open and the zoom scripts still think the mode is fixed. */
export function cameraZoomDisplayMode(root: number, current: number): number | undefined {
    if (!RESIZABLE_ROOTS.has(root) || (current | 0) !== 0) return undefined;
    return RESIZABLE_ZOOM_DISPLAY_MODE;
}

export function cameraZoomRangeUnset(current: number): boolean {
    return (current | 0) < CAMERA_ZOOM_FOV_MIN;
}

export function loadSavedForegroundFps(): number {
    return readStored(STORAGE_KEYS.foregroundFps);
}

export function loadSavedBackgroundFps(): number {
    return readStored(STORAGE_KEYS.backgroundFps);
}

export function loadSavedViewDistance(): number {
    return readStored(STORAGE_KEYS.viewDistance);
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

export function saveViewDistance(value: number): void {
    writeStored(STORAGE_KEYS.viewDistance, value | 0);
}

export function saveAfkMinutes(value: number): void {
    writeStored(STORAGE_KEYS.afkMinutes, value | 0);
}

export function saveFullscreen(value: number): void {
    writeStored(STORAGE_KEYS.fullscreen, (value | 0) === 1 ? 1 : 0);
}
