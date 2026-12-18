import { CONFIG_PREFIX, readHubState } from "@runelite/client/config/ConfigManager";

// The packed mesh layout is chosen when the client starts. Keeping this fixed
// lets existing GPU buffers, animation caches and partial map uploads agree.
export const HD_WIREFRAME = (() => {
    try {
        return readHubState(localStorage, "hdplugin") === "true" &&
            localStorage.getItem(`${CONFIG_PREFIX}hd.wireframe`) === "true";
    } catch {
        return false;
    }
})();
