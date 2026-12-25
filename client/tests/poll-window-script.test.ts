import assert from "node:assert/strict";

import { decodeServerPacket } from "../network/packet/ServerBinaryDecoder";
import { encodeRunClientScript } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";

// The poll window (ballot, 928) as a poll booth opens it on a server without polls: script 8324
// (loading), then 8325 (ballot_list_build) with a year, no years to pick and four empty arrays.
// The cache's own script must draw the empty history: its title, the list page shown, and
// its own "No polls were found" line instead of rows.
const { createCacheVm } = require("../scripts/cache/cs2-sweep");
const { vm } = createCacheVm(), wm = vm.context.widgetManager;
wm.onLoadListener = (_id: number, widget: any) => vm.runScriptEvent({ args: widget.onLoad, widget });
wm.resize(765, 503);
wm.setRootInterface(161);
wm.openSubInterface((161 << 16) | 18, 928, 1);

function run(script: number, args: any[]) {
    const message = decodeServerPacket(new Uint8Array(encodeRunClientScript(script, args))) as any;
    const ints: number[] = [], objects: any[] = [];
    for (const arg of message.payload.args) (typeof arg === "number" ? ints : objects).push(arg);
    vm.run(vm.context.loadScript(script), ints, objects);
    assert.equal(vm.lastError, null, `script ${script}`);
}
const widget = (child: number) => wm.getWidgetByUid((928 << 16) | child);
const children = (child: number) => (widget(child)?.children ?? []).filter(Boolean);
const titles = () => children(3).map((c: any) => c.text).filter(Boolean);

run(8324, []);
assert.ok(titles().includes("Loading..."), JSON.stringify(titles()));
assert.equal(Boolean(widget(5).hidden), true, "no page while loading");

run(8325, [2026, 0, [], [], [], []]);
assert.ok(titles().includes("Poll History: 2026"), JSON.stringify(titles()));
assert.equal(Boolean(widget(5).hidden), false, "the list page is shown");
assert.equal(children(9).length, 0, "no years to pick");
assert.deepEqual(children(11).map((c: any) => [Boolean(c.hidden), c.text]), [[false,
    "No polls were found matching<br>these filter settings.<br><br>Please adjust your filters<br>or select another year."]],
    "no poll rows, only the script's own line");

console.log("poll window script: ok");
