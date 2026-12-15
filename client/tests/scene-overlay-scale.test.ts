import { strict as assert } from "node:assert";
import { LineComponent } from "@runelite/client/ui/overlay/components/LineComponent";
import { OverlayPanel } from "@runelite/client/ui/overlay/OverlayPanel";
import { GroundMarkerOverlay } from "../game/plugins/groundmarkers/GroundMarkerOverlay";
import { ImplingsOverlay } from "../game/plugins/implings/ImplingsOverlay";
import { NpcOverlay } from "../game/plugins/npcindicators/NpcOverlay";
import { PlayerIndicatorsOverlay } from "../game/plugins/playerindicators/PlayerIndicatorsOverlay";
import { PathTileOverlay } from "../game/plugins/shortestpath/ShortestPathOverlays";
import { TilePacksOverlay } from "../game/plugins/tilepacks/TilePacksOverlay";
import { BitmapFont } from "../rs/font/BitmapFont";
import { FONT_PLAIN_11 } from "../ui/fonts";
import { WidgetsOverlay } from "../ui/devoverlay/WidgetsOverlay";

// Text anchored to the scene grows with the interface (Stretched Mode, Interface scaling, a
// high-DPI screen), as RuneLite's does on its stretched game canvas: the glyphs and the pixel
// distances around them double at scale 2, about the same anchor. Panels placed by
// context.place() already draw at the interface scale and must not take it twice.

(globalThis as any).document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => ({
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
    }) }),
};
// A font shaped like the cache fonts: 7 px advances, glyphs 6 x 13 from 2 px below the line top.
const font = new BitmapFont();
font.ascent = font.maxAscent = 12;
font.maxDescent = 3;
for (let ch = 32; ch < 127; ch++) {
    font.advances[ch] = 7;
    font.widths[ch] = 6;
    font.heights[ch] = 13;
    font.topBearings[ch] = 2;
    font.glyphPixels[ch] = new Uint8Array(6 * 13).fill(1);
}
let quads: number[][] = [];
const renderer: any = {
    width: 4000,
    height: 4000,
    createTextureFromCanvas: (_key: string, canvas: any) => ({ tex: {}, w: canvas.width, h: canvas.height }),
    deleteTexture() {},
    drawTextureQuads(_texture: unknown, data: Float32Array, count: number) {
        for (let q = 0; q < count; q++) quads.push([...data.subarray(q * 16, q * 16 + 16)].filter((_, i) => i % 4 < 2));
    },
    drawRect() {},
    drawPolygon() {},
    drawPolyline() {},
};
type Box = { left: number; top: number; right: number; bottom: number; w: number; h: number };
/** The device box of every glyph quad `draw` produced (the text and its shadow). */
function glyphs(draw: () => void): Box {
    quads = [];
    draw();
    assert.ok(quads.length > 0, "the text was drawn");
    const xs = quads.flatMap((q) => q.filter((_, i) => i % 2 === 0));
    const ys = quads.flatMap((q) => q.filter((_, i) => i % 2 === 1));
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
    return { left, top, right, bottom, w: right - left, h: bottom - top };
}
const context = (scale?: { x: number; y: number }, place?: any): any => ({
    renderer,
    fontLoader: () => font,
    sprite: () => undefined,
    place: () => place,
    ...(scale ? { overlayTextScale: () => scale } : {}),
});

// A retina desktop through the real scale source: the renderer publishes __uiRenderScale = 2.
const widgets: any = Object.create(WidgetsOverlay.prototype);
widgets.overlayScaleX = widgets.overlayScaleY = 1;
widgets.overlayCanvas = { __uiRenderScale: 2 };
const hiDpi = widgets.getOverlayTextScale();
assert.deepEqual(hiDpi, { x: 2, y: 2 });

const DYNAMIC = { id: FONT_PLAIN_11, scale: 1 };
const TEXT = "Goblin";
const X = 400, Y = 300;

/** Each overlay with one label at (X, Y) injected as the frame its draw() takes. */
const overlays: Record<string, () => { draw(c: any): unknown }> = {
    "NPC Indicators": () => Object.assign(new NpcOverlay({} as any, false) as any, {
        frame: { shapes: [], dots: [], font: DYNAMIC, signature: "s", texts: [{ text: TEXT, x: X, y: Y, color: 0xffffff, center: true }] },
    }),
    "Player Indicators": () => Object.assign(new PlayerIndicatorsOverlay({} as any, false) as any, {
        frame: { shapes: [], font: DYNAMIC, signature: "s", texts: [{ text: TEXT, x: X, y: Y, color: 0xffffff, center: true }] },
    }),
    "Implings": () => Object.assign(new ImplingsOverlay({} as any, false) as any, {
        frame: { shapes: [], dots: [], font: DYNAMIC, signature: "s", texts: [{ text: TEXT, x: X, y: Y, color: 0xffffff, center: true }] },
    }),
    "Ground Markers": () => Object.assign(new GroundMarkerOverlay({} as any) as any, {
        frame: { shapes: [], signature: "s", texts: [{ text: TEXT, x: X, y: Y, color: 0xffffffff }] },
    }),
    "Tile Packs": () => Object.assign(new TilePacksOverlay({} as any) as any, {
        frame: { shapes: [], signature: "s", texts: [{ text: TEXT, x: X, y: Y, color: 0xffffffff }] },
    }),
    "Shortest Path": () => Object.assign(new PathTileOverlay({} as any) as any, {
        frame: { shapes: [], signature: "s", texts: [{ text: TEXT, x: X, y: Y, color: 0xffffffff }] },
    }),
};

for (const [name, make] of Object.entries(overlays)) {
    const none = glyphs(() => make().draw(context()));
    const one = glyphs(() => make().draw(context({ x: 1, y: 1 })));
    assert.deepEqual(one, none, `${name}: scale 1 draws as it did without a scale`);
    assert.equal((one.left + one.right) / 2, X, `${name}: centred on its point, the shadow included`);
    assert.ok(one.top < Y && one.bottom > Y, `${name}: the point is the baseline`);

    for (const [label, scale] of [["interface scale 2", { x: 2, y: 2 }], ["a 2x screen", hiDpi]] as const) {
        const two = glyphs(() => make().draw(context(scale)));
        assert.equal(two.w, 2 * one.w, `${name}, ${label}: the label is twice as wide`);
        assert.equal(two.h, 2 * one.h, `${name}, ${label}: and twice as tall`);
        assert.equal((two.left + two.right) / 2, X, `${name}, ${label}: still centred on its point`);
        assert.equal(Y - two.top, 2 * (Y - one.top), `${name}, ${label}: twice as far above the baseline`);
        assert.equal(two.bottom - Y, 2 * (one.bottom - Y), `${name}, ${label}: and below it`);
    }

    // Stretched Mode without Keep aspect ratio: each axis by its own factor.
    const wide = glyphs(() => make().draw(context({ x: 3, y: 2 })));
    assert.deepEqual([wide.w, wide.h], [3 * one.w, 2 * one.h], `${name}: an uneven stretch scales each axis`);
}

// Pixel offsets from the anchor are interface pixels too: the respawn timer's 6 px below its
// tile's centre, a name's 10 px right of the model, a path label's 14 px above its tile.
const offsets: [string, (c: any) => unknown, (one: Box, two: Box) => [number, number]][] = [
    ["NPC respawn timer",
        (c) => Object.assign(new NpcOverlay({} as any, false) as any, {
            frame: { shapes: [], dots: [], font: DYNAMIC, signature: "s", texts: [{ text: "12.0", x: X, y: Y, dy: 6, color: 0xffffff, center: true }] },
        }).draw(c),
        (one, two) => [one.bottom - Y, two.bottom - Y]],
    ["Player name right of the model",
        (c) => Object.assign(new PlayerIndicatorsOverlay({} as any, false) as any, {
            frame: { shapes: [], font: DYNAMIC, signature: "s", texts: [{ text: "Pal", x: X, y: Y, dx: 10, color: 0xffffff, center: false }] },
        }).draw(c),
        (one, two) => [one.left - X, two.left - X]],
    ["Shortest Path label",
        (c) => Object.assign(new PathTileOverlay({} as any) as any, {
            frame: { shapes: [], signature: "s", texts: [{ text: "Fairy ring", x: X, y: Y, lift: 14, color: 0xffffffff }] },
        }).draw(c),
        (one, two) => [Y - one.top, Y - two.top]],
];
for (const [name, draw, distance] of offsets) {
    const [at1, at2] = distance(glyphs(() => draw(context({ x: 1, y: 1 }))), glyphs(() => draw(context({ x: 2, y: 2 }))));
    assert.ok(at1 > 0, `${name}: offset from its point`);
    assert.equal(at2, 2 * at1, `${name}: the offset doubles at scale 2`);
}

// A panel is placed by context.place(), which already carries the interface scale: with that
// at 2 and the text scale at 2 its text is drawn twice as large, not four times.
class Panel extends OverlayPanel {
    constructor() {
        super("Panel");
    }
    override render(graphics: any) {
        this.panelComponent.getChildren().push(LineComponent.builder().left(TEXT).build());
        return super.render(graphics);
    }
}
const panelAt = (placeScale: number, textScale: number) => glyphs(() =>
    new Panel().draw(context({ x: textScale, y: textScale }, { x: 100, y: 100, scaleX: placeScale, scaleY: placeScale })));
const panelOne = panelAt(1, 1);
const panelTwo = panelAt(2, 2);
assert.deepEqual([panelTwo.w, panelTwo.h], [2 * panelOne.w, 2 * panelOne.h], "a placed panel takes the interface scale once");

console.log("scene-overlay-scale: ok");
