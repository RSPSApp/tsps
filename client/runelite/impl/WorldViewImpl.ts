import type { LocalPoint } from "@runelite/api/coords/LocalPoint";
import type { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { type WorldView, TOPLEVEL_WORLD_VIEW } from "@runelite/api/WorldView";
import { ClientState } from "../../game/ClientState";

const SCENE_SIZE = 104;

/** The main scene, read live from the last player sync and region load. */
export const topLevelWorldView: WorldView = {
    getId: () => TOPLEVEL_WORLD_VIEW,
    isTopLevel: () => true,
    getPlane: () => ClientState.plane | 0,
    getBaseX: () => ClientState.baseX | 0,
    getBaseY: () => ClientState.baseY | 0,
    getSizeX: () => SCENE_SIZE,
    getSizeY: () => SCENE_SIZE,
    contains(point: WorldPoint | LocalPoint): boolean {
        if ("worldView" in point) return point.worldView === TOPLEVEL_WORLD_VIEW && point.isInScene();
        return point.plane === topLevelWorldView.getPlane() && point.isInScene();
    },
};
