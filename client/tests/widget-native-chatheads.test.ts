import assert from "node:assert/strict";
import { test } from "node:test";
import { invalidateVisualAssetRevision } from "../common/cache/VisualAssetRevision";
import { InputManager } from "../game/InputManager";
import { ChatheadFactory } from "../render/ChatheadFactory";
import { Model } from "../rs/model/Model";
import { ModelData } from "../rs/model/ModelData";
import { buildPalette } from "../rs/util/ColorUtil";
import { Model2DRenderer } from "../ui/model/Model2DRenderer";

function triangle(native = false): Model {
    return Object.assign(new Model(), {
        verticesCount: 3, usedVertexCount: 3, faceCount: 1,
        verticesX: Int32Array.of(-100, -100, 100), verticesY: Int32Array.of(-200, 200, -200), verticesZ: new Int32Array(3),
        indices1: Int32Array.of(0), indices2: Int32Array.of(1), indices3: Int32Array.of(2),
        faceColors1: Int32Array.of(126), faceColors2: Int32Array.of(126), faceColors3: Int32Array.of(126),
        faceColors: Uint16Array.of(0x3456),
        ...(native ? { faceDepthPriorities: Int8Array.of(0) } : {}),
    });
}
function canvas(): any {
    const c: any = { width: 0, height: 0, getContext: () => ({
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: (image: any) => { c.pixels = image.data.slice(); },
    }) };
    return c;
}
const params = { xan2d: 40, yan2d: 1882, zan2d: 0, zoom2d: 796, offsetX2d: 0, offsetY2d: 0 };

test("native dialogue heads fit their parent portrait viewport while vanilla widget framing stays unchanged", () => {
    const renderer = new Model2DRenderer({} as any, {} as any, {} as any);
    const native = renderer.renderModelInstanceToCanvasExtents(triangle(true),
        { ...params, chatheadViewport: { width: 112, height: 96 } }, canvas())!;
    assert.ok(native.canvas.width <= 112 && native.canvas.height <= 96,
        "native model coordinates must not overflow the authored portrait viewport");
    assert.equal(native.offsetX, native.canvas.width / 2);
    assert.equal(native.offsetY, native.canvas.height / 2);
    const ordinary = renderer.renderModelInstanceToCanvasExtents(triangle(), params, canvas())!;
    const unchanged = renderer.renderModelInstanceToCanvasExtents(triangle(),
        { ...params, chatheadViewport: { width: 112, height: 96 } }, canvas())!;
    assert.deepEqual([unchanged.canvas.width, unchanged.canvas.height, unchanged.offsetX, unchanged.offsetY],
        [ordinary.canvas.width, ordinary.canvas.height, ordinary.offsetX, ordinary.offsetY]);
});

test("software widget textures preserve full-HSL tint, source alpha semantics and same-ID asset changes", () => {
    let texel = 0x80ffffff;
    const material: any = { color: { grayBlend: 0, brightness: 1, paletteGamma: 0.7 }, alphaIsCoverage: true };
    const renderer: any = new Model2DRenderer({} as any, {} as any, {
        getPixelsArgb: () => new Int32Array(128 * 128).fill(texel), getMaterial: () => material,
    } as any);
    const model = triangle(true); model.faceTextures = Int16Array.of(1);
    model.uvs = [0, 0, 0, 1, 1, 0];
    const sample = () => {
        const rgba: Uint8ClampedArray = renderer.renderModelSoftwareToPixels(model,
            { id: 1, xan2d: 0, yan2d: 0, zan2d: 0, zoom2d: 1000, offsetX2d: 0, offsetY2d: 0 }, 128, 128);
        const at = rgba.findIndex((_v, i) => i % 4 === 3 && rgba[i] > 0) - 3;
        assert.ok(at >= 0); return Array.from(rgba.subarray(at, at + 4));
    };
    const tint = buildPalette(0.7, 0, 512)[0x3456];
    assert.deepEqual(sample(), [tint >>> 16 & 255, tint >>> 8 & 255, tint & 255, 128],
        "white native hair/eye texels must retain their model's colour instead of rendering white");
    material.alphaIsCoverage = false;
    assert.equal(sample()[3], 255, "a reflection mask is not translucent coverage");
    texel = 0xff0000ff;
    invalidateVisualAssetRevision();
    assert.deepEqual(sample(), [0, 0, tint & 255, 255], "hot asset replacement must discard same-ID pixel caches");
});

test("NPC portrait light and geometry do not inherit world-body scale or ambient settings", () => {
    const data = new ModelData();
    const source = triangle(true);
    Object.assign(data, source, { textureFaceCount: 0, faceColors: Uint16Array.of(0x3456) });
    const factory = new ChatheadFactory({ getModel: () => data } as any, {} as any);
    const head = factory.get({ id: 1, chatheadModelIds: [1], widthScale: 256, heightScale: 256,
        ambient: 80, contrast: 20 })!;
    assert.deepEqual(Array.from(head.verticesX.subarray(0, head.verticesCount)), [-100, -100, 100]);
    assert.equal(head.nativeLighting!.ambient[0], 64);
});

test("dialogue traversal passes the parent viewport rather than the small model widget or dirty clip", async () => {
    const noop = () => {};
    const surface: any = { width: 200, height: 160, style: {}, addEventListener: noop,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 160 }),
        __textureCache: { beginFrame: noop, endFrame: noop } };
    (globalThis as any).window ??= { addEventListener: noop, devicePixelRatio: 1 };
    (globalThis as any).document ??= { createElement: () => surface, addEventListener: noop };
    const { renderWidgetTreeGL } = await import("../widgets/gl/widgetsGl/renderWidgetTree");
    const root: any = { uid: 1, parentUid: -1, type: 0, isIf3: true, x: 0, y: 0, width: 112, height: 96 };
    const child: any = { uid: 2, parentUid: 1, type: 6, isIf3: true, x: 40, y: 32, width: 32, height: 32,
        isNpcChathead: true, modelType: 2, modelId: 1618, modelZoom: 796 };
    const wm: any = new Proxy({ getWidgetFlags: () => 0, getWidgetFlagsVersion: () => 0,
        getStaticChildrenByParentUid: (uid: number) => uid === 1 ? [child] : [],
        getDynamicChildrenByParent: () => [], interfaceParents: new Map(), groups: new Map(),
    }, { get: (obj, key) => (obj as any)[key] ?? noop });
    const glr: any = new Proxy({ canvas: surface, width: 200, height: 160,
        gl: new Proxy({}, { get: () => noop }) }, { get: (obj, key) => (obj as any)[key] ?? noop });
    let viewport: unknown;
    renderWidgetTreeGL(glr, root, { widgetManager: wm, spriteIndex: {} as any,
        fontLoader: () => undefined, hostW: 200, hostH: 160, skipTooltip: true, visible: new Map(),
        clip: { x0: 40, y0: 32, x1: 60, y1: 52 },
        game: { osrsClient: { inputManager: new InputManager() } } as any,
        renderModelCanvas: (_id, p) => { viewport = p.chatheadViewport; return undefined; },
    });
    assert.deepEqual(viewport, { width: 112, height: 96 });
});
