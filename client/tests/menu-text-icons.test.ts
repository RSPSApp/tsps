import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as chooseOption from "../widgets/gl/choose-option";

/**
 * `<img=N>` icons in menu text (a rank or game mode icon before a player's name) are part of the
 * text, as in the native font: they are measured into the menu's width and drawn. Here the tag
 * was stripped for measuring and the menu passed no icon source to the text renderer, so the
 * icon was missing and the name sat where the icon belongs.
 */
(globalThis as any).document ??= {
    createElement: () => ({ getContext: () => ({ measureText: (text: string) => ({ width: text.length * 6 }) }) }),
};
const co = chooseOption as any;
const fontLoader: any = () => ({ measure: (text: string) => text.length * 6, maxAscent: 12, maxDescent: 3, ascent: 12 });
const width = (target: string) =>
    co.getChooseOptionMenuRect(fontLoader, { open: true, x: 100, y: 100, source: "widgets", entries: [{ option: "Trade with", target }] }, 765, 503, 1).w;

const plain = width("Zezima");
const icons: number[] = [];
co.setMenuIconSource?.((id: number) => (icons.push(id), id === 2 ? { canvas: {}, width: 13, height: 13 } : undefined));

assert.equal(width("<img=2>Zezima"), plain + 13, "the menu is as much wider as the icon");
assert.equal(co.menuIconsWidth?.("Trade with <img=2>Zezima"), 13);
assert.equal(co.menuIconsWidth?.("<img=2><img=2>x"), 26);
assert.equal(co.menuIconsWidth?.("<img=99>x"), 0, "an icon that does not exist adds nothing");
assert.equal(co.menuIconsWidth?.("<col=ff0000>x</col>"), 0);

assert.equal(width("<img=99>Zezima"), plain);
assert.ok(icons.includes(2));

// Icons that load later still count: their width is not part of the cached text width.
co.setMenuIconSource?.(undefined);
assert.equal(width("<img=2>Zezima"), plain);
co.setMenuIconSource?.(() => ({ canvas: {}, width: 13, height: 13 }));
assert.equal(width("<img=2>Zezima"), plain + 13);
co.setMenuIconSource?.(undefined);

// Both the title and the rows are drawn with the icon source.
const source = readFileSync(new URL("../widgets/gl/choose-option.ts", import.meta.url), "utf8");
assert.equal(source.split("            resolveMenuIcon,\n            s,\n            s,").length - 1, 2);

console.log("menu-text-icons: ok");
