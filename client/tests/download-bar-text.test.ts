import assert from "node:assert/strict";
import test from "node:test";

import { drawDownloadBarToCtx } from "../game/login/renderer/render/loadingBars";

/** The text drawn on the first-visit download bar. */
function barText(downloadLabel: string, downloadCurrent: number, downloadTotal: number): string {
    const drawn: string[] = [];
    const ctx: any = {
        save() {}, restore() {}, translate() {}, scale() {}, strokeRect() {}, fillRect() {},
        fillText: (text: string) => drawn.push(text),
    };
    const host: any = { LOGIN_BOX_CENTER: 382, renderScale: 1, renderOffsetX: 0, renderOffsetY: 0, containerX: 0, containerY: 0 };
    drawDownloadBarToCtx(host, ctx, { downloadLabel, downloadCurrent, downloadTotal } as any);
    return drawn[1];
}

test("the download bar says \"Loading\" once", () => {
    // The labels as Caches.ts and CacheFiles.ts report them.
    assert.equal(barText("Loading index", 0, 1), "Loading index - 0%");
    assert.equal(barText("Loading assets", 53, 100), "Loading assets - 53%");
    assert.equal(barText("", 53, 100), "53%");
});
