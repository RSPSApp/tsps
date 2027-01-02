import { App as PicoApp, Program } from "picogl";

import { CacheIndex } from "../../rs/cache/CacheIndex";
import { CacheSystem } from "../../rs/cache/CacheSystem";
import { BitmapFont } from "../../rs/font/BitmapFont";
import { ClientState } from "../../game/ClientState";
import { recorder, UI_FULL, UI_REDRAW } from "../../common/debug/FrameRecorder";
import { getCanvasCssSize, isTouchDevice } from "../../common/utils/DeviceUtil";
import { getPerformancePolicy } from "../../game/performance/PerformancePolicy";
import { mobileHudScale } from "../../game/widgets/MobileHudLayout";
import { FONT_BOLD_12, FONT_VERDANA_13 } from "../fonts";
import { getChooseOptionMenuRect, getMenuRenderScale } from "../../widgets/gl/choose-option";
import { clickCrossOverlay } from "../ClickCross";
import { tapLabelOverlay } from "../TapLabel";
import { MINIMAP_DOTS_MS, MINIMAP_REFRESH_MS, minimapDotsSignature, minimapSignature } from "../../widgets/gl/minimapSignature";

import { GLRenderer } from "../../widgets/gl/renderer";
import {
    GLRenderOpts,
    beginWidgetUiFrame,
    detachGLUI,
    drawContextMenuGL,
    processWidgetUiInput,
    renderWidgetTreeGL,
} from "../../widgets/gl/widgets-gl";
import { drawTextGL } from "../../widgets/components/TextRenderer";
import type { WidgetManager } from "../../widgets/WidgetManager";
import type { WidgetNode } from "../../widgets/WidgetNode";
import type { GameFrameDrawContext, OverlayPlacement, WidgetOverlay } from "../../game/plugins/ClientPluginManager";
import { composeDrawAboveWidgets } from "../../widgets/gl/widgetsGl/glRenderOpts";
import { Overlay, OverlayInitArgs, OverlayUpdateArgs, RenderPhase } from "./Overlay";
import { isCurrentClientType, reportedClientType } from "../../rs/cs2/ClientType";
import { overlayFontsVersion } from "../../runelite/client/ui/overlay/OverlayFonts";
import { menuOptionDisplayText } from "../menu/menuOptionDisplayText";

/**
 * The enhanced client's mouseover text setting, mouseover_text_disabled from rev 241 (it was
 * 12377, mouseover_text_enabled). For clienttype 10 the game draws that text itself (cache
 * script 4726, while this is 0) and lays HUD overlays out below it (4731).
 */
const VARBIT_MOUSEOVER_TEXT_DISABLED = 10035;

export interface WidgetsContext {
    getCacheSystem: () => CacheSystem;
    getFontLoader?: () => (id: number) => BitmapFont | undefined;
    getWidgetRoot?: () => any; // Legacy single-root fallback
    getWidgetRoots?: () => any[]; // Optional layered roots (viewport + modals)
    getWidgetManager?: () => WidgetManager | undefined;
    getItemIconCanvas?: () => (
        itemId: number,
        qty?: number,
        outline?: number,
        shadow?: number,
        quantityMode?: number,
    ) => HTMLCanvasElement | undefined;
    getObjLoader?: () => any;
    // Optional game context for plugins (e.g., player ECS, map state)
    getGameContext?: () => any;
    getRenderModelCanvas?: () => (
        modelId: number,
        params: any,
        width: number,
        height: number,
    ) => { canvas: HTMLCanvasElement; offsetX: number; offsetY: number } | undefined;
}

type WidgetRenderEntry = {
    root: any;
    renderOpts: GLRenderOpts;
};

const groupOf = (root: any): number => root?.groupId ?? ((root?.uid ?? 0) >>> 16);

/** For every widget around one of the layers or interfaces (`group << 16 | 0xffff`), which ones it has in it. */
export function widgetsAround(keys: ReadonlySet<number>, manager: WidgetManager | null | undefined): Map<number, number[]> {
    const around = new Map<number, [key: number, depth: number][]>();
    for (const key of keys) {
        const container = (uid: number) => manager?.getInterfaceParentContainerUid(uid >>> 16);
        let uid = (key & 0xffff) === 0xffff ? container(key) : key;
        for (let depth = 0; uid !== undefined && uid !== -1 && depth < 100; depth++) {
            const inside = around.get(uid) ?? [];
            inside.push([key, depth]);
            around.set(uid, inside);
            const parent: number | undefined = manager?.getWidgetByUid(uid)?.parentUid;
            uid = parent === undefined || parent === -1 ? container(uid) : parent;
        }
    }
    return new Map([...around].map(([uid, inside]) => [uid, inside.sort((a, b) => b[1] - a[1]).map(([key]) => key)]));
}

/**
 * Side-panel widgets the widget overlays anchor to: the fixed 317 side panels, the
 * resizable side container and the modern side background. Overlays are drawn right after
 * one of these is drawn, so later widgets (tooltips, menus) stay on top of them.
 */
const WIDGET_OVERLAY_ANCHORS = new Set<number>([
    (548 << 16) | 80, // Toplevel.SIDE_PANELS
    (161 << 16) | 73, // ToplevelOsrsStretch.SIDE_CONTAINER
    (164 << 16) | 70, // ToplevelPreEoc.SIDE_BACKGROUND
]);

export type OverlayRedrawPlan = {
    /** The overlays drawn differ from last pass (a plugin toggled): everything redraws. */
    setChanged: boolean;
    /** A changed overlay cannot say where it draws: everything redraws. */
    needsFullRedraw: boolean;
    /** Where the changed overlays were and will be, when every one of them could say. */
    dirtyRects: DirtyRect[];
};

/** The Welcome Screen ("Click here to play"), shown as the root interface after login. */
const WELCOME_SCREEN_GROUP_ID = 378;

/**
 * The overlays to draw under this root interface. The Welcome Screen hides the scene, which
 * natively it covers; the overlays that draw over the scene and under interfaces (ground item
 * labels, NPC highlights, tile markers) would show around its widgets, so they wait for the game.
 */
export function overlaysForRootInterface<T extends { drawBelowWidgets?: boolean }>(
    overlays: readonly T[],
    rootInterface: number,
): T[] {
    if (rootInterface !== WELCOME_SCREEN_GROUP_ID) return [...overlays];
    return overlays.filter((overlay) => overlay.drawBelowWidgets !== true);
}

const EMPTY_DIRTY_RECTS: DirtyRect[] = [];
const CLEAN_OVERLAY_PLAN: OverlayRedrawPlan = {
    setChanged: false,
    needsFullRedraw: false,
    dirtyRects: EMPTY_DIRTY_RECTS,
};

/**
 * Decides how the overlays' changes since the last pass redraw. Polls every overlay's
 * signature (and records it): a changed overlay with `coverage()` contributes its previous and
 * coming rects, one without forces a full redraw.
 */
export function planWidgetOverlayRedraw(
    overlays: readonly WidgetOverlay[],
    previous: readonly WidgetOverlay[],
    signatures: WeakMap<WidgetOverlay, string>,
    rects: WeakMap<WidgetOverlay, DirtyRect[]>,
    clamp: (x: number, y: number, w: number, h: number, overlay: WidgetOverlay) => DirtyRect | undefined,
): OverlayRedrawPlan {
    const setChanged =
        overlays.length !== previous.length || overlays.some((overlay, i) => overlay !== previous[i]);
    const dirtyRects: DirtyRect[] = [];
    let needsFullRedraw = false;
    for (const overlay of overlays) {
        const signature = overlay.signature();
        if (signature === signatures.get(overlay)) continue;
        signatures.set(overlay, signature);
        if (needsFullRedraw) continue;
        const coverage = overlay.coverage?.();
        if (!coverage) {
            needsFullRedraw = true;
            continue;
        }
        for (const rect of rects.get(overlay) ?? []) dirtyRects.push(rect);
        for (const r of coverage) {
            const rect = clamp(Math.floor(r.x), Math.floor(r.y), Math.ceil(r.w) + 1, Math.ceil(r.h) + 1, overlay);
            if (rect) dirtyRects.push(rect);
        }
    }
    if (!setChanged && !needsFullRedraw && dirtyRects.length === 0) return CLEAN_OVERLAY_PLAN;
    return { setChanged, needsFullRedraw, dirtyRects };
}

/** The part two rects share, or undefined when they do not overlap. */
export function intersectRect(a: DirtyRect, b: DirtyRect): DirtyRect | undefined {
    const x0 = Math.max(a.x, b.x);
    const y0 = Math.max(a.y, b.y);
    const x1 = Math.min(a.x + a.w, b.x + b.w);
    const y1 = Math.min(a.y + a.h, b.y + b.h);
    return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : undefined;
}

/**
 * The scene viewport (main canvas device pixels) on the widget canvas, where the below-widget
 * (ABOVE_SCENE) overlays may draw. Undefined when there is none to clip to: no usable viewport,
 * or one covering the whole canvas (resizable mode, the HUD hidden).
 */
export function sceneViewportClip(
    viewport: { x: number; y: number; width: number; height: number } | undefined,
    scaleX: number,
    scaleY: number,
    canvasW: number,
    canvasH: number,
): DirtyRect | undefined {
    if (!viewport) return undefined;
    const x0 = Math.max(0, Math.round(viewport.x * scaleX));
    const y0 = Math.max(0, Math.round(viewport.y * scaleY));
    const x1 = Math.min(canvasW, Math.round((viewport.x + viewport.width) * scaleX));
    const y1 = Math.min(canvasH, Math.round((viewport.y + viewport.height) * scaleY));
    if (!(x1 - x0 > 2 && y1 - y0 > 2)) return undefined;
    if (x0 === 0 && y0 === 0 && x1 === canvasW && y1 === canvasH) return undefined;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

type DirtyRect = {
    x: number;
    y: number;
    w: number;
    h: number;
};

function sameRect(a: DirtyRect, b: DirtyRect): boolean {
    return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

type MouseOverTextVisualState = {
    signature: string;
    text?: string;
    rect?: DirtyRect;
    x?: number;
    y?: number;
};

const CLOSED_MENU_VISUAL: { signature: string; rect?: DirtyRect } = { signature: "closed" };
const HIDDEN_MOUSE_OVER_TEXT: MouseOverTextVisualState = { signature: "hidden" };

export class WidgetsOverlay implements Overlay {
    getWidgetInputPoint(widget: WidgetNode): { x: number; y: number } | undefined {
        if (widget._absX === undefined || widget._absY === undefined) return undefined;
        return {
            x: (widget._absX + (widget._absWidth ?? widget.width) / 2) / this.overlayScaleX,
            y: (widget._absY + (widget._absHeight ?? widget.height) / 2) / this.overlayScaleY,
        };
    }

    private app!: PicoApp;
    private glRenderer?: GLRenderer;
    private overlayCanvas?: HTMLCanvasElement;
    private renderCanvas?: HTMLCanvasElement;
    private overlayScaleX: number = 1;
    private overlayScaleY: number = 1;
    private widgetEntries: WidgetRenderEntry[] = [];
    /** Overlays for the current pass, drawn from inside the tree at an anchor widget. */
    private currentWidgetOverlays: WidgetOverlay[] | null = null;
    private currentBeforeMenuOverlays: WidgetOverlay[] = [];
    /** Overlays that draw after a layer or interface (`drawAfter`), and all they draw after. */
    private insideOverlays: WidgetOverlay[] = [];
    private insideKeys: ReadonlySet<number> | undefined;
    /** Which of `insideKeys` the tree has reached in the rect being redrawn. */
    private readonly insideDrawn = new Set<number>();
    /** Which of `insideKeys` are in each widget, the innermost first. */
    private insideWidgets: ReadonlyMap<number, readonly number[]> | undefined;
    /** What overlays are clipped to while they draw: the dirty rect, or the canvas inside the tree. */
    private overlayClip: DirtyRect | undefined;
    private overlayDrawnThisPass = false;
    private menuOverlayDrawnThisPass = false;
    /**
     * Device rects per overlay layer as of its last draw: anchored (status bars, drawn inside
     * the tree), above the tree (opponent info ...) and before the menu (tooltips, rune pouch).
     * A partial pass redraws only some layers, so each keeps its own rects and
     * widgetOverlayRects is rebuilt from all three at the end of every pass.
     */
    private anchorOverlayRects: DirtyRect[] = [];
    private aboveOverlayRects: DirtyRect[] = [];
    private beforeMenuOverlayRects: DirtyRect[] = [];
    /** Set when anchored overlays were drawn in any dirty rect of the current pass. */
    private anchorDrawnThisPass = false;
    /** During a partial pass, the dirty rect being redrawn: overlays drawn there are clipped to it. */
    private beforeMenuClip: DirtyRect | undefined;
    private visible: Map<number, boolean> = new Map();
    private hasPresentedFrame: boolean = false;

    // PERF: Cached arrays and objects to avoid per-frame allocations
    private cachedRootSources: any[] = [];
    // PERF: Cached baseRenderOpts to avoid creating object with arrow functions every frame
    private cachedBaseRenderOpts: Omit<
        GLRenderOpts,
        "rootOffsetX" | "rootOffsetY" | "rootScale" | "rootScaleX" | "rootScaleY"
    > | null = null;
    // Tracks root-set changes so we can force one full redraw/input rebuild.
    private lastRootSignature: string = "";
    private rootSetChanged: boolean = true;

    private lastMenuVisualSignature: string = "";
    /** The overlays drawn last pass, in order: a different set redraws the whole UI. */
    private lastWidgetOverlays: WidgetOverlay[] = [];
    /** Each overlay's signature and device rects as of its last draw, for partial overlay redraws. */
    private readonly lastOverlaySignatures = new WeakMap<WidgetOverlay, string>();
    /** overlayFontsVersion() at the last pass. */
    private lastOverlayFontsVersion = -1;
    private readonly lastOverlayRects = new WeakMap<WidgetOverlay, DirtyRect[]>();
    /** Device rects the above-widget overlays drew last. */
    private widgetOverlayRects: DirtyRect[] = [];
    /** Device rects the below-widget overlays drew last. */
    private belowWidgetOverlayRects: DirtyRect[] = [];
    /**
     * Where the placed overlays are. A partial pass draws an overlay once per rect, and placing it
     * again would stack it under itself.
     */
    private readonly placements = new Map<WidgetOverlay, { width: number; height: number; at: OverlayPlacement | undefined }>();
    /** This pass's scene viewport on the widget canvas, which below-widget overlays are clipped to. */
    private sceneClip?: DirtyRect;
    /** Device rects the open menu covers, as last drawn: itself first, then its submenus. */
    private menuRects: DirtyRect[] = [];
    private menuSubRect?: DirtyRect;
    /** A submenu closed: what it covered has to be drawn again next frame. */
    private menuNeedsRestore = false;
    private lastTradeAmountOverlaySignature: string = "";
    private lastMouseOverTextSignature: string = "";
    private lastMouseOverTextRect?: DirtyRect;

    // Public property to enable/disable the overlay
    public enabled: boolean = true;

    constructor(
        program: Program,
        private ctx: WidgetsContext,
    ) {
        void program;
    }

    /**
     * Get the GL canvas where the click registry is stored.
     * Used for cleaning up click targets when interfaces close.
     */
    getGLCanvas(): HTMLCanvasElement | undefined {
        return this.glRenderer?.canvas as HTMLCanvasElement | undefined;
    }

    /** Rebuild type-dependent widget models, including portraits already baked into textures. */
    invalidateDefinitionCaches(): void {
        const canvas = this.getGLCanvas() as (HTMLCanvasElement & {
            __modelRenderCache?: Map<string, unknown>;
            __animatedModelMemo?: Map<number, unknown>;
        }) | undefined;
        for (const key of canvas?.__modelRenderCache?.keys() ?? []) this.glRenderer?.deleteTexture(key);
        for (const uid of canvas?.__animatedModelMemo?.keys() ?? []) this.glRenderer?.deleteTexture(`wm:dyn:${uid}`);
        canvas?.__modelRenderCache?.clear();
        canvas?.__animatedModelMemo?.clear();
        this.ctx.getWidgetManager?.()?.invalidateAll();
        this.hasPresentedFrame = false;
        this.rootSetChanged = true;
    }

    dispose(): void {
        if (this.glRenderer) {
            try {
                detachGLUI(this.glRenderer);
            } catch {}
        }
        this.glRenderer = undefined;
        this.renderCanvas = undefined;
        this.sceneClip = undefined;
        this.placements.clear();
        if (this.overlayCanvas?.parentElement) {
            try {
                this.overlayCanvas.parentElement.removeChild(this.overlayCanvas);
            } catch {}
        }
        this.overlayCanvas = undefined;
        this.hasPresentedFrame = false;
        this.rootSetChanged = true;
        this.lastRootSignature = "";
        this.lastWidgetOverlays = [];
        this.widgetOverlayRects = [];
        this.anchorOverlayRects = [];
        this.aboveOverlayRects = [];
        this.beforeMenuOverlayRects = [];
        this.belowWidgetOverlayRects = [];
        this.lastMenuVisualSignature = "";
        this.menuRects = [];
        this.menuSubRect = undefined;
        this.menuNeedsRestore = false;
        this.lastTradeAmountOverlaySignature = "";
        this.lastMouseOverTextSignature = "";
        this.lastMouseOverTextRect = undefined;
    }

    clearAndHide(): void {
        this.clearOverlayCanvas();
        if (this.overlayCanvas) {
            this.overlayCanvas.style.display = "none";
        }
    }

    init(args: OverlayInitArgs): void {
        this.dispose();
        this.app = args.app;

        // Render widgets into a real transparent overlay canvas stacked above the
        // scene canvas so we avoid re-uploading and re-compositing a full-screen
        // widget texture every frame.
        this.overlayCanvas = document.createElement("canvas");
        this.overlayCanvas.width = this.app.width;
        this.overlayCanvas.height = this.app.height;
        this.overlayCanvas.style.position = "absolute";
        this.overlayCanvas.style.inset = "0";
        this.overlayCanvas.style.width = "100%";
        this.overlayCanvas.style.height = "100%";
        this.overlayCanvas.style.pointerEvents = "none";
        this.overlayCanvas.style.background = "transparent";
        this.attachOverlayCanvas();

        // Initialize GL renderer for widgets
        try {
            this.renderCanvas = document.createElement("canvas");
            this.renderCanvas.width = this.overlayCanvas.width;
            this.renderCanvas.height = this.overlayCanvas.height;
            this.glRenderer = new GLRenderer(this.renderCanvas);
            const overlaySize = this.getOverlayRenderSize();
            this.glRenderer.resize(overlaySize.width, overlaySize.height);
        } catch (e) {
            console.error("Failed to initialize GLRenderer for widgets:", e);
        }
    }

    update(args: OverlayUpdateArgs): void {
        void args;
        if (!this.glRenderer || !this.overlayCanvas) {
            console.warn("WidgetsOverlay: No GL renderer or canvas");
            return;
        }

        this.attachOverlayCanvas();

        // Update canvas size if needed
        const overlaySize = this.getOverlayRenderSize();
        if (
            this.overlayCanvas.width !== overlaySize.width ||
            this.overlayCanvas.height !== overlaySize.height ||
            this.glRenderer.canvas.width !== overlaySize.width ||
            this.glRenderer.canvas.height !== overlaySize.height
        ) {
            this.overlayCanvas.width = overlaySize.width;
            this.overlayCanvas.height = overlaySize.height;
            this.glRenderer.resize(overlaySize.width, overlaySize.height);
            this.hasPresentedFrame = false;
            this.rootSetChanged = true;
            console.log(`WidgetsOverlay: Resized to ${overlaySize.width}x${overlaySize.height}`);
        }

        // PERF: Reuse cached array instead of allocating new one each frame
        const rootSources = this.cachedRootSources;
        rootSources.length = 0;
        if (typeof this.ctx.getWidgetRoots === "function") {
            const layered = this.ctx.getWidgetRoots();
            if (Array.isArray(layered)) {
                for (const root of layered) if (root) rootSources.push(root);
            }
        }
        if (!rootSources.length) {
            const single = this.ctx.getWidgetRoot?.();
            if (single) rootSources.push(single);
        }

        // PERF: Build signature without .map() to avoid intermediate array allocation
        let signature = "";
        for (let i = 0; i < rootSources.length; i++) {
            const root = rootSources[i];
            if (i > 0) signature += ",";
            signature += root && typeof root.uid === "number" ? root.uid : (root?.groupId ?? "");
        }
        if (signature !== this.lastRootSignature) {
            this.lastRootSignature = signature;
            this.rootSetChanged = true;
        }

        // PERF: Reuse cached baseRenderOpts, only update changing values
        const cacheSystem = this.ctx.getCacheSystem();
        let spriteIndex;
        try {
            spriteIndex = cacheSystem.getIndex(8); // Sprites index
        } catch (e) {
            console.warn("WidgetsOverlay: Could not get sprites index:", e);
        }
        const hostCanvas = this.app.gl.canvas as HTMLCanvasElement;

        // Create baseRenderOpts once, then update only changing fields
        if (!this.cachedBaseRenderOpts) {
            this.cachedBaseRenderOpts = {
                spriteIndex: spriteIndex as CacheIndex,
                fontLoader: this.ctx.getFontLoader?.() || (() => undefined),
                visible: this.visible,
                debug: false,
                hostW: this.app.width,
                hostH: this.app.height,
                hostCanvas: hostCanvas || undefined,
                itemIconCanvas: this.ctx.getItemIconCanvas?.(),
                objLoader: this.ctx.getObjLoader?.(),
                renderModelCanvas: this.ctx.getRenderModelCanvas?.(),
                game: this.ctx.getGameContext?.(),
                getCacheSystem: () => this.ctx.getCacheSystem(),
                widgetManager: this.ctx.getWidgetManager?.(),
                requestRepaintAll: () => {
                    // The overlay is redrawn every PostPresent; no extra action needed
                },
                openGroup: (groupId: number | string) => {
                    try {
                        let gid: number | undefined;
                        if (typeof groupId === "number") {
                            gid = groupId;
                        } else if (groupId === "skill_guide") {
                            gid = 214;
                        } else if (groupId === "equipment_stats") {
                            gid = 84;
                        }

                        if (gid !== undefined) {
                            const client = this.ctx.getGameContext?.()?.osrsClient;
                            if (client?.widgetSessionManager) {
                                client.widgetSessionManager.open(gid, { modal: true });
                            }
                        }
                    } catch (e) {
                        console.error("Failed to open group", groupId, e);
                    }
                },
            };
        }
        // Update only the fields that may change each frame
        const baseRenderOpts = this.cachedBaseRenderOpts;
        baseRenderOpts.spriteIndex = spriteIndex as CacheIndex;
        baseRenderOpts.hostW = overlaySize.width;
        baseRenderOpts.hostH = overlaySize.height;
        baseRenderOpts.hostCanvas = hostCanvas || undefined;
        baseRenderOpts.widgetManager = this.ctx.getWidgetManager?.();
        baseRenderOpts.game = this.ctx.getGameContext?.();
        const activeGameFrame = this.ctx.getGameContext?.()?.osrsClient?.clientPlugins?.activeGameFrame?.();
        baseRenderOpts.hideStockChrome = activeGameFrame?.hideStockChrome?.() === true;
        baseRenderOpts.rootGroupId = this.ctx.getWidgetManager?.()?.rootInterface;

        // PERF: Reuse cached array instead of allocating new one each frame
        this.widgetEntries.length = 0;
        for (const source of rootSources) {
            const entry = this.prepareWidgetEntry(source, baseRenderOpts);
            if (entry) this.widgetEntries.push(entry);
        }
        // Sprite draws can queue cache icons for later (the minimap after a map load): upload a
        // small slice each rendered frame instead of all of them in the minimap draw.
        try {
            const textureCache = (this.glRenderer.canvas as any).__textureCache;
            textureCache?.warmPendingSprites?.(2);
        } catch {}
    }

    private prepareWidgetEntry(
        root: any,
        baseRenderOpts: Omit<
            GLRenderOpts,
            "rootOffsetX" | "rootOffsetY" | "rootScale" | "rootScaleX" | "rootScaleY"
        >,
    ): WidgetRenderEntry | undefined {
        if (!root) return undefined;
        // Layout is done by computeWidgetRoots() - don't re-layout here
        // Widgets position themselves via their xPositionMode/yPositionMode alignment.
        // No external centering needed - just render at computed positions.
        // Keep legacy GL hover/tooltip text disabled; CS2-generated tooltip widgets are canonical.
        const gameFrame = this.ctx.getGameContext?.()?.osrsClient?.clientPlugins?.activeGameFrame?.();
        const renderOpts: GLRenderOpts = {
            ...baseRenderOpts,
            widgetRules: gameFrame?.widgetRules?.(),
            keepChromeUids: gameFrame?.keepChrome?.(),
            widgetOverlayAnchors: WIDGET_OVERLAY_ANCHORS,
            widgetOverlayAnchorDrawn: () => this.drawWidgetOverlaysAtAnchor(),
            rootOffsetX:
                typeof (root as any).__widgetRenderOffsetX === "number"
                    ? Math.round(Number((root as any).__widgetRenderOffsetX) * this.overlayScaleX)
                    : 0,
            rootOffsetY:
                typeof (root as any).__widgetRenderOffsetY === "number"
                    ? Math.round(Number((root as any).__widgetRenderOffsetY) * this.overlayScaleY)
                    : 0,
            rootScale:
                typeof (root as any).__widgetRenderScale === "number"
                    ? Number((root as any).__widgetRenderScale) * this.overlayScaleX
                    : 1.0,
            rootScaleX:
                typeof (root as any).__widgetRenderScaleX === "number"
                    ? Number((root as any).__widgetRenderScaleX) * this.overlayScaleX
                    : undefined,
            rootScaleY:
                typeof (root as any).__widgetRenderScaleY === "number"
                    ? Number((root as any).__widgetRenderScaleY) * this.overlayScaleY
                    : undefined,
            skipTooltip: true,
        };
        return { root, renderOpts };
    }

    private clampRectToCanvas(x: number, y: number, w: number, h: number): DirtyRect | undefined {
        const canvasW = this.glRenderer?.width ?? this.app.width;
        const canvasH = this.glRenderer?.height ?? this.app.height;
        const x0 = Math.max(0, x | 0);
        const y0 = Math.max(0, y | 0);
        const x1 = Math.min(canvasW, (x | 0) + Math.max(0, w | 0));
        const y1 = Math.min(canvasH, (y | 0) + Math.max(0, h | 0));
        if (x1 <= x0 || y1 <= y0) return undefined;
        return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }

    /** An overlay's rect on the canvas; a below-widget overlay's only its part in the scene viewport, where it is clipped to. */
    private clampOverlayRect(overlay: WidgetOverlay, x: number, y: number, w: number, h: number): DirtyRect | undefined {
        const rect = this.clampRectToCanvas(x, y, w, h);
        const clip = overlay.drawBelowWidgets === true ? this.sceneClip : undefined;
        return rect && clip ? intersectRect(rect, clip) : rect;
    }

    /** Reads this frame's scene clip; whether it differs from last frame's. */
    private updateSceneClip(): boolean {
        const prev = this.sceneClip;
        const next = this.getSceneViewportClip();
        this.sceneClip = next;
        if (!prev || !next) return prev !== next;
        return prev.x !== next.x || prev.y !== next.y || prev.w !== next.w || prev.h !== next.h;
    }

    private getSceneViewportClip(): DirtyRect | undefined {
        const renderer = this.ctx.getGameContext?.()?.osrsClient?.renderer as any;
        const viewport = renderer?.getSceneViewportClipRect?.() ?? renderer?.getSceneViewportWidgetRect?.();
        const canvasW = (this.glRenderer?.width ?? this.app.width) | 0;
        const canvasH = (this.glRenderer?.height ?? this.app.height) | 0;
        return sceneViewportClip(viewport, this.overlayScaleX, this.overlayScaleY, canvasW, canvasH);
    }

    private getRootRect(widgetManager: WidgetManager, root: any): DirtyRect | undefined {
        const rootIndex = root && typeof root.rootIndex === "number" ? root.rootIndex | 0 : -1;
        if (rootIndex < 0 || rootIndex >= widgetManager.rootWidgetCount) return undefined;
        return this.clampRectToCanvas(
            Math.round((widgetManager.rootWidgetXs[rootIndex] | 0) * this.overlayScaleX),
            Math.round((widgetManager.rootWidgetYs[rootIndex] | 0) * this.overlayScaleY),
            Math.round((widgetManager.rootWidgetWidths[rootIndex] | 0) * this.overlayScaleX),
            Math.round((widgetManager.rootWidgetHeights[rootIndex] | 0) * this.overlayScaleY),
        );
    }

    private lastHoverVisualWidgets: WidgetNode[] = [];

    private invalidateHoverVisuals(widgetManager: WidgetManager): void {
        const target = (this.glRenderer?.canvas as any)?.__clicks?.getHoverTarget?.();
        const widget = typeof target?.widgetUid === 'number' ? widgetManager.getWidgetByUid(target.widgetUid) : undefined;
        const owner = typeof widget?.hoverOwnerUid === 'number' ? widgetManager.getWidgetByUid(widget.hoverOwnerUid) : undefined;
        const next = [widget, owner].filter((entry): entry is WidgetNode => !!entry);
        if (next.length === this.lastHoverVisualWidgets.length && next.every((entry, i) => entry === this.lastHoverVisualWidgets[i])) return;
        const managerAny = widgetManager as any;
        for (const entry of new Set([...this.lastHoverVisualWidgets, ...next])) {
            if (entry.mouseOverColor !== undefined || entry.mouseOverColor2 !== undefined || entry.text2) {
                if (typeof managerAny.invalidateWidgetContent === "function") {
                    managerAny.invalidateWidgetContent(entry, "widget-hover");
                } else {
                    widgetManager.invalidateWidgetRender(entry, "widget-hover");
                }
            }
        }
        this.lastHoverVisualWidgets = next;
    }

    /** Which legacy component the mouse is over; redraws what that shows or hides. */
    private updateIf1MouseOver(widgetManager: WidgetManager): void {
        const client = widgetManager.osrsClient as any;
        const input = client?.inputManager;
        // An open menu keeps what it was opened over; a held component names nothing.
        const bridge = (this.glRenderer?.canvas as any)?.__inputBridge;
        if (!input || !bridge || client.menuOpen) return;
        widgetManager.if1MouseOver?.update(
            client.dragSourceWidget ? null : bridge.getPointerPos(input),
            widgetManager,
        );
    }

    private getWidgetDirtyRect(widget: any): DirtyRect | undefined {
        const x = Number(widget?._absX);
        const y = Number(widget?._absY);
        const w = Number(widget?._absWidth);
        const h = Number(widget?._absHeight);
        if (
            !Number.isFinite(x) ||
            !Number.isFinite(y) ||
            !Number.isFinite(w) ||
            !Number.isFinite(h)
        ) {
            return undefined;
        }
        return this.clampRectToCanvas(
            Math.floor(x) - 1,
            Math.floor(y) - 1,
            Math.ceil(w) + 2,
            Math.ceil(h) + 2,
        );
    }

    private rectsIntersect(a: DirtyRect, b: DirtyRect): boolean {
        return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    }

    private rectsOverlapOrTouch(a: DirtyRect, b: DirtyRect): boolean {
        return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
    }

    private mergeDirtyRects(rects: DirtyRect[]): DirtyRect[] {
        if (rects.length <= 1) return rects;
        const merged: DirtyRect[] = [];
        for (const rect of rects) {
            let current = rect;
            let changed = true;
            while (changed) {
                changed = false;
                for (let i = 0; i < merged.length; i++) {
                    const existing = merged[i];
                    if (!this.rectsOverlapOrTouch(current, existing)) continue;
                    const x0 = Math.min(current.x, existing.x);
                    const y0 = Math.min(current.y, existing.y);
                    const x1 = Math.max(current.x + current.w, existing.x + existing.w);
                    const y1 = Math.max(current.y + current.h, existing.y + existing.h);
                    current = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
                    merged.splice(i, 1);
                    changed = true;
                    break;
                }
            }
            merged.push(current);
        }
        return merged;
    }

    private clearOffscreenRect(rect: DirtyRect): void {
        if (!this.glRenderer) return;
        const gl = this.glRenderer.gl;
        const canvasW = this.glRenderer.width | 0;
        const canvasH = this.glRenderer.height | 0;
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(rect.x, canvasH - (rect.y + rect.h), rect.w, rect.h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.scissor(0, 0, canvasW, canvasH);
    }

    private attachOverlayCanvas(): void {
        const overlayCanvas = this.overlayCanvas;
        if (!overlayCanvas) return;
        const hostCanvas = this.app?.gl?.canvas as HTMLCanvasElement | undefined;
        const parent = hostCanvas?.parentElement;
        if (!parent) return;
        overlayCanvas.style.display = "";
        if (overlayCanvas.parentElement === parent) return;
        if (overlayCanvas.parentElement) {
            try {
                overlayCanvas.parentElement.removeChild(overlayCanvas);
            } catch {}
        }
        parent.appendChild(overlayCanvas);
    }

    private sizeCache: { w: number; h: number; at: number; size: { width: number; height: number } } | null =
        null;
    private lastDrawAt = 0;
    private lastDrawMouse = -1;
    /** When the next HUD redraw is due under the HUD rate cap; keeps the target cadence instead of halving it at 30 FPS. */
    private nextHudDrawAt = 0;
    private lastHudMaxHz = 0;

    private getOverlayRenderSize(): { width: number; height: number } {
        // Low/Medium can cache the measured size: clientWidth/getBoundingClientRect force
        // layout every frame, and the host size only changes on resize.
        const cacheMs = getPerformancePolicy().hudSizeCacheMs;
        if (cacheMs > 0) {
            const now = performance.now();
            const c = this.sizeCache;
            if (c && c.w === this.app.width && c.h === this.app.height && now - c.at < cacheMs) return c.size;
            const size = this.computeOverlayRenderSize();
            this.sizeCache = { w: this.app.width, h: this.app.height, at: now, size };
            return size;
        }
        return this.computeOverlayRenderSize();
    }

    private computeOverlayRenderSize(): { width: number; height: number } {
        const hostCanvas = this.app?.gl?.canvas as HTMLCanvasElement | undefined;
        const cssWidth =
            hostCanvas?.clientWidth ||
            hostCanvas?.offsetWidth ||
            hostCanvas?.getBoundingClientRect().width ||
            0;
        const cssHeight =
            hostCanvas?.clientHeight ||
            hostCanvas?.offsetHeight ||
            hostCanvas?.getBoundingClientRect().height ||
            0;
        const safeCssWidth = Math.max(1, Math.round(cssWidth || this.app.width || 1));
        const safeCssHeight = Math.max(1, Math.round(cssHeight || this.app.height || 1));
        const mainScaleX = Math.max(1, (this.app.width || 1) / safeCssWidth);
        const mainScaleY = Math.max(1, (this.app.height || 1) / safeCssHeight);
        const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
        // Desktop overlay matches the main buffer (device pixels) exactly; the
        // widget render scale is already integer-snapped in computeUiRenderMetrics,
        // so any extra overlay scaling here would re-introduce resampling blur.
        const targetUiScale = isTouchDevice ? Math.max(1, Math.min(dpr, 2)) : mainScaleX;
        this.overlayScaleX = Math.max(1, targetUiScale / mainScaleX);
        this.overlayScaleY = Math.max(1, targetUiScale / mainScaleY);
        const canvases = [this.overlayCanvas, this.renderCanvas];
        for (const canvas of canvases) {
            if (!canvas) continue;
            const canvasAny = canvas as any;
            canvasAny.__uiInputScaleX = this.overlayScaleX;
            canvasAny.__uiInputScaleY = this.overlayScaleY;
            // Propagate renderScaleX from the main canvas so choose-option and other
            // overlay renderers use the same scale source as overhead text/hitsplats.
            const hostRenderScale = (hostCanvas as any)?.__uiRenderScale;
            if (typeof hostRenderScale === "number" && hostRenderScale > 0) {
                canvasAny.__uiRenderScale = hostRenderScale;
            }
        }
        return {
            width: Math.max(1, Math.round(this.app.width * this.overlayScaleX)),
            height: Math.max(1, Math.round(this.app.height * this.overlayScaleY)),
        };
    }

    private clearOverlayCanvas(): void {
        this.glRenderer?.clear(0, 0, 0, 0);
        if (this.overlayCanvas) {
            const ctx = this.overlayCanvas.getContext("2d");
            ctx?.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
        }
        this.hasPresentedFrame = false;
    }

    private presentOverlayCanvas(full: boolean, rects: DirtyRect[]): void {
        if (!this.glRenderer || !this.overlayCanvas) return;
        const source = this.glRenderer.canvas;
        const ctx = this.overlayCanvas.getContext("2d");
        if (!ctx) return;
        recorder?.push("uiCopyMs");
        this.copyToOverlayCanvas(ctx, source, full, rects);
        recorder?.pop();
    }

    private copyToOverlayCanvas(
        ctx: CanvasRenderingContext2D,
        source: HTMLCanvasElement,
        full: boolean,
        rects: DirtyRect[],
    ): void {
        if (!this.glRenderer || !this.overlayCanvas) return;
        this.glRenderer.gl.flush();
        ctx.imageSmoothingEnabled = false;
        if (full || !this.hasPresentedFrame) {
            ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
            ctx.drawImage(source, 0, 0);
            this.hasPresentedFrame = true;
            return;
        }
        for (const rect of rects) {
            const x = rect.x | 0;
            const y = rect.y | 0;
            const w = Math.max(0, rect.w | 0);
            const h = Math.max(0, rect.h | 0);
            if (w <= 0 || h <= 0) continue;
            ctx.clearRect(x, y, w, h);
            ctx.drawImage(source, x, y, w, h, x, y, w, h);
        }
    }

    private getMenuAnchorPoint(menu: any): { x: number; y: number } {
        if (menu?.source === "widgets") {
            return {
                x: (menu?.x ?? 0) | 0,
                y: (menu?.y ?? 0) | 0,
            };
        }
        return {
            x: Math.round(((menu?.x ?? 0) | 0) * this.overlayScaleX),
            y: Math.round(((menu?.y ?? 0) | 0) * this.overlayScaleY),
        };
    }

    private getMenuVisualState(
        sharedUi: any,
        inputManager?: {
            mouseX?: number;
            mouseY?: number;
            clickMode3?: number;
            saveClickX?: number;
            saveClickY?: number;
        },
    ): { signature: string; rect?: DirtyRect } {
        const menu = sharedUi?.menu;
        if (!(menu && menu.open && Array.isArray(menu.entries) && menu.entries.length > 0)) {
            return CLOSED_MENU_VISUAL;
        }
        const fontLoader = this.ctx.getFontLoader?.() || (() => undefined);
        const hostW = this.glRenderer?.width || this.app.width;
        const hostH = this.glRenderer?.height || this.app.height;
        const anchor = this.getMenuAnchorPoint(menu);
        const rect = getChooseOptionMenuRect(
            fontLoader,
            {
                ...menu,
                x: anchor.x,
                y: anchor.y,
            },
            hostW,
            hostH,
            // Only this rect is redrawn and shown while the menu is open: it has to be the drawn one.
            getMenuRenderScale(this.glRenderer?.canvas),
        );
        const mx = (sharedUi?.mouseX ?? 0) | 0;
        const my = (sharedUi?.mouseY ?? 0) | 0;
        const clickMode3 = (inputManager?.clickMode3 ?? 0) | 0;
        const saveClickX = (inputManager?.saveClickX ?? -1) | 0;
        const saveClickY = (inputManager?.saveClickY ?? -1) | 0;
        let entriesSig = "";
        for (let i = 0; i < menu.entries.length; i++) {
            const entry = menu.entries[i];
            if (i > 0) entriesSig += "\u0001";
            entriesSig += `${entry?.option ?? ""}\u0002${entry?.target ?? ""}`;
        }
        const signature = `open:${menu.follow ? 1 : 0}:${menu.x | 0}:${
            menu.y | 0
        }:${mx}:${my}:${clickMode3}:${saveClickX}:${saveClickY}:${entriesSig}`;
        return { signature, rect };
    }

    /**
     * Builds the OSRS mouseover label from the active world menu. The client stores menu
     * entries in display order, so the first actionable entry is the default option.
     */
    private getMouseOverTextVisualState(menuOpen: boolean): MouseOverTextVisualState {
        const client = this.ctx.getGameContext?.()?.osrsClient;
        if (!client?.showMouseOverText || menuOpen || client.menuOpen) {
            return HIDDEN_MOUSE_OVER_TEXT;
        }
        // As the current client (desktop or mobile), the game draws the mouseover text itself
        // (script 4726); drawing ours too showed it twice. Ours is only for older client types.
        if (isCurrentClientType(reportedClientType(client.widgetManager?.rootInterface))) {
            return HIDDEN_MOUSE_OVER_TEXT;
        }
        if (client.varManager?.getVarbit?.(VARBIT_MOUSEOVER_TEXT_DISABLED) === 1) {
            return HIDDEN_MOUSE_OVER_TEXT;
        }

        const entries = Array.isArray(client.menuActiveSimpleEntries)
            ? client.menuActiveSimpleEntries
            : [];
        let topEntry: any;
        let optionCount = 0;
        for (const entry of entries) {
            const option = typeof entry?.option === "string" ? entry.option.trim() : "";
            if (!option || option.toLowerCase() === "cancel") continue;
            optionCount++;
            if (!topEntry) topEntry = entry;
        }

        let text = "";
        if (topEntry) {
            const option = menuOptionDisplayText(String(topEntry.option || "").trim());
            const target = String(topEntry.target || "").trim();
            text = target ? `${option} ${target}` : option;
            if (optionCount > 1) {
                text += `<col=ffffff> / ${optionCount - 1} more options`;
            }
        } else if (ClientState.isItemSelected === 1) {
            const itemName = String(ClientState.selectedSpellName || "").trim();
            text = `Use${itemName ? ` ${itemName}` : ""} ->`;
        } else if (ClientState.isSpellSelected) {
            const action = String(ClientState.selectedSpellActionName || "Cast").trim() || "Cast";
            const spellName = String(ClientState.selectedSpellName || "").trim();
            text = `${action}${spellName ? ` ${spellName}` : ""} ->`;
        }

        if (!text || !this.glRenderer) return HIDDEN_MOUSE_OVER_TEXT;

        const viewport = client.renderer?.getSceneViewportWidgetRect?.();
        const viewportX = Math.max(0, viewport?.x | 0);
        const viewportY = Math.max(0, viewport?.y | 0);
        const viewportWidth = Math.max(1, viewport?.width | 0 || this.app.width);
        const rectX = Math.round(viewportX * this.overlayScaleX);
        const rectY = Math.round(viewportY * this.overlayScaleY);
        const rectWidth = Math.max(
            1,
            Math.min(this.glRenderer.width - rectX, Math.round(viewportWidth * this.overlayScaleX)),
        );
        const { x: uiScaleX, y: uiScaleY } = this.getOverlayTextScale();
        const rectHeight = Math.max(1, Math.min(this.glRenderer.height - rectY, 20 * uiScaleY));
        if (rectX >= this.glRenderer.width || rectY >= this.glRenderer.height) {
            return HIDDEN_MOUSE_OVER_TEXT;
        }

        return {
            signature: `visible:${text}:${rectX}:${rectY}:${uiScaleX}:${uiScaleY}`,
            text,
            rect: { x: rectX, y: rectY, w: rectWidth, h: rectHeight },
            x: rectX + Math.round(4 * uiScaleX),
            y: rectY + Math.round(3 * uiScaleY),
        };
    }

    /**
     * Device pixels per layout pixel for text this overlay draws itself.
     *
     * overlayScaleX/Y alone is 1 on desktop (targetUiScale === mainScaleX), so it does NOT
     * account for HiDPI - the widget tree gets there by combining it with the renderer's
     * scale (see __widgetRenderScale usage in prepareWidgetEntry). Overlay-drawn text needs
     * the same combination or it renders at 1x into a device-pixel buffer, i.e. half size
     * on a 2x display. __uiRenderScale is the same source choose-option.ts uses.
     */
    getOverlayTextScale(): { x: number; y: number } {
        const renderScale = (this.overlayCanvas as any)?.__uiRenderScale;
        const base = typeof renderScale === "number" && renderScale > 0 ? renderScale : 1;
        return { x: base * this.overlayScaleX, y: base * this.overlayScaleY };
    }

    draw(phase: RenderPhase): void {
        // Only draw in PostPresent phase
        if (phase !== RenderPhase.PostPresent) {
            return;
        }

        if (!this.enabled) {
            this.clearOverlayCanvas();
            return;
        }

        if (!this.glRenderer || !this.overlayCanvas) {
            return;
        }

        // Low/Medium can cap HUD redraws, while frame-synchronized input still reaches the
        // persistent targets on every frame.
        const hudMaxHz = getPerformancePolicy().hudMaxHz;
        if (hudMaxHz > 0) {
            const now = performance.now();
            const im: any = this.ctx.getGameContext?.()?.osrsClient?.inputManager;
            const mouse = im ? ((im.mouseX | 0) << 16) | (im.mouseY | 0) : 0;
            // Dragging the camera moves the pointer every frame; the world view changes, but
            // the HUD does not, so keep it on the capped cadence until the drag ends.
            const cameraDragging =
                typeof im?.isCameraDragging === "function" && !!im.isCameraDragging();
            const urgent =
                !!(this.app.gl.canvas as any)?.__ui?.menu?.open ||
                (mouse !== this.lastDrawMouse && !cameraDragging);
            const intervalMs = 1000 / hudMaxHz;
            if (this.lastHudMaxHz !== hudMaxHz || this.nextHudDrawAt === 0) {
                this.lastHudMaxHz = hudMaxHz;
                this.nextHudDrawAt = this.lastDrawAt + intervalMs;
            }
            if (!urgent && this.hasPresentedFrame && now + 1 < this.nextHudDrawAt) {
                processWidgetUiInput(this.glRenderer, im);
                return;
            }
            if (urgent || this.nextHudDrawAt <= now - intervalMs) {
                this.nextHudDrawAt = now + intervalMs;
            } else {
                // Keep the phase: at 30 FPS a 25 Hz cap draws most frames and skips one now
                // and then, instead of drawing every other frame (15 Hz) as an elapsed check does.
                this.nextHudDrawAt += intervalMs;
            }
            this.lastDrawAt = now;
            this.lastDrawMouse = mouse;
        } else if (this.lastHudMaxHz !== 0) {
            this.lastHudMaxHz = 0;
            this.nextHudDrawAt = 0;
        }

        // A plugin may supply an alternate gameframe (e.g. the classic 317 frame).
        const plugins = this.ctx.getGameContext?.()?.osrsClient?.clientPlugins;
        const uiScalingMode = plugins?.hdSettings?.()?.uiScalingMode ?? "HYBRID";
        if (this.glRenderer.setUiScalingMode(uiScalingMode)) {
            this.hasPresentedFrame = false;
            this.rootSetChanged = true;
        }
        const gameFrame = plugins?.activeGameFrame?.();
        // The click cross and a tap's label go last: over the interfaces and every plugin overlay, under the menu.
        const allWidgetOverlays: WidgetOverlay[] = overlaysForRootInterface([
            ...(this.ctx.getGameContext?.()?.osrsClient?.clientPlugins?.widgetOverlays?.() ?? []),
            clickCrossOverlay,
            tapLabelOverlay,
        ], this.ctx.getWidgetManager?.()?.rootInterface ?? -1);
        // Below-widget overlays draw first in a full pass; the rest draw in or above the tree.
        this.insideOverlays = allWidgetOverlays.filter((overlay) => overlay.drawAfter);
        this.insideKeys = this.insideOverlays.length > 0
            ? new Set(this.insideOverlays.flatMap((overlay) => [...overlay.drawAfter!])) : undefined;
        this.insideWidgets = this.insideKeys && widgetsAround(this.insideKeys, this.ctx.getWidgetManager?.());
        const outsideOverlays = this.insideKeys ? allWidgetOverlays.filter((overlay) => !overlay.drawAfter) : allWidgetOverlays;
        const belowWidgetOverlays = outsideOverlays.filter((overlay) => overlay.drawBelowWidgets === true);
        const widgetOverlays = outsideOverlays.filter(
            (overlay) => overlay.drawBelowWidgets !== true && overlay.drawBeforeMenu !== true,
        );
        const beforeMenuOverlays = outsideOverlays.filter(
            (overlay) => overlay.drawBelowWidgets !== true && overlay.drawBeforeMenu === true,
        );
        this.currentBeforeMenuOverlays = beforeMenuOverlays;

        if (this.widgetEntries.length === 0) {
            const widgetManager = this.ctx.getWidgetManager?.();
            if (!this.hasPresentedFrame || (widgetManager?.rootInterface ?? -1) === -1) {
                this.clearOverlayCanvas();
            }
            return;
        }

        try {
            recorder?.set("uiRedraw", UI_REDRAW.none);
            recorder?.push("uiCheckMs");
            // Share a single UI state bag between host canvas (world) and offscreen widget canvas (widgets/menu).
            // This keeps Choose Option + shared UI callbacks/state consistent across both passes.
            const hostCanvasAny = this.app.gl.canvas as any;
            const overlayCanvasAny = this.overlayCanvas as any;
            const renderCanvasAny = this.glRenderer.canvas as any;
            const sharedUi = (hostCanvasAny.__ui =
                hostCanvasAny.__ui || overlayCanvasAny.__ui || renderCanvasAny.__ui || {});
            overlayCanvasAny.__ui = sharedUi;
            renderCanvasAny.__ui = sharedUi;

            // Check dirty state from widget manager
            const widgetManager = this.ctx.getWidgetManager?.();
            let anyDirty = true; // Default to dirty if no manager
            let preciseDirtyWidgets: any[] = [];
            let preciseDirtyRects: readonly DirtyRect[] = [];

            if (widgetManager) {
                // Update compass angle from camera yaw before rendering
                const gameCtx = this.ctx.getGameContext?.();
                const cameraYaw = gameCtx?.osrsClient?.camera?.yaw ?? 0;
                widgetManager.updateCompassAngle(cameraYaw);
                // An unchanged minimap is not redrawn every frame (see MINIMAP_REFRESH_MS).
                const minimapClient = gameCtx?.osrsClient;
                if (minimapClient) {
                    widgetManager.updateMinimap(
                        minimapSignature(minimapClient),
                        performance.now(),
                        MINIMAP_REFRESH_MS,
                        minimapDotsSignature(minimapClient),
                        MINIMAP_DOTS_MS,
                    );
                } else {
                    widgetManager.updateMinimap();
                }

                this.updateIf1MouseOver(widgetManager);
                this.invalidateHoverVisuals(widgetManager);
                // Rebuilt widgets only need a redraw if they came out different.
                widgetManager.flushChildRebuilds?.();
                // Check if any root widget region needs redraw
                anyDirty = widgetManager.isAnyRootDirty();
                const getPreciseDirtyWidgets = (widgetManager as any).getPreciseDirtyWidgets;
                if (typeof getPreciseDirtyWidgets === "function") {
                    preciseDirtyWidgets = getPreciseDirtyWidgets.call(widgetManager);
                }
                // Rebuilt children (the mouseover box): where they were and where they will be.
                preciseDirtyRects = (widgetManager as any).getPreciseDirtyRects?.() ?? [];
                (widgetManager as any).consumePreciseDirty?.();
            }

            // Also check if menu is open - Choose Option menu needs to render even if widgets aren't dirty
            const hostCanvas = this.app.gl.canvas as any;
            const ui = hostCanvas?.__ui;
            const inputManager = this.ctx.getGameContext?.()?.osrsClient?.inputManager;
            try {
                if (sharedUi && inputManager) {
                    sharedUi.mouseX = inputManager.mouseX | 0;
                    sharedUi.mouseY = inputManager.mouseY | 0;
                }
            } catch {}
            const menuOpen = !!ui?.menu?.open;
            const menuVisualState = this.getMenuVisualState(sharedUi, inputManager);
            const menuVisualDirty = menuVisualState.signature !== this.lastMenuVisualSignature;
            const menuRect = menuVisualState.rect;
            const tradeOverlaySignature = this.getTradeAmountOverlaySignature(widgetManager);
            const tradeOverlayDirty = tradeOverlaySignature !== this.lastTradeAmountOverlaySignature;
            const mouseOverTextState = this.getMouseOverTextVisualState(menuOpen);
            const mouseOverTextDirty =
                mouseOverTextState.signature !== this.lastMouseOverTextSignature;

            // A changed overlay redraws where it was and where it will be when it can say so
            // (coverage); one that cannot redraws the whole UI, as does a different set of
            // overlays. Ground item labels move with the camera every frame, so this is what
            // keeps walking and turning from repainting the whole HUD. Below-widget overlays only
            // ever show inside the scene viewport, so only that part of their rects counts.
            // A new clip (stretched mode's aspect, the camera's FOV gutters) redraws everything:
            // a below-widget overlay that did not move is otherwise left clipped to the old one.
            const sceneClipChanged = this.updateSceneClip();
            const {
                setChanged: overlaySetChanged,
                needsFullRedraw: overlayNeedsFullRedraw,
                dirtyRects: overlayDirtyRects,
            } = planWidgetOverlayRedraw(
                allWidgetOverlays,
                this.lastWidgetOverlays,
                this.lastOverlaySignatures,
                this.lastOverlayRects,
                (x, y, w, h, overlay) => this.clampOverlayRect(overlay, x, y, w, h),
            );
            // A changed overlay font (RuneLite settings) redraws every overlay in the new font.
            const fontsVersion = overlayFontsVersion();
            const overlayFontsChanged = fontsVersion !== this.lastOverlayFontsVersion;
            this.lastOverlayFontsVersion = fontsVersion;

            // Force a full redraw only for root set changes, and as the Choose Option menu opens
            // or closes. While it is open it draws over itself every frame, opaque, and the
            // widgets under it are only drawn again where something else changed.
            let fullReasons =
                (this.hasPresentedFrame ? 0 : UI_FULL.firstFrame) |
                (this.rootSetChanged ? UI_FULL.rootsChanged : 0) |
                ((menuRect !== undefined) !== (this.menuRects.length > 0) ? UI_FULL.menuToggled : 0) |
                (menuRect !== undefined && tradeOverlaySignature !== "hidden" ? UI_FULL.menuOverTradeAmount : 0) |
                (tradeOverlayDirty ? UI_FULL.tradeAmount : 0) |
                (gameFrame ? UI_FULL.gameFrame : 0) |
                (overlaySetChanged ? UI_FULL.overlaySet : 0) |
                (overlayNeedsFullRedraw ? UI_FULL.overlayWithoutRects : 0) |
                (overlayFontsChanged ? UI_FULL.overlayFonts : 0) |
                (sceneClipChanged ? UI_FULL.sceneClip : 0);
            const forceFullRedraw = fullReasons !== 0;
            // Before-menu overlays (tooltips, rune pouch) take part in partial passes: they are
            // drawn again inside each dirty rect, scissored to it (drawWidgetOverlaysBeforeMenu).
            // Drop precise entries that clamp off the canvas (a hidden/offscreen widget): they
            // have nothing to draw and must not count as a reason to redraw or block the
            // menu-only fast path.
            let preciseRects: readonly DirtyRect[] = EMPTY_DIRTY_RECTS;
            if (preciseDirtyWidgets.length > 0 || preciseDirtyRects.length > 0) {
                const rects: DirtyRect[] = [];
                for (const widget of preciseDirtyWidgets) {
                    const rect = this.getWidgetDirtyRect(widget);
                    if (rect) rects.push(rect);
                }
                for (const r of preciseDirtyRects) {
                    const rect = this.clampRectToCanvas(r.x, r.y, r.w, r.h);
                    if (rect) rects.push(rect);
                }
                preciseRects = rects;
            }
            const preciseDirtyCount = preciseRects.length;
            const shouldRedraw =
                anyDirty ||
                preciseDirtyCount > 0 ||
                forceFullRedraw ||
                menuVisualDirty ||
                mouseOverTextDirty ||
                overlayDirtyRects.length > 0;

            const consumedRootIndices: number[] = [];
            const menuOnly =
                menuRect !== undefined &&
                !forceFullRedraw &&
                !anyDirty &&
                preciseDirtyCount === 0 &&
                !mouseOverTextDirty &&
                overlayDirtyRects.length === 0 &&
                !this.menuNeedsRestore &&
                sameRect(menuRect, this.menuRects[0]);

            recorder?.pop();
            if (menuOnly) {
                recorder?.set("uiRedraw", UI_REDRAW.menu);
                this.drawMenuAlone(widgetManager, inputManager, menuVisualDirty);
                this.lastMenuVisualSignature = menuVisualState.signature;
            } else if (shouldRedraw || menuRect) {
                let renderFull = forceFullRedraw || !widgetManager;
                let dirtyRects: DirtyRect[] = [];
                let dirtyRootWithoutRect = false;

                if (!renderFull && widgetManager) {
                    for (const entry of this.widgetEntries) {
                        const root = entry.root;
                        const rootIndex =
                            typeof root?.rootIndex === "number" ? root.rootIndex | 0 : -1;
                        if (rootIndex < 0 || !widgetManager.isRootDirty(rootIndex)) continue;
                        consumedRootIndices.push(rootIndex);
                        const rootRect = this.getRootRect(widgetManager, root);
                        if (rootRect) dirtyRects.push(rootRect);
                        else dirtyRootWithoutRect = true;
                    }
                    if (dirtyRects.length === 0) {
                        dirtyRects = [];
                    }
                }
                if (!renderFull && preciseDirtyCount > 0) {
                    for (const rect of preciseRects) dirtyRects.push(rect);
                }

                // The tree draws the menu after every dirty rect, whole: what it covered and
                // covers is dirty too, so everything above it comes back over it.
                if (menuRect) dirtyRects.push(menuRect, ...this.menuRects);
                if (mouseOverTextDirty) {
                    if (this.lastMouseOverTextRect) dirtyRects.push(this.lastMouseOverTextRect);
                    if (mouseOverTextState.rect) dirtyRects.push(mouseOverTextState.rect);
                }
                for (const rect of overlayDirtyRects) dirtyRects.push(rect);
                let skipRedraw = false;
                if (!renderFull) {
                    if (dirtyRects.length === 0) {
                        // Dirt for hidden/offscreen precise widgets and stale roots that are no
                        // longer among the drawn roots has no pixels to repaint. Only a whole-UI
                        // invalidation or a dirty drawn root without bounds needs a full pass.
                        const globalDirty =
                            typeof (widgetManager as any)?.isGlobalDirty === "function"
                                ? (widgetManager as any).isGlobalDirty() === true
                                : false;
                        const noVisibleDirt =
                            !globalDirty &&
                            !dirtyRootWithoutRect &&
                            !menuRect &&
                            !menuVisualDirty &&
                            !mouseOverTextDirty &&
                            !this.menuNeedsRestore;
                        if (noVisibleDirt) {
                            skipRedraw = true;
                            (widgetManager as any)?.consumeAllRootDirty?.();
                        } else {
                            renderFull = true;
                            fullReasons |= UI_FULL.noRects;
                        }
                    } else {
                        dirtyRects = this.mergeDirtyRects(dirtyRects);
                    }
                }
                if (!skipRedraw) {
                    // Overlays draw whole, so a partial pass touching one clears and redraws all of them.
                    const redrawWidgetOverlays =
                        !renderFull &&
                        this.widgetOverlayRects.some((rect) =>
                            dirtyRects.some((dirty) => this.rectsIntersect(rect, dirty)),
                        );
                    // A pass that draws them all places them anew; any other puts back what it cleared.
                    if (renderFull || redrawWidgetOverlays) this.placements.clear();
                    if (redrawWidgetOverlays) {
                        dirtyRects = this.mergeDirtyRects([...dirtyRects, ...this.widgetOverlayRects]);
                    }

                    if (recorder) {
                        const area = renderFull
                            ? this.glRenderer.width * this.glRenderer.height
                            : dirtyRects.reduce((sum, rect) => sum + rect.w * rect.h, 0);
                        recorder.set("uiRedraw", renderFull ? UI_REDRAW.full : UI_REDRAW.partial);
                        recorder.set("uiFullReasons", fullReasons);
                        recorder.set("uiRects", renderFull ? 1 : dirtyRects.length);
                        recorder.set("uiPixels", area);
                    }

                    if (widgetManager) {
                        const managerAny = widgetManager as any;
                        if (renderFull && typeof managerAny.consumeAllRootDirty === "function") {
                            managerAny.consumeAllRootDirty();
                        } else if (typeof managerAny.consumeRootDirty === "function") {
                            for (const rootIndex of consumedRootIndices) {
                                managerAny.consumeRootDirty(rootIndex);
                            }
                        }
                    }
                    if (renderFull) {
                        // Full pass: reset transient input targets, rebuild root order, redraw all roots.
                        beginWidgetUiFrame(this.glRenderer);
                        widgetManager?.if1MouseOver?.clear();
                        this.glRenderer.clear(0, 0, 0, 0);
                        // A custom gameframe draws first (backdrop) so the OSRS content
                        // (tab interfaces, minimap, chat) composites on top of it.
                        if (gameFrame) {
                            gameFrame.drawGameFrame(this.buildGameFrameContext(this.glRenderer));
                            this.glRenderer.flush();
                        }
                        this.drawBelowWidgetOverlays(belowWidgetOverlays);
                        try {
                            const roots = (sharedUi as any).__widgetRoots;
                            if (roots) {
                                roots.length = 0;
                            } else {
                                (sharedUi as any).__widgetRoots = [];
                            }
                        } catch {}

                        this.currentWidgetOverlays = widgetOverlays;
                        this.overlayDrawnThisPass = false;
                        this.anchorDrawnThisPass = false;
                        this.menuOverlayDrawnThisPass = false;
                        this.insideDrawn.clear();
                        // A full pass redraws every layer.
                        this.anchorOverlayRects = [];
                        this.aboveOverlayRects = [];
                        this.beforeMenuOverlayRects = [];
                        for (const entry of this.widgetEntries) {
                            const drawAboveWidgets = this.drawAboveWidgetsForEntry(
                                entry,
                                entry === this.widgetEntries[this.widgetEntries.length - 1],
                            );
                            recorder?.add("uiTrees", 1);
                            recorder?.push("uiTreeMs");
                            renderWidgetTreeGL(
                                this.glRenderer,
                                entry.root,
                                {
                                    ...entry.renderOpts,
                                    ...(drawAboveWidgets ? { drawAboveWidgets } : {}),
                                    ...this.insideOpts(entry, this.widgetEntries),
                                },
                            );
                            recorder?.pop();
                        }
                        // Anchor overlays (status bars) draw inside the tree so tooltips win;
                        // the rest (opponent info, ...) draw above the tree as before.
                        this.drawOverlaysAboveTree(widgetOverlays);
                        this.commitWidgetOverlayRects();
                        this.drawTradeAmountOverlay(widgetManager);
                        this.drawMouseOverText(mouseOverTextState);
                        this.rootSetChanged = false;
                    } else if (widgetManager) {
                        // Partial pass: keep existing click targets and redraw only dirty root regions.
                        // Widget click targets are persistent; menu redraws add their previous/current
                        // bounds into dirtyRects so an open menu no longer forces a full widget pass.
                        for (const dirtyRect of dirtyRects) {
                            this.clearOffscreenRect(dirtyRect);
                        }
                        // Below-widget overlays draw whole; scissored to each cleared rect they put
                        // back only what the clear took, before the widgets go on top again.
                        this.drawBelowWidgetOverlays(belowWidgetOverlays, dirtyRects);
                        this.redrawDirtyRects(widgetManager, dirtyRects, widgetOverlays, redrawWidgetOverlays);
                        this.drawTradeAmountOverlay(widgetManager);
                        const mouseOverTextRect = mouseOverTextState.rect;
                        if (
                            mouseOverTextDirty ||
                            (mouseOverTextRect &&
                                dirtyRects.some((rect) =>
                                    this.rectsIntersect(rect, mouseOverTextRect),
                                ))
                        ) {
                            this.drawMouseOverText(mouseOverTextState);
                        }
                    }
                    this.updateMenuRects(menuRect);
                    this.presentOverlayCanvas(renderFull, [...dirtyRects, ...this.menuRects]);

                    this.lastMenuVisualSignature = menuVisualState.signature;
                    this.lastWidgetOverlays = allWidgetOverlays;
                    this.lastTradeAmountOverlaySignature = tradeOverlaySignature;
                    this.lastMouseOverTextSignature = mouseOverTextState.signature;
                    this.lastMouseOverTextRect = mouseOverTextState.rect;
                }
            }

            // Process input against the current click target registry.
            // Targets are rebuilt on full redraws and persisted across partial/clean frames.
            recorder?.push("uiInputMs");
            processWidgetUiInput(this.glRenderer, inputManager);
            recorder?.pop();

            // IMPORTANT: Clear dirty flags AFTER draw, so next frame starts clean.
            // Dirty flags set during the NEXT frame's tick will be visible to NEXT frame's draw.
            widgetManager?.beginFrame();
        } catch (e) {
            console.error("Error rendering widgets:", e);
        }
    }

    /** The menu's hover, submenu and scroll state, which its look depends on besides its signature. */
    private menuRuntimeKey(): string {
        const rt = (this.glRenderer?.canvas as any)?.__ui?.__menuRt;
        return rt ? `${rt.openSubMenuIndex}:${rt.menuScroll}:${rt.submenuScroll}:${rt.subRectKey ?? ""}` : "";
    }

    /** A frame in which only the open menu can have changed: run it and draw it over itself. */
    private drawMenuAlone(widgetManager: WidgetManager | undefined, inputManager: any, changed: boolean): void {
        const glr = this.glRenderer;
        const opts = this.widgetEntries[this.widgetEntries.length - 1]?.renderOpts;
        if (!glr || !opts) return;
        const ui = (glr.canvas as any).__ui;
        // As the widget tree does, the menu's pointer is in this canvas's pixels.
        if (ui && inputManager) {
            ui.mouseX = Math.round((inputManager.mouseX | 0) * this.overlayScaleX);
            ui.mouseY = Math.round((inputManager.mouseY | 0) * this.overlayScaleY);
        }
        const before = this.menuRuntimeKey();
        drawContextMenuGL(glr, opts, () => widgetManager?.invalidateAll());
        glr.flush();
        const changedHere = this.menuRuntimeKey() !== before;
        this.updateMenuRects(this.menuRects[0]);
        // Overlays above the tree show over the menu too, which has just covered them.
        const above = (this.currentWidgetOverlays ?? []).filter((overlay) => overlay.drawAtAnchor !== true);
        for (const menu of this.menuRects) {
            if (!this.aboveOverlayRects.some((rect) => this.rectsIntersect(rect, menu))) continue;
            this.drawClippedTo(menu, () => this.drawWidgetOverlays(above, false, []));
        }
        if (changed || changedHere) this.presentOverlayCanvas(false, this.menuRects);
    }

    /** Records where the menu was just drawn (`main`, and its submenu), or that there is none. */
    private updateMenuRects(main: DirtyRect | undefined): void {
        const oldSub = this.menuSubRect;
        const rt = (this.glRenderer?.canvas as any)?.__ui?.__menuRt;
        this.menuSubRect = main && rt?.subRect && rt.openSubMenuIndex >= rt.menuScroll
            ? this.clampRectToCanvas(rt.subRect.x, rt.subRect.y, rt.subRect.w, rt.subRect.h)
            : undefined;
        const menuRects = main ? [main] : [];
        if (main && this.menuSubRect) menuRects.push(this.menuSubRect);
        this.menuNeedsRestore = false;
        // What a submenu left behind stays listed until the next pass, which redraws it.
        if (main && oldSub && !(this.menuSubRect && sameRect(oldSub, this.menuSubRect))) {
            menuRects.push(oldSub);
            this.menuNeedsRestore = true;
        }
        this.menuRects = menuRects;
    }

    /**
     * Draws the overlays and returns the device rects they covered, remembering each overlay's
     * own rects for its next partial redraw. Without `into`, the rects are the above-widget
     * overlay rects (`widgetOverlayRects`), replaced or appended to.
     */
    private drawWidgetOverlays(overlays: WidgetOverlay[], resetRects = true, into?: DirtyRect[], after?: number): DirtyRect[] {
        const glr = this.glRenderer;
        if (!glr) return into ?? this.widgetOverlayRects;
        const cssWidth = getCanvasCssSize(this.app.gl.canvas as HTMLCanvasElement).width;
        const manager = this.ctx.getWidgetManager?.();
        const context = {
            renderer: glr,
            canvasCssWidth: cssWidth,
            hudScale: mobileHudScale(manager?.rootInterface, cssWidth, manager?.canvasWidth),
            fontLoader: this.ctx.getFontLoader?.() || (() => undefined),
            sprite: (id: number) => (glr.canvas as any).__textureCache?.getSpriteById(id),
            itemImage: (itemId: number, quantity: number, outline: number) =>
                this.ctx.getItemIconCanvas?.()?.(itemId, quantity, outline, 0, 0),
            overlayTextScale: () => this.getOverlayTextScale(),
            clip: (rect: DirtyRect | null) => this.clipOverlay(rect),
            inputScale: () => {
                const canvas = glr.canvas as any;
                const x = Number(canvas?.__uiInputScaleX), y = Number(canvas?.__uiInputScaleY);
                return {
                    x: Number.isFinite(x) && x > 0 ? x : this.overlayScaleX,
                    y: Number.isFinite(y) && y > 0 ? y : this.overlayScaleY,
                };
            },
            place: (overlay: WidgetOverlay, width: number, height: number) => {
                const placed = this.placements.get(overlay);
                if (placed && placed.width === width && placed.height === height) return placed.at;
                const at = this.ctx.getGameContext?.()?.osrsClient?.clientPlugins?.placeOverlay(overlay, width, height, {
                    w: glr.width,
                    h: glr.height,
                });
                this.placements.set(overlay, { width, height, at });
                return at;
            },
        };
        if (!into && resetRects) this.widgetOverlayRects = [];
        const out = into ?? this.widgetOverlayRects;
        recorder?.push("uiOverlayMs");
        for (const overlay of overlays) {
            const rects: DirtyRect[] = [];
            for (const r of overlay.draw(context, after)) {
                const rect = this.clampOverlayRect(
                    overlay,
                    Math.floor(r.x),
                    Math.floor(r.y),
                    Math.ceil(r.w) + 1,
                    Math.ceil(r.h) + 1,
                );
                if (rect) rects.push(rect);
            }
            this.lastOverlayRects.set(overlay, rects);
            for (const rect of rects) out.push(rect);
        }
        glr.flush();
        recorder?.pop();
        return out;
    }

    /**
     * The below-widget (ABOVE_SCENE) overlays, scissored to the scene viewport as RuneLite clips
     * them, so a label at its edge never spills into the fixed-mode frame or the pillarboxes:
     * in a full pass to the viewport, in a partial pass (`dirtyRects`, already cleared) to each
     * rect's part of it. A rect outside the viewport has nothing of theirs to put back.
     */
    private drawBelowWidgetOverlays(overlays: WidgetOverlay[], dirtyRects?: DirtyRect[]): void {
        if (!dirtyRects) this.belowWidgetOverlayRects = [];
        if (overlays.length === 0) return;
        const clip = this.sceneClip;
        const draw = () => {
            this.belowWidgetOverlayRects = this.drawWidgetOverlays(overlays, true, []);
        };
        if (!dirtyRects) {
            if (clip) this.drawClippedTo(clip, draw);
            else draw();
            return;
        }
        let drew = false;
        for (const rect of dirtyRects) {
            const area = clip ? intersectRect(rect, clip) : rect;
            if (!area) continue;
            this.drawClippedTo(area, draw);
            drew = true;
        }
        // Placed anew, a scene panel still takes its place in the corner before the panels above.
        if (!drew && this.placements.size === 0 && overlays.some((overlay) => overlay.movable)) {
            this.drawClippedTo({ x: 0, y: 0, w: 0, h: 0 }, draw);
        }
    }

    /**
     * The widget part of a partial pass, after the dirty rects were cleared: each rect gets the
     * widget tree back (clipped to it) and with it every overlay that was there, clipped to it:
     * anchored ones (status bars) at their anchor inside the tree, before-menu ones (tooltips,
     * rune pouch) before the menu. Each overlay layer that drew records its rects; layers that
     * did not keep theirs from the last pass.
     */
    private redrawDirtyRects(
        widgetManager: WidgetManager,
        dirtyRects: DirtyRect[],
        widgetOverlays: WidgetOverlay[],
        redrawWidgetOverlays: boolean,
        renderTree: typeof renderWidgetTreeGL = renderWidgetTreeGL,
    ): void {
        const glr = this.glRenderer;
        if (!glr) return;
        this.currentWidgetOverlays = widgetOverlays;
        this.anchorDrawnThisPass = false;
        const anchoredOverlays = widgetOverlays.filter((overlay) => overlay.drawAtAnchor === true);
        const anchorMissedRects: DirtyRect[] = [];
        for (const dirtyRect of dirtyRects) {
            // Once per rect, not once per pass: a pass with two separate rects (a bar on each
            // side of the panel) needs both bars back.
            this.beforeMenuClip = dirtyRect;
            this.insideDrawn.clear();
            this.overlayDrawnThisPass = false;
            this.menuOverlayDrawnThisPass = false;
            const rootClip = {
                x0: dirtyRect.x,
                y0: dirtyRect.y,
                x1: dirtyRect.x + dirtyRect.w,
                y1: dirtyRect.y + dirtyRect.h,
            };

            const renderableEntries = this.widgetEntries.filter((entry) => {
                const rootRect = this.getRootRect(widgetManager, entry.root);
                return !!rootRect && this.rectsIntersect(rootRect, dirtyRect);
            });
            const entriesToRender = renderableEntries.length > 0
                ? renderableEntries
                : this.widgetEntries.slice(0, 1);
            for (const entry of entriesToRender) {
                const drawAboveWidgets = this.drawAboveWidgetsForEntry(
                    entry,
                    entry === entriesToRender[entriesToRender.length - 1],
                );
                recorder?.add("uiTrees", 1);
                recorder?.push("uiTreeMs");
                renderTree(glr, entry.root, {
                    ...entry.renderOpts,
                    rootClip,
                    ...(drawAboveWidgets ? { drawAboveWidgets } : {}),
                    ...this.insideOpts(entry, entriesToRender),
                });
                recorder?.pop();
            }
            if (!this.overlayDrawnThisPass) anchorMissedRects.push(dirtyRect);
        }
        this.beforeMenuClip = undefined;
        // Rects where the tree did not reach the anchor but that cleared part of an anchored
        // overlay get that part back, clipped to the rect, with the before-menu overlays over
        // it again. (When the anchor was reached nowhere, the whole layer is redrawn below.)
        if (this.anchorDrawnThisPass && anchoredOverlays.length > 0) {
            for (const missed of anchorMissedRects) {
                if (!this.anchorOverlayRects.some((rect) => this.rectsIntersect(rect, missed))) continue;
                this.drawClippedTo(missed, () => {
                    this.anchorOverlayRects = this.drawWidgetOverlays(anchoredOverlays, false, []);
                });
                this.beforeMenuClip = missed;
                this.menuOverlayDrawnThisPass = false;
                this.drawWidgetOverlaysBeforeMenu();
                this.beforeMenuClip = undefined;
            }
        }
        this.overlayDrawnThisPass = this.anchorDrawnThisPass;
        // Bar values changed: repaint them even if the panel was not the dirty region (the
        // anchor callback did not fire for that case). Their rects are all inside the cleared
        // rects (redrawWidgetOverlays merged them in).
        if (redrawWidgetOverlays) this.drawOverlaysAboveTree(widgetOverlays);
        this.commitWidgetOverlayRects();
    }

    /**
     * Draws the widget overlays (status bars) as soon as a side-panel anchor widget has
     * drawn its own content. Everything the tree draws afterwards - tab content, tooltips,
     * menus - stays on top of the bars.
     */
    private drawWidgetOverlaysAtAnchor(): void {
        // Once per pass in a full pass; once per dirty rect in a partial pass (the tree's own
        // scissor clips it to that rect, and the flag is reset for every rect).
        if (this.overlayDrawnThisPass) return;
        const overlays = (this.currentWidgetOverlays ?? []).filter(
            (overlay) => overlay.drawAtAnchor === true,
        );
        if (overlays.length === 0) return;
        this.overlayDrawnThisPass = true;
        this.anchorDrawnThisPass = true;
        this.inTreeClip(() => (this.anchorOverlayRects = this.drawWidgetOverlays(overlays, false, [])));
    }

    /**
     * After the tree: the overlays above it, and - when the tree never reached the anchor - the
     * anchored ones too, whole. Each layer records its own rects.
     */
    private drawOverlaysAboveTree(widgetOverlays: WidgetOverlay[]): void {
        if (this.overlayDrawnThisPass) {
            const aboveOverlays = widgetOverlays.filter((overlay) => overlay.drawAtAnchor !== true);
            this.aboveOverlayRects = aboveOverlays.length > 0 ? this.drawWidgetOverlays(aboveOverlays, false, []) : [];
            return;
        }
        this.drawWidgetOverlays(widgetOverlays, false, []);
        const anchor: DirtyRect[] = [];
        const above: DirtyRect[] = [];
        for (const overlay of widgetOverlays) {
            const rects = this.lastOverlayRects.get(overlay) ?? [];
            (overlay.drawAtAnchor === true ? anchor : above).push(...rects);
        }
        this.anchorOverlayRects = anchor;
        this.aboveOverlayRects = above;
    }

    /** Runs `draw` scissored to `rect` (device pixels, y down). */
    private drawClippedTo(rect: DirtyRect, draw: () => void): void {
        const glr = this.glRenderer;
        if (!glr) return;
        glr.flush();
        glr.gl.enable(glr.gl.SCISSOR_TEST);
        glr.gl.scissor(rect.x, (glr.height | 0) - (rect.y + rect.h), rect.w, rect.h);
        const outer = this.overlayClip;
        this.overlayClip = rect;
        try {
            draw();
        } finally {
            this.overlayClip = outer;
            glr.flush();
            glr.gl.disable(glr.gl.SCISSOR_TEST);
        }
    }

    /** An overlay's own clip (Graphics2D.setClip), inside whatever it is drawn under already. */
    private clipOverlay(rect: DirtyRect | null): void {
        const glr = this.glRenderer;
        if (!glr) return;
        const outer = this.overlayClip;
        let area = outer;
        if (rect) {
            const x = Math.round(rect.x), y = Math.round(rect.y);
            const own = { x, y, w: Math.round(rect.x + rect.w) - x, h: Math.round(rect.y + rect.h) - y };
            area = intersectRect(own, outer ?? { x: 0, y: 0, w: glr.width, h: glr.height }) ?? { x: 0, y: 0, w: 0, h: 0 };
        }
        glr.flush();
        if (area) {
            glr.gl.enable(glr.gl.SCISSOR_TEST);
            glr.gl.scissor(area.x, (glr.height | 0) - (area.y + area.h), area.w, area.h);
        } else {
            glr.gl.disable(glr.gl.SCISSOR_TEST);
        }
    }

    /** While the tree draws it keeps its scissor on, so an overlay's own clip has to go back to the whole pass. */
    private inTreeClip(draw: () => void): void {
        const glr = this.glRenderer;
        if (!glr) return;
        this.overlayClip = this.beforeMenuClip ?? { x: 0, y: 0, w: glr.width | 0, h: glr.height | 0 };
        try {
            draw();
        } finally {
            this.overlayClip = undefined;
        }
    }

    /** For one of the roots that are drawn in this pass. */
    private insideOpts(entry: WidgetRenderEntry, entries: readonly WidgetRenderEntry[]): Pick<GLRenderOpts, "drawAfter" | "drawAfterInside" | "drawnAfter"> | undefined {
        if (!this.insideKeys) return undefined;
        const group = groupOf(entry.root);
        // An interface with more roots is drawn after the last.
        const more = entries.slice(entries.indexOf(entry) + 1).some(({ root }) => groupOf(root) === group);
        return {
            drawAfter: this.insideKeys,
            drawAfterInside: this.insideWidgets,
            drawnAfter: (key) => {
                if (!more || key !== ((group << 16) | 0xffff)) this.drawOverlaysInside(key);
            },
        };
    }

    /** The tree calls this right after it has drawn a layer or interface that overlays draw after. */
    private drawOverlaysInside(key?: number): void {
        if (key !== undefined) {
            if (this.insideDrawn.has(key)) return;
            this.insideDrawn.add(key);
        }
        const overlays = key === undefined ? this.insideOverlays : this.insideOverlays.filter((overlay) => overlay.drawAfter!.has(key));
        this.inTreeClip(() => this.drawWidgetOverlays(overlays, false, [], key));
    }

    /** The same for what is in a root outside a partial pass's rect, which isn't drawn at all. */
    private drawSkippedInside(): void {
        const clip = this.beforeMenuClip;
        if (!clip || !this.insideKeys) return;
        for (const key of this.insideKeys) {
            if (this.insideDrawn.has(key)) continue;
            const overlays = this.insideOverlays.filter((overlay) => overlay.drawAfter!.has(key) && this.overlayMeets(overlay, clip));
            if (overlays.length > 0) this.drawClippedTo(clip, () => this.drawWidgetOverlays(overlays, false, [], key));
        }
    }

    /** The render tree calls this after widget content and tooltip widgets, just before its menu. */
    private drawWidgetOverlaysBeforeMenu(): void {
        if (this.menuOverlayDrawnThisPass) return;
        this.menuOverlayDrawnThisPass = true;
        const overlays = this.currentBeforeMenuOverlays;
        if (overlays.length === 0) return;
        // A partial pass: the tree has turned scissoring off by now, so clip to the cleared
        // rect; outside it the overlays are still on the canvas from the last pass.
        const clip = this.beforeMenuClip;
        if (clip) {
            const cleared = overlays.filter((overlay) => this.overlayMeets(overlay, clip));
            if (cleared.length > 0) this.drawClippedTo(clip, () => this.drawWidgetOverlays(cleared, false, []));
        } else {
            this.drawWidgetOverlays(overlays, false, []);
        }
        this.beforeMenuOverlayRects = overlays.flatMap((overlay) => this.lastOverlayRects.get(overlay) ?? []);
    }

    /** Whether the overlay has anything to draw in the rect, or has yet to take its place in its corner. */
    private overlayMeets(overlay: WidgetOverlay, clip: DirtyRect): boolean {
        const last = this.lastOverlayRects.get(overlay);
        if (!last || (overlay.movable && !this.placements.has(overlay))) return true;
        if (last.some((rect) => this.rectsIntersect(rect, clip))) return true;
        return overlay.coverage?.()?.some((r) => {
            const rect = this.clampOverlayRect(overlay, Math.floor(r.x), Math.floor(r.y), Math.ceil(r.w) + 1, Math.ceil(r.h) + 1);
            return rect !== undefined && this.rectsIntersect(rect, clip);
        }) ?? false;
    }

    /** The rects of every overlay layer, as of each layer's last draw. */
    private commitWidgetOverlayRects(): void {
        this.widgetOverlayRects = [
            ...this.anchorOverlayRects,
            ...this.aboveOverlayRects,
            ...this.beforeMenuOverlayRects,
        ];
    }

    private drawAboveWidgetsForEntry(entry: WidgetRenderEntry, isLastRenderedRoot: boolean): (() => void) | undefined {
        const existing = entry.renderOpts.drawAboveWidgets;
        const hasMenuOverlays = isLastRenderedRoot && (this.currentBeforeMenuOverlays.length > 0 || this.insideKeys !== undefined);
        return composeDrawAboveWidgets(
            existing,
            isLastRenderedRoot,
            hasMenuOverlays ? () => {
                this.drawSkippedInside();
                this.drawWidgetOverlaysBeforeMenu();
            } : undefined,
        );
    }

    private buildGameFrameContext(glr: GLRenderer): GameFrameDrawContext {
        const client = this.ctx.getGameContext?.()?.osrsClient;
        const widgetManager = this.ctx.getWidgetManager?.();
        // Use the exact letterbox transform the widget roots got, not a fresh
        // canvas-fill scale - otherwise the frame drifts from the widgets on resize.
        const root: any = this.widgetEntries[0]?.root;
        const renderScaleX = typeof root?.__widgetRenderScaleX === "number" ? root.__widgetRenderScaleX : 1;
        const renderScaleY = typeof root?.__widgetRenderScaleY === "number" ? root.__widgetRenderScaleY : 1;
        const renderOffsetX = typeof root?.__widgetRenderOffsetX === "number" ? root.__widgetRenderOffsetX : 0;
        const renderOffsetY = typeof root?.__widgetRenderOffsetY === "number" ? root.__widgetRenderOffsetY : 0;
        const rectOf = (w: any) => w ? {
            x: w._absLogicalX ?? w.x ?? 0,
            y: w._absLogicalY ?? w.y ?? 0,
            width: w.width ?? 0,
            height: w.height ?? 0,
        } : undefined;
        const containerOf = (group: number) => {
            const parents: any = widgetManager?.interfaceParents;
            if (!parents || typeof parents[Symbol.iterator] !== "function") return undefined;
            for (const [uid, parent] of parents) {
                if (parent?.group === group) return rectOf((widgetManager as any)?.getWidgetByUid?.(uid));
            }
            return undefined;
        };
        const activeTab = client?.varManager?.getVarcInt?.(171) ?? 0;
        // Root 161 mounts its 14 tab interfaces into child slots 76..89 (index = tab).
        const tabSlot = 76 + Math.max(0, Math.min(13, activeTab));
        // Live absolute rect (sum of ancestors' x/y). _absLogicalX is only filled in
        // during the render pass, so it's stale for a tab container that was just
        // switched to and hasn't been rendered at its new spot yet.
        const absRectOf = (w: any) => {
            if (!w) return undefined;
            let ax = 0;
            let ay = 0;
            let cur = w;
            for (let guard = 0; cur && guard < 32; guard++) {
                ax += Number(cur.x) || 0;
                ay += Number(cur.y) || 0;
                const parentUid = cur.parentUid;
                if (parentUid === undefined || parentUid === 0xffff || parentUid === w.uid) break;
                cur = (widgetManager as any)?.getWidgetByUid?.(parentUid);
            }
            return { x: ax, y: ay, width: w.width ?? 0, height: w.height ?? 0 };
        };
        return {
            renderer: glr,
            renderScaleX,
            renderScaleY,
            renderOffsetX,
            renderOffsetY,
            switchTab: (tab: number) => {
                try {
                    client?.switchToTab?.(tab);
                    // Apply the queued tab layout now, so the next draw has the new
                    // tab content at its sidebar position instead of (0,0).
                    client?.flushWidgetEvents?.();
                } catch {}
            },
            clicks: (glr.canvas as any)?.__clicks,
            anchors: {
                chat: containerOf(162),
                tabContent: absRectOf((widgetManager as any)?.getWidgetByUid?.((161 << 16) | tabSlot)),
            },
        };
    }

    private getTradeAmountOverlaySignature(widgetManager?: WidgetManager): string {
        const client = this.ctx.getGameContext?.()?.osrsClient;
        if (!client?.isTradeQuantityInputActive?.()) return "hidden";
        const value = String(client.cs2Vm?.inputDialogString ?? "");
        const roots = widgetManager?.getAllGroupRoots?.(162) ?? [];
        const bounds = roots
            .map((root: any) => `${root?._absX ?? root?.x ?? 0},${root?._absY ?? root?.y ?? 0}`)
            .join(";");
        const { x: uiScaleX, y: uiScaleY } = this.getOverlayTextScale();
        return `visible:${value}:${bounds}:${uiScaleX}:${uiScaleY}`;
    }

    private drawMouseOverText(state: MouseOverTextVisualState): void {
        if (!state.text || !state.rect || !this.glRenderer) return;

        const { x: uiScaleX, y: uiScaleY } = this.getOverlayTextScale();
        drawTextGL(
            this.glRenderer,
            this.ctx.getFontLoader?.() || (() => undefined),
            state.text,
            state.x ?? state.rect.x,
            state.y ?? state.rect.y,
            state.rect.w,
            Math.max(1, Math.round(16 * uiScaleY)),
            FONT_BOLD_12,
            0xffffff,
            0,
            0,
            true,
            1,
            undefined,
            uiScaleX,
            uiScaleY,
        );
        this.glRenderer.flush();
    }

    /** Draw over the chat history while preserving the underlying widget tree. */
    private drawTradeAmountOverlay(widgetManager?: WidgetManager): void {
        const client = this.ctx.getGameContext?.()?.osrsClient;
        if (!client?.isTradeQuantityInputActive?.() || !this.glRenderer || !widgetManager) return;

        const roots = widgetManager.getAllGroupRoots?.(162) ?? [];
        if (roots.length === 0) return;
        // _absX/_absWidth are device space; x/width are layout space. Resolve everything
        // into the device space this.glRenderer draws in - mixing the two put the right
        // edge in the wrong place on any display where the two differ (HiDPI).
        const { x: uiScaleX, y: uiScaleY } = this.getOverlayTextScale();
        const deviceX = (w: any) => (w?._absX ?? (w?.x ?? 0) * uiScaleX) as number;
        const deviceY = (w: any) => (w?._absY ?? (w?.y ?? 0) * uiScaleY) as number;
        const deviceW = (w: any) => (w?._absWidth ?? (w?.width ?? 0) * uiScaleX) as number;
        const deviceH = (w: any) => (w?._absHeight ?? (w?.height ?? 0) * uiScaleY) as number;

        const left = Math.min(...roots.map(deviceX));
        const top = Math.min(...roots.map(deviceY));
        const right = Math.max(...roots.map((w: any) => deviceX(w) + deviceW(w)));
        const bottom = Math.max(...roots.map((w: any) => deviceY(w) + deviceH(w)));
        const width = Math.max(1, right - left);
        // Preserve the channel tabs along the bottom of the normal chatbox.
        const height = Math.max(72 * uiScaleY, bottom - top - 25 * uiScaleY);
        const x = left + 4 * uiScaleX;
        const y = top + 4 * uiScaleY;
        const innerWidth = Math.max(1, width - 8 * uiScaleX);
        const innerHeight = Math.max(1, height - 8 * uiScaleY);

        // Warm parchment tone approximates the native chatbox panel and masks
        // scrollback without changing the widget/layout tree beneath it.
        this.glRenderer.drawRect(x, y, innerWidth, innerHeight, [0.76, 0.71, 0.59, 1]);
        const fontLoader = this.ctx.getFontLoader?.() || (() => undefined);
        drawTextGL(
            this.glRenderer,
            fontLoader,
            "Enter amount:",
            x,
            y + Math.floor(innerHeight * 0.35),
            innerWidth,
            Math.max(1, Math.round(20 * uiScaleY)),
            FONT_VERDANA_13,
            0x000000,
            1,
            1,
            false,
            1,
            undefined,
            uiScaleX,
            uiScaleY,
        );
        drawTextGL(
            this.glRenderer,
            fontLoader,
            `<col=0000ff>${String(client.cs2Vm?.inputDialogString ?? "")}*</col>`,
            x,
            y + Math.floor(innerHeight * 0.55),
            innerWidth,
            Math.max(1, Math.round(20 * uiScaleY)),
            FONT_VERDANA_13,
            0x0000ff,
            1,
            1,
            false,
            1,
            undefined,
            uiScaleX,
            uiScaleY,
        );
        this.glRenderer.flush();
    }

    setWidgetVisibility(uid: number, visible: boolean): void {
        this.visible.set(uid, visible);
    }

    clearVisibility(): void {
        this.visible.clear();
    }
}
