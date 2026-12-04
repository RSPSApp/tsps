import assert from "node:assert/strict";

import { HSL_RGB_MAP, getPaletteBrightness, getPaletteRevision, setPaletteBrightness } from "../rs/util/ColorUtil";
import { applyPaletteBrightness, gammaFromScreenBrightness } from "../ui/ScreenBrightness";

// The native palette: HSL to RGB in doubles, each channel floored to a byte, then
// floor(pow(byte / 256, gamma) * 256) per channel, and black stored as 1.
function nativeRgb(hsl: number, gamma: number): number {
    const hue = (hsl >> 10) / 64 + 0.0078125, sat = ((hsl >> 7) & 7) / 8 + 0.0625, light = (hsl & 127) / 128;
    const high = light < 0.5 ? light * (1 + sat) : light + sat - light * sat, low = 2 * light - high;
    const channel = (h: number) => 6 * h < 1 ? low + (high - low) * 6 * h : 2 * h < 1 ? high
        : 3 * h < 2 ? low + (high - low) * (0.6666666666666666 - h) * 6 : low;
    const wrap = (h: number) => (h > 1 ? h - 1 : h < 0 ? h + 1 : h);
    const bytes = [channel(wrap(hue + 0.3333333333333333)), channel(hue), channel(wrap(hue - 0.3333333333333333))]
        .map((c) => (Math.pow(((c * 256) | 0) / 256, gamma) * 256) | 0);
    return ((bytes[0] << 16) | (bytes[1] << 8) | bytes[2]) || 1;
}

const grass = (22 << 10) | (5 << 7) | 40;
const samples = [grass, 50, (8 << 10) | (3 << 7) | 15, 0, 127, 65535 - 128];

// It starts at the native default gamma.
assert.equal(getPaletteBrightness(), 0.8);
assert.equal(HSL_RGB_MAP[grass], (39 << 16) | (153 << 8) | 54);
for (const hsl of samples) assert.equal(HSL_RGB_MAP[hsl], nativeRgb(hsl, 0.8), `hsl ${hsl} at 0.8`);

// Native updateBrightness rebuilds the one palette, so icons and interface models follow the
// slider. The table is refilled in place: importers hold this same array.
const table = HSL_RGB_MAP;
const revision = getPaletteRevision();
assert.equal(setPaletteBrightness(0.8), false, "the same gamma is not a change");
assert.equal(getPaletteRevision(), revision);
for (const setting of [0, 50, 100]) {
    const gamma = gammaFromScreenBrightness(setting);
    assert.equal(setPaletteBrightness(gamma), true);
    assert.equal(getPaletteBrightness(), gamma);
    for (const hsl of samples) assert.equal(table[hsl], nativeRgb(hsl, gamma), `hsl ${hsl} at ${gamma}`);
}
assert.equal(getPaletteRevision(), revision + 3, "each rebuild is a new revision for cache keys");
assert.equal(setPaletteBrightness(Number.NaN), false);
assert.equal(setPaletteBrightness(0), false);
setPaletteBrightness(0.8);

// The Settings slider reaches it, and drops what was drawn from the old palette once per change.
let invalidated = 0;
const renderer = { invalidatePaletteCaches: () => void invalidated++ };
applyPaletteBrightness(gammaFromScreenBrightness(100), renderer);
assert.equal(getPaletteBrightness(), 0.5);
assert.equal(HSL_RGB_MAP[grass], nativeRgb(grass, 0.5));
applyPaletteBrightness(gammaFromScreenBrightness(100), renderer);
assert.equal(invalidated, 1, "the same setting again redraws nothing");
applyPaletteBrightness(gammaFromScreenBrightness(40), renderer);
assert.equal(invalidated, 2);
assert.equal(HSL_RGB_MAP[grass], (39 << 16) | (153 << 8) | 54);
applyPaletteBrightness(gammaFromScreenBrightness(0));

console.log("palette-follows-brightness: ok");
