import type { BitmapFont } from "../../../rs/font/BitmapFont";
import type { IndexedSprite } from "../../../rs/sprite/IndexedSprite";
import type { LoginScreenAnimation } from "../LoginScreenAnimation";
import type { LoginLayoutConfig, LoginStretch, ServerListEntry, World, WorldGridLayout } from "./types";

export type RenderContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** The visual viewport in physical CSS pixels; its height shrinks while the keyboard is open. */
export type LoginViewportMetrics = {
    width: number;
    height: number;
    offsetLeft: number;
    offsetTop: number;
};

export interface LoginRendererHost {
    readonly LOGIN_BOX_X: number;
    readonly LOGIN_BOX_CENTER: number;
    readonly TITLEBOX_Y: number;
    readonly TITLEBOX_FALLBACK_WIDTH: number;
    readonly TITLEBOX_FALLBACK_HEIGHT: number;
    readonly BOTTOM_CONTROLS_RESERVE: number;
    readonly CONTENT_WIDTH: number;
    readonly SCENE_WIDTH: number;
    readonly SCENE_HEIGHT: number;
    titleboxY: number;
    contentOriginY: number;
    contentOriginX: number;
    contentScale: number;
    /** Enlarged content is filtered (sharp bilinear) rather than drawn nearest-neighbour. */
    contentSmoothing: boolean;
    /** Stretched Mode's login settings, or null to draw the scene 1:1 as OSRS does. */
    loginStretch: () => LoginStretch | null;
    containerX: number;
    containerWidth: number;
    containerHeight: number;
    xPadding: number;
    canvasWidth: number;
    canvasHeight: number;
    /** Notch, corner and home-indicator insets inside the login canvas, in layout pixels. */
    safeInsets: { top: number; right: number; bottom: number; left: number };
    renderScale: number;
    renderOffsetX: number;
    renderOffsetY: number;
    renderSurfaceWidth: number;
    mobileKeyboardFocusActive: boolean;
    mobileKeyboardFocusField: number;
    loginBoxX: number;
    loginBoxCenter: number;
    titleBackgroundImage: ImageBitmap | undefined;
    customTitleBackgroundImage?: ImageBitmap;
    readonly loginAppearancePending?: boolean;
    showLoginFlames?: boolean;
    showClientLogo?: boolean;
    /** The title art is the cache's (drawn whole), not the bundled image (which covers the viewport). */
    titleBackgroundFromCache: boolean;
    logoSprite: IndexedSprite | undefined;
    /** logo_hcmain (8921, rev 242): the title logo on a Hardcore world. */
    hardcoreLogoSprite: IndexedSprite | undefined;
    logoImage: HTMLImageElement | undefined;
    logoImageLoaded: boolean;
    titleboxSprite: IndexedSprite | undefined;
    titlebuttonSprite: IndexedSprite | undefined;
    titlebuttonLargeSprite: IndexedSprite | undefined;
    playNowTextSprite: IndexedSprite | undefined;
    runesSprites: IndexedSprite[] | undefined;
    titleMuteSprites: IndexedSprite[] | undefined;
    optionsRadioSprite0: IndexedSprite | undefined;
    optionsRadioSprite2: IndexedSprite | undefined;
    optionsRadioSprite4: IndexedSprite | undefined;
    optionsRadioSprite6: IndexedSprite | undefined;
    worldSelectLeftSprite: IndexedSprite | undefined;
    worldSelectRightSprite: IndexedSprite | undefined;
    worldSelectButtonSprite: IndexedSprite | undefined;
    worldSelectBackSprites: IndexedSprite[] | undefined;
    worldSelectFlagSprites: IndexedSprite[] | undefined;
    worldSelectStarSprites: IndexedSprite[] | undefined;
    worldSelectArrowSprites: IndexedSprite[] | undefined;
    fontBold12: BitmapFont | undefined;
    fontPlain11: BitmapFont | undefined;
    fontPlain12: BitmapFont | undefined;
    cycle: number;
    lastTickTime: number;
    caretBlinkMs: number;
    mouseX: number;
    mouseY: number;
    serverList: ServerListEntry[];
    serverListFetched: boolean;
    probing: boolean;
    probed: boolean;
    worldSortOption: number;
    worldSortDirection: number;
    currentSortedWorlds: World[];
    cachedSortedWorlds: World[] | null;
    cachedSortOption: number;
    cachedSortDirection: number;
    loginScreenRunesAnimation: LoginScreenAnimation | undefined;
    canvas: HTMLCanvasElement | undefined;
    ctx: CanvasRenderingContext2D | undefined;
    /** Visual viewport metrics; the browser host provides these when the soft keyboard can open. */
    readMobileLoginViewportMetrics: () => LoginViewportMetrics | undefined;
    spriteCache: WeakMap<IndexedSprite, OffscreenCanvas>;
    textMeasureCache: WeakMap<BitmapFont, Map<string, number>>;
    worldSelectCache: OffscreenCanvas | null;
    worldSelectCacheCtx: OffscreenCanvasRenderingContext2D | null;
    worldSelectCachePage: number;
    worldSelectCacheSortOption: number;
    worldSelectCacheSortDirection: number;
    worldSelectCacheWidth: number;
    worldSelectCacheHeight: number;
    titleCache: OffscreenCanvas | null;
    titleCacheCtx: OffscreenCanvasRenderingContext2D | null;
    titleCacheStateHash: string;
    titleCacheWidth: number;
    titleCacheHeight: number;
    layoutConfig: LoginLayoutConfig;
    scaledLoginBoxX: number;
    scaledLoginBoxCenter: number;
    cachedGridLayout: WorldGridLayout | null;
    cachedGridWorldCount: number;
}
