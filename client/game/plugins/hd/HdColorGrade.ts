export const HD_COLOR_BLIND_MODES = ["NONE", "PROTANOPE", "DEUTERANOPE", "TRITANOPE"] as const;
export const HD_COLOR_FILTERS = [
    "NONE", "GREYSCALE", "SEPIA", "HIGH_CONTRAST", "CARTOON", "INVERT_COLORS", "BLACK_AND_WHITE", "CEL_SHADING",
] as const;

export interface HdColorGradeOptions {
    saturation?: number;
    contrast?: number;
    brightness?: number;
    useLegacyBrightness?: boolean;
    colorBlindness?: typeof HD_COLOR_BLIND_MODES[number];
    colorBlindnessIntensity?: number;
    colorFilter?: typeof HD_COLOR_FILTERS[number];
}

const COLOR_FILTER_FADE_MS = 500;

function percent(value: number | undefined, fallback: number, min: number, max: number): number {
    return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/** Shared color grading data for the WebGL and WebGPU composites. */
export class HdColorGrade {
    readonly adjustments = new Float32Array([1, 1, 1, 0]);
    readonly filters = new Float32Array([0, 0, 1, 0]);
    private currentFilter?: number;
    private previousFilter = 0;
    private filterChangedAt = -Infinity;

    update(options: Readonly<HdColorGradeOptions> | undefined, now: number): boolean {
        if (!options) {
            this.currentFilter = undefined;
            this.filterChangedAt = -Infinity;
        }
        const filter = Math.max(0, HD_COLOR_FILTERS.indexOf(options?.colorFilter ?? "NONE"));
        if (this.currentFilter === undefined) {
            this.previousFilter = filter;
            this.currentFilter = filter;
        } else if (filter !== this.currentFilter) {
            this.previousFilter = this.currentFilter;
            this.currentFilter = filter;
            this.filterChangedAt = now;
        }
        const fade = Math.min(1, Math.max(0, (now - this.filterChangedAt) / COLOR_FILTER_FADE_MS));
        const blindMode = Math.max(0, HD_COLOR_BLIND_MODES.indexOf(options?.colorBlindness ?? "NONE"));
        this.adjustments[0] = percent(options?.saturation, 100, -500, 500) / 100;
        this.adjustments[1] = percent(options?.contrast, 100, -500, 500) / 100;
        this.adjustments[2] = options?.useLegacyBrightness ? 1 : 100 / percent(options?.brightness, 100, 25, 400);
        this.adjustments[3] = blindMode ? percent(options?.colorBlindnessIntensity, 100, 0, 100) / 100 : 0;
        this.filters[0] = filter;
        this.filters[1] = fade < 1 ? this.previousFilter : filter;
        this.filters[2] = fade;
        this.filters[3] = blindMode;
        return this.adjustments[0] !== 1 || this.adjustments[1] !== 1 || this.adjustments[2] !== 1 ||
            this.adjustments[3] > 0 || this.filters[0] !== 0 || this.filters[1] !== 0;
    }
}
