import assert from "node:assert/strict";

import { CacheSystem } from "../rs/cache/CacheSystem";
import { WidgetLoader } from "../widgets/WidgetLoader";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

// OSRS's legacy (IF1) widget format has no child list: a type-0 container is its scroll height and
// hidden flag, and children name it through their parent id. Reading a 317-style child list after
// it overran every IF1 container, so the decoder dropped all of them.
const cacheInfo = loadCacheList(loadCacheInfos()).latest;
const cache = CacheSystem.fromFiles(cacheInfo, loadCache(cacheInfo).files);
const loader: any = new WidgetLoader(cache);

const failures: string[] = [];
const error = console.error;
console.error = (message?: unknown) => {
    failures.push(String(message));
};
let if1Containers = 0;
let parentFixture: { group: number; containerUid: number; labelUid: number; label: string } | undefined;
try {
    for (let group = 0; group < 1000; group++) {
        let fileIds: number[] | undefined;
        try {
            fileIds = loader.interfacesIndex.getFileIds(group);
        } catch {
            continue;
        }
        if (!fileIds?.length) continue;
        const loaded = loader.loadWidgetGroup(group);
        for (const widget of loaded?.widgets.values() ?? []) {
            if (!widget.isIf3 && widget.type === 0) {
                if1Containers++;
                const label = [...loaded!.widgets.values()].find((child) => !child.isIf3 && child.type === 4 && child.parentUid === widget.uid && child.text);
                if (!parentFixture && label) parentFixture = { group, containerUid: widget.uid, labelUid: label.uid, label: label.text };
            }
        }
    }
} finally {
    console.error = error;
}
assert.deepEqual(failures, [], "every widget in the cache decodes");
assert.ok(if1Containers === (cacheInfo.revision >= 243 ? 236 : 247), `IF1 containers decoded (${if1Containers})`);

// Revision 243 converted Miscellania 391 to IF3. Select a surviving real IF1 pair,
// then reload it independently to verify the original parent-link regression.
assert.ok(parentFixture, "the cache supplies an IF1 container with a text child");
const reloaded = new WidgetLoader(cache).loadWidgetGroup(parentFixture.group);
const container = reloaded?.widgets.get(parentFixture.containerUid);
assert.ok(container);
assert.equal(container.type, 0);
assert.equal(container.isIf3, false);
const label = reloaded?.widgets.get(parentFixture.labelUid);
assert.equal(label?.text, parentFixture.label);
assert.equal(label?.parentUid, parentFixture.containerUid, "children link to the container through their parent id");

console.log("IF1 container decode test passed");
