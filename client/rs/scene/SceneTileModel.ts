import {
    INVALID_HSL_COLOR,
    adjustOverlayLight,
    adjustUnderlayLight,
    mixHsl,
    packHsl,
    unpackHue,
    unpackLuminance,
    unpackSaturation,
} from "../util/ColorUtil";

const TILE_SIZE = 128;
const HALF_TILE_SIZE = TILE_SIZE / 2;
const QUARTER_TILE_SIZE = TILE_SIZE / 4;
const THREE_QTR_TILE_SIZE = (TILE_SIZE * 3) / 4;

const tileShapeVertexIndices = [
    [1, 3, 5, 7],
    [1, 3, 5, 7],
    [1, 3, 5, 7],
    [1, 3, 5, 7, 6],
    [1, 3, 5, 7, 6],
    [1, 3, 5, 7, 6],
    [1, 3, 5, 7, 6],
    [1, 3, 5, 7, 2, 6],
    [1, 3, 5, 7, 2, 8],
    [1, 3, 5, 7, 2, 8],
    [1, 3, 5, 7, 11, 12],
    [1, 3, 5, 7, 11, 12],
    [1, 3, 5, 7, 13, 14],
];

const tileShapeFaces = [
    [0, 1, 2, 3, 0, 0, 1, 3],
    [1, 1, 2, 3, 1, 0, 1, 3],
    [0, 1, 2, 3, 1, 0, 1, 3],
    [0, 0, 1, 2, 0, 0, 2, 4, 1, 0, 4, 3],
    [0, 0, 1, 4, 0, 0, 4, 3, 1, 1, 2, 4],
    [0, 0, 4, 3, 1, 0, 1, 2, 1, 0, 2, 4],
    [0, 1, 2, 4, 1, 0, 1, 4, 1, 0, 4, 3],
    [0, 4, 1, 2, 0, 4, 2, 5, 1, 0, 4, 5, 1, 0, 5, 3],
    [0, 4, 1, 2, 0, 4, 2, 3, 0, 4, 3, 5, 1, 0, 4, 5],
    [0, 0, 4, 5, 1, 4, 1, 2, 1, 4, 2, 3, 1, 4, 3, 5],
    [0, 0, 1, 5, 0, 1, 4, 5, 0, 1, 2, 4, 1, 0, 5, 3, 1, 5, 4, 3, 1, 4, 2, 3],
    [1, 0, 1, 5, 1, 1, 4, 5, 1, 1, 2, 4, 0, 0, 5, 3, 0, 5, 4, 3, 0, 4, 2, 3],
    [1, 0, 5, 4, 1, 0, 1, 5, 0, 0, 4, 3, 0, 4, 5, 3, 0, 5, 2, 3, 0, 1, 2, 5],
];

type SceneTileFace = {
    isOverlay: boolean;
    /** Keep this hidden face available for picking, without filling it above model water. */
    waterFillsGap?: true;
    vertices: [SceneTileVertex, SceneTileVertex, SceneTileVertex];
};

export type SceneTileVertex = {
    x: number;
    y: number;
    z: number;
    hsl: number;
    visualHsl?: number;
    visualLight?: number;
    u: number;
    v: number;
    textureId: number;
};

type SceneTileBlendVertex = SceneTileVertex & { alpha: number };
export type SceneTileBlendFace = [SceneTileBlendVertex, SceneTileBlendVertex, SceneTileBlendVertex];

export type TileCorners = readonly [number, number, number, number];

export function interpolateTileCorners([sw, se, ne, nw]: TileCorners, x: number, z: number): number {
    const south = sw + (se - sw) * x;
    const north = nw + (ne - nw) * x;
    return south + (north - south) * z;
}

function interpolateTileHsl([sw, se, ne, nw]: TileCorners, x: number, z: number): number {
    const hue = unpackHue(sw);
    const hueOffset = (hsl: number) => ((unpackHue(hsl) - hue + 32) & 63) - 32;
    const hueAtVertex = Math.trunc(hue + interpolateTileCorners([0, hueOffset(se), hueOffset(ne), hueOffset(nw)], x, z));
    const saturation = interpolateTileCorners([unpackSaturation(sw), unpackSaturation(se), unpackSaturation(ne), unpackSaturation(nw)], x, z);
    const luminance = interpolateTileCorners([unpackLuminance(sw), unpackLuminance(se), unpackLuminance(ne), unpackLuminance(nw)], x, z);
    return ((hueAtVertex & 63) << 10) | (Math.trunc(saturation) << 7) | Math.trunc(luminance);
}

export class SceneTileModel {
    underlayId = 0;
    overlayId = 0;
    /** On a floor-hole pit: the rim height and the pit bottom (terrain y grows downwards). */
    floorHoleRimY?: number;
    floorHoleBottomY?: number;
    underlayHslSw: number;
    underlayHslSe: number;
    underlayHslNe: number;
    underlayHslNw: number;

    overlayHslSw: number;
    overlayHslSe: number;
    overlayHslNe: number;
    overlayHslNw: number;

    overlayMinimapHslSw: number;
    overlayMinimapHslSe: number;
    overlayMinimapHslNe: number;
    overlayMinimapHslNw: number;

    /** Model vertices of the tile shape (4 to 6). */
    readonly vertexCount: number;
    /** Whether a face has the invisible colour (hidden, or textured over an invisible overlay). */
    readonly hasInvalidFaceColor: boolean;

    faces: SceneTileFace[] = [];
    /** Presentation-only material transitions. Terrain picking uses the original faces. */
    visualBlendFaces?: SceneTileBlendFace[];
    visualUnderlayHsls?: TileCorners;
    // Faces with an invisible overlay colour and no texture. They are never
    // rendered, but stay click-testable like every face of a drawn tile model
    // (invisible bridge decks rely on this).
    hiddenFaces: SceneTileFace[] = [];
    /** A renderable dark pit added to a tile without floor underlay or overlay. */
    isFloorHole?: boolean;
    // This can be less than faces.length due to hidden faces
    normalFaceCount: number;

    /** Apply optional cache-provided textures to each surface without changing tile geometry or picking. */
    applySurfaceTextures(underlay?: { id: number; size: number }, overlay?: { id: number; size: number }): void {
        if (!underlay && !overlay) return;
        const originX = this.originTileX * TILE_SIZE, originZ = this.tileZ * TILE_SIZE;
        // Hidden faces stay hidden. Their cutouts and invisible bridge picking are gameplay data.
        for (const face of this.faces) {
            const surface = face.isOverlay ? overlay : underlay;
            if (!surface) continue;
            for (const vertex of face.vertices) {
                vertex.textureId = surface.id;
                // Preserve world-stable phase, but keep each triangle in the packed UV range.
                // Wrapping each vertex separately would interpolate across the wrong texture seam.
                vertex.u = vertex.x / surface.size - Math.floor(originX / surface.size);
                vertex.v = vertex.z / surface.size - Math.floor(originZ / surface.size);
            }
        }
    }

    /** Preserve the imported floor palette alongside the ordinary textured-face light. */
    applyVisualFloorTint(lights: TileCorners, underlayHsls?: TileCorners, overlayHsl?: number): void {
        if (underlayHsls) this.visualUnderlayHsls = underlayHsls;
        const originX = this.originTileX * TILE_SIZE, originZ = this.tileZ * TILE_SIZE;
        for (const face of this.faces) {
            const tint = face.isOverlay ? overlayHsl : underlayHsls;
            if (tint === undefined) continue;
            for (const vertex of face.vertices) {
                const x = (vertex.x - originX) / TILE_SIZE, z = (vertex.z - originZ) / TILE_SIZE;
                const light = Math.max(0, Math.trunc(interpolateTileCorners(lights, x, z)));
                // Interior shape vertices use the same packed HSL carrier as the corners.
                const hsl = typeof tint === "number" ? tint : interpolateTileHsl(tint, x, z);
                vertex.visualHsl = adjustOverlayLight(hsl, light);
                vertex.visualLight = light;
            }
        }
    }

    constructor(
        readonly shape: number,
        readonly rotation: number,
        readonly textureId: number,
        private readonly originTileX: number,
        private readonly tileZ: number,
        heightSw: number,
        heightSe: number,
        heightNe: number,
        heightNw: number,
        readonly lightSw: number,
        readonly lightSe: number,
        readonly lightNe: number,
        readonly lightNw: number,
        readonly blendUnderlayHslSw: number,
        readonly blendUnderlayHslSe: number,
        readonly blendUnderlayHslNe: number,
        readonly blendUnderlayHslNw: number,
        readonly overlayHsl: number,
        readonly overlayMinimapHsl: number,
        readonly underlayRgb: number,
        readonly overlayRgb: number,
    ) {
        this.shape = shape;
        this.rotation = rotation;

        const underlayHslSw = (this.underlayHslSw = adjustUnderlayLight(
            blendUnderlayHslSw,
            lightSw,
        ));
        const underlayHslSe = (this.underlayHslSe = adjustUnderlayLight(
            blendUnderlayHslSe,
            lightSe,
        ));
        const underlayHslNe = (this.underlayHslNe = adjustUnderlayLight(
            blendUnderlayHslNe,
            lightNe,
        ));
        const underlayHslNw = (this.underlayHslNw = adjustUnderlayLight(
            blendUnderlayHslNw,
            lightNw,
        ));


        const overlayHslSw = (this.overlayHslSw = adjustOverlayLight(overlayHsl, lightSw));
        const overlayHslSe = (this.overlayHslSe = adjustOverlayLight(overlayHsl, lightSe));
        const overlayHslNe = (this.overlayHslNe = adjustOverlayLight(overlayHsl, lightNe));
        const overlayHslNw = (this.overlayHslNw = adjustOverlayLight(overlayHsl, lightNw));

        (this.overlayMinimapHslSw = adjustOverlayLight(
            overlayMinimapHsl,
            lightSw,
        ));
        (this.overlayMinimapHslSe = adjustOverlayLight(
            overlayMinimapHsl,
            lightSe,
        ));
        (this.overlayMinimapHslNe = adjustOverlayLight(
            overlayMinimapHsl,
            lightNe,
        ));
        (this.overlayMinimapHslNw = adjustOverlayLight(
            overlayMinimapHsl,
            lightNw,
        ));

        this.underlayRgb = underlayRgb;
        this.overlayRgb = overlayRgb;

        const vertexIndices = tileShapeVertexIndices[shape];
        const vertexCount = (this.vertexCount = vertexIndices.length);
        // Per-vertex values live in module scratch: a tile keeps only its faces.
        const vertexX = SCRATCH_X, vertexY = SCRATCH_Y, vertexZ = SCRATCH_Z;
        const underlayHsls = SCRATCH_UNDERLAY, overlayHsls = SCRATCH_OVERLAY;
        const tileX = this.originTileX * TILE_SIZE;
        const tileY = this.tileZ * TILE_SIZE;

        for (let i = 0; i < vertexCount; i++) {
            let vertexIndex = vertexIndices[i];
            if ((vertexIndex & 1) === 0 && vertexIndex <= 8) {
                vertexIndex = ((vertexIndex - rotation - rotation - 1) & 7) + 1;
            }

            if (vertexIndex > 8 && vertexIndex <= 12) {
                vertexIndex = ((vertexIndex - 9 - rotation) & 3) + 9;
            }

            if (vertexIndex > 12 && vertexIndex <= 16) {
                vertexIndex = ((vertexIndex - 13 - rotation) & 3) + 13;
            }

            let vertX = 0;
            let vertZ = 0;
            let vertY = 0;
            let vertUnderlayHsl = 0;
            let vertOverlayHsl = 0;

            if (vertexIndex === 1) {
                vertX = tileX;
                vertZ = tileY;
                vertY = heightSw;
                vertUnderlayHsl = underlayHslSw;
                vertOverlayHsl = overlayHslSw;
            } else if (vertexIndex === 2) {
                vertX = tileX + HALF_TILE_SIZE;
                vertZ = tileY;
                vertY = (heightSe + heightSw) >> 1;
                vertUnderlayHsl = mixHsl(underlayHslSe, underlayHslSw);
                vertOverlayHsl = (overlayHslSe + overlayHslSw) >> 1;
            } else if (vertexIndex === 3) {
                vertX = tileX + TILE_SIZE;
                vertZ = tileY;
                vertY = heightSe;
                vertUnderlayHsl = underlayHslSe;
                vertOverlayHsl = overlayHslSe;
            } else if (vertexIndex === 4) {
                vertX = tileX + TILE_SIZE;
                vertZ = tileY + HALF_TILE_SIZE;
                vertY = (heightNe + heightSe) >> 1;
                vertUnderlayHsl = mixHsl(underlayHslSe, underlayHslNe);
                vertOverlayHsl = (overlayHslSe + overlayHslNe) >> 1;
            } else if (vertexIndex === 5) {
                vertX = tileX + TILE_SIZE;
                vertZ = tileY + TILE_SIZE;
                vertY = heightNe;
                vertUnderlayHsl = underlayHslNe;
                vertOverlayHsl = overlayHslNe;
            } else if (vertexIndex === 6) {
                vertX = tileX + HALF_TILE_SIZE;
                vertZ = tileY + TILE_SIZE;
                vertY = (heightNe + heightNw) >> 1;
                vertUnderlayHsl = mixHsl(underlayHslNw, underlayHslNe);
                vertOverlayHsl = (overlayHslNw + overlayHslNe) >> 1;
            } else if (vertexIndex === 7) {
                vertX = tileX;
                vertZ = tileY + TILE_SIZE;
                vertY = heightNw;
                vertUnderlayHsl = underlayHslNw;
                vertOverlayHsl = overlayHslNw;
            } else if (vertexIndex === 8) {
                vertX = tileX;
                vertZ = tileY + HALF_TILE_SIZE;
                vertY = (heightNw + heightSw) >> 1;
                vertUnderlayHsl = mixHsl(underlayHslNw, underlayHslSw);
                vertOverlayHsl = (overlayHslNw + overlayHslSw) >> 1;
            } else if (vertexIndex === 9) {
                vertX = tileX + HALF_TILE_SIZE;
                vertZ = tileY + QUARTER_TILE_SIZE;
                vertY = (heightSe + heightSw) >> 1;
                vertUnderlayHsl = mixHsl(underlayHslSe, underlayHslSw);
                vertOverlayHsl = (overlayHslSe + overlayHslSw) >> 1;
            } else if (vertexIndex === 10) {
                vertX = tileX + THREE_QTR_TILE_SIZE;
                vertZ = tileY + HALF_TILE_SIZE;
                vertY = (heightNe + heightSe) >> 1;
                vertUnderlayHsl = mixHsl(underlayHslSe, underlayHslNe);
                vertOverlayHsl = (overlayHslSe + overlayHslNe) >> 1;
            } else if (vertexIndex === 11) {
                vertX = tileX + HALF_TILE_SIZE;
                vertZ = tileY + THREE_QTR_TILE_SIZE;
                vertY = (heightNe + heightNw) >> 1;
                vertUnderlayHsl = mixHsl(underlayHslNw, underlayHslNe);
                vertOverlayHsl = (overlayHslNw + overlayHslNe) >> 1;
            } else if (vertexIndex === 12) {
                vertX = tileX + QUARTER_TILE_SIZE;
                vertZ = tileY + HALF_TILE_SIZE;
                vertY = (heightNw + heightSw) >> 1;
                vertUnderlayHsl = mixHsl(underlayHslNw, underlayHslSw);
                vertOverlayHsl = (overlayHslNw + overlayHslSw) >> 1;
            } else if (vertexIndex === 13) {
                vertX = tileX + QUARTER_TILE_SIZE;
                vertZ = tileY + QUARTER_TILE_SIZE;
                vertY = heightSw;
                vertUnderlayHsl = underlayHslSw;
                vertOverlayHsl = overlayHslSw;
            } else if (vertexIndex === 14) {
                vertX = tileX + THREE_QTR_TILE_SIZE;
                vertZ = tileY + QUARTER_TILE_SIZE;
                vertY = heightSe;
                vertUnderlayHsl = underlayHslSe;
                vertOverlayHsl = overlayHslSe;
            } else if (vertexIndex === 15) {
                vertX = tileX + THREE_QTR_TILE_SIZE;
                vertZ = tileY + THREE_QTR_TILE_SIZE;
                vertY = heightNe;
                vertUnderlayHsl = underlayHslNe;
                vertOverlayHsl = overlayHslNe;
            } else {
                vertX = tileX + QUARTER_TILE_SIZE;
                vertZ = tileY + THREE_QTR_TILE_SIZE;
                vertY = heightNw;
                vertUnderlayHsl = underlayHslNw;
                vertOverlayHsl = overlayHslNw;
            }

            vertexX[i] = vertX;
            vertexY[i] = vertY;
            vertexZ[i] = vertZ;
            underlayHsls[i] = vertUnderlayHsl;
            overlayHsls[i] = vertOverlayHsl;
        }

        const tileFaces = tileShapeFaces[shape];
        const faceCount = tileFaces.length / 4;
        this.normalFaceCount = faceCount;

        // Faces that share a corner on the same side (underlay or overlay) share its vertex object.
        const shared = SCRATCH_VERTICES;
        shared.fill(undefined);
        const corner = (index: number, isOverlay: boolean): SceneTileVertex => {
            const slot = index * 2 + (isOverlay ? 1 : 0);
            return shared[slot] ??= {
                x: vertexX[index],
                y: vertexY[index],
                z: vertexZ[index],
                hsl: (isOverlay ? overlayHsls : underlayHsls)[index],
                u: (vertexX[index] - tileX) / TILE_SIZE,
                v: (vertexZ[index] - tileY) / TILE_SIZE,
                textureId: isOverlay ? textureId : -1,
            };
        };

        let hasInvalidFaceColor = false;
        let tileFaceIndex = 0;
        for (let i = 0; i < faceCount; i++) {
            const isOverlay = tileFaces[tileFaceIndex++] === 1;
            let a = tileFaces[tileFaceIndex++];
            let b = tileFaces[tileFaceIndex++];
            let c = tileFaces[tileFaceIndex++];

            if (a < 4) {
                a = (a - rotation) & 3;
            }

            if (b < 4) {
                b = (b - rotation) & 3;
            }

            if (c < 4) {
                c = (c - rotation) & 3;
            }

            const invalidColor = (isOverlay ? overlayHsls : underlayHsls)[a] === INVALID_HSL_COLOR;
            if (invalidColor) hasInvalidFaceColor = true;
            const isHiddenFace = invalidColor && (!isOverlay || textureId === -1);

            (isHiddenFace ? this.hiddenFaces : this.faces).push({
                isOverlay,
                vertices: [corner(a, isOverlay), corner(b, isOverlay), corner(c, isOverlay)],
            });
        }
        this.hasInvalidFaceColor = hasInvalidFaceColor;
    }
}

const SCRATCH_X = new Int32Array(6);
const SCRATCH_Y = new Int32Array(6);
const SCRATCH_Z = new Int32Array(6);
const SCRATCH_UNDERLAY = new Float64Array(6);
const SCRATCH_OVERLAY = new Float64Array(6);
const SCRATCH_VERTICES: (SceneTileVertex | undefined)[] = new Array(12).fill(undefined);

/** Tile-relative [x, y] of each model vertex index, 0-1 with y pointing north. */
const TILE_VERTEX_POSITIONS: readonly (readonly [number, number])[] = [
    [0, 0],
    [0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5],
    [0.5, 0.25], [0.75, 0.5], [0.5, 0.75], [0.25, 0.5],
    [0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75],
];

/**
 * The overlay part of a tile shape as triangles, resolving rotation the way the constructor does.
 * Takes the shape as stored in terrain data, which is one below the model's own shape index.
 */
export function getOverlayShapeTriangles(
    overlayShape: number,
    rotation: number,
): [number, number][][] {
    const vertices = tileShapeVertexIndices[overlayShape + 1].map((index) => {
        if ((index & 1) === 0 && index <= 8) return ((index - rotation - rotation - 1) & 7) + 1;
        if (index > 8 && index <= 12) return ((index - 9 - rotation) & 3) + 9;
        if (index > 12 && index <= 16) return ((index - 13 - rotation) & 3) + 13;
        return index;
    });
    const faces = tileShapeFaces[overlayShape + 1];
    const triangles: [number, number][][] = [];
    for (let i = 0; i < faces.length; i += 4) {
        if (faces[i] !== 1) continue;
        triangles.push(faces.slice(i + 1, i + 4).map((face) => {
            const [x, y] = TILE_VERTEX_POSITIONS[vertices[face < 4 ? (face - rotation) & 3 : face]];
            return [x, y] as [number, number];
        }));
    }
    return triangles;
}
