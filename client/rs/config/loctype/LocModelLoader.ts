import { nextSequenceFrame } from "../../model/seq/FrameInterpolation";
import { Model } from "../../model/Model";
import { ModelData } from "../../model/ModelData";
import { ModelLoader } from "../../model/ModelLoader";
import { SeqFrameLoader } from "../../model/seq/SeqFrameLoader";
import { SkeletalSeqLoader } from "../../model/skeletal/SkeletalSeqLoader";
import { TextureLoader } from "../../texture/TextureLoader";
import { SeqType } from "../seqtype/SeqType";
import { SeqTypeLoader } from "../seqtype/SeqTypeLoader";
import { LocModelType } from "./LocModelType";
import { LocType } from "./LocType";
import { LocTypeLoader } from "./LocTypeLoader";

export type ContourGroundInfo = {
    type: number;
    param: number;
    heightMap: Int32Array[];
    heightMapAbove: Int32Array[] | undefined;
    entityX: number;
    entityY: number;
    entityZ: number;
};

export class LocModelLoader {
    static mergeLocModelsCache: ModelData[] = new Array(4);

    modelDataCache: Map<number, ModelData>;
    entityCache: Map<number, Model | ModelData>;
    modelCache: Map<number, Model>;

    constructor(
        readonly locTypeLoader: LocTypeLoader,
        readonly modelLoader: ModelLoader,
        readonly textureLoader: TextureLoader,
        readonly seqTypeLoader: SeqTypeLoader,
        readonly seqFrameLoader: SeqFrameLoader,
        readonly skeletalSeqLoader: SkeletalSeqLoader | undefined,
        readonly nativeWorldLighting = false,
    ) {
        this.modelDataCache = new Map();
        this.entityCache = new Map();
        this.modelCache = new Map();
    }

    getModelData(id: number, mirrored: boolean): ModelData | undefined {
        // Model ids may exceed 16 bits, including imported visual aliases.
        const key = id * 2 + Number(mirrored);
        let model = this.modelDataCache.get(key);
        if (!model) {
            model = this.modelLoader.getModel(id);
            if (model) {
                if (mirrored) {
                    model.mirror();
                }
                this.modelDataCache.set(key, model);
            }
        }

        return model;
    }

    getLocModelData(locType: LocType, type: LocModelType, rotation: number): ModelData | undefined {
        let model: ModelData | undefined;
        let missingModel = false;
        const isMirrored = locType.isRotated || (type === LocModelType.WALL_CORNER && rotation > 3);
        if (!locType.types) {
            if (type !== LocModelType.NORMAL) {
                return undefined;
            }

            if (!locType.models || locType.models.length === 0) {
                return undefined;
            }

            // const isMirrored = locType.isRotated;

            const modelCount = locType.models[0].length;

            for (let i = 0; i < modelCount; i++) {
                const modelId = locType.models[0][i];

                model = this.getModelData(modelId, isMirrored);
                if (!model) {
                    // Queue every part in this pass instead of one network round trip per part.
                    missingModel = true;
                    continue;
                }

                if (modelCount > 1) {
                    LocModelLoader.mergeLocModelsCache[i] = model;
                }
            }

            if (missingModel) return undefined;
            if (modelCount > 1) {
                model = ModelData.merge(LocModelLoader.mergeLocModelsCache, modelCount);
            }
        } else {
            let index = -1;

            for (let i = 0; i < locType.types.length; i++) {
                if (locType.types[i] === type) {
                    index = i;
                    break;
                }
            }

            if (index === -1) {
                return undefined;
            }

            // const isMirrored = locType.isRotated !== rotation > 3;

            const modelIds = locType.models[index];
            const modelCount = modelIds.length;
            for (let i = 0; i < modelCount; i++) {
                const modelId = modelIds[i];

                model = this.getModelData(modelId, isMirrored);
                if (!model) {
                    // Queue every part in this pass instead of one network round trip per part.
                    missingModel = true;
                    continue;
                }

                if (modelCount > 1) {
                    LocModelLoader.mergeLocModelsCache[i] = model;
                }
            }

            if (missingModel) return undefined;
            if (modelCount > 1) {
                model = ModelData.merge(LocModelLoader.mergeLocModelsCache, modelCount);
            }
        }

        if (!model) {
            return undefined;
        }

        const hasResize =
            locType.modelSizeX !== 128 ||
            locType.modelSizeHeight !== 128 ||
            locType.modelSizeY !== 128;

        const hasOffset =
            locType.offsetX !== 0 || locType.offsetHeight !== 0 || locType.offsetY !== 0;

        const copy = ModelData.copyFrom(
            model,
            true,
            rotation === 0 && !hasResize && !hasOffset,
            !locType.recolorFrom,
            false,
        );

        if (type === LocModelType.WALL_DECORATION_INSIDE && rotation > 3) {
            copy.rotate(256);
            copy.translate(45, 0, -45);
        }

        copy.hdUvOrientation = (rotation & 3) * 512 +
            (type === LocModelType.WALL_DECORATION_INSIDE && rotation > 3 ? 256 : 0);
        rotation &= 3;
        if (rotation === 1) {
            copy.rotate90();
        } else if (rotation === 2) {
            copy.rotate180();
        } else if (rotation === 3) {
            copy.rotate270();
        }

        if (locType.recolorFrom) {
            const retexture =
                locType.cacheInfo.game === "runescape" && locType.cacheInfo.revision <= 464;
            for (let i = 0; i < locType.recolorFrom.length; i++) {
                copy.recolor(locType.recolorFrom[i], locType.recolorTo[i]);
                if (retexture) {
                    copy.retexture(locType.recolorFrom[i], locType.recolorTo[i]);
                }
            }
        }

        if (locType.retextureFrom) {
            for (let i = 0; i < locType.retextureFrom.length; i++) {
                copy.retexture(locType.retextureFrom[i], locType.retextureTo[i]);
            }
        }

        if (hasResize) {
            copy.resize(locType.modelSizeX, locType.modelSizeHeight, locType.modelSizeY);
        }

        if (hasOffset) {
            copy.translate(locType.offsetX, locType.offsetHeight, locType.offsetY);
        }

        return copy;
    }

    getModel(
        locType: LocType,
        type: LocModelType,
        rotation: number,
        contourGroundInfo?: ContourGroundInfo,
    ): Model | ModelData | undefined {
        let key: number;
        if (locType.types) {
            key = rotation + (type << 3) + (locType.id << 10);
        } else {
            key = rotation + (locType.id << 10);
        }

        let model = this.entityCache.get(key);
        if (!model) {
            const modelData = this.getLocModelData(locType, type, rotation);
            if (!modelData) {
                return undefined;
            }

            const isDiagonal = type === LocModelType.NORMAL && rotation > 3;
            if (isDiagonal) {
                modelData.rotate(256);
                modelData.hdUvOrientation += 256;
            }

            if (!locType.mergeNormals) {
                model = modelData.light(
                    this.textureLoader,
                    locType.ambient + 64,
                    locType.contrast + 768,
                    -50,
                    -10,
                    -50,
                    this.nativeWorldLighting ? "world" : false,
                );
            } else {
                let ambient = 64;
                let constrast = 768;
                const ignoreLocLighting =
                    locType.cacheInfo.game === "runescape" && locType.cacheInfo.revision <= 445;
                if (!ignoreLocLighting) {
                    ambient += locType.ambient;
                    constrast += locType.contrast;
                }
                modelData.ambient = ambient;
                modelData.contrast = constrast;
                modelData.calculateVertexNormals();

                model = modelData;
            }

            this.entityCache.set(key, model);
        }

        if (locType.mergeNormals) {
            model = (model as ModelData).copy();
        }

        if (locType.contourGroundType !== 0 && contourGroundInfo) {
            model = model.contourGround(
                contourGroundInfo.type,
                contourGroundInfo.param,
                contourGroundInfo.heightMap,
                contourGroundInfo.heightMapAbove,
                contourGroundInfo.entityX,
                contourGroundInfo.entityY,
                contourGroundInfo.entityZ,
            );
        }

        return model;
    }

    getModelAnimated(
        locType: LocType,
        type: LocModelType,
        rotation: number,
        seqId: number,
        frame: number,
        contourGroundInfo?: ContourGroundInfo,
        frameCycle: number = 0,
        interpolate: boolean = false,
    ): Model | undefined {
        let key: number;
        if (locType.types) {
            key = rotation + (type << 3) + (locType.id << 10);
        } else {
            key = rotation + (locType.id << 10);
        }

        let model = this.modelCache.get(key);
        if (!model) {
            const modelData = this.getLocModelData(locType, type, rotation);
            if (!modelData) {
                return undefined;
            }

            model = modelData.light(
                this.textureLoader,
                locType.ambient + 64,
                locType.contrast + 768,
                -50,
                -10,
                -50,
                this.nativeWorldLighting ? "world" : false,
            );

            // ModelData.light() aliases vertex buffers. Detach before caching so later
            // rotate/animate calls cannot mutate ModelLoader-shared scenery data.
            if (model.verticesX === modelData.verticesX) {
                model = Model.copyAnimated(model, true, true);
            }

            this.modelCache.set(key, model);
        }

        if (seqId !== -1 && frame !== -1) {
            const seqType = this.seqTypeLoader.load(seqId);
            model = this.transformModel(model, seqType, frame, rotation, frameCycle, interpolate);
        }

        const isDiagonal = type === LocModelType.NORMAL && rotation > 3;
        if (isDiagonal) {
            // rotate() mutates vertex buffers in place. Hover highlights call this every
            // frame, so never apply the diagonal offset to the cached base model.
            const cached = this.modelCache.get(key);
            if (model === cached) {
                model = Model.copyAnimated(model, true, true);
            }
            model.rotate(256);
            model.hdUvOrientation += 256;
        }

        if (locType.contourGroundType !== 0 && contourGroundInfo) {
            model = model.contourGround(
                contourGroundInfo.type,
                contourGroundInfo.param,
                contourGroundInfo.heightMap,
                contourGroundInfo.heightMapAbove,
                contourGroundInfo.entityX,
                contourGroundInfo.entityY,
                contourGroundInfo.entityZ,
            );
        }

        return model;
    }

    /**
     * `frameCycle` > 0 blends that many client cycles of the way toward the next keyframe
     * (Animation Smoothing), including a valid object loop target.
     */
    transformModel(
        model: Model,
        seqType: SeqType,
        frame: number,
        rotation: number,
        frameCycle: number = 0,
        interpolate: boolean = false,
    ): Model {
        if (seqType.isSkeletalSeq()) {
            const skeletalSeq = this.skeletalSeqLoader?.load(seqType.skeletalId);
            if (!skeletalSeq) {
                return Model.copyAnimated(model, true, true);
            }
            model = Model.copyAnimated(model, !skeletalSeq.hasAlphaTransform, true);

            rotation &= 3;
            if (rotation === 1) {
                model.rotate270();
            } else if (rotation === 2) {
                model.rotate180();
            } else if (rotation === 3) {
                model.rotate90();
            }

            const duration = Math.max(1, seqType.getSkeletalDuration() | 0);
            const localFrame = Math.max(0, frame | 0) % duration;
            // cached sequences use the local frame index (no start offset at render time).
            model.animateSkeletal(skeletalSeq, localFrame | 0);

            if (rotation === 1) {
                model.rotate90();
            } else if (rotation === 2) {
                model.rotate180();
            } else if (rotation === 3) {
                model.rotate270();
            }

            return model;
        } else {
            if (!seqType.frameIds || seqType.frameIds.length === 0) {
                return model;
            }

            const seqFrame = this.seqFrameLoader.load(seqType.frameIds[frame]);
            const nextIndex = nextSequenceFrame(seqType, frame, "object");
            const nextFrame =
                seqFrame && frameCycle > 0 && nextIndex !== undefined
                    ? this.seqFrameLoader.load(seqType.frameIds[nextIndex])
                    : undefined;
            const length = nextFrame ? seqType.getFrameLength(this.seqFrameLoader, frame) | 0 : 0;
            const blend = nextFrame && length > 0 ? Math.min(1, frameCycle / length) : 0;

            if (seqFrame) {
                model = Model.copyAnimated(
                    model,
                    !seqFrame.hasAlphaTransform && !(blend && nextFrame?.hasAlphaTransform),
                    !seqFrame.hasColorTransform && !(blend && nextFrame?.hasColorTransform),
                );

                rotation &= 3;
                if (rotation === 1) {
                    model.rotate270();
                } else if (rotation === 2) {
                    model.rotate180();
                } else if (rotation === 3) {
                    model.rotate90();
                }

                if (interpolate || (blend > 0 && nextFrame)) {
                    model.animateInterpolated(seqFrame, nextFrame, blend, !!seqType.op14);
                } else {
                    model.animate(seqFrame, undefined, seqType.op14);
                }

                if (rotation === 1) {
                    model.rotate90();
                } else if (rotation === 2) {
                    model.rotate180();
                } else if (rotation === 3) {
                    model.rotate270();
                }
            }

            return model;
        }
    }

    clearCache() {
        this.modelDataCache.clear();
        this.entityCache.clear();
        this.modelCache.clear();
    }
}
