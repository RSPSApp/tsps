import type { MinimapGeometry } from "../game/scene/SceneGeometry";
import type { MapMark } from "./Hooks";
import { minimapView } from "./Views";

// What is on the minimap of somebody who looks elsewhere (the `view` of Hooks.ts), over the game's own marks.

type Rect = (x: number, y: number, width: number, height: number, colour: MapMark["colour"]) => void;
/** The colours of the middle and of the edge round a mark. */
const HERE: MapMark["colour"] = [1, 1, 1, 0.8], DARK: MapMark["colour"] = [0, 0, 0, 1];
/** Sizes in pixels of the minimap: a mark, one at the edge, and the half of the frame in the middle. */
const MARK = 4, AT_EDGE = 3, FRAME = 7, CORNER = 3;

/** Draws the marks, and a frame round the middle when the player isn't there. `rect` draws round a middle. */
export function drawMapMarks(geometry: MinimapGeometry, scale: number, middle: { x: number; y: number }, rect: Rect): void {
    const view = minimapView();
    if (!view) return;
    for (const { x, y, colour } of view.marks) {
        const point = geometry.projectMarker?.(x, y, 4 * scale);
        if (!point) continue;
        const size = (point.edge ? AT_EDGE : MARK) * scale;
        rect(point.x, point.y, size + 2 * scale, size + 2 * scale, DARK);
        rect(point.x, point.y, size, size, colour);
    }
    if (!view.at) return;
    const { x, y } = middle;
    for (const right of [-1, 1]) for (const down of [-1, 1]) {
        rect(x + right * (FRAME - CORNER / 2) * scale, y + down * FRAME * scale, CORNER * scale, scale, HERE);
        rect(x + right * FRAME * scale, y + down * (FRAME - CORNER / 2) * scale, scale, CORNER * scale, HERE);
    }
}
