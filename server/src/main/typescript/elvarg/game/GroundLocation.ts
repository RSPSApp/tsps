import { PluginManager } from "../plugins/PluginManager";
import type { Mobile } from "./entity/impl/Mobile";
import type { Location } from "./model/Location";

/**
 * Where a mobile counts as standing when content has it somewhere else, such as on a deck in the air: the tile under
 * it, or undefined for its own. The Wilderness and multicombat areas ask what is there.
 *
 * `world:ground-location` { mobile, location }: a listener that has the mobile off the ground sets `location`.
 */
export function groundLocation(mobile: Mobile | null | undefined): Location | undefined {
    if (!mobile || !PluginManager.hasCustomEventListeners("world:ground-location")) return undefined;
    const event: { mobile: Mobile; location?: Location } = { mobile, location: undefined };
    PluginManager.emitCustomEvent("world:ground-location", event);
    return event.location;
}
