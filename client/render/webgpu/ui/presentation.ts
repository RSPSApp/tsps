import { drawEditModeLoadingScreen, getEditModeSceneLoadingStatus } from "../../../game/plugins/editmode/editModeLoadingScreen";
import { isMobileMode } from "../../../common/utils/DeviceUtil";
import { GameState, LoginIndex } from "../../../game/login";
import type { LoginRenderer } from "../../../game/login/LoginRenderer";
import type { LoginState } from "../../../game/login/LoginState";
import { withRenderTransform } from "../../../game/login/renderer/layout/config";
import { getLogicalFirePositions } from "../../../game/login/renderer/layout/geometry";
import { computeTitleStateHash } from "../../../game/login/renderer/render/titleScene";
import { drawServerListOverlay } from "../../../game/login/renderer/render/serverListOverlay";
import { LoadingMessageOverlay } from "../../../ui/devoverlay/LoadingMessageOverlay";
import type { OverlayUpdateArgs } from "../../../ui/devoverlay/Overlay";
import type { WebGPURenderer } from "../WebGPURenderer";
import { createMobileLoginInput, type MobileLoginInput } from "./mobileLoginInput";
import type { UiRenderMetrics } from "./WebGPUUi";

/** Widget root the server opens while the post-login welcome screen is up. */
const WELCOME_SCREEN_GROUP_ID = 378;

/**
 * DOM presentation for the WebGPU backend: the title/login surface, loading message and
 * welcome blackout live on DOM canvases stacked over the main canvas (same pattern
 * WidgetsOverlay uses for the HUD). No main-context GL is involved.
 *
 * The login surface is drawn by the Canvas2D LoginRenderer (fire included via skipFire=false)
 * and blitted 1:1 to device pixels, with the WebGL frame loop's login input routing replicated
 * so typing, clicking and Enter all connect.
 */
export class WebgpuUiPresentation {
    private loginCanvas: HTMLCanvasElement;
    private loginCtx: CanvasRenderingContext2D | null = null;
    private loginSurfaceKey = "";
    private hudFxCanvas: HTMLCanvasElement;
    private hudFxCtx: CanvasRenderingContext2D | null = null;
    private readonly loadingMessageOverlay: LoadingMessageOverlay;
    private readonly mobileLoginInput: MobileLoginInput;

    constructor(
        private readonly renderer: WebGPURenderer,
        private readonly computeMetrics: (bufW: number, bufH: number) => UiRenderMetrics,
    ) {
        this.hudFxCanvas = this.createLayer();
        this.loginCanvas = this.createLayer();
        // The login surface covers everything; keep it above the widget overlay regardless of
        // append order. hudFx stays in the default positioned bucket, appended before the
        // widget canvas so the HUD draws over it.
        this.loginCanvas.style.zIndex = "2";
        this.attach(this.hudFxCanvas);
        const osrsClient = renderer.osrsClient;
        this.loadingMessageOverlay = new LoadingMessageOverlay(osrsClient.stateMachine);
        this.loadingMessageOverlay.setSceneLoadingSource(
            () => !renderer.mapManager.isViewSquareReady(renderer.stats.frameCount),
        );
        this.mobileLoginInput = createMobileLoginInput(renderer, computeMetrics);
    }

    /** Appended after the widget overlay exists, so the title always composites on top. */
    attachLoginLayer(): void {
        this.attach(this.loginCanvas);
    }

    update(timeMs: number, deltaMs: number): void {
        const renderer = this.renderer;
        const osrsClient = renderer.osrsClient;
        const bufW = Math.max(1, renderer.canvas.width | 0);
        const bufH = Math.max(1, renderer.canvas.height | 0);
        const metrics = this.computeMetrics(bufW, bufH);
        this.mobileLoginInput.sync(false);

        if (renderer.uiHidden) {
            this.loginSurfaceKey = "";
            this.hide(this.loginCanvas);
            if (osrsClient.isLoggedIn()) this.updateHudFx(timeMs, deltaMs, bufW, bufH);
            else this.hide(this.hudFxCanvas);
            return;
        }

        if (osrsClient.gameState === GameState.LOADING_GAME) {
            // Keep the connecting title above widgets while the renderer builds the world.
            this.drawLoginSurface(metrics, bufW, bufH, GameState.CONNECTING);
            this.loadingMessageOverlay.setLoadingPercent(renderer.mapManager.loginProgress(renderer.stats.frameCount));
            this.drawLoadingMessage(timeMs, deltaMs, this.loginCtx);
        } else if (osrsClient.isLoggedIn()) {
            this.loginSurfaceKey = "";
            // The logout tab's World Switcher opens the server list over the game.
            if (osrsClient.loginState.serverListOpen) this.drawInGameServerList(metrics, bufW, bufH);
            else this.hide(this.loginCanvas);
            this.updateHudFx(timeMs, deltaMs, bufW, bufH);
        } else {
            // Login-like states own the frame: route input, draw the title, black the world out.
            osrsClient.loginRenderer.syncMobileViewportState(osrsClient.loginState, this.mobileLoginInput.isKeyboardOpen());
            osrsClient.loginRenderer.updateLayout(metrics.layoutW, metrics.layoutH, metrics.layoutW, metrics.layoutH);
            if (!osrsClient.scenePreviewEnabled && !osrsClient.editorLaunching) this.handleLoginInput(metrics);
            this.drawLoginSurface(metrics, bufW, bufH);
            this.drawLoadingMessage(timeMs, deltaMs, this.loginCtx);
        }
    }

    dispose(): void {
        this.loadingMessageOverlay.dispose();
        this.mobileLoginInput.dispose();
        this.loginCanvas.remove();
        this.hudFxCanvas.remove();
    }

    // ------------------------------------------------------------------ login

    /** Mirrors the WebGL frame loop's login early-out (client/render/render/frame/render.ts). */
    private handleLoginInput(metrics: UiRenderMetrics): void {
        const osrsClient = this.renderer.osrsClient;
        const inputManager = osrsClient.inputManager;
        const onLoginScreen = osrsClient.isOnLoginScreen();

        inputManager.onFrameStart();

        if (onLoginScreen) {
            let char = inputManager.readChar();
            while (char !== -1) {
                osrsClient.handleLoginKeyInput("", String.fromCharCode(char));
                char = inputManager.readChar();
            }
            for (const keyEvent of inputManager.keyEvents) {
                if (keyEvent.code === "Tab") {
                    osrsClient.handleLoginKeyInput("Tab", "");
                } else if (keyEvent.code === "Enter" || keyEvent.code === "NumpadEnter") {
                    osrsClient.submitLoginFromKeyboard();
                } else if (keyEvent.code === "Backspace") {
                    osrsClient.handleLoginKeyInput("Backspace", "");
                }
            }
            inputManager.keyEvents.length = 0;

            if (
                inputManager.clickMode3 !== 0 &&
                inputManager.saveClickX !== -1 &&
                inputManager.saveClickY !== -1
            ) {
                const action = osrsClient.handleLoginMouseClick(
                    (inputManager.saveClickX - metrics.renderOffsetX) / metrics.renderScaleX,
                    (inputManager.saveClickY - metrics.renderOffsetY) / metrics.renderScaleY,
                    inputManager.clickMode3,
                );
                const { loginState } = osrsClient;
                this.mobileLoginInput.sync(
                    isMobileMode &&
                        (loginState.extension ? loginState.extension.textInput?.() !== undefined :
                            loginState.loginIndex === LoginIndex.LOGIN_FORM && loginState.virtualKeyboardVisible) &&
                        inputManager.isTouch,
                );
                if (action === "connect") {
                    osrsClient.sendLoginRequest();
                }
                inputManager.clickMode3 = 0;
                inputManager.saveClickX = -1;
                inputManager.saveClickY = -1;
            }

            osrsClient.tickLogin();
        } else {
            inputManager.keyEvents.length = 0;
        }
    }

    private drawLoginSurface(
        metrics: UiRenderMetrics, bufW: number, bufH: number, state = this.renderer.osrsClient.gameState,
    ): void {
        const osrsClient = this.renderer.osrsClient;
        const loginRenderer = osrsClient.loginRenderer;
        const loginState = osrsClient.loginState;
        const inputManager = osrsClient.inputManager;

        const editorLoading = getEditModeSceneLoadingStatus(osrsClient) ??
            (osrsClient.editorLaunching && osrsClient.gameState === GameState.LOGIN_SCREEN
                ? "Loading world settings"
                : undefined);
        if (osrsClient.scenePreviewEnabled && !editorLoading) {
            // Dev preview replaces the title with the world; nothing to cover it with.
            this.loginSurfaceKey = "";
            this.hide(this.loginCanvas);
            return;
        }

        const layoutW = metrics.layoutW;
        const layoutH = metrics.layoutH;

        loginRenderer.setMousePosition(
            (inputManager.mouseX - metrics.renderOffsetX) / metrics.renderScaleX,
            (inputManager.mouseY - metrics.renderOffsetY) / metrics.renderScaleY,
        );
        loginState.hoveredServerIndex = loginRenderer.computeHoveredServerIndex(loginState);
        loginRenderer.updateExtensionHover(loginState);

        let titleSurface = false;
        let staticChanged = true;
        if (editorLoading) {
            this.loginSurfaceKey = "";
            loginRenderer.drawInitial(loginState, layoutW, layoutH, layoutW, layoutH);
            const ctx = loginRenderer.getCanvas(layoutW, layoutH).getContext("2d");
            if (ctx) drawEditModeLoadingScreen(loginRenderer, ctx, editorLoading);
        } else if (osrsClient.gameState === GameState.DOWNLOADING) {
            this.loginSurfaceKey = "";
            loginRenderer.drawDownload(loginState, layoutW, layoutH, layoutW, layoutH);
        } else if (osrsClient.gameState === GameState.LOADING) {
            this.loginSurfaceKey = "";
            loginRenderer.drawInitial(loginState, layoutW, layoutH, layoutW, layoutH);
        } else {
            titleSurface = true;
            // skipFire=true: the title cache holds the static surface; fire is drawn over it.
            // Only rebuild the static layer when the state that decides its pixels changes.
            const stateHash = computeTitleStateHash(
                loginRenderer, loginState, state,
                layoutW, layoutH, layoutW, layoutH, true,
            );
            const surfaceKey = `${stateHash}|${layoutW}|${layoutH}|${bufW}|${bufH}|${
                metrics.renderScaleX}|${metrics.renderScaleY}|${metrics.renderOffsetX}|${metrics.renderOffsetY}`;
            // Hovering a world in the open world-select grid is drawn outside the cache.
            staticChanged = loginState.worldSelectOpen || surfaceKey !== this.loginSurfaceKey;
            if (staticChanged) {
                loginRenderer.drawTitle(
                    loginState,
                    state,
                    layoutW,
                    layoutH,
                    true,
                    false,
                    layoutW,
                    layoutH,
                );
                this.loginSurfaceKey = surfaceKey;
            }
        }

        const canvas = this.loginCanvas;
        this.resize(canvas, bufW, bufH);
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        this.loginCtx = ctx;
        const src = loginRenderer.getCanvas(layoutW, layoutH);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = false;
        // Clamp the source like the WebGL login quad's UV clamp so each layout pixel maps to
        // exactly `renderScale` device pixels instead of resampling the overshoot.
        const srcW = Math.min(layoutW, bufW / Math.max(1e-6, metrics.renderScaleX));
        const srcH = Math.min(layoutH, bufH / Math.max(1e-6, metrics.renderScaleY));
        const dstW = bufW - metrics.renderOffsetX;
        const dstH = bufH - metrics.renderOffsetY;
        if (staticChanged) {
            // Opaque black under the surface hides the (skipped) world behind it.
            ctx.fillStyle = "#000000";
            ctx.fillRect(0, 0, bufW, bufH);
            ctx.drawImage(
                src,
                0,
                0,
                srcW,
                srcH,
                metrics.renderOffsetX,
                metrics.renderOffsetY,
                dstW,
                dstH,
            );
        }
        if (titleSurface) {
            this.drawFire(
                loginRenderer,
                loginState,
                ctx,
                metrics,
                src,
                srcW,
                srcH,
                dstW / Math.max(1e-6, srcW),
                dstH / Math.max(1e-6, srcH),
                !staticChanged,
            );
        }
        this.show(canvas);
    }

    /** Mirrors LoginOverlay.drawInGameServerList: the list over the world, in buffer pixels. */
    private drawInGameServerList(metrics: UiRenderMetrics, bufW: number, bufH: number): void {
        const { loginRenderer, loginState, inputManager } = this.renderer.osrsClient;
        // Surface = buffer, as on WebGL, so handleInGameServerListInput's raw clicks line up.
        loginRenderer.updateLayout(metrics.layoutW, metrics.layoutH, bufW, bufH);
        loginRenderer.setMousePosition(inputManager.mouseX, inputManager.mouseY);
        loginState.hoveredServerIndex = loginRenderer.computeHoveredServerIndex(loginState);
        const canvas = this.loginCanvas;
        this.resize(canvas, bufW, bufH);
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, bufW, bufH);
        withRenderTransform(loginRenderer, ctx, () => drawServerListOverlay(loginRenderer, ctx, loginState));
        this.show(canvas);
    }

    /**
     * Stamps the current fire frame on both braziers, restoring only those small rectangles
     * from the cached title. On the steady login screen this avoids rebuilding and rescaling
     * the full title canvas every frame.
     */
    private drawFire(
        loginRenderer: LoginRenderer,
        loginState: LoginState,
        ctx: CanvasRenderingContext2D,
        metrics: UiRenderMetrics,
        src: HTMLCanvasElement,
        srcW: number,
        srcH: number,
        deviceScaleX: number,
        deviceScaleY: number,
        restoreBackground: boolean,
    ): void {
        if (
            !loginRenderer.showLoginFlames ||
            this.renderer.osrsClient.gameState < GameState.LOGIN_SCREEN ||
            loginState.serverListOpen ||
            loginState.worldSelectOpen
        ) {
            return;
        }
        const fireCanvas = loginRenderer.getFireAnimation()?.updateAndGetCanvas(loginRenderer.cycle);
        if (!fireCanvas) return;
        const firePos = getLogicalFirePositions(loginRenderer);
        const renderScale = loginRenderer.renderScale;
        const offsetX = loginRenderer.renderOffsetX;
        const offsetY = loginRenderer.renderOffsetY;
        // Same clip as drawing into the title canvas through withRenderTransform.
        const clipX = offsetX + loginRenderer.containerX * renderScale;
        const clipY = offsetY;
        const clipW = loginRenderer.containerWidth * renderScale;
        const clipH = loginRenderer.containerHeight * renderScale;
        const scale = Math.max(1e-6, renderScale);
        const fireScale = firePos.scale * scale;
        const fireW = 128 * fireScale;
        const fireH = 264 * fireScale;
        const renderY = offsetY + firePos.y * scale;
        const dstOffsetX = metrics.renderOffsetX;
        const dstOffsetY = metrics.renderOffsetY;
        for (const x of [firePos.leftX, firePos.rightX]) {
            const renderX = offsetX + x * scale;
            const rawX0 = Math.max(renderX, clipX, 0);
            const rawY0 = Math.max(renderY, clipY, 0);
            const rawX1 = Math.min(renderX + fireW, clipX + clipW, srcW);
            const rawY1 = Math.min(renderY + fireH, clipY + clipH, srcH);
            if (rawX1 <= rawX0 || rawY1 <= rawY0) continue;
            // Whole layout pixels keep the restored rectangle aligned with the full title blit.
            const x0 = Math.floor(rawX0);
            const y0 = Math.floor(rawY0);
            const x1 = Math.min(srcW, Math.ceil(rawX1));
            const y1 = Math.min(srcH, Math.ceil(rawY1));
            if (x1 <= x0 || y1 <= y0) continue;
            const dx = dstOffsetX + x0 * deviceScaleX;
            const dy = dstOffsetY + y0 * deviceScaleY;
            const dw = (x1 - x0) * deviceScaleX;
            const dh = (y1 - y0) * deviceScaleY;
            if (restoreBackground) {
                ctx.drawImage(src, x0, y0, x1 - x0, y1 - y0, dx, dy, dw, dh);
            }
            const fireX = Math.max(0, ((x0 - renderX) / fireW) * 128);
            const fireY = Math.max(0, ((y0 - renderY) / fireH) * 264);
            const fireSrcW = Math.min(128, ((x1 - renderX) / fireW) * 128) - fireX;
            const fireSrcH = Math.min(264, ((y1 - renderY) / fireH) * 264) - fireY;
            ctx.drawImage(fireCanvas, fireX, fireY, fireSrcW, fireSrcH, dx, dy, dw, dh);
        }
    }

    private drawLoadingMessage(
        timeMs: number,
        deltaMs: number,
        ctx: CanvasRenderingContext2D | null,
    ): void {
        const renderer = this.renderer;
        this.loadingMessageOverlay.update(
            makeOverlayArgs(timeMs, deltaMs, renderer.canvas.width, renderer.canvas.height),
        );
        if (ctx && this.loadingMessageOverlay.isVisible()) {
            this.loadingMessageOverlay.drawTo2D(ctx);
        }
    }

    // -------------------------------------------------------------- gameplay

    private updateHudFx(timeMs: number, deltaMs: number, bufW: number, bufH: number): void {
        const osrsClient = this.renderer.osrsClient;
        const canvas = this.hudFxCanvas;
        // Sky clears and HD/FXAA cover the full target; mask them without clipping canvas input.
        const viewport = this.renderer.getSceneViewportClipRect();
        const hasGutters =
            viewport.x > 0 || viewport.y > 0 ||
            viewport.x + viewport.width < bufW || viewport.y + viewport.height < bufH;
        if (this.renderer.uiHidden) {
            if (!hasGutters) {
                this.hide(canvas);
                return;
            }
            const ctx = this.prepareHudFxCtx(bufW, bufH);
            if (!ctx) return;
            ctx.fillStyle = "#000000";
            ctx.fillRect(0, 0, bufW, bufH);
            ctx.clearRect(viewport.x, viewport.y, viewport.width, viewport.height);
            this.show(canvas);
            return;
        }

        const rootInterface = osrsClient.widgetManager?.rootInterface ?? -1;
        if (rootInterface === WELCOME_SCREEN_GROUP_ID) {
            // The loaded scene stays hot but must not show behind the Welcome Screen; the widget
            // DOM canvas (transparent around its widgets) composites on top of this black layer.
            const ctx = this.prepareHudFxCtx(bufW, bufH);
            if (!ctx) return;
            ctx.fillStyle = "#000000";
            ctx.fillRect(0, 0, bufW, bufH);
            this.show(canvas);
            return;
        }

        const args = makeOverlayArgs(timeMs, deltaMs, bufW, bufH);
        this.loadingMessageOverlay.update(args);
        const loadingVisible = this.loadingMessageOverlay.isVisible();
        if (!hasGutters && !loadingVisible) {
            this.hide(canvas);
            return;
        }

        const ctx = this.prepareHudFxCtx(bufW, bufH);
        if (!ctx) return;
        if (hasGutters) {
            ctx.fillStyle = "#000000";
            ctx.fillRect(0, 0, bufW, bufH);
            ctx.clearRect(viewport.x, viewport.y, viewport.width, viewport.height);
        }
        if (loadingVisible) this.loadingMessageOverlay.drawTo2D(ctx);
        this.show(canvas);
    }

    /**
     * Clears the HUD FX canvas only when it is about to be drawn. Clearing a full-resolution
     * 2D canvas every frame was several milliseconds on mobile even when it was hidden.
     */
    private prepareHudFxCtx(bufW: number, bufH: number): CanvasRenderingContext2D | undefined {
        const canvas = this.hudFxCanvas;
        this.resize(canvas, bufW, bufH);
        const ctx = canvas.getContext("2d");
        if (!ctx) return undefined;
        this.hudFxCtx = ctx;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, bufW, bufH);
        return ctx;
    }

    // -------------------------------------------------------------- canvases

    private createLayer(): HTMLCanvasElement {
        const canvas = document.createElement("canvas");
        canvas.style.position = "absolute";
        canvas.style.inset = "0";
        canvas.style.width = "100%";
        canvas.style.height = "100%";
        canvas.style.pointerEvents = "none";
        canvas.style.background = "transparent";
        canvas.style.display = "none";
        return canvas;
    }

    private attach(canvas: HTMLCanvasElement): void {
        const parent = this.renderer.canvas.parentElement;
        if (!parent || canvas.parentElement === parent) return;
        parent.appendChild(canvas);
    }

    private resize(canvas: HTMLCanvasElement, width: number, height: number): void {
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
    }

    private show(canvas: HTMLCanvasElement): void {
        if (canvas.style.display !== "") canvas.style.display = "";
    }

    private hide(canvas: HTMLCanvasElement): void {
        if (canvas.style.display !== "none") canvas.style.display = "none";
    }
}

function makeOverlayArgs(
    timeMs: number,
    deltaMs: number,
    width: number,
    height: number,
): OverlayUpdateArgs {
    return {
        time: timeMs,
        delta: deltaMs,
        resolution: { width, height },
        state: {
            hoverEnabled: false,
            playerLevel: 0,
            clientTickPhase: 0,
        },
        helpers: undefined as unknown as OverlayUpdateArgs["helpers"],
    };
}
