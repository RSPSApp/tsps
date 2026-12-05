import type { MapManager, MapSquare } from "../../game/MapManager";
import { WEATHER_GROUND_SIZE } from "../../game/plugins/realweather/WeatherGround";
import { getMapSquareId } from "../../rs/map/MapFileIndex";
import { Scene } from "../../rs/scene/Scene";
import type { SdMapData } from "./SdMapData";

type WeatherMap = MapSquare & { weatherObjectTops?: SdMapData["weatherObjectTops"] };
type WeatherMapHost = {
    mapManager: Pick<MapManager<WeatherMap>, "visibleMaps" | "worldEntityMapIds" | "loadingMapIds" |
        "isMapInTargetGrid" | "getMap" | "loadMap">;
    playerPosUni: ArrayLike<number>;
    instanceActive: boolean;
    instanceSceneMap: { mapX: number; mapY: number } | null;
    hasPendingMapStreamingWork(): boolean;
    scheduleInstanceLocRebuild(): void;
};

/** Refresh resident squares after a weather toggle without clearing the scene. */
export class WeatherMapRefresh {
    private nextCheck = -Infinity;
    private pendingMapId?: number;

    update(renderer: WeatherMapHost, now: number, weatherGround: boolean): void {
        if (now < this.nextCheck) return;
        this.nextCheck = now + 250;

        const { mapManager } = renderer;
        if (renderer.instanceActive) {
            const scene = renderer.instanceSceneMap;
            const map = scene && mapManager.getMap(scene.mapX, scene.mapY);
            if (map && !!map.weatherObjectTops !== weatherGround && !renderer.hasPendingMapStreamingWork()) {
                renderer.scheduleInstanceLocRebuild();
                this.nextCheck = now + 1000;
            }
            return;
        }
        if (this.pendingMapId !== undefined && mapManager.loadingMapIds.has(this.pendingMapId)) return;
        this.pendingMapId = undefined;

        const playerX = renderer.playerPosUni[0], playerZ = renderer.playerPosUni[1];
        const originX = Math.floor(playerX / 8) * 8 - WEATHER_GROUND_SIZE / 2;
        const originZ = Math.floor(playerZ / 8) * 8 - WEATHER_GROUND_SIZE / 2;
        const size = Scene.MAP_SQUARE_SIZE;
        const candidates: { map: WeatherMap; id: number; coversGround: boolean; distance: number }[] = [];
        for (const map of mapManager.visibleMaps) {
            if (map.farOnly || !!map.weatherObjectTops === weatherGround) continue;
            const id = getMapSquareId(map.mapX, map.mapY);
            if (mapManager.worldEntityMapIds.has(id) || mapManager.loadingMapIds.has(id)) continue;
            if (!mapManager.isMapInTargetGrid(map.mapX, map.mapY)) continue;
            const x = map.mapX * size, z = map.mapY * size;
            const coversGround = x < originX + WEATHER_GROUND_SIZE && x + size > originX &&
                z < originZ + WEATHER_GROUND_SIZE && z + size > originZ;
            const dx = Math.max(x - playerX, playerX - x - size, 0);
            const dz = Math.max(z - playerZ, playerZ - z - size, 0);
            candidates.push({ map, id, coversGround, distance: dx * dx + dz * dz });
        }
        // Update ground coverage first, then wind geometry across the rest of the view.
        candidates.sort((a, b) => Number(b.coversGround) - Number(a.coversGround) || a.distance - b.distance);
        for (const { map, id } of candidates) {
            mapManager.loadMap(map.mapX, map.mapY, true);
            if (mapManager.loadingMapIds.has(id)) {
                this.pendingMapId = id;
                return;
            }
        }
    }
}
