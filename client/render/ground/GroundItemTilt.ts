import type { TileFlagMapSquare } from "../../game/scene/TileRenderFlags";
import { interpolateTerrainHeight } from "../../game/scene/BridgeHeightSampler";
import { Model } from "../../rs/model/Model";
import { Scene } from "../../rs/scene/Scene";

type HeightMap = { borderSize?: number; heightMapSize?: number; heightMapData?: Int16Array };

/** Keeps an item's underside clear of the depth-tested ground, as GROUND_SNAP_LIFT does. */
const GROUND_LIFT = 1;

/** The ground heights of a tile's south-west, south-east, north-west and north-east corners. */
type TileCorners = readonly [sw: number, se: number, nw: number, ne: number];

function tileCornerHeights(
    map: TileFlagMapSquare & HeightMap,
    plane: number,
    localX: number,
    localY: number,
): TileCorners | undefined {
    const { heightMapData: data, heightMapSize: size } = map;
    if (!data || !size) return undefined;
    const x = localX + (map.borderSize ?? 0), y = localY + (map.borderSize ?? 0);
    if (x < 0 || y < 0 || x + 1 >= size || y + 1 >= size) return undefined;
    const at = (cx: number, cy: number) =>
        (data[plane * size * size + cy * size + cx] || 0) * Scene.UNITS_TILE_HEIGHT_BASIS;
    return [at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1)];
}

/**
 * An item on sloped ground leans with it: native turns the model so its up direction is the
 * tile's (the mean of its two triangles' normals; GroundItemPile.updateItemPile sets it and
 * TileItem.getModel turns the model). Returns the model itself on a level tile.
 */
export function tiltModelToGround(model: Model, [sw, se, nw, ne]: TileCorners): Model {
    if (sw === se && sw === nw && sw === ne) return model;
    // Heights are positive here and model y points down, so the ground rises against y.
    const riseX = (se - sw + ne - nw) / 256, riseZ = (nw - sw + ne - se) / 256;
    const length = Math.sqrt(riseX * riseX + 1 + riseZ * riseZ);
    // Up is (0, -1, 0); its rotation onto the ground's normal n, by Rodrigues' formula with
    // w = up x n.
    const nx = -riseX / length, ny = -1 / length, nz = -riseZ / length;
    const wx = -nz, wz = nx, k = 1 / (1 - ny);
    const centre = interpolateTerrainHeight(sw, se, nw, ne, 0.5, 0.5);
    const tilted = Model.copyAnimated(model, true, true);
    for (let i = 0; i < tilted.verticesCount; i++) {
        const x = model.verticesX[i], y = model.verticesY[i], z = model.verticesZ[i];
        const along = (wx * x + wz * z) * k;
        const outX = -ny * x - wz * y + wx * along;
        const outY = -ny * y + wz * x - wx * z;
        const outZ = -ny * z + wx * y + wz * along;
        // The ground is painted before the item, so no part of the item may sink into it here.
        const onTileX = Math.min(1, Math.max(0, outX / 128 + 0.5));
        const onTileZ = Math.min(1, Math.max(0, outZ / 128 + 0.5));
        const ground = centre - interpolateTerrainHeight(sw, se, nw, ne, onTileX, onTileZ) - GROUND_LIFT;
        tilted.verticesX[i] = Math.round(outX);
        tilted.verticesY[i] = Math.round(Math.min(outY, ground));
        tilted.verticesZ[i] = Math.round(outZ);
    }
    return tilted;
}

/** How a ground item rests on its tile: how high (on a table), and its model as it lies there. */
export function restGroundItemModel(
    map: TileFlagMapSquare | undefined,
    model: Model,
    plane: number,
    localX: number,
    localY: number,
): { model: Model; surfaceHeight: number } {
    const surfaceHeight = map?.getObjSurfaceHeight?.(plane, localX, localY) ?? 0;
    // On a table an item lies level; on the ground it leans with the slope.
    const corners = map && surfaceHeight === 0 ? tileCornerHeights(map, plane, localX, localY) : undefined;
    return { model: corners ? tiltModelToGround(model, corners) : model, surfaceHeight };
}
