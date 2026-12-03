export const VIEW_DISTANCE_PRESETS = {
    Furthest: 384,
    Farther: 256,
    Far: 154,
    Vanilla: 25,
} as const;

export const NPC_DISTANCE_PRESETS = {
    Furthest: 384,
    Farther: 128,
    Far: 64,
    Vanilla: 0,
} as const;

export const NPC_DENSITY_PRESETS = {
    Full: "full",
    Half: "half",
    Quarter: "quarter",
    Minimal: "minimal",
} as const;

export type NpcDensity = typeof NPC_DENSITY_PRESETS[keyof typeof NPC_DENSITY_PRESETS];

export const NPC_DENSITIES = Object.values(NPC_DENSITY_PRESETS);

export const FOG_DISTANCE_PRESETS = { Distant: 1, Moderate: 0.8, Close: 0.6 } as const;
export const FOG_RATE_PRESETS = { "Very sharp": 0.05, Sharp: 0.15, Gradual: 0.3, "Very gradual": 0.55 } as const;

export function presetLabel(presets: Readonly<Record<string, number>>, value: number): string | undefined {
    return Object.entries(presets).find(([, distance]) => distance === value)?.[0];
}
