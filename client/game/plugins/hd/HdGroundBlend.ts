import type { SceneTile } from "../../../rs/scene/SceneTile";
import type { SceneTileModel } from "../../../rs/scene/SceneTileModel";
import { mixHsl } from "../../../rs/util/ColorUtil";
import { isKnownWaterTextureId } from "../../../common/world/WaterTextureIds";
import { HdGroundMaterial, hdGroundMaterial } from "./HdGroundMaterials";

export const HD_GROUND_BLEND_MARKER = 0x80000000;
export const HD_GROUND_BLEND_HSL_MASK = 0xffff;
export const HD_GROUND_BLEND_RECIPE_SHIFT = 16;
export const HD_GROUND_BLEND_RECIPE_BITS = 5;
export const HD_GROUND_BLEND_RECIPE_MASK = 31;

const PRIORITY_SHIFT = HD_GROUND_BLEND_RECIPE_SHIFT + HD_GROUND_BLEND_RECIPE_BITS;
const STYLE_MASK = (1 << PRIORITY_SHIFT) - 1;
const TILE_SIZE = 128;
const HALF_TILE_SIZE = TILE_SIZE / 2;

type GroundFace = SceneTileModel["faces"][number];
type GroundVertex = GroundFace["vertices"][number];
type ShorelineFace = { vertices: GroundFace["vertices"]; recipe: HdGroundMaterial };
type ShorelineCandidate = { tile: SceneTile; face: GroundFace; styles: (number | undefined)[] };

export function hdGroundFaceRecipe(tile: SceneTileModel, overlay: boolean): HdGroundMaterial {
    return hdGroundMaterial(overlay ? tile.overlayId : tile.underlayId, overlay,
        overlay ? tile.overlayHsl : tile.blendUnderlayHslSw);
}

function isNaturalGround(recipe: HdGroundMaterial): boolean {
    // Natural ground shares a palette at common vertices. Constructed floors and authored
    // cache textures keep their edges.
    return recipe >= HdGroundMaterial.GRASS && recipe <= HdGroundMaterial.SNOW || recipe === HdGroundMaterial.SNOW_DRIFT;
}

function untexturedGround(vertices: GroundFace["vertices"]): boolean {
    return vertices.every(vertex => vertex.textureId === -1 && vertex.hsl >= 0 && vertex.hsl <= HD_GROUND_BLEND_HSL_MASK);
}

function blendable(vertices: GroundFace["vertices"], recipe: HdGroundMaterial): boolean {
    return isNaturalGround(recipe) && untexturedGround(vertices);
}

function isShoreline(model: SceneTileModel): boolean {
    return model.shape > 1 && model.underlayId === 0 && isKnownWaterTextureId(model.textureId) &&
        model.hiddenFaces.some(face => !face.isOverlay && !face.waterFillsGap);
}

function tileSide(tile: SceneTile, a: GroundVertex, b: GroundVertex): number {
    // The low bit distinguishes the opposing sides on each axis.
    if (a.x === b.x) {
        if (a.x === tile.x * TILE_SIZE) return 0;
        if (a.x === (tile.x + 1) * TILE_SIZE) return 1;
    }
    if (a.z === b.z) {
        if (a.z === tile.y * TILE_SIZE) return 2;
        if (a.z === (tile.y + 1) * TILE_SIZE) return 3;
    }
    return -1;
}

/** The same blendable vertex can occur in multiple shaped faces or across a map-square border. */
export class HdGroundBlend {
    private readonly planes: Map<number, number>[] = [];
    private readonly edgeMidpoints: Map<number, number>[] = [];
    private readonly shoreMidpoints: Map<number, number>[] = [];
    private readonly shoreTiles: SceneTile[] = [];
    private readonly shoreFaces = new Map<GroundFace, ShorelineFace>();

    constructor(private readonly rowUnits: number) {}

    private plane(tile: SceneTile, renderLevel: number): number {
        return tile.originalLevel * 4 + renderLevel;
    }

    private key(vertex: GroundVertex): number {
        return this.positionKey(vertex.x, vertex.y, vertex.z);
    }

    private positionKey(x: number, y: number, z: number): number {
        // Scene-local X/Z in model units, plus the packed terrain height. Including height
        // keeps a raised or sunk surface separate even if it shares X/Z and the draw plane.
        return (x * this.rowUnits + z) * 65536 + (y & 65535);
    }

    addTile(tile: SceneTile, renderLevel: number): void {
        const model = tile.tileModel;
        if (!model || tile.skipRender || model.isFloorHole || tile.waterFillsFloorHole) return;
        if (renderLevel === 0 && isShoreline(model)) {
            this.shoreTiles.push(tile);
        }
        const index = this.plane(tile, renderLevel);
        const underlay = hdGroundFaceRecipe(model, false), overlay = hdGroundFaceRecipe(model, true);
        for (const face of model.faces) {
            const recipe = face.isOverlay ? overlay : underlay;
            if (!blendable(face.vertices, recipe)) continue;
            if (model.vertexX.length > 4) this.registerMidpoints(tile, index, face.vertices);
            const plane = this.planes[index] ??= new Map();
            for (const vertex of face.vertices) {
                const key = this.key(vertex);
                const previous = plane.get(key);
                // Match RLHD's selection order. Low colors under map objects yield first,
                // then overlays win. Traversing the same X/Z order keeps neighbouring builds stable.
                const priority = (vertex.hsl > 2 ? 2 : 0) + Number(face.isOverlay);
                const oldPriority = previous === undefined ? -1 : previous >>> PRIORITY_SHIFT;
                if (priority > oldPriority || (priority === oldPriority && face.isOverlay)) {
                    plane.set(key, (priority << PRIORITY_SHIFT) | (recipe << HD_GROUND_BLEND_RECIPE_SHIFT) | vertex.hsl);
                }
            }
        }
    }

    /** Restore omitted shoreline triangles from authored ground or water faces without changing the cache model. */
    *repairShorelines(findTile: (x: number, z: number, originalLevel: number) => SceneTile | undefined): Generator<void, boolean> {
        const generated: Map<number, number>[] = [];
        const filledEdges: Set<string>[] = [];
        const filledTiles = new Set<SceneTile>();
        const pending: ShorelineCandidate[] = [];
        const edgeKey = (a: GroundVertex, b: GroundVertex): string => {
            const start = this.key(a), end = this.key(b);
            return start < end ? `${start}:${end}` : `${end}:${start}`;
        };
        const fill = ({ tile, face, styles }: ShorelineCandidate) => {
            const plane = this.plane(tile, 0), newStyles = generated[plane] ??= new Map();
            const resolved = face.vertices.map((vertex, corner) => {
                const key = this.key(vertex);
                const style = this.planes[plane].get(key) ?? newStyles.get(key) ?? styles[corner]!;
                if (!this.planes[plane].has(key)) newStyles.set(key, style);
                return style;
            });
            const recipe = (resolved[0] >>> HD_GROUND_BLEND_RECIPE_SHIFT) & HD_GROUND_BLEND_RECIPE_MASK;
            const vertices = face.vertices.map((vertex, corner) => ({ ...vertex, hsl: resolved[corner] & HD_GROUND_BLEND_HSL_MASK })) as GroundFace["vertices"];
            this.shoreFaces.set(face, { vertices, recipe });
            this.registerMidpoints(tile, plane, vertices, this.shoreMidpoints);
            filledTiles.add(tile);
            const edges = filledEdges[plane] ??= new Set();
            for (let i = 0; i < 3; i++) edges.add(edgeKey(vertices[i], vertices[(i + 1) % 3]));
        };
        let column = -1;
        for (const tile of this.shoreTiles) {
            if (column !== tile.x) { column = tile.x; yield; }
            const plane = this.plane(tile, 0), styles = this.planes[plane] ??= new Map();
            const newStyles = generated[plane] ??= new Map();
            for (const face of tile.tileModel!.hiddenFaces) {
                if (face.isOverlay || face.waterFillsGap) continue;
                // Exact, enclosed water geometry is stronger evidence than a nearby dry bank.
                const water = this.openWaterFace(tile, face, findTile);
                if (water) {
                    this.shoreFaces.set(face, { vertices: water, recipe: HdGroundMaterial.NONE });
                    continue;
                }
                const resolved = face.vertices.map(vertex => {
                    const key = this.key(vertex);
                    return styles.get(key) ?? newStyles.get(key) ?? this.nearestBankStyle(styles, tile, vertex, findTile);
                });
                const candidate = { tile, face, styles: resolved };
                if (resolved.every(style => style !== undefined)) fill(candidate);
                else pending.push(candidate);
            }
        }
        // A partial face beside a proven bank can use its shared edge. Limit the extension
        // to two triangle rings, and require nearby dry evidence or another proven face
        // inside the same authored tile. Inland openings and cave mouths never seed it.
        for (let ring = 0; ring < 2; ring++) {
            const next: ShorelineCandidate[] = [];
            for (const candidate of pending) {
                const { tile, face, styles: direct } = candidate;
                if (this.shoreFaces.has(face) || !filledTiles.has(tile) && direct.every(style => style === undefined)) continue;
                const plane = this.plane(tile, 0), edges = filledEdges[plane], newStyles = generated[plane];
                if (!edges || !newStyles) continue;
                const vertices = face.vertices;
                const shared = vertices.findIndex((vertex, i) => edges.has(edgeKey(vertex, vertices[(i + 1) % 3])));
                if (shared < 0) continue;
                const styles = vertices.map((vertex, i) => this.planes[plane].get(this.key(vertex)) ?? newStyles.get(this.key(vertex)) ?? direct[i]);
                for (let corner = 0; corner < 3; corner++) {
                    if (styles[corner] !== undefined) continue;
                    const point = vertices[corner], a = vertices[shared], b = vertices[(shared + 1) % 3];
                    const distance = (other: GroundVertex) => (point.x - other.x) ** 2 + (point.y - other.y) ** 2 + (point.z - other.z) ** 2;
                    styles[corner] = styles[distance(a) <= distance(b) ? shared : (shared + 1) % 3];
                }
                if (styles.every(style => style !== undefined)) next.push({ tile, face, styles });
            }
            if (next.length === 0) break;
            yield;
            for (const candidate of next) fill(candidate);
        }
        // Derive every fallback from authored bank donors, independent of traversal order.
        generated.forEach((styles, plane) => styles.forEach((style, key) => this.planes[plane].set(key, style)));
        this.shoreTiles.length = 0;
        return this.shoreFaces.size > 0;
    }

    private openWaterFace(tile: SceneTile, face: GroundFace,
        findTile: (x: number, z: number, originalLevel: number) => SceneTile | undefined): GroundFace["vertices"] | undefined {
        const model = tile.tileModel!, textureId = model.textureId;
        const height = face.vertices[0].y;
        if (tile.locs.length || tile.floorDecoration || tile.wall || tile.wallDecoration ||
            !face.vertices.every(point => point.y === height)) return;
        // The cache uses a bank of differently colored liquid water textures and a separate ice surface.
        const compatibleWater = (id: number) => isKnownWaterTextureId(id) && (id === 91) === (textureId === 91);
        const matchingWater = (candidate: SceneTile | undefined) => {
            const other = candidate?.tileModel;
            return !!(candidate && !candidate.skipRender && !candidate.waterFillsFloorHole &&
                other?.faces.length && !other.isFloorHole && other.faces.every(face =>
                    face.vertices.every(point => compatibleWater(point.textureId) && point.y === height)));
        };
        if (!matchingWater(tile)) return;
        const neighbors = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        const waterNeighbors = neighbors.map(([dx, dz]) => matchingWater(findTile(tile.x + dx, tile.y + dz, tile.originalLevel)));
        if (waterNeighbors.filter(Boolean).length < 3) return;
        const waterSides = waterNeighbors.reduce((sides, water, side) => water ? sides | (1 << side) : sides, 0);
        const colors: Map<number, number>[] = [], votes = new Map<number, number>();
        let dryCorners = 0, drySides = 15;
        for (const point of face.vertices) {
            const cornerColors = new Map<number, number>();
            let dry = false;
            for (let x = Math.floor(point.x / TILE_SIZE) - 1; x <= Math.floor(point.x / TILE_SIZE); x++) {
                for (let z = Math.floor(point.z / TILE_SIZE) - 1; z <= Math.floor(point.z / TILE_SIZE); z++) {
                    const neighbor = findTile(x, z, tile.originalLevel);
                    if (!neighbor || neighbor.skipRender || neighbor.waterFillsFloorHole || neighbor.tileModel?.isFloorHole) continue;
                    for (const other of neighbor.tileModel?.faces ?? []) for (const donor of other.vertices) {
                        if (donor.x !== point.x || donor.y !== point.y || donor.z !== point.z) continue;
                        if (!isKnownWaterTextureId(donor.textureId)) {
                            dry = true;
                            continue;
                        }
                        if (!compatibleWater(donor.textureId)) return;
                        if (!cornerColors.has(donor.textureId)) cornerColors.set(donor.textureId, donor.hsl);
                    }
                }
            }
            if (!cornerColors.size) return;
            colors.push(cornerColors);
            for (const id of cornerColors.keys()) votes.set(id, (votes.get(id) ?? 0) + 1);
            if (dry) {
                dryCorners++;
                // Dry contact is allowed only along one actual outer bank edge. All three
                // other sides must be continuous water, and interior vertices stay water-only.
                const side = Number(point.x === tile.x * TILE_SIZE) |
                    (Number(point.x === (tile.x + 1) * TILE_SIZE) << 1) |
                    (Number(point.z === tile.y * TILE_SIZE) << 2) |
                    (Number(point.z === (tile.y + 1) * TILE_SIZE) << 3);
                drySides &= side;
            }
        }
        if (dryCorners > 0 && (dryCorners === 3 || (drySides & ~waterSides) === 0 ||
            ![...votes.keys()].some(id => id !== textureId))) return;
        // Use the compatible texture supported by most exact corners. An alternate material
        // with equal support represents the missing side of the existing painted overlay.
        const selected = [...votes].sort(([a, votesA], [b, votesB]) => votesB - votesA || Number(a === textureId) - Number(b === textureId) || a - b)[0][0];
        return face.vertices.map((point, i) => ({ ...point, textureId: selected,
            hsl: colors[i].get(selected) ?? colors[i].values().next().value! })) as GroundFace["vertices"];
    }

    private nearestBankStyle(styles: Map<number, number>, tile: SceneTile, vertex: GroundVertex,
        findTile: (x: number, z: number, originalLevel: number) => SceneTile | undefined): number | undefined {
        let best: number | undefined, bestDistance = Infinity, bestNatural = false;
        let edgeStyle: number | undefined;
        // Search by the vertex's position so adjacent independently built squares choose the
        // same donors. Only a nearby dry authored surface on the same floor can fill a gap.
        for (let x = Math.floor((vertex.x - TILE_SIZE) / TILE_SIZE) - 1; x <= Math.floor((vertex.x + TILE_SIZE) / TILE_SIZE); x++) {
            for (let z = Math.floor((vertex.z - TILE_SIZE) / TILE_SIZE) - 1; z <= Math.floor((vertex.z + TILE_SIZE) / TILE_SIZE); z++) {
                const donor = findTile(x, z, tile.originalLevel), model = donor?.tileModel;
                if (!donor || !model || donor.skipRender || model.isFloorHole || donor.waterFillsFloorHole) continue;
                const underlay = hdGroundFaceRecipe(model, false), overlay = hdGroundFaceRecipe(model, true);
                for (const face of model.faces) {
                    const recipe = face.isOverlay ? overlay : underlay;
                    if (!untexturedGround(face.vertices)) continue;
                    const fallback = recipe << HD_GROUND_BLEND_RECIPE_SHIFT;
                    for (let edge = 0; edge < 3; edge++) {
                        const a = face.vertices[edge], b = face.vertices[(edge + 1) % 3];
                        if (a.x + b.x !== 2 * vertex.x || a.y + b.y !== 2 * vertex.y || a.z + b.z !== 2 * vertex.z ||
                            Math.abs(a.x - b.x) + Math.abs(a.z - b.z) !== TILE_SIZE || tileSide(donor, a, b) < 0) continue;
                        const start = styles.get(this.key(a)) ?? (fallback | a.hsl);
                        const end = styles.get(this.key(b)) ?? (fallback | b.hsl);
                        const materialMask = HD_GROUND_BLEND_RECIPE_MASK << HD_GROUND_BLEND_RECIPE_SHIFT;
                        if (edgeStyle === undefined && ((start ^ end) & materialMask) === 0) {
                            edgeStyle = (start & materialMask) | mixHsl(start & HD_GROUND_BLEND_HSL_MASK, end & HD_GROUND_BLEND_HSL_MASK);
                        }
                    }
                    for (const point of face.vertices) {
                        const planar = (point.x - vertex.x) ** 2 + (point.z - vertex.z) ** 2;
                        if (planar > TILE_SIZE ** 2) continue;
                        const distance = planar + (point.y - vertex.y) ** 2;
                        // At a shared boundary use the actual dry face's material and HSL.
                        // Prefer natural HD material only between equally close donors.
                        const natural = isNaturalGround(recipe);
                        if (distance > bestDistance || distance === bestDistance && (bestNatural || !natural)) continue;
                        const style = styles.get(this.key(point)) ?? (fallback | point.hsl);
                        best = style;
                        bestDistance = distance;
                        bestNatural = natural;
                    }
                }
            }
        }
        return bestDistance === 0 ? best : edgeStyle ?? best;
    }

    shorelineFace(face: GroundFace): ShorelineFace | undefined {
        return this.shoreFaces.get(face);
    }

    private registerMidpoints(tile: SceneTile, index: number, vertices: GroundFace["vertices"], midpoints = this.edgeMidpoints): void {
        for (let i = 0; i < 3; i++) {
            const a = vertices[i], b = vertices[(i + 1) % 3];
            if (Math.abs(a.x - b.x) + Math.abs(a.z - b.z) !== HALF_TILE_SIZE) continue;
            const side = tileSide(tile, a, b);
            if (side < 0) continue;
            // This is an authored half-edge along the tile side. Its inner endpoint is the midpoint.
            const midpoint = a.x % TILE_SIZE === 0 && a.z % TILE_SIZE === 0 ? b : a;
            const key = this.key(midpoint);
            const edges = midpoints[index] ??= new Map();
            edges.set(key, (edges.get(key) ?? 0) | (1 << side));
        }
    }

    /** A coarse authored face must use the same blend vertex as the fine face across its edge. */
    edgeSplit(tile: SceneTile, renderLevel: number, vertices: GroundFace["vertices"], recipe: HdGroundMaterial):
        { edge: number; midpoint: GroundVertex } | undefined {
        const index = this.plane(tile, renderLevel);
        const edges = this.edgeMidpoints[index], shoreline = this.shoreMidpoints[index];
        if ((!edges && !shoreline) || tile.skipRender || tile.tileModel?.isFloorHole || tile.waterFillsFloorHole || !untexturedGround(vertices)) return;
        const shared = isNaturalGround(recipe) || !!tile.tileModel && isShoreline(tile.tileModel);
        for (let edge = 0; edge < 3; edge++) {
            const a = vertices[edge], b = vertices[(edge + 1) % 3];
            if (Math.abs(a.x - b.x) + Math.abs(a.z - b.z) !== TILE_SIZE) continue;
            const side = tileSide(tile, a, b);
            if (side < 0) continue;
            const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, z = (a.z + b.z) / 2;
            if (!Number.isInteger(y)) continue;
            const key = this.positionKey(x, y, z);
            const slots = (shared ? edges?.get(key) ?? 0 : 0) | (shoreline?.get(key) ?? 0);
            if ((slots & (1 << (side ^ 1))) !== 0) {
                // Reuse the fine vertex's HD palette through its position. The stock palette
                // still comes from this face, with the same interpolation used by shaped tiles.
                return { edge, midpoint: { x, y, z, hsl: mixHsl(a.hsl, b.hsl),
                    u: (a.u + b.u) / 2, v: (a.v + b.v) / 2, textureId: -1 } };
            }
        }
    }

    recipeAt(tile: SceneTile, renderLevel: number, vertex: GroundVertex, fallback: HdGroundMaterial): HdGroundMaterial {
        if (!isNaturalGround(fallback)) return fallback;
        const style = this.planes[this.plane(tile, renderLevel)]?.get(this.key(vertex));
        return style === undefined ? fallback : (style >>> HD_GROUND_BLEND_RECIPE_SHIFT) & HD_GROUND_BLEND_RECIPE_MASK;
    }

    /** Packs a flat recipe triplet and an individual shared palette color for each vertex. */
    writeFace(output: Uint32Array, tile: SceneTile, renderLevel: number, vertices: GroundFace["vertices"],
        recipe: HdGroundMaterial): boolean {
        const plane = this.planes[this.plane(tile, renderLevel)];
        if (!plane || tile.skipRender || tile.tileModel?.isFloorHole || tile.waterFillsFloorHole ||
            !(blendable(vertices, recipe) || tile.tileModel && isShoreline(tile.tileModel) && untexturedGround(vertices))) {
            output.fill(0);
            return false;
        }
        const fallback = recipe << HD_GROUND_BLEND_RECIPE_SHIFT;
        const a = (plane.get(this.key(vertices[0])) ?? (fallback | vertices[0].hsl)) & STYLE_MASK;
        const b = (plane.get(this.key(vertices[1])) ?? (fallback | vertices[1].hsl)) & STYLE_MASK;
        const c = (plane.get(this.key(vertices[2])) ?? (fallback | vertices[2].hsl)) & STYLE_MASK;
        const aRecipe = a >>> HD_GROUND_BLEND_RECIPE_SHIFT;
        const bRecipe = b >>> HD_GROUND_BLEND_RECIPE_SHIFT;
        const cRecipe = c >>> HD_GROUND_BLEND_RECIPE_SHIFT;
        const recipes = HD_GROUND_BLEND_MARKER | (aRecipe << HD_GROUND_BLEND_RECIPE_SHIFT)
            | (bRecipe << (HD_GROUND_BLEND_RECIPE_SHIFT + HD_GROUND_BLEND_RECIPE_BITS))
            | (cRecipe << (HD_GROUND_BLEND_RECIPE_SHIFT + 2 * HD_GROUND_BLEND_RECIPE_BITS));
        output[0] = recipes | (a & HD_GROUND_BLEND_HSL_MASK);
        output[1] = recipes | (b & HD_GROUND_BLEND_HSL_MASK);
        output[2] = recipes | (c & HD_GROUND_BLEND_HSL_MASK);
        return aRecipe !== bRecipe || aRecipe !== cRecipe;
    }
}
