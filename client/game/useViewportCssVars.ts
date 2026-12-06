import { useEffect } from "react";

import {
    getVirtualKeyboardBottomInset,
    isMobileChatKeyboardFocused,
    shouldFreezeViewportForVirtualKeyboard,
} from "../common/utils/DeviceUtil";

function readViewportCssSize(): { width: number; height: number } {
    if (typeof window === "undefined") {
        return { width: 0, height: 0 };
    }

    const viewport = window.visualViewport;
    if (viewport) {
        return {
            width: Math.max(1, viewport.width),
            height: Math.max(1, viewport.height),
        };
    }

    return {
        width: Math.max(1, window.innerWidth),
        height: Math.max(1, window.innerHeight),
    };
}

export function useViewportCssVars(): void {
    useEffect(() => {
        if (typeof window === "undefined" || typeof document === "undefined") {
            return;
        }

        const root = document.documentElement;
        let rafId: number | undefined;
        let lastApplied: { width: number; height: number } | undefined;

        const applyViewportMetrics = () => {
            const { width, height } = readViewportCssSize();
            const chatKeyboardOpen = isMobileChatKeyboardFocused();
            if (chatKeyboardOpen) {
                const viewport = window.visualViewport;
                const inset = getVirtualKeyboardBottomInset(window.innerHeight, viewport);
                if (inset > 30) {
                    root.dataset.iosChatKeyboard = "1";
                    root.style.setProperty("--app-keyboard-shift", `${inset}px`);
                } else {
                    delete root.dataset.iosChatKeyboard;
                    root.style.removeProperty("--app-keyboard-shift");
                }
            } else {
                delete root.dataset.iosChatKeyboard;
                root.style.removeProperty("--app-keyboard-shift");
            }
            // Keep the app at its pre-keyboard size while the on-screen keyboard is open;
            // otherwise the whole layout (and the canvas-rendered login panel) collapses
            // into the sliver of viewport left above the keyboard. The unrotated app is
            // lifted by --app-keyboard-shift so the chat line clears the keyboard.
            if (shouldFreezeViewportForVirtualKeyboard(lastApplied, { width, height })) {
                return;
            }
            lastApplied = { width, height };
            root.style.setProperty("--app-vw", `${width}px`);
            root.style.setProperty("--app-vh", `${height}px`);
        };

        const scheduleApply = () => {
            if (rafId !== undefined) {
                cancelAnimationFrame(rafId);
            }
            rafId = requestAnimationFrame(() => {
                rafId = undefined;
                applyViewportMetrics();
            });
        };

        scheduleApply();

        window.addEventListener("resize", scheduleApply);
        window.addEventListener("orientationchange", scheduleApply);
        window.addEventListener("pageshow", scheduleApply);
        document.addEventListener("visibilitychange", scheduleApply);
        // Re-evaluate when focus leaves an editable element (keyboard closing).
        document.addEventListener("focusout", scheduleApply);

        const viewport = window.visualViewport;
        viewport?.addEventListener("resize", scheduleApply);
        viewport?.addEventListener("scroll", scheduleApply);

        return () => {
            window.removeEventListener("resize", scheduleApply);
            window.removeEventListener("orientationchange", scheduleApply);
            window.removeEventListener("pageshow", scheduleApply);
            document.removeEventListener("visibilitychange", scheduleApply);
            document.removeEventListener("focusout", scheduleApply);
            viewport?.removeEventListener("resize", scheduleApply);
            viewport?.removeEventListener("scroll", scheduleApply);
            if (rafId !== undefined) {
                cancelAnimationFrame(rafId);
            }
            root.style.removeProperty("--app-vw");
            root.style.removeProperty("--app-vh");
            root.style.removeProperty("--app-keyboard-shift");
            delete root.dataset.iosChatKeyboard;
        };
    }, []);
}
