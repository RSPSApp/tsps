import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as chooseOption from "../widgets/gl/choose-option";

/**
 * An open submenu stays where it opened. Natively it is positioned when it opens (and when the
 * parent menu is placed again), not while drawing; here it was placed on every draw from the
 * parent's current scroll, so it slid along with its row as a long menu scrolled.
 */
const source = readFileSync(new URL("../widgets/gl/choose-option.ts", import.meta.url), "utf8");
const refresh = source.slice(source.indexOf("const refreshSubMenu ="), source.indexOf("let openSubEntry = refreshSubMenu();"));
assert.match(refresh, /keepSubMenuRect\(rt!, key,/, "the draw pass keeps the rect it placed");
assert.doesNotMatch(refresh.slice(refresh.indexOf("const key"), refresh.indexOf("].join(\":\")")), /menuScroll/, "the parent's scroll does not move it");

const keep = (chooseOption as any).keepSubMenuRect;
const rt: any = {};
let placed = 0;
const place = (y: number) => () => (placed++, { x: 100, y, w: 80, h: 49 });

assert.deepEqual(keep(rt, "row 3", place(60)), { x: 100, y: 60, w: 80, h: 49 });
// The parent scrolled two rows: same key, same place.
assert.deepEqual(keep(rt, "row 3", place(30)), { x: 100, y: 60, w: 80, h: 49 });
assert.equal(placed, 1);
// Another row's submenu, or the parent menu placed again: positioned anew.
assert.deepEqual(keep(rt, "row 5", place(90)), { x: 100, y: 90, w: 80, h: 49 });
assert.equal(placed, 2);
// Closed and opened again on the same row: positioned for the scroll of that moment.
rt.subRect = undefined;
assert.deepEqual(keep(rt, "row 5", place(45)), { x: 100, y: 45, w: 80, h: 49 });

console.log("submenu-fixed-position: ok");
