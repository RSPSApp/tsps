import { IsometricConfig } from "../../../game/plugins/isometric/IsometricConfig";
import { IsometricDescriptor } from "../../../game/plugins/isometric/IsometricDescriptor";
import { GuideConfig } from "../../../game/plugins/optimalquestguide/GuideConfig";
import { GuideDescriptor } from "../../../game/plugins/optimalquestguide/GuideDescriptor";
import { Plugin, type PluginClass } from "./Plugin";

/** Listings are local; only reviewed, release-matched imports can execute in the client. */
class GuideHubPlugin extends Plugin {
    static descriptor = GuideDescriptor;
    static config = GuideConfig;
    static load = () => import(
        /* webpackChunkName: "plugin-optimal-quest-guide" */
        "../../../game/plugins/optimalquestguide/GuidePlugin"
    ).then(module => module.GuidePlugin);
}

class IsometricHubPlugin extends Plugin {
    static descriptor = IsometricDescriptor;
    static config = IsometricConfig;
    static load = () => import(
        /* webpackChunkName: "plugin-isometric-camera" */
        "../../../game/plugins/isometric/IsometricCameraPlugin"
    ).then(module => module.IsometricCameraPlugin);
}

export const HUB_PLUGINS: ReadonlyArray<PluginClass> = [GuideHubPlugin, IsometricHubPlugin];
