import { CacheIndex } from "../../../rs/cache/CacheIndex";
import { CacheSystem } from "../../../rs/cache/CacheSystem";
import { BitmapFont } from "../../../rs/font/BitmapFont";
import type { FrameInterpolation } from "../../../rs/model/seq/FrameInterpolation";
import type { WidgetManager } from "../../../widgets/WidgetManager";
import type { WidgetNode } from "../../../widgets/WidgetNode";
import { ClipRect } from "../scissor";
export type GLRenderOpts = {
    spriteIndex: CacheIndex;
    fontLoader: (id: number) => BitmapFont | undefined;
    visible: Map<number, boolean>;
    debug: boolean;
    // When provided, always render debug devoverlay for this node and its descendants
    selectedUid?: number;
    hostW: number;
    hostH: number;
    // Optional: DOM canvas to attach input listeners to
    hostCanvas?: HTMLCanvasElement;
    rewardEnums?: { ids?: number[]; names?: string[] };
    itemIconCanvas?: (
        itemId: number,
        qty?: number,
        outline?: number,
        shadow?: number,
        quantityMode?: number,
        width?: number,
        height?: number,
    ) => HTMLCanvasElement | undefined;
    objLoader?: any;
    // Optional root render offset in canvas space (for game-area centering)
    rootOffsetX?: number;
    rootOffsetY?: number;
    // Optional root render scale (for matching login-style UI surface scaling)
    rootScale?: number;
    rootScaleX?: number;
    rootScaleY?: number;
    // Optional root-level clip rectangle in canvas space.
    // Used by WidgetsOverlay to redraw only dirty UI regions.
    rootClip?: ClipRect;
    // Optional game context (game client, player ECS, etc.)
    game?: any;
    // When set, hide the root interface's own sprite/rect widgets (chrome) while
    // still rendering its mounted content. rootGroupId is the root interface id.
    hideStockChrome?: boolean;
    rootGroupId?: number;
    // A custom gameframe can hide stock widgets by group or content type.
    widgetRules?: WidgetRule[];
    // Root-interface uids whose own chrome should NOT be hidden by hideStockChrome.
    keepChromeUids?: number[];
    // Access to cache for plugin-driven child loading
    getCacheSystem?: () => CacheSystem;
    widgetManager?: WidgetManager;
    // Drawn after the widgets, before the right-click menu.
    drawAboveWidgets?: () => void;
    afterWidgetDrawn?: (uid: number, widget: WidgetNode) => void;
    afterInterfaceDrawn?: (group: number) => void;
    afterMenuDrawn?: () => void;
    /** What the host draws something after, clipped to the pass only: a layer's uid, or `group << 16 | 0xffff`. */
    drawAfter?: ReadonlySet<number>;
    /** Which of `drawAfter` are in a widget, itself included: their turn when it isn't drawn, as it is outside the clip. */
    drawAfterInside?: ReadonlyMap<number, readonly number[]>;
    /** Called for each of `drawAfter` as it is drawn, and without one after a dragged item. */
    drawnAfter?: (uid?: number) => void;
    /** Side-panel widget uids: the host draws its widget overlays right after one of these. */
    widgetOverlayAnchors?: ReadonlySet<number>;
    /** Called once per pass, right after an anchor widget's own content is drawn. */
    widgetOverlayAnchorDrawn?: (uid: number) => void;
    // Optional: request a full repaint from the host overlay when any widget input mutates state.
    requestRepaintAll?: () => void;
    steelFrame?: {
        edges?: { top?: any; bottom?: any; left?: any; right?: any };
        corners?: { tl?: any; tr?: any; bl?: any; br?: any };
        close?: { url: string; w: number; h: number };
        divider?: { url: string; w: number; h: number };
        background?: { url: string };
    };
    scrollbarArrows?: { upUrl: string; downUrl: string };
    scrollbarDragger?: { url: string; w: number; h: number };
    // Generic model renderer for IF3 type-6 widgets
    renderModelCanvas?: (
        modelId: number,
        params: {
            xan2d?: number;
            yan2d?: number;
            zan2d?: number;
            zoom2d?: number;
            zoom3d?: number;
            offsetX2d?: number;
            offsetY2d?: number;
            orthographic?: boolean;
            widget?: any;
            sequenceId?: number;
            sequenceFrame?: number;
            interpolation?: FrameInterpolation;
            depthTest?: boolean;
            // Lighting parameters
            ambient?: number;
            contrast?: number;
            lightX?: number;
            lightY?: number;
            lightZ?: number;
        },
        width: number,
        height: number,
    ) => { canvas: HTMLCanvasElement; offsetX: number; offsetY: number } | undefined;
    openGroup?: (groupId: number | string) => void;
    // Skip legacy GL hover/tooltip text. CS2 tooltip widgets remain rendered normally.
    skipTooltip?: boolean;
};

/** Keep opted-in overlays beneath the context menu in the shared widget pass. */
export function drawBeforeContextMenu(drawOverlay: (() => void) | undefined, drawMenu: () => void): void {
    let overlayFailed = false;
    let overlayError: unknown;
    try { drawOverlay?.(); } catch (error) { overlayFailed = true; overlayError = error; }
    drawMenu();
    if (overlayFailed) console.error("Error drawing above-widget overlay:", overlayError);
}

/** Preserve each root's hook, then add a shared overlay at the final rendered root. */
export function composeDrawAboveWidgets(
    existing: (() => void) | undefined,
    isLastRoot: boolean,
    drawOverlay: (() => void) | undefined,
): (() => void) | undefined {
    if (!isLastRoot || !drawOverlay) return existing;
    return () => {
        try {
            existing?.();
        } finally {
            drawOverlay();
        }
    };
}

/** Remove newly registered overlay bounds for bookkeeping in a later layer. */
export function captureAppendedRects<T>(rects: T[], draw: () => void): T[] {
    const initialLength = rects.length;
    let appended: T[] = [];
    try {
        draw();
    } finally {
        appended = rects.splice(initialLength);
    }
    return appended;
}

/** A custom gameframe's rule to hide stock widgets. All specified fields must
 * match (uid, group, type, contentType). */
export type WidgetRule = {
    /** Match an exact widget uid ((group << 16) | child). */
    uid?: number;
    /** Match the widget's interface group (uid >>> 16). */
    group?: number;
    /** Match the widget type (0 container, 3 rect, 4 text, 5 sprite...). */
    type?: number;
    /** Match the widget's contentType (e.g. 1339 = compass). */
    contentType?: number;
    /** Match only widgets that do (true) or don't (false) show an item, e.g. search result icons. */
    item?: boolean;
    /** Match the widget's RGB colour (rectangles/text), e.g. the white transparent-chat backing. */
    colour?: number;
    hide?: boolean;
};
