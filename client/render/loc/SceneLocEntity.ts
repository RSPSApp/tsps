import { SceneLoc } from "../../rs/scene/SceneLoc";
import { SceneTileModel } from "../../rs/scene/SceneTileModel";
import { LocEntity } from "../../rs/scene/entity/LocEntity";
import { ModelInfo } from "../buffer/SceneBuffer";

export type SceneLocEntity = {
    entity: LocEntity;
    sceneLoc: SceneLoc;
    lowDetail: boolean;
    /** On a floor decoration, the ground of its tile, which it is fitted to when it shows a still model. */
    decoratedFloor?: SceneTileModel;
    weatherCanopy?: boolean;
    preparedOrigin?: { tileX: number; tileY: number; shape: number };
} & ModelInfo;
