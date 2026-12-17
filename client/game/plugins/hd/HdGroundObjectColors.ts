import type { SceneTileModel } from "../../../rs/scene/SceneTileModel";
import { INVALID_HSL_COLOR } from "../../../rs/util/ColorUtil";
import groundColorData from "./groundObjectColors.json";

type Bounds = [number, number, number, number, number, number];
type Compare = [number, number, number];
type FaceSelector = [Compare[][], boolean];
type GroundRule = [number[], Bounds[], boolean, number, boolean, FaceSelector[]];

const rules = groundColorData as GroundRule[];
const rulesByLoc = new Map<number, number[]>();
for (let i = 0; i < rules.length; i++) {
    for (const id of rules[i][0]) {
        const indices = rulesByLoc.get(id);
        if (indices) indices.push(i);
        else rulesByLoc.set(id, [i]);
    }
}

export type HdGroundObjectColor = { rule: number; hsl: number; winterOnly: boolean };

export function hasHdGroundObjectColor(locId: number): boolean {
    return rulesByLoc.has(locId);
}

function boundsContain(bounds: Bounds[], x: number, y: number, plane: number): boolean {
    return bounds.some(([x1, y1, x2, y2, p1, p2]) => x >= x1 && x <= x2 && y >= y1 && y <= y2 && plane >= p1 && plane <= p2);
}

function tileFaceColor(tile: SceneTileModel, overlay: boolean): number | undefined {
    if (tile.faces.some(face => face.vertices.some(vertex => vertex.textureId !== -1))) return undefined;
    if (tile.shape <= 1) {
        const paint = tile.shape === 0;
        if ((paint ? tile.underlayRgb : tile.overlayRgb) === 0) return undefined;
        const colors = paint
            ? [tile.underlayHslSw, tile.underlayHslSe, tile.underlayHslNe, tile.underlayHslNw]
            : [tile.overlayHslSw, tile.overlayHslSe, tile.overlayHslNe, tile.overlayHslNw];
        if (colors.some(hsl => hsl === INVALID_HSL_COLOR || hsl < 0)) return undefined;
        return (colors.reduce((sum, hsl) => sum + (hsl & 0xffff), 0) / 4) | 0;
    }
    const face = tile.faces.find(face => face.isOverlay === (overlay && tile.overlayId !== 0));
    if (!face) return undefined;
    const { hsl } = face.vertices[0];
    return hsl === INVALID_HSL_COLOR || hsl < 0 ? undefined : hsl & 0xffff;
}

/** The model override decides which of the tile's two palettes to inherit. */
export function hdGroundObjectColor(
    locId: number, tile: SceneTileModel | undefined, worldX: number, worldY: number, plane: number,
): HdGroundObjectColor | undefined {
    const indices = rulesByLoc.get(locId);
    if (!tile || !indices) return undefined;
    const select = (winter: boolean): number | undefined => {
        const matchesSeason = (index: number) => rules[index][2] === winter;
        return indices.find(index => matchesSeason(index) && boundsContain(rules[index][1], worldX, worldY, plane))
            ?? indices.findLast(index => matchesSeason(index) && rules[index][1].length === 0);
    };
    const rule = select(false) ?? select(true);
    if (rule === undefined) return undefined;
    const [, , winterOnly, mode] = rules[rule];
    if (mode === 0) return undefined;

    const hsl = tileFaceColor(tile, mode === 2);
    return hsl === undefined ? undefined : { rule, hsl, winterOnly };
}

const compare = [
    (a: number, b: number) => a === b,
    (a: number, b: number) => a !== b,
    (a: number, b: number) => a < b,
    (a: number, b: number) => a > b,
    (a: number, b: number) => a <= b,
    (a: number, b: number) => a >= b,
];

export function hdGroundFaceMatches(color: HdGroundObjectColor, hsl: number, alpha: number): boolean {
    const [, , , , defaultMatch, faces] = rules[color.rule];
    if (!faces.length) return defaultMatch;
    const values = [(hsl >> 10) & 63, (hsl >> 7) & 7, hsl & 127, alpha];
    for (const [terms, matches] of faces) {
        if (terms.some(term => term.every(([field, op, value]) => compare[op](values[field], value)))) return matches;
    }
    return defaultMatch;
}
