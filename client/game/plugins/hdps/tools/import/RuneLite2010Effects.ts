import fs from "node:fs";
import path from "node:path";

import type { CacheIndex } from "../../../../../rs/cache/CacheIndex";
import type { HdpsUiSprite, HdpsUiThemeData } from "../../src/HdpsUiThemeData";
import { spriteInfo } from "./HdosUiCacheSprites";

// RuneLite Interface Styles' HealthbarOverride and gameval SpriteID at
// f42b0dab6507c79b482e1c8f794c7cb0ec6454c4. Each listed standard front is
// followed by its back in the cache. RuneLite uses 40px artwork for 30px bars.
const widths = [40, 40, 50, 60, 70, 80, 90, 100, 120, 140, 160];
const standardFrontIds = {
    default: [2176, 2431, 2178, 2180, 2971, 2182, 5609, 2184, 2186, 2188, 2190],
    cyan: [2433, 2435, 2437, 2439, 2973, 2441, 5611, 2443, 2445, 2447, 2449],
    orange: [2451, 2453, 2455, 2457, 2975, 2459, 5613, 2461, 2463, 2465, 2467],
    yellow: [2469, 2471, 2473, 2475, 2977, 2477, 5615, 2479, 2481, 2483, 2485],
    purple: [4708, 4710, 4712, 4714, 4716, 4718, 5617, 4720, 4722, 4724, 4726],
    green: [4771, 4773, 4775, 4777, 4779, 4781, 5619, 4783, 4785, 4787, 4789],
};

const bossSprites: ReadonlyArray<readonly [number, string]> = [
    [2967, "blue_front_50px"], [2968, "blue_back_50px"],
    [1415, "cox_green"], [1416, "cox_blue"], [1417, "cox_yellow"], [1418, "cox_red"],
    [5579, "blood_moon_front_120px"], [5580, "blood_moon_back_120px"],
    [5581, "blue_moon_front_120px"], [5582, "blue_moon_back_120px"],
    [5583, "eclipse_moon_front_120px"], [5584, "eclipse_moon_back_120px"],
    [5644, "blood_moon_front_90px"], [5645, "blood_moon_back_90px"],
    [5646, "blue_moon_front_90px"], [5647, "blue_moon_back_90px"],
    [5648, "eclipse_moon_front_90px"], [5649, "eclipse_moon_back_90px"],
    [5863, "last_stand_front"], [5864, "last_stand_back"],
];

function read(directory: string, file: string, id: number): HdpsUiSprite[] {
    const source = path.join(directory, file + ".png");
    if (!fs.existsSync(source)) return [];
    const png = fs.readFileSync(source);
    const size = spriteInfo(png);
    if (!size) throw new Error(`Invalid Interface Styles PNG: ${source}`);
    return [{ id, ...size, data: png.toString("base64") }];
}

export function readRuneLite2010Effects(directory: string, targetSprites: CacheIndex):
    Pick<HdpsUiThemeData, "healthBars" | "clickCrossSprites"> {
    const bars = path.join(directory, "2010", "healthbar");
    const barArt = Object.entries(standardFrontIds).flatMap(([color, ids]) => ids.flatMap((id, index) => [
        [id, `${color}_front_${widths[index]}px`],
        [id + 1, `${color}_back_${widths[index]}px`],
    ] as const));
    const healthBars = [...barArt, ...bossSprites].flatMap(([id, name]) =>
        targetSprites.archiveExists(id) ? read(bars, name, id) : []);
    const cross = path.join(directory, "rs3", "cross_sprites");
    const clickCrossSprites = Array.from({ length: 8 }, (_, frame) => frame).flatMap(frame => read(cross, String(frame), frame));
    return {
        ...(healthBars.length && { healthBars }),
        ...(clickCrossSprites.length === 8 && { clickCrossSprites }),
    };
}
