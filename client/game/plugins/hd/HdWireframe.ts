import { storedProfilePrefix } from "@runelite/client/config/ConfigProfiles";
import { readHubState } from "@runelite/client/config/ConfigManager";

// The packed mesh layout is chosen when the client starts. Keeping this fixed
// lets existing GPU buffers, animation caches and partial map uploads agree.
export const HD_WIREFRAME = (() => {
    try {
        return readHubState(localStorage, "hdplugin") === "true" &&
            localStorage.getItem(`${storedProfilePrefix(localStorage)}hd.wireframe`) === "true";
    } catch {
        return false;
    }
})();
