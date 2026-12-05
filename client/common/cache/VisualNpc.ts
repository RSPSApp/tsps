/** Native NPC appearance only. Combat, actions, movement and transforms remain authoritative. */
export interface VisualNpc {
    id: number;
    modelIds: number[];
    visualIdleSequenceId?: number;
    visualWalkSequenceId?: number;
    chatheadModelIds: number[];
    modelOffsets?: Array<[number, number, number] | null>;
    recolorFrom: number[];
    recolorTo: number[];
    retextureFrom: number[];
    retextureTo: number[];
    widthScale: number;
    heightScale: number;
    ambient: number;
    contrast: number;
}
