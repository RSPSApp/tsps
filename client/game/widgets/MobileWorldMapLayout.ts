import type { WidgetLike } from "../../widgets/layout/WidgetLayout";

/**
 * The world map on the mobile gameframe (toplevel_osm, 601).
 *
 * The server opens the map on the standard floater (161:18), which the cache's pane enum maps to
 * toplevel_osm's floater (601:29). That pane sits between the chat buttons and the tab stones,
 * and the chat, the tab stones and the side panel are drawn after it: on a phone the chat text
 * ran through the map's key, the filter buttons covered its title bar and an open side panel
 * hid a quarter of the map.
 *
 * Ours: no mobile capture shows how live lays the map out, so while it is open the floater's
 * host takes the whole safe zone and the panes that would draw over or beside it step off
 * screen. Only computed geometry changes, as in PortraitLayout: the cache's raw values, hides
 * and scripts are untouched, and the layout pass after the map closes puts everything back.
 */

const ROOT = 601;
const WORLD_MAP_GROUP = 595;
const uidOf = (child: number) => ((ROOT << 16) | child) >>> 0;

/** toplevel_osm:floater, where the world map mounts. */
export const MOBILE_FLOATER = uidOf(29);
/** hud_container_front, the floater's host; the main modal lives in it too. */
const HUD_CONTAINER_FRONT = uidOf(26);
/**
 * Panes beside or over the map: private chat (21), the minimap and orbs (22), the network and
 * battery icons (38, 39), the bottom-left buttons (40, 131), the chat buttons (41), the chatbox
 * (49), the tab stones (50) and the side panel (111).
 */
const COVERED_PANES: ReadonlySet<number> = new Set([21, 22, 38, 39, 40, 41, 49, 50, 111, 131].map(uidOf));
/** Far enough right that nothing of a covered pane is drawn or hit. */
const OFF_SCREEN = 1 << 15;

type WorldMapHost = { getSubInterface?(uid: number): { group: number } | undefined };

export function isMobileWorldMapOpen(manager: WorldMapHost): boolean {
    return manager.getSubInterface?.(MOBILE_FLOATER)?.group === WORLD_MAP_GROUP;
}

/**
 * Post-cache alignment while the world map is open; returns whether `node` was one of its panes.
 * The floater itself is sized relative to its host, so it follows without help.
 */
export function adjustMobileWorldMapWidget(
    node: WidgetLike,
    parentW: number,
    parentH: number,
    manager: WorldMapHost,
): boolean {
    const uid = (node as WidgetLike & { uid?: number }).uid;
    if (typeof uid !== "number" || uid >>> 16 !== ROOT) return false;
    const key = uid >>> 0;
    const covered = COVERED_PANES.has(key);
    if (!covered && key !== HUD_CONTAINER_FRONT) return false;
    if (!isMobileWorldMapOpen(manager)) return false;
    if (covered) {
        node.x = OFF_SCREEN;
        return true;
    }
    Object.assign(node, { x: 0, y: 0, width: parentW, height: parentH });
    return true;
}
