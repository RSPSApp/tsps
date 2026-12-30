import assert from "node:assert/strict";

import { PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import { PlayerModelLoader } from "../rs/config/player/PlayerModelLoader";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";
import { Model2DRenderer } from "../ui/model/Model2DRenderer";
import { WidgetManager } from "../widgets/WidgetManager";

// The Equipment Stats preview (84:4, content type 328) turns with the client clock and breathes with
// the player's idle animation, both worked out as it is drawn. Nothing asked for the redraw, so it
// jumped to a new angle whenever something else redrew the interface (#8248).

const noop = () => {};
const put: { data: Uint8ClampedArray }[] = [];
const canvas: any = { width: 800, height: 600, style: {}, addEventListener: noop,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: (img: any) => put.push(img) }),
    __textureCache: new Proxy({}, { get: () => noop }),
    __inputBridge: { getClicks: () => new Proxy({ getHoverTarget: () => null }, { get: (o, k) => (o as any)[k] ?? noop }), getPointerPos: () => ({ x: -1, y: -1 }) } };
(globalThis as any).window ??= { addEventListener: noop, devicePixelRatio: 1 };
(globalThis as any).document ??= { createElement: () => ({ ...canvas }), addEventListener: noop };
(globalThis as any).requestAnimationFrame = () => 1;

const cacheInfo = loadCacheList(loadCacheInfos()).latest;
const factory: any = getCacheLoaderFactory(cacheInfo, CacheSystem.fromFiles(cacheInfo, loadCache(cacheInfo).files));
const seqTypeLoader = factory.getSeqTypeLoader(), seqFrameLoader = factory.getSeqFrameLoader();
const IDLE = 808;

async function main() {
    const { renderWidgetTreeGL } = await import("../widgets/gl/widgetsGl/renderWidgetTree");

    const GROUP = 84;
    const manager: any = new WidgetManager({} as never, {
        loadWidgetGroup: () => undefined, getAvailableGroups: () => [], clearCache: () => undefined,
    } as never);
    const root: any = { uid: GROUP << 16, id: GROUP << 16, groupId: GROUP, parentUid: -1, type: 0, isIf3: true, isLayoutValid: true,
        x: 0, y: 0, width: 512, height: 334, rawX: 0, rawY: 0, rawWidth: 512, rawHeight: 334, scrollX: 0, scrollY: 0, children: null };
    const preview: any = { uid: root.uid | 4, id: root.uid | 4, groupId: GROUP, parentUid: root.uid, type: 6, contentType: 328, isIf3: true,
        isLayoutValid: true, x: 180, y: 200, width: 136, height: 168, rawX: 180, rawY: 200, rawWidth: 136, rawHeight: 168,
        modelId: -1, modelZoom: 550, sequenceId: -1, sequenceId2: -1, modelFrame: 0, modelFrameCycle: 0 };
    manager.registerWidget(root);
    manager.registerWidget(preview);
    manager.staticChildrenByParent.set(root.uid, [preview]);
    manager.registerRootWidget(root, 0, 0, 512, 334);
    manager.rootInterface = GROUP;

    const movement = { seqId: IDLE, frame: 3, frameCycle: 7, loopCounter: 0 };
    let smoothing = true;
    const osrsClient: any = {
        inputManager: {}, transmitCycles: { cycleCntr: 0 }, widgetInteraction: {}, varManager: { getVarp: () => 0 },
        controlledPlayerServerId: 1, playerAnimController: { getMovementSequenceState: () => movement },
        clientPlugins: { smoothsPlayer: () => smoothing }, seqTypeLoader, seqFrameLoader,
    };
    manager.osrsClient = osrsClient;
    const drawn: any[] = [];
    // As the real model: far taller than its box, with its feet near the box's middle.
    let size = { width: 144, height: 239 }, offset = { offsetX: 71, offsetY: 213 };
    const glr: any = new Proxy({ canvas, gl: new Proxy({}, { get: () => noop }), width: 512, height: 334,
        updateTextureFromCanvas: () => ({}), createTextureFromCanvas: () => ({}) }, { get: (o, k) => (o as any)[k] ?? noop });
    const draw = (rootClip?: object) => {
        drawn.length = 0;
        renderWidgetTreeGL(glr, root, { widgetManager: manager, spriteIndex: {} as any, game: { osrsClient }, fontLoader: () => undefined,
            visible: new Map(), debug: false, hostW: 512, hostH: 334, skipTooltip: true, rootClip,
            renderModelCanvas: (_id: number, params: any) => { drawn.push(params); return { canvas: size as any, ...offset }; } } as any);
    };
    const tick = () => { osrsClient.transmitCycles.cycleCntr++; manager.tickModelAnimations(1, seqTypeLoader); };
    const endFrame = () => { manager.consumePreciseDirty?.(); manager.beginFrame(); manager.consumeAllRootDirty(); };

    // Not drawn yet: whatever opens it draws it, and it must not redraw the interface on its own.
    endFrame();
    tick();
    assert.equal(manager.isAnyRootDirty(), false);
    assert.deepEqual(manager.getPreciseDirtyRects(), []);

    draw();
    assert.equal(drawn.length, 1, "the open interface draws the preview");
    endFrame();
    const angles = new Set<number>();
    for (let i = 0; i < 251; i++) {
        tick();
        assert.equal(manager.isAnyRootDirty(), false, "the interface under it is left alone");
        const rects = manager.getPreciseDirtyRects();
        assert.equal(rects.length, 1, "a client cycle asks for the preview to be redrawn");
        const r = rects[0];
        draw({ x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h });
        angles.add(drawn[0].yan2d);
        endFrame();
    }
    assert.ok(angles.size > 150, `the turn is drawn in small steps (${angles.size} angles)`);

    // The box is at 180,200 136x168; the figure is drawn from 177,71 to 321,310.
    tick();
    const [rect] = manager.getPreciseDirtyRects();
    assert.ok(rect.x <= 177 && rect.y <= 71 && rect.x + rect.w >= 321 && rect.y + rect.h >= 310, `the figure is covered: ${JSON.stringify(rect)}`);
    tick();
    assert.equal(manager.getPreciseDirtyRects().length, 1, "cycles between two draws ask once");
    endFrame();

    // A pose that reaches further is covered from then on; the area never shrinks under it.
    size = { width: 200, height: 239 }; offset = { offsetX: 100, offsetY: 213 };
    draw();
    size = { width: 144, height: 239 }; offset = { offsetX: 71, offsetY: 213 };
    draw();
    endFrame();
    tick();
    assert.ok(manager.getPreciseDirtyRects()[0].x <= 148);

    // A moved box (a resized window) starts again from where it is now.
    preview.x = preview.rawX = 300;
    draw();
    endFrame();
    tick();
    assert.ok(manager.getPreciseDirtyRects()[0].x > 280, "the old place is forgotten");
    preview.x = preview.rawX = 180;
    draw();
    endFrame();

    // A partial pass over the figure's head alone, outside the widget's box, cleared it there.
    draw({ x0: 200, y0: 80, x1: 240, y1: 100 });
    assert.equal(drawn.length, 1, "a rect over its head draws it again");
    draw({ x0: 0, y0: 0, x1: 40, y1: 40 });
    assert.equal(drawn.length, 0, "a rect away from it doesn't");

    // Hidden (the bank's worn-items view while the bank shows its items) or closed: no redraws.
    endFrame();
    root.hidden = true;
    tick();
    assert.deepEqual(manager.getPreciseDirtyRects(), [], "hidden");
    root.hidden = false;
    manager.rootInterface = 999;
    tick();
    assert.deepEqual(manager.getPreciseDirtyRects(), [], "closed");
    manager.rootInterface = GROUP;

    // A script that rebuilds the same preview doesn't redraw it, so the new widget keeps the area.
    let nextUid = root.uid | 0x8000;
    const layer: any = { ...root, uid: root.uid | 5, id: root.uid | 5, parentUid: root.uid, rootIndex: undefined, children: null };
    const build = () => {
        const child: any = { uid: nextUid++, id: layer.uid, parentUid: layer.uid, groupId: GROUP, type: 6, childIndex: 0, modelType: 7,
            rawX: 0, rawY: 0, rawWidth: 136, rawHeight: 168, sequenceId: -1, sequenceId2: -1 };
        layer.children = [child];
        manager.registerWidget(child);
        return child;
    };
    manager.registerWidget(layer);
    const area = { x: 10, y: 10, width: 50, height: 90, boxX: 0, boxY: 60, boxWidth: 136, boxHeight: 168 };
    build()._liveModelBounds = area;
    endFrame();
    manager.beginChildRebuild(layer);
    manager.unregisterWidgetTree(layer.children[0]);
    const rebuilt = build();
    manager.flushChildRebuilds();
    assert.deepEqual(rebuilt._liveModelBounds, area);
    tick();
    assert.ok(manager.getPreciseDirtyRects().some((r: any) => r.x === 4 && r.w === 62), "and goes on moving");
    manager.unregisterWidgetTree(layer);
    endFrame();

    // Animation Smoothing blends the pose from the same state as the player in the world.
    draw();
    const length = seqTypeLoader.load(IDLE).getFrameLength(seqFrameLoader, 3);
    assert.deepEqual(drawn[0].interpolation, { next: 4, alpha: 7 / length });
    smoothing = false;
    draw();
    assert.equal(drawn[0].interpolation, undefined, "off: whole frames");
    assert.equal(drawn[0].sequenceFrame, 3);

    // The blend reaches the pixels.
    const equip = new Array(14).fill(-1);
    const models = new PlayerModelLoader(factory.getIdkTypeLoader(), factory.getObjTypeLoader(), factory.getModelLoader(), factory.getTextureLoader());
    const model = models.buildStaticModelFromEquipment(new PlayerAppearance(0, [0, 0, 0, 0, 0], [0, 10, 18, 26, 33, 36, 42], equip as any), equip)!;
    const renderer = new Model2DRenderer(factory.getObjTypeLoader(), factory.getModelLoader(), factory.getTextureLoader(), seqTypeLoader, seqFrameLoader);
    const pixels = (frame: number, alpha?: number) => {
        put.length = 0;
        renderer.renderModelInstanceToCanvasExtents(model, { xan2d: 150, zoom2d: 550, sequenceId: IDLE, sequenceFrame: frame,
            interpolation: alpha === undefined ? undefined : { next: frame + 1, alpha } });
        return Buffer.from(put[0].data).toString("base64");
    };
    assert.notEqual(pixels(3, 0.5), pixels(3), "between two frames it is neither the first");
    assert.notEqual(pixels(3, 0.5), pixels(4), "nor the second");

    console.log("The player preview redraws itself as it moves: ok");
}

void main().catch((error) => { console.error(error); process.exit(1); });
