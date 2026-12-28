import { GameRenderer } from "../../game/GameRenderer";
import { LoginIndex } from "../../game/login/GameState";
import type { WebGLOsrsRendererHost } from "./hostInterface";
import {
    getActiveLoginFieldValue,
    getCanvasTouchPos,
    requestMobileLoginKeyboard,
    resolveLoginFieldAtCanvasPoint,
    setActiveLoginFieldValue,
    syncMobileLoginInput,
    updateMobileLoginViewportBaseline,
} from "./mobileLogin";

export function onCanvasTouchStart(host: WebGLOsrsRendererHost, event: TouchEvent): void {
    if (!host.osrsClient.isOnLoginScreen()) return;
    // A touch here is a finger, whatever the layout: a tablet on "desktop site" sends a
    // desktop user agent but still needs the soft keyboard. Mouse clicks never fire this.
    const touch = event.changedTouches[0] ?? event.touches[0];
    if (!touch) return;
    const { x, y } = getCanvasTouchPos(host, touch);
    const field = resolveLoginFieldAtCanvasPoint(host, x, y);
    if (field === undefined) return;
    event.preventDefault();
    host.osrsClient.loginState.currentLoginField = field;
    requestMobileLoginKeyboard(host, field);
}

export function onMobileLoginViewportChange(host: WebGLOsrsRendererHost): void {
    updateMobileLoginViewportBaseline(host, true);
    host.syncMobileLoginInputPosition?.();
}

export function onMobileLoginInput(host: WebGLOsrsRendererHost, _event: Event): void {
    const input = host.mobileLoginInput;
    if (!input) return;
    setActiveLoginFieldValue(host, input.value);
}

export function onMobileLoginKeyDown(host: WebGLOsrsRendererHost, event: KeyboardEvent): void {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const state = host.osrsClient.loginState;
    if (state.extension) {
        host.osrsClient.submitLoginFromKeyboard();
        return;
    }
    if (state.currentLoginField === 0) {
        state.currentLoginField = 1;
        syncMobileLoginInput(host, true);
        return;
    }
    // The password field's key is "go": Enter on a desktop. The keyboard closes once the login is sent.
    host.osrsClient.submitLoginFromKeyboard();
    syncMobileLoginInput(host, false);
}

export function onMobileLoginInputFocus(host: WebGLOsrsRendererHost): void {
    host.mobileLoginInputFocused = true;
    host.mobileLoginKeyboardOpen = true;
}

export function onMobileLoginInputBlur(host: WebGLOsrsRendererHost): void {
    // Never focus again from inside the blur event: on iOS that re-enters focus processing
    // (and browser-injected focus handlers) and fights the user dismissing the keyboard.
    // Explicit taps refocus the input from their own gesture/frame path instead.
    host.mobileLoginInputFocused = false;
    host.mobileLoginKeyboardOpen = false;
    const ownBlur = host.allowMobileLoginInputBlur;
    host.allowMobileLoginInputBlur = false;
    const input = host.mobileLoginInput;
    // A client-started blur can follow clearing the hidden field (login tap) or changing the
    // active field before the value is resynced. Input events already saved real typing.
    if (input && !ownBlur) {
        setActiveLoginFieldValue(host, input.value);
    }
}

export function onServerTick(host: WebGLOsrsRendererHost, tick: number): void {
    host.lastTick = tick | 0;
}

export async function initRenderer(host: WebGLOsrsRendererHost): Promise<void> {
    await GameRenderer.prototype.init.call(host);
}

export function cleanUpRenderer(host: WebGLOsrsRendererHost): void {
    GameRenderer.prototype.cleanUp.call(host);
}

export function getActiveLoginFieldValueForHost(host: WebGLOsrsRendererHost): string {
    return getActiveLoginFieldValue(host);
}
