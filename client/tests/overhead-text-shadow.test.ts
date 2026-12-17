import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { BitmapFont } from "../rs/font/BitmapFont";

// The native client draws overhead text (plain, coloured, wave, shake, scroll, slide) with a
// black shadow one pixel down and to the right. It was drawn here without one.
{
    const calls: unknown[][] = [];
    const font = Object.create(BitmapFont.prototype) as BitmapFont;
    font.draw = ((_ctx: unknown, text: string, x: number, y: number, color: string) => {
        calls.push([text, x, y, color]);
    }) as BitmapFont["draw"];
    font.drawWithShadow({} as CanvasRenderingContext2D, "Hello", 10, 20, "#ffff00");
    assert.deepEqual(calls, [["Hello", 11, 21, "#000"], ["Hello", 10, 20, "#ffff00"]], "the shadow first, the text over it");
}

// Both renderers build the text the same way: whole runs and single characters (the per-letter
// effects) all go through the shadowed draw, inside the two pixels of padding the texture has.
for (const file of ["../ui/devoverlay/OverheadTextOverlay.ts", "../render/webgpu/overlays/OverheadTextLayer.ts"]) {
    const source = fs.readFileSync(path.join(__dirname, file), "utf8");
    assert.ok(source.includes("font.drawWithShadow(ctx, text, penX, baseline, baseColorHex);"), file);
    assert.ok(source.includes("font.drawWithShadow(ctx, ch, penX + xOff, baseline + yOff, hex);"), file);
    assert.ok(!/font\.draw\(/.test(source), `${file}: no unshadowed text`);
    assert.ok(/const H_PADDING = 2;/.test(source) && /const V_PADDING = 2;/.test(source), `${file}: room for the shadow`);
}

console.log("overhead-text-shadow: ok");
