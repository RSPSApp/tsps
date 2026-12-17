import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import type { ClientPlugin } from "../ClientPluginManager";
import type { RoofCutawayContext } from "../../roof/RoofVisibility";
import { findCutawayTiles } from "./RoofFootprints";

export class ImmersiveRoofsPlugin extends Plugin implements ClientPlugin {
    static descriptor: PluginDescriptor = {
        name: "Immersive Roofs",
        description: "Hide upper floors of buildings you are inside or hover over when Hide roofs is off.",
        tags: ["roof", "rendering", "building"],
        enabledByDefault: false,
        configKey: "immersiveroofs",
    };

    roofCutawayEnabled(): boolean {
        return this.isEnabled();
    }

    roofCutaway(context: RoofCutawayContext) {
        return this.isEnabled() ? findCutawayTiles(context) : undefined;
    }
}
