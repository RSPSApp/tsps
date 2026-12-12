import type { LoginState } from "../LoginState";
import { SERVER_LIST_PANEL_WIDTH } from "./constants";
import type { LoginRendererHost } from "./host";

/** Header band of the server list panel (the column titles). */
export const SERVER_LIST_HEADER_HEIGHT = 30;
/** Row height with a mouse, and on the mobile client, where rows are tapped. */
const ROW_HEIGHT = 24;
const TOUCH_ROW_HEIGHT = 36;
/** Kept clear above the panel (the notice line) and below it (the Refresh/Close buttons). */
const SPACE_ABOVE = 22;
const SPACE_BELOW = 52;

export interface ServerListLayout {
    rowH: number;
    panelX: number;
    panelY: number;
    panelW: number;
    panelH: number;
    /** Top of the first row. */
    rowStartY: number;
    /** Index of the first server on this page, and how many rows the page shows. */
    first: number;
    count: number;
    /** More servers than fit: the last row of the panel is the page bar at `pagerY`. */
    paged: boolean;
    page: number;
    pages: number;
    pagerY: number;
    /** Centre line of the buttons under the panel. */
    buttonY: number;
}

/**
 * Where the server list overlay draws and takes clicks; the one place its geometry is worked
 * out. Ours: the list used to grow with the number of worlds and nothing scrolled it, so on a
 * phone its last rows and both buttons ran off the bottom, and its 24px rows were hard to tap.
 * The mobile client gets taller rows, and a list too long for the screen is split into pages.
 */
export function getServerListLayout(host: LoginRendererHost, state: LoginState): ServerListLayout {
    const rowH = host.layoutConfig.isMobile ? TOUCH_ROW_HEIGHT : ROW_HEIGHT;
    const total = host.probed ? host.serverList.length : 0;
    const spaceAbove = SPACE_ABOVE + host.safeInsets.top;
    const spaceBelow = SPACE_BELOW + host.safeInsets.bottom;
    const room = host.canvasHeight - SERVER_LIST_HEADER_HEIGHT - spaceAbove - spaceBelow;
    const fit = Math.max(2, Math.floor(room / rowH));
    const paged = total > fit;
    const perPage = paged ? fit - 1 : total;
    const pages = paged ? Math.ceil(total / perPage) : 1;
    const page = Math.max(0, Math.min(pages - 1, state.serverListPage | 0));
    const first = page * perPage;
    const count = Math.min(perPage, total - first);
    // Every page is as tall as a full one, so the buttons and the page bar stay put.
    const contentH = host.probed ? (paged ? fit : total) * rowH : 30;
    const panelW = SERVER_LIST_PANEL_WIDTH;
    const panelH = SERVER_LIST_HEADER_HEIGHT + contentH;
    const panelX = Math.floor((host.canvasWidth - panelW) / 2);
    let panelY = Math.floor((host.canvasHeight - panelH) / 2);
    // Centred, unless that would push the buttons under the panel off the screen.
    if (panelY + panelH + spaceBelow > host.canvasHeight) {
        panelY = Math.max(spaceAbove, host.canvasHeight - spaceBelow - panelH);
    }
    const rowStartY = panelY + SERVER_LIST_HEADER_HEIGHT;
    return {
        rowH, panelX, panelY, panelW, panelH, rowStartY, first, count, paged, page, pages,
        pagerY: paged ? rowStartY + perPage * rowH : -1,
        buttonY: panelY + panelH + 30,
    };
}

/** The page bar's halves: -1 for the left (previous), 1 for the right (next), 0 outside it. */
export function serverListPagerStep(layout: ServerListLayout, x: number, y: number): -1 | 0 | 1 {
    if (!layout.paged || y < layout.pagerY || y >= layout.pagerY + layout.rowH) return 0;
    if (x < layout.panelX + 4 || x > layout.panelX + layout.panelW - 4) return 0;
    return x < layout.panelX + layout.panelW / 2 ? -1 : 1;
}

/** The server whose row holds the point, or -1. */
export function serverListRowAt(layout: ServerListLayout, x: number, y: number): number {
    if (x < layout.panelX + 4 || x > layout.panelX + layout.panelW - 4) return -1;
    if (y < layout.rowStartY) return -1;
    const row = Math.floor((y - layout.rowStartY) / layout.rowH);
    return row < layout.count ? layout.first + row : -1;
}
