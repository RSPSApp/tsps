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

// A titled control inside a titled settings row takes the tooltip over, so the browser's own
// tooltip for it never shows beside the sidebar's; back on the row, the row has it again.
{
    const { document } = new JSDOM(`<div id="root" title="Sidebar"><div id="row" title="Text colour:\nThe colour.">
        <span id="name">Text colour</span><input id="alpha" type="range" title="Alpha 255"><b id="plain">x</b></div></div>`).window;
    const el = (id: string) => document.getElementById(id) as HTMLElement;
    const next = (sidebarTooltip as any).nextTooltipTarget as (target: Element | null, current: HTMLElement | null) => unknown;
    assert.equal(next?.(el("name"), null), el("row"), "the row's tooltip from its name");
    el("row").removeAttribute("title"); // as the component does while the row is the target
    assert.equal(next(el("plain"), el("row")), "keep", "still on the row");
    assert.equal(next(el("row"), el("row")), "keep");
    assert.equal(next(el("alpha"), el("row")), el("alpha"), "the slider's own title takes over");
    el("row").setAttribute("title", "Text colour:\nThe colour."); // put back on leave
    el("alpha").removeAttribute("title");
    assert.equal(next(el("alpha"), el("alpha")), "keep");
    assert.equal(next(el("name"), el("alpha")), el("row"), "back on the row");
    assert.equal(next(document.body, el("row")), null, "off every titled element");
}

console.log("sidebar-tooltip: ok");
