import assert from "node:assert/strict";
import { test } from "node:test";

import { WidgetsOverlay } from "../ui/devoverlay/WidgetsOverlay";
import { drawChooseOptionMenu } from "../widgets/gl/choose-option";

// While the Choose Option menu is open only its own rect is drawn again and shown. The overlay
// measured that rect without the display's scale, so on a 2x display it covered the top middle of
// the menu: the row the pointer left stayed yellow and the new one lit up in part.
const W = 2560, H = 1440;
(globalThis as any).document ??= {
    createElement: () => ({ getContext: () => ({ measureText: (text: string) => ({ width: text.length * 6 }) }) }),
};

for (const scale of [1, 1.25, 1.5, 2, 3]) {
    test(`the refreshed rect is the drawn menu at scale ${scale}`, () => {
        const fills: { x: number; y: number; w: number; h: number }[] = [];
        const target = "gwplay691583 (level-3)";
        const ui: any = {
            mouseX: 1280, mouseY: 500,
            menu: {
                open: true, pluginOpened: true, x: 1280, y: 400,
                entries: [...["Walk here", "Follow", "Trade with"].map((option) => ({ option, target })), { option: "Cancel" }],
            },
        };
        const canvas: any = { width: W, height: H, clientWidth: W / scale, clientHeight: H / scale, __ui: ui, __uiRenderScale: scale };
        const renderer: any = {
            width: W, height: H, canvas,
            drawRect: (x: number, y: number, w: number, h: number) => fills.push({ x, y, w, h }),
        };
        drawChooseOptionMenu(renderer, { fontLoader: () => undefined, requestRender() {} });
        assert.ok(fills.length > 0, "the menu was drawn");

        const overlay: any = new WidgetsOverlay(undefined as any, { getFontLoader: () => () => undefined } as any);
        Object.assign(overlay, { app: { width: W, height: H, gl: { canvas } }, glRenderer: renderer });
        // The first fill is the menu's background: the whole box.
        assert.deepEqual(overlay.getMenuVisualState(ui).rect, fills[0]);
    });
}
