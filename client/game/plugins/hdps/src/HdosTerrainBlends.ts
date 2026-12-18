import type { OverlayFloorType } from "../../../../rs/config/floortype/OverlayFloorType";
import type { Scene } from "../../../../rs/scene/Scene";
import { interpolateTileCorners } from "../../../../rs/scene/SceneTileModel";
import type { SceneTileBlendFace, SceneTileModel, SceneTileVertex, TileCorners } from "../../../../rs/scene/SceneTileModel";
import type { TerrainPaint } from "../../../../rs/scene/TerrainAppearance";
import { adjustOverlayLight, packHsl } from "../../../../rs/util/ColorUtil";

const TILE = 128;
const HALF = TILE / 2;

// Ml.l selects an edge mask by native overlay shape and facing. Each edge runs
// from one tile corner to the next. A three-entry mask adds a halfway vertex.
const EDGE_MASK_INDEX = [
    [1, 1, 1, 1], [4, 1, 1, 5], [6, 1, 5, 0], [7, 0, 4, 1],
    [7, 2, 1, 1], [6, 1, 1, 3], [6, 1, 7, 0], [0, 6, 7, 0],
    [1, 7, 6, 1], [1, 1, 5, 4], [3, 2, 1, 1], [0, 4, 1, 5],
];
const EDGE_COVERAGE = [
    [0, 0, 0], [255, 255], [255, 0], [0, 255], [255, 0, 0], [0, 255, 0], [255, 0, 255], [0, 255, 255],
];
const DIRECTIONS = [
    { x: 0, z: 1, facing: 2 }, { x: -1, z: 0, facing: 3 },
    { x: 0, z: -1, facing: 0 }, { x: 1, z: 0, facing: 1 },
] as const;
const CORNERS = [[TILE, TILE], [0, TILE], [0, 0], [TILE, 0]] as const;

type PaintAt = (plane: number, x: number, z: number) => TerrainPaint | undefined;
type BlendPoint = { x: number; z: number; alpha: number };
type BlendTriangle = [BlendPoint, BlendPoint, BlendPoint];
type FloorTexture = { id: number; size: number };
const UNTEXTURED: FloorTexture = { id: -1, size: TILE };

const opaque = (x: number, z: number): BlendPoint => ({ x, z, alpha: 255 });
const transparent = (x: number, z: number): BlendPoint => ({ x, z, alpha: 0 });

// Ml.E sends these triangles to the translucent terrain pass. The opaque
// vertices sit on the overlay perimeter; the transparent ones extend over its underlay.
const SHAPED_OVERLAY_FADES: readonly BlendTriangle[][] = [
    [],
    [ // Shape 1
        [transparent(128, 64), transparent(64, 128), opaque(128, 0)],
        [transparent(64, 128), opaque(0, 128), opaque(128, 0)],
    ],
    [
        [opaque(0, 0), transparent(64, 0), transparent(128, 128)],
        [transparent(128, 128), opaque(64, 128), opaque(0, 0)],
    ],
    [
        [opaque(128, 0), opaque(64, 128), transparent(0, 128)],
        [transparent(0, 128), transparent(64, 0), opaque(128, 0)],
    ],
    [[opaque(64, 128), transparent(0, 128), opaque(0, 0)]],
    [[opaque(128, 0), transparent(128, 128), opaque(64, 128)]],
    [
        [opaque(64, 0), transparent(128, 0), transparent(128, 128)],
        [transparent(128, 128), opaque(64, 128), opaque(64, 0)],
    ],
    [
        [opaque(64, 0), transparent(128, 0), transparent(0, 128)],
        [transparent(0, 128), opaque(0, 64), opaque(64, 0)],
    ],
    [[opaque(0, 64), transparent(0, 0), opaque(64, 0)]],
    [
        [transparent(96, 32), transparent(128, 64), opaque(128, 128)],
        [transparent(96, 32), opaque(128, 128), opaque(64, 96)],
        [transparent(96, 32), opaque(64, 96), opaque(32, 64)],
        [transparent(96, 32), opaque(32, 64), opaque(0, 0)],
        [transparent(96, 32), opaque(0, 0), transparent(64, 0)],
    ],
    [
        [opaque(128, 128), transparent(0, 128), opaque(64, 96)],
        [opaque(64, 96), transparent(0, 128), opaque(32, 64)],
        [opaque(32, 64), transparent(0, 128), opaque(0, 0)],
    ],
    [
        [opaque(32, 32), transparent(0, 64), opaque(0, 0)],
        [opaque(32, 32), opaque(96, 32), transparent(0, 64)],
        [opaque(96, 32), transparent(128, 64), transparent(0, 64)],
        [opaque(96, 32), opaque(128, 0), transparent(128, 64)],
    ],
];

function shapedOverlayFade(shape: number, rotation: number, originX: number, originZ: number): BlendTriangle[] {
    const rotate = ({ x, z, alpha }: BlendPoint): BlendPoint => {
        if (rotation === 1) [x, z] = [z, TILE - x];
        else if (rotation === 2) [x, z] = [TILE - x, TILE - z];
        else if (rotation === 3) [x, z] = [TILE - z, x];
        return { x: originX + x, z: originZ + z, alpha };
    };
    return (SHAPED_OVERLAY_FADES[shape] ?? []).map(([a, b, c]) => [rotate(a), rotate(b), rotate(c)]);
}

function compareOverlays(a: OverlayFloorType, b: OverlayFloorType): number {
    // Ml.v packs the authored priority byte into the high bits of a signed long.
    const priority = (a.textureBrightness << 24 >> 24) - (b.textureBrightness << 24 >> 24);
    return priority || a.textureId - b.textureId || a.textureSize - b.textureSize;
}

function edgeCoverage(paint: TerrainPaint | undefined, facing: number): readonly number[] {
    const index = EDGE_MASK_INDEX[paint?.shape ?? 0]?.[((paint?.rotation ?? 0) + facing) & 3] ?? 0;
    return EDGE_COVERAGE[index];
}

function blendLayers(paintAt: PaintAt, plane: number, x: number, z: number, current?: OverlayFloorType) {
    const edges = DIRECTIONS.map(direction => paintAt(plane, x + direction.x, z + direction.z));
    const compatible = (overlay?: OverlayFloorType): overlay is OverlayFloorType =>
        !!overlay?.blendTexture && overlay.primaryRgb !== 0xff00ff &&
        (!current || (current !== overlay && compareOverlays(overlay, current) > 0));
    const layers = new Set<OverlayFloorType>();
    for (const paint of edges) {
        if (compatible(paint?.overlay)) layers.add(paint.overlay);
    }
    const diagonals = DIRECTIONS.map((edge, i) => {
        const previous = (i + 3) & 3;
        const dx = edge.x + DIRECTIONS[previous].x, dz = edge.z + DIRECTIONS[previous].z;
        const diagonal = paintAt(plane, x + dx, z + dz);
        const overlay = diagonal?.overlay;
        if (!compatible(overlay)) return;
        // Ml.Y checks the two edges meeting at the diagonal tile's own corner.
        // Cardinal tiles cannot grant coverage through a cut in that shape.
        if (!edgeCoverage(diagonal, DIRECTIONS[previous].facing)[0] && !edgeCoverage(diagonal, edge.facing)[1]) return;
        layers.add(overlay);
        return overlay;
    });

    return [...layers].sort(compareOverlays).map(overlay => {
        const coverage = edges.map((paint, i) => paint?.overlay === overlay
            ? edgeCoverage(paint, DIRECTIONS[i].facing) : EDGE_COVERAGE[0]);
        const ring: BlendPoint[] = [];
        for (const [i, [u, v]] of CORNERS.entries()) {
            const prev = (i + 3) & 3, next = (i + 1) & 3;
            const alpha = diagonals[i] === overlay ? 255 : coverage[i][0] | coverage[prev][1];
            ring.push({ x: x * TILE + u, z: z * TILE + v, alpha });
            if (coverage[i].length === 3) {
                ring.push({ x: x * TILE + (u + CORNERS[next][0]) / 2,
                    z: z * TILE + (v + CORNERS[next][1]) / 2, alpha: coverage[i][2] });
            }
        }
        const center = transparent(x * TILE + HALF, z * TILE + HALF);
        const triangles = ring.map((start, i): BlendTriangle => [center, start, ring[(i + 1) % ring.length]]);
        return { overlay, triangles };
    });
}

function cross(a: { x: number; z: number }, b: { x: number; z: number }, p: { x: number; z: number }): number {
    return (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
}

/** Keep the native fade on the actual visible floor triangles, including slopes and cuts. */
function clipBlendTriangle(triangle: BlendTriangle, face: readonly SceneTileVertex[]): BlendPoint[] {
    let polygon: BlendPoint[] = triangle;
    for (let edge = 0; edge < face.length && polygon.length; edge++) {
        const a = face[edge], b = face[(edge + 1) % face.length];
        let from = polygon[polygon.length - 1], fromSide = cross(a, b, from);
        const clipped: BlendPoint[] = [];
        for (const to of polygon) {
            const toSide = cross(a, b, to);
            if ((fromSide < 0 && toSide > 0) || (fromSide > 0 && toSide < 0)) {
                const t = fromSide / (fromSide - toSide);
                clipped.push({ x: from.x + (to.x - from.x) * t,
                    z: from.z + (to.z - from.z) * t, alpha: from.alpha + (to.alpha - from.alpha) * t });
            }
            if (toSide >= 0) clipped.push(to);
            from = to;
            fromSide = toSide;
        }
        polygon = clipped;
    }
    return polygon;
}

/** Keep a clipped intersection on its shared floor edge after integer upload. */
function snapBlendPosition(point: BlendPoint, face: readonly SceneTileVertex[]): { x: number; z: number } {
    for (let i = 0; i < face.length; i++) {
        let a = face[i], b = face[(i + 1) % face.length];
        if (Math.abs(cross(a, b, point)) > 1e-6) continue;
        // A common edge must make the same half-step choice from either face.
        if (a.x > b.x || (a.x === b.x && a.z > b.z)) [a, b] = [b, a];
        const dx = b.x - a.x, dz = b.z - a.z;
        let steps = Math.abs(dx), remainder = Math.abs(dz);
        while (remainder) [steps, remainder] = [remainder, steps % remainder];
        if (!steps) continue;
        const t = ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz);
        const step = Math.max(0, Math.min(steps, Math.round(t * steps)));
        return { x: a.x + dx / steps * step, z: a.z + dz / steps * step };
    }
    return { x: Math.round(point.x), z: Math.round(point.z) };
}

function appendOverlayFade(overlay: OverlayFloorType, triangles: BlendTriangle[], faces: SceneTileModel["faces"],
    x0: number, z0: number, lights: TileCorners, fades: SceneTileBlendFace[]): void {
    const tint = packHsl(overlay.hue, overlay.saturation, overlay.lightness);
    const scale = overlay.visualTexture?.size ?? overlay.textureSize;
    const textureId = overlay.visualTexture?.id ?? overlay.textureId;
    const u0 = Math.floor(x0 / scale), v0 = Math.floor(z0 / scale);
    for (const triangle of triangles) {
        if (!triangle.some(point => point.alpha)) continue;
        for (const { vertices } of faces) {
            const [a, b, c] = vertices;
            const area = cross(a, b, c);
            if (area <= 0) continue;
            const polygon = clipBlendTriangle(triangle, vertices).map(point => {
                const position = snapBlendPosition(point, vertices), { x, z } = position;
                const light = Math.max(0, Math.trunc(interpolateTileCorners(lights, (x - x0) / TILE, (z - z0) / TILE)));
                const y = Math.floor((cross(b, c, position) * a.y + cross(c, a, position) * b.y +
                    cross(a, b, position) * c.y) / area);
                const hsl = adjustOverlayLight(tint, light);
                const [p, q, r] = triangle;
                const alpha = (cross(q, r, position) * p.alpha + cross(r, p, position) * q.alpha +
                    cross(p, q, position) * r.alpha) / cross(p, q, r);
                return { x, y, z, hsl, visualHsl: hsl, visualLight: light, textureId, u: x / scale - u0, v: z / scale - v0,
                    alpha: Math.max(0, Math.min(255, Math.round(alpha))) };
            });
            for (let p = 2; p < polygon.length; p++) {
                const first = polygon[0], second = polygon[p - 1], third = polygon[p];
                if (cross(first, second, third) > 0 && (first.alpha || second.alpha || third.alpha)) fades.push([first, second, third]);
            }
        }
    }
}

function underlayAt(paintAt: PaintAt, plane: number, x: number, z: number): FloorTexture {
    const floor = paintAt(plane, x, z)?.underlay ?? paintAt(plane, x - 1, z)?.underlay ??
        paintAt(plane, x, z - 1)?.underlay ?? paintAt(plane, x - 1, z - 1)?.underlay;
    return floor?.visualTexture ?? UNTEXTURED;
}

/** Ml.J draws the lowest corner material opaque, then adds the higher keys. */
function blendUnderlay(model: SceneTileModel, paintAt: PaintAt, plane: number, x: number, z: number,
    lights: TileCorners, fades: SceneTileBlendFace[]): void {
    const corners = [underlayAt(paintAt, plane, x, z), underlayAt(paintAt, plane, x + 1, z),
        underlayAt(paintAt, plane, x + 1, z + 1), underlayAt(paintAt, plane, x, z + 1)] as const;
    if (corners.every(corner => corner === corners[0])) return;
    const key = ({ id, size }: FloorTexture) => (id + 1) * 65536 + size;
    const keys = corners.map(key);
    const layers = [...new Map(corners.map((texture, i) => [keys[i], texture])).entries()].sort((a, b) => a[0] - b[0]);
    if (layers.length < 2) return;
    const faces = model.faces.filter(face => !face.isOverlay && cross(...face.vertices) > 0);
    if (!faces.length) return;

    const tint: TileCorners = model.visualUnderlayHsls ?? [model.blendUnderlayHslSw, model.blendUnderlayHslSe,
        model.blendUnderlayHslNe, model.blendUnderlayHslNw];
    const base = layers[0][1];
    model.applySurfaceTextures(base);
    model.applyVisualFloorTint(lights, tint);
    if (base.id < 0) {
        for (const face of faces) for (const vertex of face.vertices) vertex.hsl = vertex.visualHsl ?? vertex.hsl;
    }

    const x0 = x * TILE, z0 = z * TILE;
    const cornerAlpha = (corner: number, layer: number) => keys[corner] >= layer ? 255 : 0;
    for (const [layer, { id, size }] of layers.slice(1)) {
        const alpha: TileCorners = [cornerAlpha(0, layer), cornerAlpha(1, layer), cornerAlpha(2, layer), cornerAlpha(3, layer)];
        const u0 = Math.floor(x0 / size), v0 = Math.floor(z0 / size);
        for (const face of faces) {
            const vertices = face.vertices.map(vertex => {
                const px = (vertex.x - x0) / TILE, pz = (vertex.z - z0) / TILE;
                return { ...vertex, textureId: id, u: vertex.x / size - u0, v: vertex.z / size - v0,
                    alpha: Math.round(interpolateTileCorners(alpha, px, pz)) };
            }) as SceneTileBlendFace;
            if (vertices.some(vertex => vertex.alpha)) fades.push(vertices);
        }
    }
}

/** Blend authored surface materials through tile edges without changing floor geometry. */
export function addHdosTerrainBlends(scene: Scene, paintAt: PaintAt): void {
    for (let plane = 0; plane < scene.levels; plane++) {
        const underlays = new Set<number>(), overlays = new Set<number>();
        for (let x = 0; x < scene.sizeX; x++) for (let z = 0; z < scene.sizeY; z++) {
            const paint = paintAt(plane, x, z);
            if (paint?.underlay?.visualTexture) {
                // Corner selection can fall back one tile west or south.
                for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
                    if (scene.isWithinBounds(plane, x + dx, z + dz)) underlays.add((x + dx) * scene.sizeY + z + dz);
                }
            }
            const model = scene.tiles[plane][x][z]?.tileModel;
            if (!model || !model.faces.some(face => face.isOverlay)) continue;
            const source = paint?.overlay;
            if (!source?.blendTexture || source.primaryRgb === 0xff00ff) continue;
            if (paint?.underlay && SHAPED_OVERLAY_FADES[paint.shape]?.length) overlays.add(x * scene.sizeY + z);
            for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
                if ((dx || dz) && scene.isWithinBounds(plane, x + dx, z + dz)) overlays.add((x + dx) * scene.sizeY + z + dz);
            }
        }

        for (const index of new Set([...underlays, ...overlays])) {
            const x = Math.floor(index / scene.sizeY), z = index % scene.sizeY;
            const model = scene.tiles[plane][x][z]?.tileModel;
            const paint = paintAt(plane, x, z);
            if (!model?.faces.length || model.floorHoleRimY !== undefined || !paint) continue;
            const cutout = paint.overlay?.primaryRgb === 0xff00ff && paint.overlay.textureId === -1;
            const x0 = x * TILE, z0 = z * TILE;
            const lights: TileCorners = [74 - scene.getTileLightOcclusion(plane, x, z), 74 - scene.getTileLightOcclusion(plane, x + 1, z),
                74 - scene.getTileLightOcclusion(plane, x + 1, z + 1), 74 - scene.getTileLightOcclusion(plane, x, z + 1)];
            const fades: SceneTileBlendFace[] = [];
            if (underlays.has(index) && paint.underlay) blendUnderlay(model, paintAt, plane, x, z, lights, fades);
            if (overlays.has(index) && !cutout && (paint.underlay || paint.shape === 0)) {
                if (paint.underlay && paint.overlay?.blendTexture && SHAPED_OVERLAY_FADES[paint.shape]?.length) {
                    const triangles = shapedOverlayFade(paint.shape, paint.rotation, x0, z0);
                    appendOverlayFade(paint.overlay, triangles, model.faces.filter(face => !face.isOverlay), x0, z0, lights, fades);
                }
                for (const { overlay, triangles } of blendLayers(paintAt, plane, x, z, paint.overlay)) {
                    appendOverlayFade(overlay, triangles, model.faces, x0, z0, lights, fades);
                }
            }
            if (fades.length) {
                model.visualBlendFaces = fades;
                scene.hasTerrainBlends = true;
            }
        }
    }
}
