import assert from "node:assert/strict";
import { test } from "node:test";

import { orientSafeAreaInsets } from "../common/utils/DeviceUtil";
import { InputManager, TOUCH_HOVER_RELEASE_FRAMES } from "../game/InputManager";
import { DEFAULT_TOUCH_CONTROLS } from "../game/input/TouchControlsConfig";
import { TouchGestureRecognizer } from "../game/input/TouchGestureRecognizer";
import { loginSafeInsets } from "../game/login/renderer/layout/config";
import { loginFormFieldAt, LOGIN_FORM_FIELD_Y } from "../game/login/renderer/layout/geometry";
import { ellipsis, fitLogoAboveTitlebox } from "../game/login/renderer/render/drawUtils";
import {
    getServerListLayout,
    serverListPagerStep,
    serverListRowAt,
} from "../game/login/renderer/serverListLayout";
import { setMobilePortraitLayoutActive } from "../game/plugins/portraitmode/PortraitLayout";
import { adjustMobileHudWidget } from "../game/widgets/MobileHudLayout";
import type { WidgetLike } from "../widgets/layout/WidgetLayout";
import { MOBILE_MIN_MENU_SPACING_PX, readChooseOptionMenuLayout } from "../widgets/gl/choose-option";

const uid = (child: number) => ((601 << 16) | child) >>> 0;
type Node = WidgetLike & { uid: number };

/** The mobile gameframe's panes as the cache lays them out in a safe zone `width` wide. */
function gameframe(width: number, mounted: Record<number, number> = {}) {
    const nodes = new Map<number, Node>();
    const add = (child: number, node: Partial<Node>) => nodes.set(uid(child), { uid: uid(child), ...node } as Node);
    add(26, { x: 58, y: 0, width: width - 116, height: 487 });
    add(27, { x: 0, y: 140, width: 512, height: 334, rawWidth: 512 });
    add(49, { x: 0, y: 0, width: 519, height: 145 });
    add(50, { x: width - 85, y: 219, width: 85, height: 280 });
    add(111, { x: width - 289, y: 224, width: 204, height: 275, rawX: 85, rawWidth: 204, xPositionMode: 2 });
    const manager = {
        canvasHeight: 503,
        getWidgetByUid: (id: number) => nodes.get(id >>> 0),
        getSubInterface: (id: number) => (mounted[id & 0xffff] ? { group: mounted[id & 0xffff] } : undefined),
        isMobileChatDisabled: () => false,
    };
    const layout = (child: number) => {
        const node = nodes.get(uid(child))!;
        adjustMobileHudWidget(node, width, 503, manager);
        return [node.x, node.y, node.width, node.height];
    };
    return { layout };
}

test("an open world map takes the mobile gameframe and the panes over it step aside", () => {
    const closed = gameframe(1012);
    assert.deepEqual(closed.layout(26), [58, 0, 896, 487], "without the map the host keeps the cache's place");
    assert.deepEqual(closed.layout(49), [0, 0, 519, 145]);

    const open = gameframe(1012, { 29: 595 });
    assert.deepEqual(open.layout(26), [0, 0, 1012, 503], "the floater's host fills the safe zone");
    for (const pane of [49, 50, 111]) {
        assert.ok(open.layout(pane)[0]! >= 1012, `pane ${pane} is off screen while the map is open`);
    }
    // A chatbox dialogue (162:568) must be seen: the map gives the screen back while it is up.
    const talking = gameframe(1012, { 29: 595, 568: 231 });
    assert.deepEqual(talking.layout(26), [58, 0, 896, 487]);
    assert.deepEqual(talking.layout(49), [0, 0, 519, 145], "the chatbox is on screen for the dialogue");
    const other = gameframe(1012, { 29: 100 });
    assert.deepEqual(other.layout(26), [58, 0, 896, 487], "another interface on the floater changes nothing");
});

test("the main modal's host moves left when a phone is too narrow for it beside the side panel", () => {
    // iPhone SE: an 846 layout, 822 inside the safe zone. 58 + 512 runs 37 past the side panel.
    assert.deepEqual(gameframe(822, { 27: 12 }).layout(26), [21, 0, 743, 487]);
    assert.deepEqual(gameframe(822).layout(26), [58, 0, 706, 487], "nothing on the modal: the host stays");
    assert.deepEqual(gameframe(1012, { 27: 12 }).layout(26), [58, 0, 896, 487], "a wider phone already fits");
    assert.equal(gameframe(700, { 27: 12 }).layout(26)[0], 0, "never past the left edge");
    setMobilePortraitLayoutActive(true);
    try {
        const portrait = gameframe(822, { 27: 12 });
        const before = gameframe(822);
        assert.deepEqual(portrait.layout(26), before.layout(26), "Portrait Mode lays the host out itself");
    } finally {
        setMobilePortraitLayoutActive(false);
    }
});

test("a tap lets go of the hover it left behind, unless a menu is open", () => {
    const frames = (input: InputManager, count: number) => { for (let i = 0; i < count; i++) input.onFrameEnd(); };
    const input = new InputManager();
    (input as any).isTouch = true;
    input.applyTouchTap(300, 200);
    frames(input, TOUCH_HOVER_RELEASE_FRAMES - 1);
    assert.deepEqual([input.mouseX, input.mouseY], [300, 200], "the tap is handled where it landed");
    frames(input, 1);
    assert.deepEqual([input.mouseX, input.mouseY], [-1, -1], "then the pointer leaves, and so does the tooltip");

    const withMenu = new InputManager();
    (withMenu as any).isTouch = true;
    withMenu.keepsTouchHover = () => true;
    withMenu.applyTouchTap(300, 200);
    frames(withMenu, 8);
    assert.deepEqual([withMenu.mouseX, withMenu.mouseY], [300, 200], "an open menu keeps the pointer it follows");

    // A tap on a draggable item (the inventory) is a widget press and release, not a tap.
    const item = new InputManager();
    (item as any).isTouch = true;
    (item as any).touchAdapter.onFingerDown(300, 200, 0, false, true);
    (item as any).touchAdapter.onFingerUp(300, 200, 60);
    assert.deepEqual([item.mouseX, item.mouseY], [300, 200]);
    frames(item, 8);
    assert.deepEqual([item.mouseX, item.mouseY], [-1, -1], "an item tap lets go as well");

    const mouse = new InputManager();
    mouse.applyTouchTap(300, 200);
    (mouse as any).isTouch = false;
    frames(mouse, 8);
    assert.deepEqual([mouse.mouseX, mouse.mouseY], [300, 200], "a mouse keeps hovering");
});

test("a tap tolerates 12 interface pixels of movement on each axis, whatever the canvas density", () => {
    const types = (intents: { type: string }[]) => intents.map((intent) => intent.type);
    const at3x = new TouchGestureRecognizer({ ...DEFAULT_TOUCH_CONTROLS, pointerScale: 2.345 });
    at3x.fingerDown(500, 300, 0, false, false);
    assert.ok(!types(at3x.fingerMove(528, 328, 50)).includes("orbitStart"), "28 canvas px on both axes is still a tap");
    assert.ok(types(at3x.fingerUp(528, 328, 90)).includes("tap"));
    at3x.fingerDown(500, 300, 200, false, false);
    assert.ok(types(at3x.fingerMove(500, 329, 250)).includes("orbitStart"), "one axis past it starts the drag");

    const at1x = new TouchGestureRecognizer();
    at1x.fingerDown(500, 300, 0, false, false);
    assert.ok(!types(at1x.fingerMove(512, 312, 50)).includes("orbitStart"), "12 on both axes: inside (a 17 px diagonal)");
    assert.ok(types(at1x.fingerMove(513, 312, 60)).includes("orbitStart"), "13 on one axis: outside");
});

test("the mobile gameframe spaces Choose Option entries for a finger", () => {
    const client = (root: number, spacing: number) => ({ gameOptions: new Map([[14, spacing]]), widgetManager: { rootInterface: root } });
    assert.equal(readChooseOptionMenuLayout(client(601, 0)).spacing, MOBILE_MIN_MENU_SPACING_PX);
    assert.equal(readChooseOptionMenuLayout(client(601, 40)).spacing, 40, "a larger setting still applies");
    assert.equal(readChooseOptionMenuLayout(client(161, 0)).spacing, 0, "desktop keeps the 15px rows");
    // A finger cannot scroll the menu, so a long one gives the spacing back to stay on screen.
    assert.equal(readChooseOptionMenuLayout(client(601, 0), { entries: 17, height: 503 }).spacing, 13);
    assert.equal(readChooseOptionMenuLayout(client(601, 0), { entries: 20, height: 503 }).spacing, 9);
    assert.equal(readChooseOptionMenuLayout(client(601, 0), { entries: 40, height: 503 }).spacing, 0);
    assert.equal(readChooseOptionMenuLayout(client(601, 5), { entries: 40, height: 503 }).spacing, 5, "never under the setting");
});

test("a touch reaches the login fields beyond their two 15px lines", () => {
    const split = LOGIN_FORM_FIELD_Y + 3;
    assert.equal(loginFormFieldAt(split - 1, false), 0);
    assert.equal(loginFormFieldAt(split, false), 1);
    assert.equal(loginFormFieldAt(split - 16, false), undefined, "a mouse keeps the exact lines");
    assert.equal(loginFormFieldAt(split + 15, false), undefined);
    assert.equal(loginFormFieldAt(split - 40, true), 0, "Username takes the message lines above it");
    assert.equal(loginFormFieldAt(split - 48, true), undefined);
    assert.equal(loginFormFieldAt(split + 20, true), 1, "Password takes the gap under it");
    assert.equal(loginFormFieldAt(split + 21, true), undefined, "but not the Remember username row");
    assert.equal(loginFormFieldAt(split - 1, true), 0, "the line between the fields does not move");
    assert.equal(loginFormFieldAt(split, true), 1);
});

test("the server list fits a phone: taller rows, pages, buttons on screen", () => {
    const host = (count: number, height: number, isMobile: boolean, bottom = 0) => ({
        layoutConfig: { isMobile },
        probed: true,
        serverList: Array.from({ length: count }, (_, i) => ({ name: `World ${i}` })),
        canvasWidth: 844,
        canvasHeight: height,
        safeInsets: { top: 0, right: 0, bottom, left: 0 },
    }) as any;
    const state = (page: number) => ({ serverListPage: page }) as any;

    const desktop = getServerListLayout(host(5, 503, false), state(0));
    assert.deepEqual([desktop.rowH, desktop.paged, desktop.count, desktop.panelH], [24, false, 5, 150]);
    assert.equal(desktop.panelY, Math.floor((503 - 150) / 2), "a short list stays centred as before");

    const phone = getServerListLayout(host(14, 390, true), state(0));
    assert.equal(phone.rowH, 36);
    assert.equal(phone.paged, true);
    assert.deepEqual([phone.count, phone.pages], [6, 3]);
    assert.ok(phone.buttonY + 20 <= 390, "the Refresh and Close buttons are on screen");
    assert.ok(phone.panelY >= 22, "and so is the notice above the panel");
    assert.equal(serverListRowAt(phone, 422, phone.rowStartY + 36 * 2 + 5), 2);
    assert.equal(serverListRowAt(phone, 422, phone.pagerY + 5), -1, "the page bar is not a world");
    assert.equal(serverListPagerStep(phone, phone.panelX + 20, phone.pagerY + 5), -1);
    assert.equal(serverListPagerStep(phone, phone.panelX + phone.panelW - 20, phone.pagerY + 5), 1);
    assert.equal(serverListPagerStep(phone, phone.panelX + 20, phone.rowStartY + 5), 0);

    const last = getServerListLayout(host(14, 390, true), state(9));
    assert.deepEqual([last.page, last.first, last.count], [2, 12, 2], "a page past the end is the last one");
    assert.equal(serverListRowAt(last, 422, last.rowStartY + 5), 12);
    assert.equal(serverListRowAt(last, 422, last.rowStartY + 36 * 2 + 5), -1, "an empty row picks nothing");
    assert.equal(last.panelH, phone.panelH, "every page is the same height");

    const homeIndicator = getServerListLayout(host(14, 390, true, 21), state(0));
    assert.ok(homeIndicator.buttonY + 20 <= 390 - 21, "the buttons stay above the home indicator");
});

test("the login logo shrinks into the room above the box instead of losing its top", () => {
    const host = { contentOriginY: -60, contentScale: 1, TITLEBOX_Y: 171, renderOffsetY: 0, renderScale: 1, safeInsets: { top: 0, right: 0, bottom: 0, left: 0 } };
    assert.equal(fitLogoAboveTitlebox({ ...host, contentOriginY: 0 }, 18, 150, 0, 1), undefined, "a logo that fits is left alone");
    const fit = fitLogoAboveTitlebox(host, 18, 150, -60, 1)!;
    assert.equal(fit.y, 63, "its top is just inside the screen");
    assert.ok(fit.scale < 1 && fit.y + 150 * fit.scale <= 171, "and its foot stays above the box");
    const notch = fitLogoAboveTitlebox({ ...host, safeInsets: { top: 20, right: 0, bottom: 0, left: 0 } }, 18, 150, -60, 1)!;
    assert.equal(notch.y, 83, "a top inset pushes it further down");
    assert.equal(fitLogoAboveTitlebox({ ...host, contentOriginY: -160 }, 18, 150, -160, 1), undefined, "no room worth drawing in");
});

test("login controls keep inside the notch and home indicator", () => {
    const iphone = { top: 0, right: 47, bottom: 21, left: 47 };
    assert.deepEqual(loginSafeInsets(iphone, { width: 844, height: 390 }, 808, 390),
        { top: 0, right: 11, bottom: 21, left: 47 }, "the plugin strip beside the canvas covers 36 of the right inset");
    assert.deepEqual(loginSafeInsets(iphone, { width: 844, height: 390 }, 760, 360),
        { top: 0, right: 0, bottom: 0, left: 47 });
    assert.deepEqual(orientSafeAreaInsets({ top: 59, right: 0, bottom: 34, left: 0 }, true),
        { left: 59, top: 0, right: 34, bottom: 0 }, "turned a quarter, the notch is on the app's left");
    assert.deepEqual(orientSafeAreaInsets(iphone, false), iphone);
});

test("a long world name is cut to the server button", () => {
    const font = { measure: (text: string) => text.length * 6 } as any;
    const host = { fontPlain12: undefined } as any;
    assert.equal(ellipsis(host, "Short", 92, font), "Short");
    const cut = ellipsis(host, "Old School RuneScape", 92, font);
    assert.ok(cut.endsWith("...") && font.measure(cut) <= 92, cut);
});
