import { DEFAULT_ENVIRONMENT, type HdEnvironment } from "./HdEnvironment";
import seasonal from "./seasonalEnvironments.json";

// 117HD/RLHD at 828a758e: configSeasonalTheme in HdPlugin.java and scene/environments.json.
// See public/images/water/LICENSE-117HD.txt.
export type HdSeason = "SUMMER" | "AUTUMN" | "WINTER";
export interface HdSeasonOptions {
    seasonalTheme: HdSeason | "AUTOMATIC";
    seasonalHemisphere: "NORTHERN" | "SOUTHERN";
}

export function resolveHdSeason(options: HdSeasonOptions, now = new Date()): HdSeason {
    if (options.seasonalTheme !== "AUTOMATIC") return options.seasonalTheme;
    const month = (now.getUTCMonth() + (options.seasonalHemisphere === "SOUTHERN" ? 6 : 0)) % 12;
    if (month >= 8 && month <= 10) return "AUTUMN";
    return month === 11 || month <= 1 ? "WINTER" : "SUMMER";
}

export const HD_OVERWORLD_ENVIRONMENT: HdEnvironment = {
    ...DEFAULT_ENVIRONMENT, ...seasonal.OVERWORLD, name: "OVERWORLD", hasFogColorOverride: false,
};

const autumn: HdEnvironment = {
    ...DEFAULT_ENVIRONMENT, ...seasonal.AUTUMN, name: "AUTUMN", hasFogColorOverride: true,
};
const winter: HdEnvironment = {
    ...DEFAULT_ENVIRONMENT, ...seasonal.WINTER, name: "WINTER", hasFogColorOverride: true,
};

/** The upstream seasonal environments replace the ordinary overworld fallback. */
export function resolveHdSeasonalEnvironment(environment: HdEnvironment, season: HdSeason): HdEnvironment {
    if (environment.name !== "default" && environment.name !== "OVERWORLD") return environment;
    if (season === "AUTUMN") return autumn;
    if (season === "WINTER") return winter;
    return environment;
}

/** Environmental lighting and wind share the selected upstream lighting profile. */
export function resolveHdLightingEnvironment(environment: HdEnvironment, season: HdSeason,
    disableEnvironmentalLighting?: boolean, forceLighting?: boolean): HdEnvironment {
    return disableEnvironmentalLighting && !forceLighting
        ? resolveHdSeasonalEnvironment(HD_OVERWORLD_ENVIRONMENT, season)
        : environment;
}
