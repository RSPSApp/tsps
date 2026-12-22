import assert from "node:assert/strict";
import { test } from "node:test";

import { JSDOM, VirtualConsole } from "jsdom";

/**
 * The two viewport hooks must keep the pre-keyboard CSS size while the chat input is focused.
 * `useViewportCssVars` owns --app-vh; `useSafariLandscapeLock` owns --ios-safari-landscape-h.
 */
test("both viewport hooks keep their pre-keyboard size while the chat input is focused", async () => {
    const dom = new JSDOM(
        "<!doctype html><html><body><input data-mobile-chat-input='true' /><div id='root'></div></body></html>",
        { pretendToBeVisual: true, url: "http://localhost/?mobile=1", virtualConsole: new VirtualConsole() },
    );
    const { window } = dom;
    Object.defineProperty(window.navigator, "userAgent", {
        configurable: true,
        value: "Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1",
    });
    Object.defineProperty(window.navigator, "maxTouchPoints", { configurable: true, value: 5 });
    const viewport = {
        width: 800,
        height: 600,
        offsetLeft: 0,
        offsetTop: 0,
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent: () => true,
    };
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });

    const names = ["window", "document", "navigator", "HTMLElement", "requestAnimationFrame", "cancelAnimationFrame"] as const;
    const originals = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
    const restore = () => names.forEach((name, index) => {
        const original = originals[index];
        if (original) Object.defineProperty(globalThis, name, original);
        else delete (globalThis as Record<string, unknown>)[name];
    });
    Object.assign(globalThis, {
        window,
        document: window.document,
        HTMLElement: window.HTMLElement,
        requestAnimationFrame: window.requestAnimationFrame.bind(window),
        cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
        IS_REACT_ACT_ENVIRONMENT: true,
    });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: window.navigator });

    try {
        const React = await import("react");
        const { createRoot } = await import("react-dom/client");
        const { useViewportCssVars } = await import("../game/useViewportCssVars");
        const { useSafariLandscapeLock } = await import("../game/useSafariLandscapeLock");

        function Harness() {
            useViewportCssVars();
            useSafariLandscapeLock(true);
            return null;
        }

        const settle = () => new Promise((resolve) => window.setTimeout(resolve, 60));
        const container = window.document.getElementById("root")!;
        const root = createRoot(container);
        await React.act(async () => root.render(React.createElement(Harness)));
        await settle();

        const input = window.document.querySelector("input")!;
        input.focus();
        assert.equal(window.document.activeElement, input);

        const rootElement = window.document.documentElement;
        const beforeVh = rootElement.style.getPropertyValue("--app-vh");
        const beforeLandscape = rootElement.style.getPropertyValue("--ios-safari-landscape-h");
        assert.equal(beforeVh, "600px");
        assert.equal(beforeLandscape, "600px");

        viewport.height = 300;
        window.dispatchEvent(new window.Event("resize"));
        await settle();

        assert.equal(rootElement.style.getPropertyValue("--app-vh"), beforeVh,
            "the app keeps its pre-keyboard height");
        assert.equal(rootElement.style.getPropertyValue("--ios-safari-landscape-h"), beforeLandscape,
            "the forced-landscape size keeps its pre-keyboard height");

        await React.act(async () => root.unmount());
    } finally {
        restore();
        dom.window.close();
    }
});
