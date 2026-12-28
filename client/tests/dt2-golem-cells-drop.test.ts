// Desert Treasure II's golem: its squares have no script or option of their own, so a cell can only be dropped on one the
// server has marked as a drop target (rsprox 226/01703 tick 1302). The interface and its scripts are the cache's.
import assert from "node:assert/strict";

import { ClientScriptLoader } from "../game/cs2/ClientScriptLoader";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { Dat2CacheLoaderFactory } from "../rs/cache/loader/Dat2CacheLoaderFactory";
import { VarManager } from "../rs/config/vartype/VarManager";
import { Cs2Vm } from "../rs/cs2/Cs2Vm";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";
import { WidgetLoader } from "../widgets/WidgetLoader";
import { WidgetManager } from "../widgets/WidgetManager";
import { layoutWidgets } from "../widgets/layout/WidgetLayout";
import { findDropTarget } from "../widgets/menu/utils";

const PUZZLE = 838, SQUARES = (PUZZLE << 16) | 32, CELLS = (PUZZLE << 16) | 35;
const CELL_VARBITS = [15165, 15166, 15167, 15168, 15169, 15170, 15171, 15172];

const cacheInfo = loadCacheList(loadCacheInfos()).latest;
const cache = CacheSystem.fromFiles(cacheInfo, loadCache(cacheInfo).files);
const loaders = new Dat2CacheLoaderFactory(cacheInfo, "dat2", cache);
const scripts = new ClientScriptLoader({ getCacheSystem: () => cache });
const vars = new VarManager(loaders.getVarBitTypeLoader());
const manager: any = new WidgetManager(cache, new WidgetLoader(cache));
manager.setRootInterface(161);
const group: any = manager.getGroup(PUZZLE);
const vm = new Cs2Vm({ loadScript: (id: number) => scripts.load(id), enumTypeLoader: loaders.getEnumTypeLoader(),
    varManager: vars, widgetManager: manager, windowMode: 2 } as any);
CELL_VARBITS.forEach((varbit, square) => vars.setVarbit(varbit, square));

const widgets: any[] = [];
for (let child = 0; child < 60; child++) {
    const widget = manager.getWidgetByUid((PUZZLE << 16) | child);
    if (widget) widgets.push(widget);
}
const childrenOf = (uid: number) => widgets.filter((widget) => widget.parentUid === uid && widget !== group.root);
for (const widget of widgets) if (widget.onLoad) vm.invokeEventHandler(widget, "onLoad", {});
layoutWidgets(group.root, 765, 503, childrenOf);

/** The middle of a widget, from the root down. */
function middle(widget: any): [number, number] {
    let x = widget.width / 2, y = widget.height / 2;
    for (let at = widget; at; at = at === group.root ? null : manager.getWidgetByUid(at.parentUid)) { x += at.x; y += at.y; }
    return [x, y];
}
const squares = manager.getWidgetByUid(SQUARES).children, cells = manager.getWidgetByUid(CELLS).children;
assert.equal(squares.length, 64);
assert.equal(cells.length, 8);
const dropOn = (square: number) => {
    const [x, y] = middle(squares[square]);
    return findDropTarget([group.root], x, y, new Map(), childrenOf, (widget) => manager.getWidgetFlags(widget), cells[0].uid);
};

assert.ok(dropOn(16) === null, "a square alone takes no drop");
for (let square = 0; square < 64; square++) manager.setWidgetFlagsByKey(SQUARES, square, 1 << 20);
for (let cell = 0; cell < 8; cell++) manager.setWidgetFlagsByKey(CELLS, cell, 2 << 17);
for (const square of [16, 10, 27, 33, 52, 62, 47]) {
    assert.ok(dropOn(square) === squares[square], `with the server's flags, square ${square} does`);
}

console.log("dt2 golem cells drop test passed");
