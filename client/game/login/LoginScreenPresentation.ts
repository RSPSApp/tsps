import { GameState } from "./GameState";
import type { LoginAction } from "./LoginAction";
import type { LoginState } from "./LoginState";
import type { LoginRendererHost, RenderContext } from "./renderer/host";

export interface LoginWelcomePresentation {
    draw(host: LoginRendererHost, ctx: RenderContext, state: LoginState, connecting: boolean): void;
    click(host: LoginRendererHost, x: number, y: number, state: LoginState): LoginAction | undefined;
}

export interface LoginFormPresentation {
    draw(host: LoginRendererHost, ctx: RenderContext, state: LoginState, connecting: boolean, caretVisible: boolean): void;
    click(host: LoginRendererHost, x: number, y: number, state: LoginState): LoginAction | undefined;
}

/** Startup styling can be set before the game cache or title scene is ready. */
export interface LoginLoadingPresentation {
    readonly hideTitleArt: boolean;
}

/** Login decoration independent of the form and protocol extension. */
export interface LoginScreenPresentation {
    hash(): string;
    /** Replace only the stock titlebox. Existing text, buttons and input keep their layout. */
    drawPanel(host: LoginRendererHost, ctx: RenderContext, state: LoginState): boolean;
    /** Optional welcome menu. Actions use the existing login flow. */
    welcome?: LoginWelcomePresentation;
    /** Optional remembered-account menu, with the same token actions as the stock screen. */
    rememberedWelcome?: LoginWelcomePresentation;
    /** Optional credential layout. Keyboard, validation, and connection still use LoginState. */
    loginForm?: LoginFormPresentation;
    hideFlames?: boolean;
    hideLogo?: boolean;
    /** The presentation supplies world selection and music controls in its own layout. */
    hideTitleControls?: boolean;
    /** Keep the title surface transparent and stream a world behind the login form. */
    liveScene?: boolean;
    updateScene?(timeMs: number, deltaMs: number): void;
    /** Optional camera-transition cover, behind the form and in viewport layout coordinates. */
    drawSceneOverlay?(host: LoginRendererHost, ctx: RenderContext): void;
}

type LoginSceneClient = {
    gameState: GameState;
    scenePreviewEnabled: boolean;
    loadedCache?: unknown;
    loginState: { presentation?: LoginScreenPresentation };
};

/** Editor preview retains precedence and does not acquire login input or decoration. */
export function isLiveLoginScene(client: LoginSceneClient): boolean {
    return !client.scenePreviewEnabled && !!client.loadedCache && client.loginState.presentation?.liveScene === true &&
        (client.gameState === GameState.LOGIN_SCREEN || client.gameState === GameState.CONNECTING || client.gameState === GameState.SPECIAL_LOGIN);
}
