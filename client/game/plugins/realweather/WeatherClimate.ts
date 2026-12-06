import { CHUNK_SIZE, resolveInstanceSourceTile } from "../../../common/instance/InstanceTypes";
import type { WeatherKind } from "./WeatherConfig";

export interface ClimateProfile {
    readonly name: "temperate" | "marsh" | "coastal" | "cold" | "desert" | "tropical";
    readonly humidity: number;
    readonly wetChance: number;
    readonly stormChance: number;
    readonly fogAffinity: number;
    readonly cold: boolean;
}

export const TEMPERATE_CLIMATE: ClimateProfile = {
    name: "temperate", humidity: 0.56, wetChance: 0.55, stormChance: 0.16, fogAffinity: 0.72, cold: false,
};

const CLIMATES = {
    temperate: TEMPERATE_CLIMATE,
    marsh: { name: "marsh", humidity: 0.82, wetChance: 0.67, stormChance: 0.12, fogAffinity: 1, cold: false },
    coastal: { name: "coastal", humidity: 0.73, wetChance: 0.62, stormChance: 0.2, fogAffinity: 0.9, cold: false },
    cold: { name: "cold", humidity: 0.62, wetChance: 0.6, stormChance: 0.08, fogAffinity: 0.6, cold: true },
    desert: { name: "desert", humidity: 0.19, wetChance: 0.035, stormChance: 0.015, fogAffinity: 0.05, cold: false },
    tropical: { name: "tropical", humidity: 0.88, wetChance: 0.69, stormChance: 0.28, fogAffinity: 0.7, cold: false },
} satisfies Record<ClimateProfile["name"], ClimateProfile>;

type TileBounds = readonly [minX: number, minZ: number, maxX: number, maxZ: number];

interface ClimateBounds {
    readonly tiles: TileBounds;
    readonly profile: ClimateProfile;
}

interface ClimateSquare {
    readonly base: ClimateProfile;
    readonly bounds: ClimateBounds[];
}

const MAP_SQUARE_SHIFT = 6;
const MAP_SQUARE_SIZE = 1 << MAP_SQUARE_SHIFT;
const squareKey = (squareX: number, squareZ: number) => squareX * 65536 + squareZ;
const squares = new Map<number, ClimateSquare>();

/** Index the intersecting bounds once so per-tile lookups only examine their map square. */
function addClimate(profile: ClimateProfile, areas: readonly TileBounds[]): void {
    for (const tiles of areas) {
        const [minX, minZ, maxX, maxZ] = tiles;
        const bounds: ClimateBounds = { tiles, profile };
        for (let squareX = minX >> MAP_SQUARE_SHIFT; squareX <= maxX >> MAP_SQUARE_SHIFT; squareX++) {
            for (let squareZ = minZ >> MAP_SQUARE_SHIFT; squareZ <= maxZ >> MAP_SQUARE_SHIFT; squareZ++) {
                const key = squareKey(squareX, squareZ);
                const left = squareX * MAP_SQUARE_SIZE;
                const bottom = squareZ * MAP_SQUARE_SIZE;
                if (minX <= left && minZ <= bottom &&
                    maxX >= left + MAP_SQUARE_SIZE - 1 && maxZ >= bottom + MAP_SQUARE_SIZE - 1) {
                    squares.set(key, { base: profile, bounds: [] });
                    continue;
                }
                const square = squares.get(key) ?? { base: TEMPERATE_CLIMATE, bounds: [] };
                if (square.base !== profile || square.bounds.length > 0) {
                    square.bounds.push(bounds);
                    squares.set(key, square);
                }
            }
        }
    }
}

// Coastal settlements and their nearshore waters. The harbour tiles match the game's travel destinations.
addClimate(CLIMATES.coastal, [
    [2752, 3379, 2848, 3445], // Catherby
    [2944, 3095, 3080, 3231], // Rimmington, Port Sarim and Mudskipper Point
    [2624, 3112, 2708, 3182], // Port Khazard
    [2528, 2816, 2623, 2903], // Corsair Cove
    [1769, 3648, 1855, 3720], // Port Piscarilius
    [1438, 3367, 1536, 3440], // Land's End
    [2103, 3080, 2180, 3158], // Port Tyras
    [1703, 3090, 1785, 3178], // Civitas illa Fortis
    [1416, 2925, 1497, 3015], // Aldarin
    [1825, 3270, 1920, 3350], // Port Roberts
    [1902, 2719, 1987, 2801], // Deepfin Point
]);

// Lumbridge Swamp and the 117 HD Morytania land bounds.
addClimate(CLIMATES.marsh, [
    [3150, 3120, 3246, 3194],
    [3494, 3145, 3762, 3166],
    [3432, 3167, 3775, 3486],
    [3422, 3204, 3431, 3274],
    [3414, 3275, 3431, 3294],
    [3417, 3295, 3431, 3327],
    [3400, 3321, 3416, 3327],
    [3400, 3328, 3431, 3452],
    [3413, 3453, 3431, 3466],
    [3424, 3467, 3431, 3470],
    [3425, 3477, 3427, 3481],
    [3419, 3482, 3433, 3486],
    [3420, 3486, 3431, 3495],
    [3432, 3487, 3716, 3550],
    [3416, 3496, 3431, 3500],
    [3413, 3501, 3431, 3508],
    [3403, 3509, 3431, 3583],
    [3432, 3551, 3616, 3598],
    [3648, 3664, 3775, 3775], // Fossil Island's Tar Swamp
]);

// Port Phasmatys is a coastal harbour on the edge of Morytania.
addClimate(CLIMATES.coastal, [[3670, 3467, 3750, 3545]]);

// The Fremennik coast and snowy north, including the islands, and the Wintertodt highlands.
addClimate(CLIMATES.cold, [
    [2496, 3600, 2739, 3757],
    [2740, 3600, 2815, 3710],
    [2734, 3711, 2942, 3899],
    [2807, 3900, 2942, 3965],
    [2943, 3866, 3002, 3952],
    [2699, 3802, 2738, 3887],
    [2304, 3776, 2431, 3903],
    [2439, 3988, 2487, 4032],
    [2617, 3970, 2688, 4103],
    [1397, 3875, 1862, 3965],
    [1522, 3846, 1626, 3874],
    [1498, 3966, 1823, 4015],
    [1554, 4016, 1704, 4059],
    [1409, 3116, 1468, 3273], // Varlamore's snowy mountain ranges
    [1461, 3268, 1579, 3311],
    [1515, 3233, 1543, 3267],
    [1535, 3199, 1601, 3283],
    [1602, 3223, 1638, 3277],
    // White Wolf Mountain's 117 HD bounds keep the neighbouring Catherby coast temperate.
    [2863, 3441, 2868, 3442],
    [2861, 3443, 2869, 3444],
    [2858, 3445, 2868, 3446],
    [2856, 3447, 2868, 3449],
    [2853, 3450, 2868, 3462],
    [2869, 3450, 2870, 3458],
    [2851, 3463, 2865, 3465],
    [2849, 3466, 2865, 3467],
    [2843, 3468, 2866, 3470],
    [2842, 3471, 2866, 3482],
    [2841, 3483, 2866, 3485],
    [2837, 3486, 2866, 3488],
    [2835, 3489, 2867, 3492],
    [2833, 3493, 2868, 3496],
    [2830, 3497, 2869, 3498],
    [2829, 3499, 2870, 3504],
    [2799, 3500, 2811, 3507],
    [2812, 3503, 2815, 3507],
    [2871, 3503, 2873, 3510],
    [2816, 3505, 2819, 3507],
    [2820, 3505, 2828, 3507],
    [2829, 3505, 2870, 3518],
    [2801, 3508, 2802, 3510],
    [2803, 3508, 2828, 3514],
    [2810, 3515, 2828, 3518],
    [2824, 3519, 2862, 3520],
    [2863, 3519, 2868, 3520],
    [2839, 3521, 2862, 3521],
]);

// Karamja's cache map squares, with the boundaries clipped at the mainland coast.
// The two port docks on the mainland sit inside Karamja's HD lighting regions.
addClimate(CLIMATES.tropical, [
    [2688, 2816, 3011, 3071], // Shilo, Tai Bwo Wannai, and the Shipyard
    [2704, 3072, 2967, 3199], // the jungle, volcano, and Musa Point
    [2736, 3200, 2869, 3247], // Brimhaven
    [2800, 3230, 2872, 3263], // Crandor
    [2640, 2664, 2875, 2838], // Ape Atoll
    [2876, 2700, 2911, 2743], // Crash Island
    [3648, 2880, 3839, 3071], // Mos Le'Harmless
    [1087, 3365, 1237, 3462], // the Stranglewood
    [1087, 3323, 1206, 3364],
    [1087, 3263, 1196, 3322],
]);

// The union of the three 117 HD Kharidian Desert areas covers the southern desert,
// including Menaphos, Sophanem, Pollnivneach, Nardah, Uzer and the Ruins of Unkah.
addClimate(CLIMATES.desert, [
    [3188, 2668, 3201, 2696],
    [3202, 2668, 3221, 2673],
    [3202, 2674, 3231, 2694],
    [3335, 2675, 3399, 2684],
    [3324, 2685, 3400, 2694],
    [3202, 2695, 3323, 2804],
    [3324, 2695, 3369, 2750],
    [3370, 2695, 3400, 2723],
    [3142, 2697, 3201, 2751],
    [3370, 2724, 3373, 2745],
    [3374, 2724, 3378, 2738],
    [3379, 2724, 3383, 2734],
    [3384, 2724, 3386, 2730],
    [3387, 2724, 3390, 2727],
    [3324, 2751, 3399, 2804],
    [3137, 2752, 3201, 2804],
    [3400, 2754, 3405, 2804],
    [3406, 2757, 3418, 2804],
    [3419, 2761, 3426, 2804],
    [3324, 2778, 3352, 2811],
    [3353, 2793, 3365, 2811],
    [3427, 2794, 3433, 2801],
    [3427, 2802, 3441, 2804],
    [3141, 2805, 3416, 2824],
    [3417, 2805, 3441, 2824],
    [3442, 2805, 3446, 2824],
    [3323, 2812, 3396, 2928],
    [3203, 2817, 3209, 2871],
    [3210, 2817, 3322, 2970],
    [3397, 2821, 3439, 2859],
    [3136, 2825, 3470, 3009],
    [3131, 2827, 3133, 2828],
    [3130, 2829, 3134, 2831],
    [3129, 2832, 3135, 2847],
    [3134, 2877, 3135, 2879],
    [3135, 2877, 3196, 2989],
    [3397, 2904, 3481, 2928],
    [3471, 2914, 3486, 3009],
    [3487, 2926, 3519, 2950],
    [3323, 2929, 3539, 2989],
    [3487, 2951, 3537, 3009],
    [3135, 2990, 3524, 3009],
    [3136, 3010, 3435, 3063],
    [3146, 3010, 3519, 3069],
    [3201, 3070, 3518, 3134],
    [3331, 3135, 3333, 3140],
    [3334, 3135, 3336, 3152],
    [3337, 3135, 3343, 3156],
    [3344, 3135, 3352, 3156],
    [3353, 3135, 3357, 3144],
    [3358, 3135, 3360, 3141],
    [3386, 3135, 3390, 3139],
    [3391, 3135, 3392, 3144],
    [3393, 3135, 3481, 3148],
    [3394, 3149, 3455, 3162],
    [3413, 3163, 3436, 3170],
    [3008, 4672, 3071, 4735], // the off-map deep desert scene
    // Al Kharid's north and west borders follow the cache's sandstone and the toll gate at 3268, 3227.
    [3264, 3135, 3330, 3165],
    [3260, 3166, 3387, 3187],
    [3265, 3188, 3393, 3214],
    [3268, 3215, 3407, 3233],
    [3271, 3234, 3404, 3248],
    [3274, 3249, 3400, 3266],
    [3274, 3267, 3390, 3283],
    [3278, 3284, 3379, 3300],
    [3282, 3301, 3328, 3318],
    [3285, 3319, 3318, 3322],
]);

// Named off-map copies can have a sky and a climate of their own.
const OFF_MAP_CLIMATES = new Map<string, ClimateProfile>([
    ["KARAMJA", CLIMATES.tropical],
    ["LMS_ARENA_DESERTED_ISLAND", CLIMATES.tropical],
    ["KHARIDIAN_DESERT_DEEP", CLIMATES.desert],
    ["KHARIDIAN_DESERT_MID", CLIMATES.desert],
    ["KHARIDIAN_DESERT", CLIMATES.desert],
    ["MORYTANIA", CLIMATES.marsh],
    ["DARKMEYER", CLIMATES.marsh],
    ["VAMPYRIUM", CLIMATES.marsh],
    ["FISHING_TRAWLER", CLIMATES.coastal],
    ["FISHING_TRAWLER_SUNK", CLIMATES.coastal],
    ["WHITE_WOLF_MOUNTAIN", CLIMATES.cold],
    ["WHITE_WOLF_MOUNTAIN_ENVIRONMENT", CLIMATES.cold],
    ["PLAYER_OWNED_HOUSE_SNOWY", CLIMATES.cold],
    ["PLAYER_OWNED_HOUSE_FREM", CLIMATES.cold],
    ["PLAYER_OWNED_HOUSE_MORY", CLIMATES.marsh],
]);

/** Return the geography's profile when the whole map square can use it. */
export function squareClimateAt(x: number, z: number): ClimateProfile | undefined {
    const square = squares.get(squareKey(Math.floor(x) >> MAP_SQUARE_SHIFT, Math.floor(z) >> MAP_SQUARE_SHIFT));
    if (!square) return TEMPERATE_CLIMATE;
    return square.bounds.length === 0 ? square.base : undefined;
}

export function climateAt(environment: string, x: number, z: number): ClimateProfile {
    const tileX = Math.floor(x), tileZ = Math.floor(z);
    const square = squares.get(squareKey(tileX >> MAP_SQUARE_SHIFT, tileZ >> MAP_SQUARE_SHIFT));
    if (square) {
        for (let i = square.bounds.length - 1; i >= 0; i--) {
            const { tiles: [minX, minZ, maxX, maxZ], profile } = square.bounds[i];
            if (tileX >= minX && tileX <= maxX && tileZ >= minZ && tileZ <= maxZ) return profile;
        }
        return square.base;
    }
    return (tileZ >= 4160 && environment ? OFF_MAP_CLIMATES.get(environment.toUpperCase()) : undefined)
        ?? TEMPERATE_CLIMATE;
}

export function regionAllowsWeather(climate: ClimateProfile["name"], kind: WeatherKind): boolean {
    switch (kind) {
        case "Sandstorm":
        case "Dust devils":
            return climate === "desert";
        case "Hurricane":
            return climate === "tropical" || climate === "coastal";
        case "Heatwave":
            return climate !== "cold";
        case "Pollen drift":
            return climate !== "desert" && climate !== "cold";
        case "Fey lights":
            return climate === "marsh" || climate === "tropical";
        case "Freezing rain":
        case "Diamond dust":
        case "Thundersnow":
        case "Light snow":
        case "Snow":
        case "Heavy snow":
        case "Blizzard":
        case "Hail":
        case "Arcane aurora":
            return climate !== "desert" && climate !== "tropical";
        default:
            return true;
    }
}

export interface WeatherLocationHost {
    readonly instanceActive?: boolean;
    readonly instanceTemplateChunks?: number[][][] | null;
    readonly instanceRegionX?: number;
    readonly instanceRegionY?: number;
}

/** Resolve a world tile against the active instance's copied terrain on the visible plane. */
export function sourceWeatherPosition(host: WeatherLocationHost, x: number, z: number, plane: number): readonly [number, number] {
    const { instanceActive, instanceTemplateChunks, instanceRegionX, instanceRegionY } = host;
    if (instanceActive && instanceTemplateChunks && instanceRegionX !== undefined && instanceRegionY !== undefined) {
        const localX = Math.floor(x) - (instanceRegionX - 6) * CHUNK_SIZE;
        const localZ = Math.floor(z) - (instanceRegionY - 6) * CHUNK_SIZE;
        // A bridge or upper floor may leave this chunk empty on the visible plane.
        for (let level = plane; level >= 0; level--) {
            const source = resolveInstanceSourceTile(instanceTemplateChunks, localX, localZ, level);
            if (source) return [source[0], source[1]];
        }
    }
    return [x, z];
}
