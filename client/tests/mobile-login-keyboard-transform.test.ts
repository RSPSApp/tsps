import assert from "node:assert/strict";
import { test } from "node:test";

import {
    getMobileKeyboardFocusTransform,
    mobileKeyboardFocusTarget,
} from "../game/login/renderer/layout/config";

test("the login field is aimed at the visible area above the keyboard", () => {
    // Portrait: the keyboard cuts the physical height; the visible centre is above it.
    assert.deepEqual(
        mobileKeyboardFocusTarget(
            { width: 390, height: 500, offsetLeft: 0, offsetTop: 0 },
            { width: 390, height: 844 },
            { width: 390, height: 844 },
            { width: 780, height: 1688 },
            false,
        ),
        { x: 390, y: 500 },
    );

    // Forced landscape turns the app 90 degrees: physical y is the app's x axis, and physical x
    // is its reversed y axis.
    assert.deepEqual(
        mobileKeyboardFocusTarget(
            { width: 390, height: 500, offsetLeft: 0, offsetTop: 0 },
            { width: 390, height: 844 },
            { width: 844, height: 390 },
            { width: 1688, height: 780 },
            true,
        ),
        { x: 500, y: 390 },
    );

    // A scrolled visual viewport moves the target with it.
    assert.deepEqual(
        mobileKeyboardFocusTarget(
            { width: 390, height: 400, offsetLeft: 0, offsetTop: 100 },
            { width: 390, height: 844 },
            { width: 390, height: 844 },
            { width: 390, height: 844 },
            false,
        ),
        { x: 195, y: 300 },
    );

    // No browser viewport, or a nonsensical physical size, keeps the old centred fallback.
    assert.equal(
        mobileKeyboardFocusTarget(
            undefined,
            { width: 390, height: 844 },
            { width: 390, height: 844 },
            { width: 390, height: 844 },
            false,
        ),
        undefined,
    );
    assert.equal(
        mobileKeyboardFocusTarget(
            { width: 390, height: 500, offsetLeft: 0, offsetTop: 0 },
            { width: 0, height: 0 },
            { width: 390, height: 844 },
            { width: 390, height: 844 },
            false,
        ),
        undefined,
    );
});

test("the keyboard focus transform uses the visible area, not the full surface", () => {
    const host = {
        mobileKeyboardFocusActive: true,
        layoutConfig: { isMobile: true },
        contentOriginX: 0,
        contentOriginY: 0,
        contentScale: 1,
        LOGIN_BOX_CENTER: 200,
        TITLEBOX_Y: 200,
        mobileKeyboardFocusField: 0,
    } as any;

    const visible = getMobileKeyboardFocusTransform(
        host,
        400,
        800,
        400,
        800,
        1,
        1,
        { width: 400, height: 400, offsetLeft: 0, offsetTop: 0 },
    )!;
    // renderScale 1.35: the 200px field centre lands at 200/400 of the visible height.
    assert.ok(visible);
    assert.ok(visible.renderOffsetY < -100, "the form is pulled up toward the visible centre");
    assert.equal(visible.renderOffsetY, -166);

    // Without browser metrics the old 46%-of-full-surface target is kept.
    const fallback = getMobileKeyboardFocusTransform(host, 400, 800, 400, 800, 1, 1)!;
    assert.ok(fallback);
    assert.equal(fallback.renderOffsetY, 0);
});
