import {
    getAppSafeAreaInsets,
    getOrientation,
    getViewportSize,
    isMobileMode,
    isTouchDevice,
    type SafeAreaInsets,
} from "../../../../common/utils/DeviceUtil";
import { LoginIndex } from "../../GameState";
import type { LoginState } from "../../LoginState";
import type { LoginRendererHost, LoginViewportMetrics, RenderContext } from "../host";
import type { LoginLayoutConfig } from "../types";

export function computeLayoutConfig(host: LoginRendererHost, canvasWidth: number, canvasHeight: number) {

        const orientation = getOrientation();
        const isMobile = isMobileMode;
        const isTouch = isTouchDevice;

        // OSRS desktop title/login used to stay at a fixed 765x503 scene. Layout now follows
        // the real viewport; keep scale at 1 so we don't shrink a scene that already matches.
        let scale = 1.0;

        // On mobile with small screens (portrait or small landscape), use list mode for world select
        // List mode provides 60px rows vs 19px grid rows for touch targets
        const worldSelectListMode = isMobile && (orientation === "portrait" || canvasHeight < 400);

        // Minimum touch target (44px is Apple HIG recommendation)
        const minTouchTarget = isTouch ? 44 : 0;

        host.layoutConfig = {
            scale,
            isMobile,
            isTouch,
            minTouchTarget,
            worldSelectListMode,
            orientation,
            viewportWidth: canvasWidth,
            viewportHeight: canvasHeight,
        };

        // Update scaled positions
        host.scaledLoginBoxX = host.loginBoxX * scale;
        host.scaledLoginBoxCenter = host.loginBoxCenter * scale;

        return host.layoutConfig;
    
}

export function getLayoutConfig(host: LoginRendererHost) {

        return host.layoutConfig;
    
}

export function getRenderScale(host: LoginRendererHost) {

        return host.renderScale;
    
}

const assetIds = new WeakMap<object, number>();
let nextAssetId = 1;

/** A number for each loaded asset, so one asset replacing another changes the hash. 0 when absent. */
function assetId(asset: object | null | undefined): number {
    if (!asset) return 0;
    let id = assetIds.get(asset);
    if (id === undefined) assetIds.set(asset, (id = nextAssetId++));
    return id;
}

/**
 * The loaded title assets. They can arrive after a screen is first drawn (a world's own art once
 * its server answers, the cache art after boot), and most login screens have no caret to redraw
 * them, so each one changes the hash when it arrives or is replaced.
 */
export function getTitleAssetStateHash(host: LoginRendererHost) {

        return `${host.loginAppearancePending ? 1 : 0}|${host.logoImageLoaded ? 1 : 0}|${assetId(host.logoSprite)}|${
            assetId(host.titleBackgroundImage)
        }|${host.titleBackgroundFromCache ? 1 : 0}|${assetId(host.customTitleBackgroundImage)}|${
            assetId(host.titleboxSprite)
        }|${assetId(host.titlebuttonSprite)}|${
            host.titleMuteSprites?.length ?? 0
        }|${assetId(host.fontBold12)}|${assetId(host.fontPlain11)}|${assetId(host.fontPlain12)}|${
            assetId(host.loginScreenRunesAnimation)
        }`;

}

export function syncMobileViewportState(host: LoginRendererHost, state: LoginState, keyboardFocused = false) {

        host.mobileKeyboardFocusActive =
            state.loginIndex === LoginIndex.LOGIN_FORM &&
            state.onMobile &&
            state.virtualKeyboardVisible &&
            keyboardFocused;
        host.mobileKeyboardFocusField = state.currentLoginField === 1 ? 1 : 0;
    
}

/**
 * How far the notch, rounded corners and home indicator reach into the login canvas, in layout
 * pixels. The canvas starts at the app's top left; whatever sits between it and the right or
 * bottom edge of the screen (the plugin strip) already covers that much of the inset. Opened
 * from the home screen there is no browser bar, so the canvas runs to every edge of the phone.
 */
export function loginSafeInsets(
    app: SafeAreaInsets,
    viewport: { width: number; height: number },
    layoutWidth: number,
    layoutHeight: number,
): SafeAreaInsets {
    const beside = Math.max(0, viewport.width - layoutWidth);
    const below = Math.max(0, viewport.height - layoutHeight);
    return {
        top: Math.round(app.top),
        left: Math.round(app.left),
        right: Math.round(Math.max(0, app.right - beside)),
        bottom: Math.round(Math.max(0, app.bottom - below)),
    };
}

export function readLoginSafeInsets(layoutWidth: number, layoutHeight: number): SafeAreaInsets {
    if (!isMobileMode) return { top: 0, right: 0, bottom: 0, left: 0 };
    return loginSafeInsets(getAppSafeAreaInsets(), getViewportSize(), layoutWidth, layoutHeight);
}

export function getViewportTransformStateHash(host: LoginRendererHost) {

        return `${host.mobileKeyboardFocusActive ? 1 : 0}|${host.mobileKeyboardFocusField}|${
            host.renderScale
        }|${host.renderOffsetX}|${host.renderOffsetY}|${host.contentScale}|${
            host.contentSmoothing ? 1 : 0
        }|${host.safeInsets.top},${host.safeInsets.right},${host.safeInsets.bottom},${host.safeInsets.left}`;
    
}

function clampFocusedOffset(offset: number, scaledSceneSize: number, surfaceSize: number) {

        if (!Number.isFinite(offset)) {
            return 0;
        }
        if (scaledSceneSize <= surfaceSize) {
            return Math.round((surfaceSize - scaledSceneSize) / 2);
        }

        const minOffset = Math.round(surfaceSize - scaledSceneSize);
        if (offset < minOffset) {
            return minOffset;
        }
        if (offset > 0) {
            return 0;
        }
        return Math.round(offset);
    
}

/**
 * Centre of the visible (keyboard-shrunk) area in draw-surface pixels. The forced-landscape app
 * is rotated 90 degrees, so the physical y axis is the app's x axis and the physical x axis is its
 * reversed y axis.
 */
export function mobileKeyboardFocusTarget(
    visible: LoginViewportMetrics | undefined,
    physical: { width: number; height: number },
    layout: { width: number; height: number },
    surface: { width: number; height: number },
    rotated: boolean,
): { x: number; y: number } | undefined {
    if (!visible || physical.width <= 0 || physical.height <= 0) return undefined;
    const visibleWidth = Math.max(1, Math.min(visible.width, physical.width));
    const visibleHeight = Math.max(1, Math.min(visible.height, physical.height));
    const layoutX = rotated
        ? visible.offsetTop + visibleHeight / 2
        : visible.offsetLeft + visibleWidth / 2;
    const layoutY = rotated
        ? physical.width - visible.offsetLeft - visibleWidth / 2
        : visible.offsetTop + visibleHeight / 2;
    // layoutX/Y are CSS pixels; the surface scale is device pixels per CSS pixel on the axis the
    // keyboard does not shrink. Using surface/layout mis-centres phones whose DPR is snapped and
    // whose login layout units differ from CSS pixels.
    const surfacePerCssPixel = (rotated ? surface.height : surface.width) / Math.max(1, physical.width);
    return {
        x: layoutX * surfacePerCssPixel,
        y: layoutY * surfacePerCssPixel,
    };
}

function isForcedLandscapeRotated(): boolean {
    return (
        typeof document !== "undefined" &&
        document.documentElement?.dataset?.iosSafariForceLandscapeRotated === "1"
    );
}

export function getMobileKeyboardFocusTransform(host: LoginRendererHost, viewportWidth: number, viewportHeight: number, drawSurfaceWidth: number, drawSurfaceHeight: number, safeSurfaceScale: number, layoutScale: number, visibleViewport?: LoginViewportMetrics) {

        if (!host.mobileKeyboardFocusActive || !host.layoutConfig.isMobile) {
            return undefined;
        }

        // Layout already matches the viewport; zoom in slightly so fields stay above the keyboard.
        const focusedScale = Math.max(layoutScale, Math.min(2.4, layoutScale * 1.35));
        if (!Number.isFinite(focusedScale) || focusedScale <= layoutScale) {
            return undefined;
        }

        const renderScale = focusedScale * safeSurfaceScale;
        const scaledSceneWidth = viewportWidth * renderScale;
        const scaledSceneHeight = viewportHeight * renderScale;
        const focusX =
            host.contentOriginX + host.LOGIN_BOX_CENTER * host.contentScale;
        const focusY =
            host.contentOriginY +
            (host.TITLEBOX_Y + (host.mobileKeyboardFocusField === 1 ? 86 : 71)) *
                host.contentScale;
        const physical =
            typeof window !== "undefined"
                ? { width: window.innerWidth, height: window.innerHeight }
                : { width: viewportWidth, height: viewportHeight };
        const target = mobileKeyboardFocusTarget(
            visibleViewport,
            physical,
            { width: viewportWidth, height: viewportHeight },
            { width: drawSurfaceWidth, height: drawSurfaceHeight },
            isForcedLandscapeRotated(),
        );
        const targetFocusX = target?.x ?? drawSurfaceWidth / 2;
        const targetFocusY = target?.y ?? drawSurfaceHeight * 0.46;
        const renderOffsetX = clampFocusedOffset(
            targetFocusX - focusX * renderScale,
            scaledSceneWidth,
            drawSurfaceWidth,
        );
        const renderOffsetY = clampFocusedOffset(
            targetFocusY - focusY * renderScale,
            scaledSceneHeight,
            drawSurfaceHeight,
        );

        return {
            renderScale,
            renderOffsetX,
            renderOffsetY,
        };
    
}

export function withRenderTransform(host: LoginRendererHost, ctx: RenderContext, drawFn: () => void): void {

        const scale = host.renderScale;
        const offsetX = host.renderOffsetX;
        const offsetY = host.renderOffsetY;
        const priorSmoothing = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = false;

        if (Math.abs(scale - 1.0) < 0.0001 && offsetX === 0 && offsetY === 0) {
            try {
                drawFn();
            } finally {
                ctx.imageSmoothingEnabled = priorSmoothing;
            }
            return;
        }

        ctx.save();
        ctx.setTransform(scale, 0, 0, scale, offsetX, offsetY);
        try {
            drawFn();
        } finally {
            ctx.restore();
            ctx.imageSmoothingEnabled = priorSmoothing;
        }
    
}

export function toLayoutPoint(host: LoginRendererHost, x: number, y: number): { x: number; y: number } {

        const scale = host.renderScale;
        if (!Number.isFinite(scale) || scale <= 0) {
            return { x: x | 0, y: y | 0 };
        }

        const layoutX = Math.floor((x - host.renderOffsetX) / scale);
        const layoutY = Math.floor((y - host.renderOffsetY) / scale);
        return { x: layoutX, y: layoutY };
    
}
