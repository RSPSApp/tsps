import type { LocType } from "../../../rs/config/loctype/LocType";
import { hdWindFlags } from "../hd/HdWindProfiles";

// Low three bits carry the authored foliage mode. Mode 6 is reserved for
// Real Weather trees missing from the authored wind table.
export const WEATHER_TREE_MODE = 6;
export const WEATHER_MERGED_CANOPY = 0x80;

export function isWeatherCanopyTree(loc: Pick<LocType, "id" | "name" | "actions">): boolean {
    return (hdWindFlags(loc.id) & 7) === 4 ||
        (typeof loc.name === "string" && /(?:^| )tree$/i.test(loc.name)) ||
        !!loc.actions?.some(action => action?.toLowerCase() === "chop down");
}

export function weatherLocWindFlags(locId: number, canopy: boolean): number {
    return hdWindFlags(locId) || (canopy ? WEATHER_TREE_MODE : 0);
}
