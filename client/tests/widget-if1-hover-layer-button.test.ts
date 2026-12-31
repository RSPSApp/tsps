import assert from "node:assert/strict";

import { CacheSystem } from "../rs/cache/CacheSystem";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";
import { WidgetLoader } from "../widgets/WidgetLoader";
import { collectWidgetsAtPointAcrossRoots } from "../widgets/menu/utils";
import { WidgetManager } from "../widgets/WidgetManager";
import type { WidgetNode } from "../widgets/WidgetNode";

// Many legacy interfaces keep their X in a hidden layer: the X sprite has no options, only a
// mouse-over redirect to that layer, and the Close button lies on the layer. The pointer on the
// sprite has to show the layer, and keep it shown with the button on top of the sprite.
const cacheInfo = loadCacheList(loadCacheInfos()).latest;
const cache = CacheSystem.fromFiles(cacheInfo, loadCache(cacheInfo).files);

for (const [group, sprite, button, layer] of [
    [324, 89, 90, 91],
    [325, 88, 89, 90],
]) {
    const manager = new WidgetManager(cache, new WidgetLoader(cache));
    const widgets = [...manager.loadGroup(group)!.widgetsByUid.values()] as WidgetNode[];
    const get = (child: number) => manager.getWidgetByUid((group << 16) | child)!;

    // Place every component as a draw pass would.
    const place = (w: WidgetNode): { x: number; y: number } => {
        const parent = w.parentUid === -1 ? undefined : manager.getWidgetByUid(w.parentUid!);
        const origin = parent ? place(parent) : { x: 0, y: 0 };
        return { x: origin.x + w.x, y: origin.y + w.y };
    };
    for (const w of widgets) {
        const at = place(w);
        Object.assign(w, { _absX: at.x, _absY: at.y, _absWidth: w.width, _absHeight: w.height });
        if (w.isIf3 === false && ((w.mouseOverRedirect ?? -1) >= 0 || w.mouseOverColor)) {
            manager.if1MouseOver.add(w);
        }
    }

    const close = get(button);
    assert.equal(close.buttonType, 3);
    assert.equal(get(sprite).mouseOverRedirect, layer);
    assert.equal(manager.isEffectivelyHidden(close.uid), true, `${group}: hidden until hovered`);

    // A point on both the sprite and the button on top of it.
    const point = { x: close._absX! + 2, y: close._absY! + 2 };
    // The layer has not been drawn, so only the sprite's redraw can bring it up.
    const redrawn: number[] = [];
    const invalidate = manager.invalidateWidgetRender.bind(manager);
    manager.invalidateWidgetRender = (w, source) => { if (w) redrawn.push(w.uid & 0xffff); invalidate(w, source); };
    manager.if1MouseOver.update(point, manager);
    assert.deepEqual(redrawn, [sprite], `${group}: the sprite is redrawn`);
    assert.equal(manager.if1MouseOver.uid, get(layer).uid, `${group}: the sprite names the layer`);
    assert.equal(manager.isEffectivelyHidden(close.uid), false, `${group}: Close can be clicked`);
    manager.if1MouseOver.update(point, manager);
    assert.equal(manager.isEffectivelyHidden(close.uid), false, `${group}: and stays`);

    // A left click takes what the widget hit test returns, the menu's source too.
    const roots = widgets.filter((w) => w.parentUid === -1);
    const hits = () => collectWidgetsAtPointAcrossRoots(roots, point.x, point.y, new Map(),
        (uid) => manager.getStaticChildrenByParentUid(uid)).map((w) => w.uid);
    assert.ok(hits().includes(close.uid), `${group}: the pointer hits Close`);

    manager.if1MouseOver.update({ x: 0, y: 0 }, manager);
    assert.equal(manager.isEffectivelyHidden(close.uid), true, `${group}: hidden again`);
    assert.ok(!hits().includes(close.uid), `${group}: and not hit`);

    // Mounted in a container that cuts the sprite off: only the part inside it can be pointed at.
    const container = { uid: (548 << 16) | 1, parentUid: -1, _absX: 0, _absY: 0, _absWidth: close._absX! + 4, _absHeight: 1000 };
    (manager as any).widgetByUid.set(container.uid, container);
    (manager as any).groupToContainerUid.set(group, container.uid);
    manager.if1MouseOver.update({ x: close._absX! + 5, y: point.y }, manager);
    assert.equal(manager.if1MouseOver.uid, null, `${group}: past the clip nothing is named`);
    manager.if1MouseOver.update(point, manager);
    assert.equal(manager.if1MouseOver.uid, get(layer).uid, `${group}: inside the clip the layer is named`);
}

console.log("widget-if1-hover-layer-button: ok");
