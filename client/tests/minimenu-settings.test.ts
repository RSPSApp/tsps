import assert from "node:assert/strict";
import type { ContextMenuPaint } from "../widgets/WidgetAppearance";
import { MenuTargetType, type OsrsMenuEntry } from "../rs/MenuEntry";
import { worldEntriesToSimple } from "../ui/menu/MenuBridge";
import {
    MINIMENU_BLOCK_ENTITY,
    MINIMENU_BLOCK_EXAMINE,
    MINIMENU_BLOCK_PLAYER,
} from "../ui/menu/minimenuFilters";
import {
    drawChooseOptionMenu,
    getChooseOptionMenuRect,
    readChooseOptionMenuLayout,
    setChooseOptionMenuLayout,
} from "../widgets/gl/choose-option";

// All Settings > Interfaces > Minimenu filters: the cache's scripts set block modes in the client
// (minimenu_setblockmode, mode 0 = left out), and the world menu leaves those entries out.
const entry = (option: string, targetType: MenuTargetType, extra: Partial<OsrsMenuEntry> = {}): OsrsMenuEntry =>
    ({ option, targetType, targetId: 1, targetName: "Thing", targetLevel: 0, ...extra }) as OsrsMenuEntry;
const world = [
    entry("Walk here", MenuTargetType.NONE),
    entry("Talk-to", MenuTargetType.NPC),
    entry("Examine", MenuTargetType.NPC),
    entry("Chop down", MenuTargetType.LOC),
    entry("Take", MenuTargetType.OBJ),
    entry("Examine", MenuTargetType.OBJ),
    entry("Use", MenuTargetType.NPC, { targetName: "Bones -> Thing" }),
    entry("Use", MenuTargetType.LOC, { targetName: "Crevice" }),
    entry("Follow", MenuTargetType.PLAYER),
    entry("Trade with", MenuTargetType.PLAYER),
];
const options = (blockModes?: number[]) =>
    worldEntriesToSimple(world, { blockModes }).map((e) => `${e.option}${e.targetType === MenuTargetType.PLAYER ? " (player)" : ""}`);
const modes = (...blocked: number[]) => {
    const all = Array.from({ length: 10 }, () => 1);
    for (const slot of blocked) all[slot] = 0;
    return all;
};

assert.deepEqual(options(), options(modes()), "no block modes set keeps everything, as every mode at 1 does");
const all = options(modes());
assert.ok(all.includes("Talk-to") && all.includes("Follow (player)"));

const noEntity = options(modes(MINIMENU_BLOCK_ENTITY));
for (const gone of ["Talk-to", "Chop down", "Take"]) assert.ok(!noEntity.includes(gone), `${gone} is an entity option`);
assert.equal(noEntity.filter((o) => o === "Examine").length, 2, "examine has a filter of its own");
assert.equal(noEntity.filter((o) => o === "Use").length, 1, "item use has a filter of its own, a loc's own Use op does not");
assert.ok(noEntity.includes("Walk here") && noEntity.includes("Follow (player)"));

const noPlayer = options(modes(MINIMENU_BLOCK_PLAYER));
assert.ok(!noPlayer.includes("Follow (player)") && !noPlayer.includes("Trade with (player)"));
assert.ok(noPlayer.includes("Talk-to"));

const noExamine = options(modes(MINIMENU_BLOCK_EXAMINE));
assert.ok(!noExamine.includes("Examine"));
assert.ok(noExamine.includes("Talk-to") && noExamine.includes("Take"));

// Minimenu options: the start entry and spacing are game options 13 and 14 (scripts 7458-7460),
// the scrollbar the client's scroll flag (script 728).
const layout = readChooseOptionMenuLayout({ gameOptions: new Map([[13, 3], [14, 250]]), minimenuScrollEnabled: true });
assert.deepEqual(layout, { startEntry: 3, spacing: 100, scrollbar: true }, "spacing is capped as script 7460 caps it");
assert.deepEqual(readChooseOptionMenuLayout(undefined), { startEntry: 0, spacing: 0, scrollbar: false });

// Menu text is measured on a canvas.
(globalThis as any).document = {
    createElement: () => ({ getContext: () => ({ font: "", measureText: () => ({ width: 40 }) }) }),
};
const fontLoader = () => ({ measure: () => 40 }) as any;
const menu = { open: true, x: 200, y: 200, entries: Array.from({ length: 5 }, (_, i) => ({ option: `Option ${i}` })) };
setChooseOptionMenuLayout(undefined);
const plain = getChooseOptionMenuRect(fontLoader, menu, 800, 600)!;
assert.deepEqual([plain.y, plain.h], [200, 5 * 15 + 22], "by default the menu opens with its title at the mouse");

setChooseOptionMenuLayout({ startEntry: 0, spacing: 10, scrollbar: false });
assert.equal(getChooseOptionMenuRect(fontLoader, menu, 800, 600)!.h, 5 * 25 + 22, "spacing adds to every row");

setChooseOptionMenuLayout({ startEntry: 3, spacing: 0, scrollbar: false });
const third = getChooseOptionMenuRect(fontLoader, menu, 800, 600)!;
const thirdMiddle = third.y + 31 + 2 * 15 - 5;
assert.equal(thirdMiddle, 200, "the third entry opens under the mouse");
setChooseOptionMenuLayout({ startEntry: 8, spacing: 0, scrollbar: false });
assert.equal(getChooseOptionMenuRect(fontLoader, menu, 800, 600)!.y + 31 + 4 * 15 - 5, 200, "a shorter menu opens on its last entry");
setChooseOptionMenuLayout(undefined);

// The scrollbar shows only on a menu taller than the screen, and only with the setting on.
const thumbColour = (rgba: number[]) => Math.round(rgba[0] * 255) === 0x9e && Math.round(rgba[1] * 255) === 0x95;
const drawTall = (scrollEnabled: boolean): number => {
    let thumbs = 0;
    const ui: any = {
        menu: { open: true, follow: true, x: 100, y: 0, entries: Array.from({ length: 60 }, (_, i) => ({ option: `Option ${i}` })) },
    };
    const canvas: any = { __ui: ui, __osrsClient: { minimenuScrollEnabled: scrollEnabled, gameOptions: new Map() },
        clientWidth: 800, offsetWidth: 800, clientHeight: 600, offsetHeight: 600 };
    drawChooseOptionMenu(
        { canvas, width: 800, height: 600, drawRect: (_x: number, _y: number, _w: number, _h: number, c: number[]) => { if (thumbColour(c)) thumbs++; } } as any,
        { fontLoader: () => undefined, requestRender: () => undefined },
    );
    return thumbs;
};
assert.equal(drawTall(false), 0, "no scrollbar with the setting off");
assert.equal(drawTall(true), 1, "the scrollbar shows on an oversized menu");
const tall = { open: true, x: 100, y: 0, entries: Array.from({ length: 60 }, (_, i) => ({ option: `Option ${i}` })) };
setChooseOptionMenuLayout({ startEntry: 0, spacing: 0, scrollbar: false });
const narrow = getChooseOptionMenuRect(fontLoader, tall, 800, 600)!.w;
setChooseOptionMenuLayout({ startEntry: 0, spacing: 0, scrollbar: true });
assert.equal(getChooseOptionMenuRect(fontLoader, tall, 800, 600)!.w, narrow + 3, "the scrollbar gets its own column");
assert.equal(getChooseOptionMenuRect(fontLoader, menu, 800, 600)!.w, plain.w, "a menu that fits needs none");
setChooseOptionMenuLayout(undefined);

// Skinning a scrolling menu should preserve its row targets and submenu placement.
const paint: ContextMenuPaint = {
    border: 0x605c4f, insetBorder: 0x4a4437, padding: 0x292622, background: 0x2a261b,
    header: [0x302c20, 0x090a04], text: 0xc7ba96,
    hoverOverlay: { color: 0xffffff, opacity: 0.3125 }, scrollbar: 0x8b826d,
};
const drawSkinnedMenu = (menuPaint?: ContextMenuPaint) => {
    const entries = Array.from({ length: 60 }, (_, i) => ({ option: `Option ${i}`, target: "NPC",
        subEntries: i === 1 ? [{ option: "Examine" }] : undefined }));
    const ui: any = { menu: { open: true, x: 100, y: 0, entries }, mouseX: 100, mouseY: 26 };
    const rows = new Map<string, unknown>();
    const canvas = { __ui: ui, __osrsClient: { minimenuScrollEnabled: true },
        __clicks: { register: ({ id, rect }: { id: string; rect: unknown }) => rows.set(id, rect) },
        clientWidth: 800, clientHeight: 600 };
    const saw = { gradients: 0, highlights: 0, scrollbar: 0 };
    const glr = { canvas, width: 800, height: 600,
        drawRectGradientVertical() { saw.gradients++; },
        drawRect(_x: number, _y: number, _w: number, _h: number, c: number[]) {
            if (c[3] === paint.hoverOverlay!.opacity) saw.highlights++;
            if (Math.round(c[0] * 255) === 0x8b && Math.round(c[1] * 255) === 0x82) saw.scrollbar++;
        } };
    const draw = () => drawChooseOptionMenu(glr as any,
        { fontLoader: () => undefined, requestRender: () => undefined, paint: menuPaint });
    draw();
    ui.__menuRt.menuScroll = 1;
    ui.__menuRt.openSubMenuIndex = 1;
    rows.clear();
    saw.gradients = saw.highlights = saw.scrollbar = 0;
    draw();
    return { rows, saw, mainRect: ui.__menuRt.mainRect, subRect: ui.__menuRt.subRect };
};
const unpainted = drawSkinnedMenu();
const skinned = drawSkinnedMenu(paint);
assert.deepEqual(skinned.rows, unpainted.rows);
assert.deepEqual(skinned.mainRect, unpainted.mainRect);
assert.deepEqual(skinned.subRect, unpainted.subRect);
assert.ok(skinned.rows.has("__menu_sub_0"));
assert.ok(skinned.rows.has("__menu_opt_1"));
assert.ok(!skinned.rows.has("__menu_opt_0"), "the scrolled-out row is not drawn");
assert.deepEqual(unpainted.saw, { gradients: 0, highlights: 0, scrollbar: 0 });
assert.deepEqual(skinned.saw, { gradients: 2, highlights: 1, scrollbar: 1 });
setChooseOptionMenuLayout(undefined);

console.log("minimenu settings tests passed");
