import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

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

console.log("sidebar-tooltip: ok");
