import type { WidgetLike } from "../../widgets/layout/WidgetLayout";
import { isMobilePortraitLayoutActive } from "../plugins/portraitmode/PortraitLayout";

/**
 * Room for the main modal beside the side panel on the mobile gameframe (toplevel_osm, 601).
 *
 * The modal (601:27, 512 wide: the bank, shops, the Grand Exchange) starts 58px in, clear of the
 * column of chat buttons, and the side panel with the inventory is anchored to the right. The
 * two only fit next to each other from a layout 859 wide. A phone narrower than 16:9 at the
 * pinned 503 height (an iPhone SE is 846) gets less, so the inventory covered the right edge of
 * the bank: its close button and its last deposit buttons.
 *
 * Ours: no mobile capture shows a screen this narrow. While something is on the modal, its
 * host (601:26) moves left by what is missing, into the column under the chat buttons, which
 * end above the modal. Only computed geometry changes, as in PortraitLayout; the cache's raw
 * values are untouched and the layout pass after the modal closes puts the host back.
 */

const ROOT = 601;
const uidOf = (child: number) => ((ROOT << 16) | child) >>> 0;
/** hud_container_front: hosts the main modal. */
const HUD_CONTAINER_FRONT = uidOf(26);
export const MOBILE_MAIN_MODAL = uidOf(27);
/** The side panel (inventory and the other tabs), right-aligned next to the tab stones. */
const SIDE_PANEL = uidOf(111);
const ALIGN_RIGHT = 2;

type ModalFitHost = {
    getWidgetByUid(uid: number): WidgetLike | undefined;
    getSubInterface?(uid: number): { group: number } | undefined;
};

export function isMobileMainModalOpen(manager: ModalFitHost): boolean {
    return manager.getSubInterface?.(MOBILE_MAIN_MODAL) !== undefined;
}

/** Post-cache alignment of the modal's host; `parentW` is the width of the safe zone. */
export function adjustMobileMainModalHost(node: WidgetLike, parentW: number, manager: ModalFitHost): void {
    const uid = (node as WidgetLike & { uid?: number }).uid;
    if (typeof uid !== "number" || uid >>> 0 !== HUD_CONTAINER_FRONT) return;
    // Portrait Mode lays the host out itself.
    if (isMobilePortraitLayoutActive() || !isMobileMainModalOpen(manager)) return;
    const modal = manager.getWidgetByUid(MOBILE_MAIN_MODAL);
    const side = manager.getWidgetByUid(SIDE_PANEL);
    if (!modal || !side || side.xPositionMode !== ALIGN_RIGHT) return;
    const x = node.x ?? 0;
    const sideLeft = parentW - (side.rawX ?? 0) - (side.rawWidth ?? 0);
    const missing = x + (modal.rawWidth ?? 0) - sideLeft;
    if (missing <= 0) return;
    const shift = Math.min(missing, x);
    node.x = x - shift;
    node.width = (node.width ?? 0) + shift;
}
