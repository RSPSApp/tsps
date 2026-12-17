import { getBridgeLinkedBelow } from "../../game/scene/BridgeTiles";
import type { HdGroundBlend } from "../../game/plugins/hd/HdGroundBlend";
import type { Scene } from "../../rs/scene/Scene";
import type { SceneBuffer } from "../buffer/SceneBuffer";

/** RLHD SceneUploader.processGapTile (828a758, BSD-2-Clause). Only emits color/shadow geometry. */
export function addHdTerrainGapTile(buffer: SceneBuffer, scene: Scene, x: number, z: number, offset: number, blend?: HdGroundBlend): void {
    if (x <= 0 || z <= 0 || x >= scene.sizeX - 1 || z >= scene.sizeY - 1) return;

    let tile = scene.tiles[0][x][z];
    if (tile?.skipRender || tile?.waterFillsFloorHole) return;
    let model = tile?.tileModel;
    if (!model || model.isFloorHole || (model.shape <= 1 && !model.faces.length)) {
        const bridge = getBridgeLinkedBelow(tile);
        if (bridge && !bridge.skipRender) {
            if (bridge.waterFillsFloorHole) return;
            tile = bridge;
            model = bridge.tileModel;
        }
    }

    const vertex = (vx: number, vy: number, vz: number) =>
        buffer.vertexBuf.addVertex(vx + offset, vy, vz + offset, 0, 255, 0, 0, -1);
    if (model && !model.isFloorHole && model.shape > 1) {
        for (const face of model.hiddenFaces) {
            if (face.waterFillsGap) continue;
            const shore = blend?.shorelineFace(face);
            if (shore && tile) buffer.addTerrainFace(tile, shore.vertices, shore.recipe, offset, offset, blend, 0);
            else for (const point of face.vertices) buffer.indices.push(vertex(point.x, point.y, point.z));
        }
        return;
    }
    if (model?.faces.length && !model.isFloorHole) return;

    // On an empty tile, use the four corner heights from its render plane.
    const heights = scene.tileHeights[tile?.originalLevel ?? 0];
    const left = x * 128, right = left + 128, bottom = z * 128, top = bottom + 128;
    const sw = vertex(left, heights[x][z], bottom);
    const se = vertex(right, heights[x + 1][z], bottom);
    const ne = vertex(right, heights[x + 1][z + 1], top);
    const nw = vertex(left, heights[x][z + 1], top);
    buffer.indices.push3(ne, nw, se);
    buffer.indices.push3(sw, se, nw);
}
