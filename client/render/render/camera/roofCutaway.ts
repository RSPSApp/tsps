import { resolveRoofReferencePlane, type RoofTile } from "../../../game/roof/RoofVisibility";
import { resolveBridgePromotedPlane } from "../../../game/scene/PlaneResolver";
import { getTileRenderFlagAt } from "../../../game/scene/TileRenderFlags";
import { isRoofLocModelType } from "../../loc/SceneLocs";
import { Scene } from "../../../rs/scene/Scene";
import type { WebGLOsrsRendererHost } from "../hostInterface";
import { pickSceneTerrain } from "../terrain/pick";

export function selectRoofCutaway(host: WebGLOsrsRendererHost): RoofTile[] | undefined {
    const client = host.osrsClient;
    if (!client.isLoggedIn()) return undefined;
    return client.clientPlugins.roofCutaway?.({
        get playerTile() {
            const index = client.playerEcs.getIndexForServerId(client.controlledPlayerServerId);
            if (index === undefined || client.playerEcs.getWorldViewId(index) >= 0) return undefined;
            const tile = {
                x: Math.floor(client.playerEcs.getX(index) / 128),
                y: Math.floor(client.playerEcs.getY(index) / 128),
            };
            const rawPlane = client.playerEcs.getLevel(index);
            return { ...tile, plane: resolveRoofReferencePlane(
                host.mapManager,
                resolveBridgePromotedPlane(host.mapManager, rawPlane, tile),
                tile,
            ) };
        },
        get playerPlane() {
            const tile = host.getPlayerTileXY();
            return resolveRoofReferencePlane(host.mapManager, host.getPlayerBasePlane(), tile);
        },
        hoverTile: () => pickRoofHover(host),
        tileFlags: (x, y, plane) => getTileRenderFlagAt(host.mapManager, plane, x, y),
        roofModelAt(x, y, floor) {
            const map = host.mapManager.getMapForWorldTile(x, y);
            if (!map || map.farOnly) return false;
            const localX = x - map.getRenderBaseTileX();
            const localY = y - map.getRenderBaseTileY();
            for (let plane = floor; plane < Scene.MAX_LEVELS; plane++) {
                if (map.getLocTypeRotsAtLocal(plane, localX, localY).some(typeRot => isRoofLocModelType(typeRot & 0x3f))) {
                    return true;
                }
            }
            return false;
        },
    });
}

function pickRoofHover(host: WebGLOsrsRendererHost): RoofTile | undefined {
    const client = host.osrsClient;
    const input = client.inputManager;
    const x = input.getInteractionMouseX();
    const y = input.getInteractionMouseY();
    if (x < 0 || y < 0 || (input.isPointerLock() && !input.hasInteractionPointerOverride()) ||
        !client.camera.containsScreenPoint(x, y) || host.isMouseInUIRegion(x, y) ||
        client.isPointOverWidget(x, y)) return undefined;

    const ray = host.screenToRay(x, y);
    if (!ray) return undefined;

    // Sample the same geometry before and after hiding it, so a stationary pointer stays put.
    const terrain = pickSceneTerrain(host, ray, true);
    const loc = host.sceneRaycaster?.raycast(ray, {
        roofHover: true,
        locPlaneLimit: Scene.MAX_LEVELS - 1,
        maxDistance: terrain?.t,
        maxHits: 1,
    })[0];
    if (loc?.tileX !== undefined && loc.tileY !== undefined && loc.locLevel !== undefined) {
        return { x: loc.tileX, y: loc.tileY, plane: loc.locLevel };
    }
    return terrain && { x: terrain.tileX, y: terrain.tileY, plane: terrain.plane };
}
