export interface VisualSceneryMorph {
    varbit: number;
    varp: number;
    /** Title scenery IDs. The last entry is the fallback and -1 represents an invisible state. */
    locIds: number[];
}

/** Visual fields only. Object identity, footprint, actions and collision stay in the game cache. */
export interface VisualObject {
    id: number;
    models: number[][];
    types?: number[];
    /** Source-authored default for the visual mesh, resolved through the visual sequence loader. */
    visualSequenceId?: number;
    recolorFrom: number[];
    recolorTo: number[];
    retextureFrom: number[];
    retextureTo: number[];
    modelSizeX: number;
    modelSizeHeight: number;
    modelSizeY: number;
    offsetX: number;
    offsetHeight: number;
    offsetY: number;
    isRotated: boolean;
    ambient: number;
    contrast: number;
    mergeNormals: boolean;
    contouredGround: number;
    contourGroundType: number;
    contourGroundParam: number;
    /** Authored geometry for a title preview placement, outside the live object namespace. */
    titlePlacement?: {
        sizeX: number; sizeY: number; clipped: boolean; decorDisplacement: number; seqRandomStart: boolean;
        morph?: VisualSceneryMorph;
        /** The source definition is a static, noninteractive and nonblocking floor decoration. */
        staticFloorDecoration?: boolean;
    };
}

export const TITLE_SCENERY_NAMESPACE = 0x100000;

/** Native model references do not overlap OSRS cache or server-authored model ids. */
export const VISUAL_MODEL_NAMESPACE = 0x10000000;

export function visualModelId(nativeId: number): number {
    if (!Number.isSafeInteger(nativeId) || nativeId < 0 || nativeId >= VISUAL_MODEL_NAMESPACE) {
        throw new Error(`Unsupported native model id ${nativeId}`);
    }
    return VISUAL_MODEL_NAMESPACE + nativeId;
}
