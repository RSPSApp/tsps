import { strict as assert } from "node:assert";

import { processWidgetMenuWheelInput } from "../game/widgets/input/widgetMenuWheelInput";

/**
 * The open menu scrolls one row for every wheel notch turned (natively menuScroll += the wheel
 * rotation of the cycle). It moved one row per frame however far the wheel had turned.
 */
const rt: any = { menuScroll: 0, menuScrollMax: 10, submenuScrollMax: 0, openSubMenuIndex: -1, closeMargin: 10, mainRect: { x: 0, y: 0, w: 100, h: 100 } };
const canvas: any = { __ui: { menu: { open: true }, __menuRt: rt } };
const input: any = { wheelDeltaY: 300, pinchZoomDelta: 0, mouseX: 50, mouseY: 50, clearWheel() {} };
const deps: any = { getRenderer: () => ({ canvas }) };

processWidgetMenuWheelInput(deps, { input } as any);
assert.equal(rt.menuScroll, 3, "three notches in one frame");

input.wheelDeltaY = -100;
processWidgetMenuWheelInput(deps, { input } as any);
assert.equal(rt.menuScroll, 2, "one notch back");

console.log("menu-wheel-notches: ok");
