import assert from "node:assert/strict";

import { ChatTextMetrics } from "../game/chat/ChatTextMetrics";
import { decodeServerPacket } from "../network/packet/ServerBinaryDecoder";
import { BitmapFont } from "../rs/font/BitmapFont";
import { breakTextLines } from "../rs/font/breakTextLines";
import { encodeRunClientScript } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";

// The message over the items of the Items Kept on Death screen (deathkeep, 4), as clientscript 972 lays it out with the
// cache's own fonts: the panel under it shrinks by the message's height, and the last toggle, "Wilderness beyond level
// 20", must stay clear of the guide risk value at the panel's bottom.
const { SAFE_AREA, GRAVE_AND_SERVICE, TWO_SERVICES } = require("../../server/plugins/interface/ItemsKeptOnDeath.plugin").NOTICES;
const { createCacheVm } = require("../scripts/cache/cs2-sweep");
const { vm, cache } = createCacheVm(), wm = vm.context.widgetManager;

const metrics = new ChatTextMetrics({ getCacheSystem: () => cache });
const fonts = new Map<number, BitmapFont>();
const fontOf = (id: number): BitmapFont => {
    if (!fonts.has(id)) fonts.set(id, BitmapFont.tryLoad(cache, id)!);
    return fonts.get(id)!;
};
// As game/OsrsClient.ts measures.
Object.assign(vm.context, {
    getTextWidth: (text: string, id: number) => metrics.measureTextWidthOsrsMarkup(text, fontOf(id)),
    getTextHeight: (id: number) => fontOf(id).maxAscent + fontOf(id).maxDescent,
    splitTextLines: (text: string, id: number, maxWidth: number) => breakTextLines(text, maxWidth, {
        advance: (ch) => fontOf(id).advances[ch] || fontOf(id).widths[ch] || 0,
        kerning: (prev, ch) => fontOf(id).kerning?.[(prev << 8) + ch] || 0,
        iconWidth: () => undefined,
    }),
});

wm.onLoadListener = (_id: number, widget: any) => vm.runScriptEvent({ args: widget.onLoad, widget });
wm.resize(980, 640);
wm.setRootInterface(161);
wm.openSubInterface((161 << 16) | 16, 4, 0);
const widget = (child: number) => wm.getWidgetByUid((4 << 16) | child);

/** The pixels between the last toggle's bottom and the guide risk value under it; below 0 they overlap. */
function gapUnder(notice: string) {
    const message = decodeServerPacket(new Uint8Array(encodeRunClientScript(972, [0, 0, 0, 0, notice, 0, -1, -1, -1, -1]))) as any;
    const ints: number[] = [], objects: any[] = [];
    for (const arg of message.payload.args) (typeof arg === "number" ? ints : objects).push(arg);
    vm.run(vm.context.loadScript(972), ints, objects);
    assert.equal(vm.lastError, null);
    const panel = widget(12), toggle = widget(17), value = widget(18);
    assert.equal(panel.y + panel.height, 272, "the panel gives way to the message");
    assert.equal(value.yPositionMode, 2, "the value sits at the panel's bottom");
    return panel.height - value.rawY - value.height - (toggle.y + toggle.height);
}

// The gravestone's (rsprox 2508, 2510), and a retrieval service's (2222) with the longest line of a keeper.
const GRAVE = "Some of your items are being held in a gravestone. If you die again before collecting them, in a place where gravestones are used, your items will usually be added to <col=ffffff>the same gravestone</col>, with any overflow <col=ff0000>permanently lost</col>.";
const SERVICE = "Orrvor quo Maten has retrieved some of your items. You can collect them from him in the Karuulm Slayer Dungeon.<br>If you <col=ffffff>die again</col> before collecting those items, they will be <col=ff0000>deleted</col>, and cannot be retrieved.";
for (const [name, notice] of Object.entries({ none: "", GRAVE, SERVICE, SAFE_AREA, GRAVE_AND_SERVICE, TWO_SERVICES })) {
    assert.equal(typeof notice, "string", name);
    const gap = gapUnder(notice);
    assert.ok(gap >= 8, `${name}: ${gap} px between the last toggle and the risk value`);
}
assert.ok(gapUnder(`${GRAVE}<br>${SERVICE}`) < 0, "the two whole warnings don't fit, so they share a short one");

console.log("items kept on death notice: ok");
