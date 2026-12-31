import { clientPlugins, type RemoteView } from "./Hooks";

// Looking at another part of the world (the `view` of Hooks.ts): what the client loads and draws then.

/** The scene that the server sends is this wide, and its middle this far from its corner. */
const SCENE = 104, HALF = 48;
/** How near the edge of the loaded part the view comes before another part is loaded. */
const MARGIN = 20;
/** From high up more of the world is on the screen than the client draws on a slow machine: at least so many tiles then. */
const RANGE = 40;

const now = (): RemoteView | undefined => clientPlugins()?.remoteView();

let corner: { x: number; y: number } | undefined;
/** The corner of the part that has to be loaded, while somebody looks from afar. */
export function viewCorner(): { x: number; y: number } | undefined {
    const at = now()?.at;
    if (!at) return corner = undefined;
    const inside = (value: number, from: number) => value - from >= MARGIN && value - from < SCENE - MARGIN;
    if (corner && inside(at.x, corner.x) && inside(at.y, corner.y)) return corner;
    return corner = { x: Math.max(0, ((at.x >> 3) << 3) - HALF), y: Math.max(0, ((at.y >> 3) << 3) - HALF) };
}
export const viewRange = (usual: number): number => (now()?.high ? Math.max(RANGE, usual) : usual);
/** The world around the player is unloaded while they look elsewhere, but the server still counts on what it sent. */
export const keepsNpcs = (): boolean => { const view = now(); return Boolean(view?.high || view?.at); };

export const minimapView = () => now()?.minimap;

/** What of the minimap has to be drawn again at once, and the dots, as one number each. */
const mix = (hash: number, value: number) => Math.imul(hash ^ Math.round(value * 8), 0x01000193);
export const viewHash = (): number => { const map = minimapView(); return map ? mix(mix(1, map.at?.x ?? -1), map.at?.y ?? -1) : 0; };
export const marksHash = (): number => minimapView()?.marks.reduce((all, { x, y, colour }) => mix(mix(mix(all, x), y), colour[0] + colour[2] * 2), 1) ?? 0;
