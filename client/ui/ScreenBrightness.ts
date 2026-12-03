import { setPaletteBrightness } from "../rs/util/ColorUtil";

/**
 * The Settings "Screen brightness" slider: OSRS keeps it as device option 6, on the client (no
 * varp, and no cache script reads the old `option_brightness` varp 166 any more).
 *
 * Cache script 3966 writes it as `clamp(0, 100, slider * 5)` and 3961 reads it back as `/ 5`, so
 * it is 0..100 in steps of 5. The renderer's brightness is OSRS's gamma exponent (colours are
 * `pow(rgb, gamma)`; the native continuous slider runs from 1.0 darkest to 0.5 brightest), so the slider
 * maps 0..100 as 0.5 + (100 - value) / 200 (native DefaultsGroup.setBrightness). Kept in localStorage, like the interface scaling.
 */
export const DEVICE_OPTION_SCREEN_BRIGHTNESS = 6;
export const SCREEN_BRIGHTNESS_MAX = 100;
/** The native client starts at gamma 0.8 (its preferences default), which this slider reads as 40. */
export const DEFAULT_SCREEN_BRIGHTNESS = 40;

const DARKEST_GAMMA = 1.0;
const BRIGHTEST_GAMMA = 0.5;
const STORAGE_KEY = "osrs.screenBrightness";

export function normalizeScreenBrightness(value: number): number {
    if (!Number.isFinite(value)) return DEFAULT_SCREEN_BRIGHTNESS;
    return Math.max(0, Math.min(SCREEN_BRIGHTNESS_MAX, Math.round(value)));
}

/** The renderer's gamma for a device option 6 value: 0 is the darkest, 100 the brightest. */
export function gammaFromScreenBrightness(value: number): number {
    const fraction = normalizeScreenBrightness(value) / SCREEN_BRIGHTNESS_MAX;
    return DARKEST_GAMMA + (BRIGHTEST_GAMMA - DARKEST_GAMMA) * fraction;
}

export function loadScreenBrightness(): number {
    try {
        const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(STORAGE_KEY);
        return raw == null ? DEFAULT_SCREEN_BRIGHTNESS : normalizeScreenBrightness(Number(raw));
    } catch {
        return DEFAULT_SCREEN_BRIGHTNESS;
    }
}

export function saveScreenBrightness(value: number): void {
    try {
        if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, String(normalizeScreenBrightness(value)));
    } catch {
        // Private mode or blocked storage: the setting lasts for this session only.
    }
}

/**
 * Native updateBrightness rebuilds the palette and clears what was drawn from it. Item icons and
 * interface models are drawn from the palette here as well, so it follows the setting and the
 * renderer drops those once per change.
 */
export function applyPaletteBrightness(gamma: number, renderer?: { invalidatePaletteCaches(): void }): void {
    if (setPaletteBrightness(gamma)) renderer?.invalidatePaletteCaches();
}

/**
 * The minimap and the world map are drawn in the map workers, each with its own copy of the
 * palette. Natively both are redrawn from the current palette (the world map cache is cleared on
 * a brightness change), so the workers get the new brightness and what they drew is dropped.
 * A slider drag sends many values; only the one it settles on is sent.
 */
export class WorkerPaletteSync {
    private timer?: ReturnType<typeof setTimeout>;
    private sent?: number;

    constructor(
        private readonly send: (gamma: number) => Promise<void>,
        private readonly redraw: () => void,
        private readonly delayMs = 250,
    ) {}

    request(gamma: number): void {
        if (this.timer !== undefined) clearTimeout(this.timer);
        this.timer = undefined;
        if (gamma === this.sent) return;
        this.timer = setTimeout(() => {
            this.timer = undefined;
            this.sent = gamma;
            void this.send(gamma).then(() => {
                if (this.sent === gamma) this.redraw();
            }, () => {});
        }, this.delayMs);
    }

    /** The brightness new workers start with, without redrawing anything. */
    seed(gamma: number): void {
        this.sent = gamma;
    }

    dispose(): void {
        if (this.timer !== undefined) clearTimeout(this.timer);
        this.timer = undefined;
    }
}
