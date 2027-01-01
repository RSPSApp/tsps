import type { ChronoUnit } from "../ui/overlay/infobox/Timer";

/** RuneLite's `@Schedule`, which a plugin lists: `static schedule = { refresh: { period: 5, unit: ChronoUnit.SECONDS } }`. */
export interface Schedule {
    period: number;
    unit: ChronoUnit;
}
