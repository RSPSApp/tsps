import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { JSDOM } from "jsdom";

import * as sidebarTooltip from "../game/sidebar/SidebarTooltip";
import { TOOLTIP_DELAY_MS, tooltipPosition } from "../game/sidebar/SidebarTooltip";

// The sidebar's own tooltips, in place of the browser's.
assert.equal(TOOLTIP_DELAY_MS, 750, "Swing's initial delay");

// Below and right of the pointer.
assert.deepEqual(tooltipPosition(100, 100, 120, 30, 1280, 800), { left: 104, top: 120 });
// The sidebar is at the window's right edge: the tooltip is pulled back inside.
assert.deepEqual(tooltipPosition(1200, 100, 320, 30, 1280, 800), { left: 958, top: 120 });
// No room below: above the pointer.
assert.deepEqual(tooltipPosition(100, 790, 120, 30, 1280, 800), { left: 104, top: 756 });
// Never off the top or left.
assert.deepEqual(tooltipPosition(0, 5, 2000, 30, 1280, 20), { left: 2, top: 2 });

{
    const css = readFileSync(new URL("../game/sidebar/Sidebar.css", import.meta.url), "utf8");
    assert.match(css, /\.rl-tooltip \{[^}]*white-space: pre-line;/, "Name: and its description on separate lines");
    assert.match(css, /\.rl-tooltip \{[^}]*pointer-events: none;/);
    // Panel text is kept off an opaque layer, so Windows does not tint its edges (ClearType).
    assert.match(css, /\.rl-sidebar-panel-body \{[^}]*will-change: opacity;[^}]*background: none;/);
    assert.doesNotMatch(css, /\.rl-sidebar-panel(-body)? \{[^}]*will-change: transform/, "a transform would move the panels' fixed menus");
    assert.match(css, /\.rl-tooltip \{[^}]*will-change: transform;/);
    const panels = readFileSync(new URL("../game/sidebar/SidebarPanels.css", import.meta.url), "utf8");
    assert.match(panels, /::-webkit-scrollbar \{\s*width: 7px;/, "RuneLite's 7 px scrollbar");
    assert.match(panels, /@supports not selector\(::-webkit-scrollbar\) \{\s*\.rl-sidebar-scrollable \{[^}]*scrollbar-width: thin;/);
}

// A titled control inside a titled settings row takes the tooltip over, and back on the row the
// row has it again. At every step no element under the pointer, nor any ancestor before a blank
// title, carries a title the browser could show as its own tooltip beside the sidebar's.
async function nestedTitles(): Promise<void> {
    const dom = new JSDOM(`<div id="root"><div id="row" title="Text colour:\nThe colour."><span id="name">Text colour</span>` +
        `<input id="alpha" type="range" title="Alpha 255"><button id="font" title="Edit font"><i id="icon">F</i></button></div></div>`,
        { pretendToBeVisual: true });
    const { document } = dom.window;
    const savedWindow = (globalThis as any).window;
    (globalThis as any).window = dom.window;
    try {
        const el = (id: string) => document.getElementById(id) as HTMLElement;
        let shown: { text: string } | null = null;
        const attach = (sidebarTooltip as any).attachSidebarTooltips as (element: HTMLElement, show: (s: any) => void) => () => void;
        assert.equal(typeof attach, "function");
        const detach = attach(el("root"), (next) => { shown = next; });
        let on: HTMLElement | null = null;
        const moveTo = async (id: string | null) => {
            const to = id ? el(id) : document.body;
            on?.dispatchEvent(new dom.window.MouseEvent("mouseout", { bubbles: true, relatedTarget: to }));
            to.dispatchEvent(new dom.window.MouseEvent("mouseover", { bubbles: true, relatedTarget: on }));
            on = to;
            await new Promise((resolve) => setTimeout(resolve, TOOLTIP_DELAY_MS + 60));
        };
        // The title the browser would show for the hovered element: its own or its nearest ancestor's.
        const nativeTitle = () => on?.closest("[title]")?.getAttribute("title") ?? "";
        const row = "Text colour:\nThe colour.";

        await moveTo("name");
        assert.equal(shown?.text, row, "the row's tooltip from its name");
        assert.equal(nativeTitle(), "");
        await moveTo("alpha");
        assert.equal(shown?.text, "Alpha 255", "the slider's own title takes over");
        assert.equal(nativeTitle(), "", "and the row's restored title does not show as the browser's");
        assert.equal(el("row").getAttribute("title"), row);
        await moveTo("icon");
        assert.equal(shown?.text, "Edit font", "an untitled child shows its button's");
        assert.equal(nativeTitle(), "");
        await moveTo("name");
        assert.equal(shown?.text, row, "back on the row");
        assert.equal(el("font").getAttribute("title"), "Edit font");
        assert.equal(nativeTitle(), "");
        await moveTo(null);
        assert.equal(shown, null);
        assert.equal(el("row").getAttribute("title"), row, "titles are put back on leaving");
        assert.equal(el("alpha").getAttribute("title"), "Alpha 255");

        // A redraw that gives the target a new title while it shows keeps the new one.
        await moveTo("alpha");
        el("alpha").setAttribute("title", "Alpha 128");
        await moveTo(null);
        assert.equal(el("alpha").getAttribute("title"), "Alpha 128");
        detach();
    } finally {
        (globalThis as any).window = savedWindow;
    }
}

nestedTitles().then(() => console.log("sidebar-tooltip: ok"), (error) => { console.error(error); process.exit(1); });
