import profiles from "./hdWindProfiles.json";

// Unconditional loc rules from RLHD model_overrides.json at 828a758e.
// 117HD BSD-2-Clause, see textures/LICENSE-117HD.txt.
const locWind = profiles as Readonly<Record<number, number>>;

export function hdWindFlags(locId: number): number {
    return locWind[locId] ?? 0;
}
