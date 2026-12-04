/**
 * How much room the sidebar needs. RuneLite grows its window when a panel opens; a browser tab
 * cannot, so a panel can only dock while the window still fits the game beside it.
 */

/** The game view's minimum width (GameContainer.css). */
export const MIN_GAME_WIDTH = 765;
/** ClientUI's tabs: 5 + 16 + 5 wide. Sidebar.css repeats it. */
export const RAIL_WIDTH = 26;
/** PluginPanel: 225 plus the 17 its scroll pane keeps. Sidebar.css repeats it. */
export const PANEL_WIDTH = 242;
/** "Large sidebar icons": the icon strip half as big again. Sidebar.css repeats it. */
export const LARGE_ICON_ZOOM = 1.5;

export function railWidth(largeIcons: boolean): number {
    return RAIL_WIDTH * (largeIcons ? LARGE_ICON_ZOOM : 1);
}

/** The narrowest window in which a docked panel leaves the game its minimum width. */
export function dockedMinWidth(largeIcons: boolean): number {
    return MIN_GAME_WIDTH + railWidth(largeIcons) + PANEL_WIDTH;
}

export function dockedPanelFits(windowWidth: number, largeIcons: boolean): boolean {
    return windowWidth >= dockedMinWidth(largeIcons);
}
