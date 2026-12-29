/** The scene that the server sends is this wide, and its middle this far from its corner. */
const SCENE = 104, HALF = 48;
/** How near the edge of the loaded part the view comes before another part is loaded. */
const MARGIN = 20;

/** From high up more of the world is on the screen than the client draws on a slow machine: at least so many tiles then. */
const RANGE = 40;

let at: { x: number; y: number } | undefined, corner = { x: 0, y: 0 }, high = false;

/**
 * Looks at a tile anywhere in the world: the client draws the world there in the place of what is around the player. Set the `cameraTarget` of
 * the client too, so the camera goes there. Nothing: back to the player. On the server, `core.RemoteView` sends the NPCs and players there.
 */
export function viewFrom(tile: { x: number; y: number } | undefined): void {
    at = tile;
    if (!tile) { corner = { x: 0, y: 0 }; return; }
    const inside = (value: number, from: number) => value - from >= MARGIN && value - from < SCENE - MARGIN;
    if (corner.x && inside(tile.x, corner.x) && inside(tile.y, corner.y)) return;
    corner = { x: Math.max(0, ((tile.x >> 3) << 3) - HALF), y: Math.max(0, ((tile.y >> 3) << 3) - HALF) };
}
/** The corner of the part that has to be loaded, while somebody looks from afar. */
export const viewCorner = () => (at ? corner : undefined);
/** Looks from high up, also when it is at the player. */
export const viewFromHigh = (on: boolean): void => { high = on; };
export const viewRange = (usual: number): number => (high ? Math.max(RANGE, usual) : usual);
/** The world around the player is unloaded while they look elsewhere, but the server still counts on what it sent. */
export const keepsNpcs = (): boolean => high || Boolean(at);

// ---- The minimap, that goes along ----

/** A dot on the minimap, in tiles. One that lies outside it is drawn at its edge, so it says which way to look. Colours go from 0 to 1. */
export type MapMark = { x: number; y: number; colour: [number, number, number, number] };
export type MapView = {
    /** The middle of the minimap, in tiles. Nothing: the player. */
    at?: { x: number; y: number };
    marks: MapMark[];
    /** A click on the minimap, with its tile in the world. The player doesn't walk there then. */
    press(tileX: number, tileY: number): void;
};
let map: MapView | undefined;
/** From now on the minimap shows this; nothing: as usual. Call it every frame to move it. */
export const showOnMinimap = (next: MapView | undefined): void => { map = next; };
export const minimapView = (): MapView | undefined => map;

/** What of it has to be drawn again at once, and the dots, as one number each. */
const mix = (hash: number, value: number) => Math.imul(hash ^ Math.round(value * 8), 0x01000193);
export const viewHash = (): number => (map ? mix(mix(1, map.at?.x ?? -1), map.at?.y ?? -1) : 0);
export const marksHash = (): number => (map ? map.marks.reduce((all, { x, y, colour }) => mix(mix(mix(all, x), y), colour[0] + colour[2] * 2), 1) : 0);
