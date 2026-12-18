/** Body-kit rendering references. Selection and body-part metadata remain in the OSRS cache. */
export interface VisualKit {
    id: number;
    modelIds: number[];
    ifModelIds: number[];
    recolorFrom: number[];
    recolorTo: number[];
    retextureFrom: number[];
    retextureTo: number[];
}
