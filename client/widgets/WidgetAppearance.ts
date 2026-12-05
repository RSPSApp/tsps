import type { WidgetNode } from "./WidgetNode";

export interface WidgetPaint {
    color?: number;
    transparency?: number;
    type?: number;
    fill?: boolean;
}

export interface OverlayPanelPaint {
    background?: number;
    border?: number;
}

/** Packed RGB colors for the menu frame. Hover opacity is in [0, 1]. */
export interface ContextMenuPaint {
    border: number;
    insetBorder: number;
    padding: number;
    background: number;
    header: readonly [top: number, bottom: number];
    text: number;
    hoverOverlay?: { color: number; opacity: number };
    scrollbar?: number;
}

/** Visual overrides are read by the compositor; scripts and hit targets retain their source widgets. */
export interface WidgetAppearance {
    readonly overlayPanel?: OverlayPanelPaint;
    readonly contextMenu?: ContextMenuPaint;
    paint(widget: WidgetNode, parent?: WidgetNode): WidgetPaint | undefined;
}
