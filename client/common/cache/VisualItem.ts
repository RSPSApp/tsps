/** Native item appearance. Equipment rules, actions and item links stay in the target cache. */
export interface VisualItem {
    id: number;
    model: number;
    maleModel: number;
    maleModel1: number;
    maleModel2: number;
    femaleModel: number;
    femaleModel1: number;
    femaleModel2: number;
    maleHeadModel: number;
    maleHeadModel2: number;
    femaleHeadModel: number;
    femaleHeadModel2: number;
    zoom2d: number;
    xan2d: number;
    yan2d: number;
    zan2d: number;
    offsetX2d: number;
    offsetY2d: number;
    resizeX: number;
    resizeY: number;
    resizeZ: number;
    ambient: number;
    contrast: number;
    manwearXOff: number;
    manwearYOff: number;
    manwearZOff: number;
    womanwearXOff: number;
    womanwearYOff: number;
    womanwearZOff: number;
    recolorFrom: number[];
    recolorTo: number[];
    retextureFrom: number[];
    retextureTo: number[];
}

export const VISUAL_ITEM_MODEL_FIELDS = ["model", "maleModel", "maleModel1", "maleModel2", "femaleModel", "femaleModel1",
    "femaleModel2", "maleHeadModel", "maleHeadModel2", "femaleHeadModel", "femaleHeadModel2"] as const;

export const VISUAL_ITEM_SCALAR_FIELDS = ["zoom2d", "xan2d", "yan2d", "zan2d", "offsetX2d", "offsetY2d", "resizeX", "resizeY", "resizeZ",
    "ambient", "contrast", "manwearXOff", "manwearYOff", "manwearZOff", "womanwearXOff", "womanwearYOff", "womanwearZOff"] as const;
