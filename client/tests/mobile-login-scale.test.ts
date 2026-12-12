import assert from "node:assert/strict";
import { test } from "node:test";

import { JSDOM } from "jsdom";

// A phone drew the title at about 0.85 of the scene's size and then enlarged it to the screen's
// pixels, so its bitmap fonts were soft. The mobile client now draws the scene 1:1 whenever the
// login box fits at that size.
test("the mobile login scene is drawn 1:1 when the box fits", async () => {
    const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/?mobile=1", pretendToBeVisual: true });
    const originals = ["window", "document"].map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
    Object.assign(globalThis, { window: dom.window, document: dom.window.document });
    try {
        const { isMobileMode } = await import("../common/utils/DeviceUtil");
        assert.equal(isMobileMode, true);
        const { LoginRenderer } = await import("../game/login/LoginRenderer");
        const layout = (width: number, height: number, surfaceScale: number) => {
            Object.assign(dom.window, { innerWidth: width, innerHeight: height });
            const renderer = new LoginRenderer();
            renderer.updateLayout(width, height, width * surfaceScale, height * surfaceScale);
            return renderer;
        };

        // iPhone 15 Pro and iPhone SE in landscape, laid out in CSS pixels (the WebGPU path).
        for (const [width, height] of [[816, 393], [631, 375]]) {
            const phone = layout(width, height, 1);
            assert.equal(phone.contentScale, 1, `${width}x${height} draws the scene 1:1`);
            assert.equal(phone.contentSmoothing, false, "and needs no filtering");
        }
        // The WebGL path draws straight to the 3x buffer: three screen pixels a font pixel.
        const native = layout(816, 393, 3);
        assert.equal(native.contentScale * native.renderScale, 3);
        assert.equal(native.contentSmoothing, false);
        // A fractional pixel ratio still goes through the sharp filter.
        assert.equal(layout(816, 393, 2.625).contentSmoothing, true);
        // Too short for the box at 1:1: the scene shrinks to fit, as before.
        const short = layout(640, 300, 1);
        assert.ok(short.contentScale < 1, `a 300px-high screen still fits the box (${short.contentScale})`);
    } finally {
        ["window", "document"].forEach((name, i) => {
            if (originals[i]) Object.defineProperty(globalThis, name, originals[i]!);
            else delete (globalThis as any)[name];
        });
    }
});
